#!/usr/bin/env bash
# scripts/deploy-cloud-run-job.sh — End-to-end Cloud Run Job setup.
#
# Idempotent — safe to re-run after the first time. Re-running rebuilds
# the image and updates the job. Use that as your normal "deploy after
# code changes" workflow.
#
# Reads:
#   .env at repo root  → secret values pushed to Secret Manager
#   gcloud config      → PROJECT_ID (override with env var)
#
# Run from repo root:
#   bash scripts/deploy-cloud-run-job.sh
#
# Optional overrides:
#   PROJECT_ID=... REGION=us-east1 bash scripts/deploy-cloud-run-job.sh

set -euo pipefail

# --- locate repo root + .env ------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
ENV_FILE="$REPO_ROOT/.env"

cd "$REPO_ROOT"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: .env not found at $ENV_FILE"
  echo "Create it from .env.example with your real values, then re-run."
  exit 1
fi

# Source .env so its variables are available below.
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

# --- resolve GCP project + region -------------------------------------------
PROJECT_ID="${PROJECT_ID:-${GCP_PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}}"
REGION="${REGION:-${GCP_REGION:-us-central1}}"
JOB_NAME="${CLOUD_RUN_JOB_NAME:-lead-batch-runner}"
RUNTIME_SA="lead-batch-runner-sa"
TRIGGER_SA="vercel-trigger-sa"
REPO_NAME="leadgen-jobs"
IMAGE="$REGION-docker.pkg.dev/$PROJECT_ID/$REPO_NAME/runner:latest"

if [[ -z "$PROJECT_ID" ]]; then
  echo "ERROR: PROJECT_ID not set."
  echo "Run: gcloud config set project <your-project-id>"
  echo "Or:  PROJECT_ID=<your-project-id> bash scripts/deploy-cloud-run-job.sh"
  exit 1
fi

echo "==> PROJECT_ID = $PROJECT_ID"
echo "==> REGION     = $REGION"
echo "==> JOB_NAME   = $JOB_NAME"
echo "==> IMAGE      = $IMAGE"
echo

# --- verify required secrets are in .env ------------------------------------
REQUIRED_SECRETS=(
  SUPABASE_URL
  SUPABASE_SERVICE_KEY
  GOOGLE_PLACES_API_KEY
  GOOGLE_GENAI_API_KEY
  CLOUDFLARE_API_TOKEN
  CLOUDFLARE_ACCOUNT_ID
)
# Optional secrets are synced only when set in .env. Missing ones don't
# block the deploy — the code soft-falls back (e.g. no proxy → direct
# fetch, fails on FB/IG from Cloud Run but local dev unaffected).
OPTIONAL_SECRETS=(
  # The app's public address: the contact-form robot opens <it>/test-form in Test mode (28 Nov 2026).
  PUBLIC_BASE_URL
  # Sample sites' visit / "Yes, I want it" token secret (1 Dec 2026, workflows/track_sample_sites.md). Must match Vercel.
  SITE_BEACON_SECRET
  PROXY_SERVER
  PROXY_USERNAME_TEMPLATE
  PROXY_PASSWORD
  SCRAPINGBEE_API_KEY
  APIFY_TOKEN
  OUTSCRAPER_API_KEY
  ZEROBOUNCE_API_KEY
  MILLIONVERIFIER_API_KEY
  HUNTER_API_KEY
  VOIZO_API_KEY
  VAPI_API_KEY
  OPENAI_API_KEY
  BRAND_BRAIN_CRAWLER_TOKEN
  ONGAGE_API_KEY
  ONGAGE_TRANSACTIONAL_CAMPAIGN_ID
  ONGAGE_LIST_ID
  ONGAGE_SENDING_CONNECTION_ID
)
missing=()
for var in "${REQUIRED_SECRETS[@]}"; do
  if [[ -z "${!var:-}" ]]; then
    missing+=("$var")
  fi
done
if (( ${#missing[@]} > 0 )); then
  echo "ERROR: missing values in .env for: ${missing[*]}"
  echo "Fill them in and re-run."
  exit 1
fi

# The email sequence sends from this job. Without the Ongage settings every email is silently held, and
# --set-secrets below REPLACES the job's secrets, so a deploy from a .env without them also removes them.
if [[ -z "${ONGAGE_API_KEY:-}" || -z "${ONGAGE_TRANSACTIONAL_CAMPAIGN_ID:-}" ]]; then
  echo "ERROR: ONGAGE_API_KEY / ONGAGE_TRANSACTIONAL_CAMPAIGN_ID are not in .env."
  echo "       Without them the job cannot send ANY email (the sequence holds every send)."
  echo "       Copy them from Vercel (Settings -> Environment Variables) or the Ongage account into .env, then re-run."
  if [[ "${ALLOW_NO_EMAIL:-}" != "1" ]]; then
    echo "       To deploy anyway with email sending off: ALLOW_NO_EMAIL=1 bash scripts/deploy-cloud-run-job.sh"
    exit 1
  fi
  echo "       ALLOW_NO_EMAIL=1 set: deploying with email sending OFF."
fi

# Build the union list of secrets we will actually push.
ALL_SECRETS=("${REQUIRED_SECRETS[@]}")
for var in "${OPTIONAL_SECRETS[@]}"; do
  if [[ -n "${!var:-}" ]]; then
    ALL_SECRETS+=("$var")
  fi
done

gcloud config set project "$PROJECT_ID" --quiet

# --- 1. enable APIs ---------------------------------------------------------
echo "==> [1/8] Enabling APIs (idempotent)..."
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  secretmanager.googleapis.com \
  iam.googleapis.com \
  --quiet

# --- 2. artifact registry ---------------------------------------------------
echo "==> [2/8] Ensuring Artifact Registry repo $REPO_NAME exists..."
if ! gcloud artifacts repositories describe "$REPO_NAME" --location="$REGION" >/dev/null 2>&1; then
  gcloud artifacts repositories create "$REPO_NAME" \
    --repository-format=docker \
    --location="$REGION" \
    --description="Lead-gen pipeline job images" \
    --quiet
else
  echo "    (already exists, skipping)"
fi

# --- 3. service accounts ----------------------------------------------------
ensure_sa() {
  local name=$1
  local description=$2
  local email="$name@$PROJECT_ID.iam.gserviceaccount.com"
  if ! gcloud iam service-accounts describe "$email" >/dev/null 2>&1; then
    gcloud iam service-accounts create "$name" --display-name="$description" --quiet
  else
    echo "    (SA $name already exists, skipping)"
  fi
}

echo "==> [3/8] Ensuring service accounts exist..."
ensure_sa "$RUNTIME_SA" "Cloud Run Job runtime: lead-batch-runner"
ensure_sa "$TRIGGER_SA" "Vercel → Cloud Run Job trigger"

# --- 4. push secrets to Secret Manager + grant SA read access --------------
echo "==> [4/8] Syncing secrets to Secret Manager..."
push_secret() {
  local name=$1
  local value=$2
  if gcloud secrets describe "$name" >/dev/null 2>&1; then
    printf "%s" "$value" | gcloud secrets versions add "$name" --data-file=- --quiet >/dev/null
    echo "    [+] $name (new version)"
  else
    printf "%s" "$value" | gcloud secrets create "$name" --data-file=- --quiet >/dev/null
    echo "    [+] $name (created)"
  fi
}

for var in "${ALL_SECRETS[@]}"; do
  push_secret "$var" "${!var}"
done

echo "==> Granting $RUNTIME_SA secretAccessor on each secret..."
for var in "${ALL_SECRETS[@]}"; do
  gcloud secrets add-iam-policy-binding "$var" \
    --member="serviceAccount:$RUNTIME_SA@$PROJECT_ID.iam.gserviceaccount.com" \
    --role="roles/secretmanager.secretAccessor" \
    --quiet >/dev/null
done

# --- 5. build image ---------------------------------------------------------
echo "==> [5/8] Building image with Cloud Build (this takes 3-5 min on first run)..."
gcloud builds submit --tag "$IMAGE" . --quiet

# --- 6. create or update the job -------------------------------------------
# Build the --set-secrets flag value dynamically from ALL_SECRETS so the
# OPTIONAL_SECRETS only get attached when they're actually present.
SECRET_PAIRS=""
for var in "${ALL_SECRETS[@]}"; do
  SECRET_PAIRS+="${var}=${var}:latest,"
done
SECRET_PAIRS="${SECRET_PAIRS%,}"

echo "==> [6/8] Creating or updating Cloud Run Job $JOB_NAME..."
if gcloud run jobs describe "$JOB_NAME" --region="$REGION" >/dev/null 2>&1; then
  gcloud run jobs update "$JOB_NAME" \
    --image="$IMAGE" \
    --region="$REGION" \
    --service-account="$RUNTIME_SA@$PROJECT_ID.iam.gserviceaccount.com" \
    --task-timeout=1800s \
    --max-retries=0 \
    --memory=1Gi \
    --cpu=1 \
    --set-secrets="$SECRET_PAIRS" \
    --set-env-vars="APP_ENV=production,LOG_LEVEL=info" \
    --quiet
else
  gcloud run jobs create "$JOB_NAME" \
    --image="$IMAGE" \
    --region="$REGION" \
    --service-account="$RUNTIME_SA@$PROJECT_ID.iam.gserviceaccount.com" \
    --task-timeout=1800s \
    --max-retries=0 \
    --memory=1Gi \
    --cpu=1 \
    --set-secrets="$SECRET_PAIRS" \
    --set-env-vars="APP_ENV=production,LOG_LEVEL=info" \
    --quiet
fi

# --- 7. allow Vercel SA to invoke the job ----------------------------------
echo "==> [7/7] Granting $TRIGGER_SA run.invoker on $JOB_NAME..."
gcloud run jobs add-iam-policy-binding "$JOB_NAME" \
  --region="$REGION" \
  --member="serviceAccount:$TRIGGER_SA@$PROJECT_ID.iam.gserviceaccount.com" \
  --role="roles/run.invoker" \
  --quiet >/dev/null

echo
echo "============================================================"
echo "DONE — image built, job created, IAM wired."
echo
echo "Auth from Vercel is via Workload Identity Federation (no keys)."
echo "Run the WIF setup next:"
echo
echo "    bash scripts/setup-wif.sh"
echo
echo "It prompts for your Vercel team slug + project name and prints"
echo "the 5 env vars you'll paste into Vercel."
echo "============================================================"
