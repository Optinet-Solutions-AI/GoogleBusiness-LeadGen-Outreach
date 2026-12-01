"use client";

/**
 * NewBatchModal.tsx — the operator's most-used interaction. Source first (local businesses / closing businesses /
 * conference exhibitors), then only that source's fields; the Google data provider sits in a collapsed row.
 *
 * Inputs: source, niche, country, city, data provider, limit slider. The site
 * template is derived from the niche on the server (templateForNiche),
 * so no template field is exposed here.
 * Side effect: live cost preview chip — calls /api/pricing/estimate on every
 * scraper/limit change. Submit → POST /api/batches.
 *
 * The "Suggest best market" button keeps the operator's niche and only
 * swaps country + city — see pickHighYieldMarket in @/lib/data/cities.
 *
 * The whole modal is keyboard-accessible: Esc closes; Enter submits.
 *
 * One Find leads place (1 Dec 2026, docs/superpowers/specs/2026-12-01-batches-autopilot-merge-design.md): the three
 * AI checks in one row, a "My own list" source, and a last choice "I'll work them myself" / "Autopilot works them"
 * (Autopilot → POST /api/brain/jobs { form, settings } or PATCH a "Describe it instead" draft; nothing is sent before
 * the plan is approved). Closing the window over a draft it never started cancels the draft.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Rocket, X, AlertTriangle, Sparkles } from "lucide-react";
import { fetchJson } from "@/lib/fetch-json";
import { AiChecksRow } from "@/components/batches/AiChecksRow";
import { AutopilotFields } from "@/components/batches/AutopilotFields";
import { NO_CHECKS, costShort, leadsForBudget, minBudget, setupEstimate, type AiChecks, type SetupPrices } from "@/lib/brain/setup";
import { gapDef, type GapKey } from "@/lib/brain/gaps";
import type { FormPrefill } from "@/lib/brain/merge";
import type { AttachmentNote } from "@/lib/brain/attachments";
import { Button } from "@/components/ui/Button";
import { Combobox, type ComboboxOption } from "@/components/Combobox";
import {
  NICHE_OPTIONS,
  NICHE_CATEGORIES,
  YIELD_DOT,
  YIELD_LABEL,
  type NicheYield,
  templateForNiche,
} from "@/lib/data/niches";
import { listDesigns } from "@/lib/templates/registry";
import { US_STATES } from "@/lib/data/us-states";
import { EXHIBITOR_CATEGORIES, EUROPE_ALL } from "@/lib/data/exhibitor-categories";
import {
  CITY_OPTIONS,
  COUNTRIES,
  CONTINENTS,
  QUALITY_DOT,
  QUALITY_LABEL,
  countryLabel,
  pickHighYieldMarket,
  type CountryCode,
} from "@/lib/data/cities";

type Scraper = "apify" | "google_places" | "outscraper" | "warn" | "sec" | "exhibitors" | "trustpilot" | "tripadvisor";
/** Niche dropdown value for "Any": search every niche in the chosen category (settings.niches). */
const ANY_NICHE = "__any__";
type WarnNiche = "closures" | "closures_layoffs" | "bankruptcy" | "bankruptcy_closures";
/** Free official-notice sources, listed in the niche dropdown so they are easy to find. */
const CUSTOM_CATEGORY = "Custom (type your own)";
type Source = "local" | "closing" | "exhibitors" | "reviews" | "list";

/** What "Describe it instead" (or a gap button) hands the form: the draft mission and what was read. */
export interface FindLeadsPrefill {
  jobId?: string;
  form?: FormPrefill;
  gap?: GapKey | null;
  autopilot?: boolean;
  attachments?: AttachmentNote[] | null;
}

const MANUAL_CHECKS: AiChecks = { website: true, lookup: true, analysis: true };
/** The niche dropdown's pinned group (see nicheComboOptions) and the two groups that keep their own niches. */
const DESIGN_READY = ["dentist", "chiropractor", "restaurant", "auto repair shop", "plumber"];
const DESIGN_READY_GROUP = "★ Design-ready niches";
const TOP_GROUPS = ["Home Services", "Trades"];
/** Trustpilot category ids to suggest (free text is allowed; car_dealer + electronics_store verified 19 Nov 2026). */
const TRUSTPILOT_CATEGORY_SUGGESTIONS = ["car_dealer", "electronics_store", "furniture_store", "insurance_agency", "real_estate_agency", "moving_company", "hotel"];
const TRIPADVISOR_TYPE_OPTIONS = [
  { value: "restaurants", label: "Restaurants" },
  { value: "hotels", label: "Hotels" },
  { value: "attractions", label: "Attractions / things to do" },
];
const SOURCES: { value: Source; label: string; hint: string }[] = [
  { value: "local", label: "Local businesses", hint: "Google Maps · any niche, any city" },
  { value: "closing", label: "Closing businesses", hint: "US closure + bankruptcy notices · free" },
  { value: "exhibitors", label: "Conference exhibitors", hint: "Companies with a stand · Europe" },
  { value: "reviews", label: "Review sites", hint: "Low-rated businesses · Trustpilot or TripAdvisor · reputation offer" },
  { value: "list", label: "My own list", hint: "CSV or Excel · up to 1,000 rows · worked by Autopilot" },
];
const CLOSING_MODES: { scraper: "warn" | "sec"; mode: WarnNiche; label: string; hint: string }[] = [
  { scraper: "warn", mode: "closures", label: "Closures", hint: "WARN notices · businesses closing a site" },
  { scraper: "warn", mode: "closures_layoffs", label: "Closures + layoffs", hint: "WARN notices · closures and big layoffs" },
  { scraper: "sec", mode: "bankruptcy", label: "Bankruptcies", hint: "SEC filings · public companies in bankruptcy" },
  { scraper: "sec", mode: "bankruptcy_closures", label: "Bankruptcies + closures", hint: "SEC filings · bankruptcy or closing a site" },
];

interface CostLine {
  item: string;
  qty: number;
  unit_usd: number;
  cost_usd: number;
}

interface CostGroup {
  subtotal_usd: number;
  lines: CostLine[];
}

interface Estimate {
  scraper: Scraper;
  requested_limit: number;
  effective_limit: number;
  estimated_qualifying: number;
  scrape: CostGroup;
  build: CostGroup;
  total_usd: number;
  breakdown: CostLine[];
  warnings: string[];
  free_credit_consumed_usd: number;
}

export function NewBatchModal({ onClose, prefill }: { onClose: () => void; prefill?: FindLeadsPrefill }) {
  const router = useRouter();
  const pf = prefill?.form;
  // Default to a known-good combo so first-time users land on something
  // that actually returns leads (the previous default was plumber/Austin,
  // which has ~95% website saturation).
  const [niche, setNiche] = useState(pf?.niche || "locksmith");
  const [country, setCountry] = useState<CountryCode>((pf?.countryCode as CountryCode) || "us");
  const [city, setCity] = useState(pf ? pf.place : "Mobile, AL");
  const [scraper, setScraper] = useState<Scraper>("apify");
  const [limit, setLimit] = useState(pf?.count ?? 20);
  // The three AI checks (1 Dec 2026, was one "Run AI Lookup" box): manual = all ticked (as before); Autopilot = none
  // unless the mission needs one (a gap that reads the website check: ticked and locked).
  const gap = prefill?.gap ?? null;
  const gapInfo = gapDef(gap);
  const lockedChecks: (keyof AiChecks)[] = gapInfo?.needsWebsiteCheck ? ["website"] : [];
  const [manualChecks, setManualChecks] = useState<AiChecks>(MANUAL_CHECKS);
  const [apChecks, setApChecks] = useState<AiChecks>(lockedChecks.length ? { ...NO_CHECKS, website: true } : NO_CHECKS);
  // The last choice: work them myself, or Autopilot works them (Local businesses and My own list only).
  const [mode, setMode] = useState<"manual" | "autopilot">(prefill?.autopilot ? "autopilot" : "manual");
  // "My own list": a draft mission holding the rows (checked against our leads on the server, never sent back).
  const prefillList = prefill?.attachments?.find((a) => a.kind === "list") ?? null;
  const [listMode, setListMode] = useState(!!prefillList);
  const [listJob, setListJob] = useState<{ jobId: string; name: string; rows: number; skipped: number } | null>(
    prefillList && prefill?.jobId
      ? { jobId: prefill.jobId, name: prefillList.name, rows: prefillList.used ?? 0, skipped: (prefillList.skipped ?? []).reduce((n, x) => n + x.count, 0) }
      : null,
  );
  const [uploading, setUploading] = useState(false);
  const started = useRef(false);
  // Every draft mission this form knows (the Describe draft, each list uploaded): the ones not started are cancelled
  // whichever way the form closes (review fix, 1 Dec 2026).
  const drafts = useRef<Set<string>>(new Set(prefill?.jobId ? [prefill.jobId] : []));
  // "Email this batch automatically" (24 Nov 2026): its emails start 24 h after it finishes (cancellable).
  // OFF by default while QA tests (operator, 24 Nov 2026: leads must never be emailed by themselves during testing).
  const [autoEmail, setAutoEmail] = useState(false);
  // WARN closures scraper (free): state + closures/layoffs toggle + filters.
  const [warnState, setWarnState] = useState("TX");
  const [warnNiche, setWarnNiche] = useState<WarnNiche>("closures");
  const [windowDays, setWindowDays] = useState(90);
  const [minEmployees, setMinEmployees] = useState(10);
  // Signal sources (WARN / SEC): state + mode instead of city; never built a website.
  const isWarn = scraper === "warn" || scraper === "sec";
  // Conference exhibitors: category + country (or all Europe) + year + optional pasted links.
  const isExhibitors = scraper === "exhibitors";
  const [exCategory, setExCategory] = useState<string>("igaming");
  const [exCountry, setExCountry] = useState<string>(EUROPE_ALL);
  const [exYear, setExYear] = useState(2026);
  const [exUrls, setExUrls] = useState("");
  // Review sites (Trustpilot / TripAdvisor): low-rated businesses, pitched reputation management (OptiRate).
  const isReviews = scraper === "trustpilot" || scraper === "tripadvisor";
  const [rvCountry, setRvCountry] = useState("us");
  const [rvCategory, setRvCategory] = useState("car_dealer");
  const [rvCity, setRvCity] = useState("");
  const [taType, setTaType] = useState("restaurants");
  const [minRating, setMinRating] = useState(1);
  const [maxRating, setMaxRating] = useState(3.5);
  const [minReviews, setMinReviews] = useState(5);
  /** Any non-Google source: no city/design pickers, nothing is built. */
  const isSource = isWarn || isExhibitors || isReviews;
  const source: Source = listMode ? "list" : isExhibitors ? "exhibitors" : isWarn ? "closing" : isReviews ? "reviews" : "local";
  function pickSource(v: Source) {
    setListMode(v === "list");
    if (v === "list" || v === "local") setScraper("apify");
    else if (v === "exhibitors") setScraper("exhibitors");
    else if (v === "reviews") setScraper("trustpilot");
    else {
      setScraper("warn");
      setWarnNiche("closures");
    }
    setSuggestSource(null);
  }
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [suggestSource, setSuggestSource] = useState<"combo" | "fallback" | null>(null);

  const nicheTemplateSlug = useMemo(() => templateForNiche(niche), [niche]);
  const designs = useMemo(() => listDesigns(nicheTemplateSlug), [nicheTemplateSlug]);
  const [designVariant, setDesignVariant] = useState<string | null>(null);
  // Reset/auto-default the design whenever the niche's design set changes.
  useEffect(() => {
    setDesignVariant(designs.length ? designs[0].slug : null);
  }, [nicheTemplateSlug, designs]);

  /** Cities filtered to the currently-selected country, sorted by quality then size. */
  const citiesForCountry = useMemo(
    () =>
      CITY_OPTIONS
        .filter((c) => c.country === country)
        .sort((a, b) => {
          const qOrder = { good: 0, ok: 1, saturated: 2 };
          if (qOrder[a.quality] !== qOrder[b.quality]) return qOrder[a.quality] - qOrder[b.quality];
          return b.population_k - a.population_k;
        }),
    [country],
  );

  /** When country changes, snap city to the first preset for that country (if current isn't valid). */
  const prevCountry = useRef(country);
  useEffect(() => {
    // Only when the country changes (1 Dec 2026: a city or state filled in from "Describe it instead" stays as read).
    if (prevCountry.current === country) return;
    prevCountry.current = country;
    // Blank city is allowed (whole country) — only snap an unknown, non-empty value.
    if (city.trim() && !citiesForCountry.some((c) => c.value === city) && citiesForCountry.length > 0) {
      setCity(citiesForCountry[0].value);
    }
  }, [country, citiesForCountry, city]);

  /** Metadata for the niche the user has currently typed/selected. */
  const matchedNiche = NICHE_OPTIONS.find((n) => n.value.toLowerCase() === niche.trim().toLowerCase());

  /** Metadata for the city the user has currently typed/selected. */
  const matchedCity = CITY_OPTIONS.find((c) => c.value.toLowerCase() === city.trim().toLowerCase());

  // "Any" niche = every niche in the chosen category, in one batch (settings.niches; the limit is shared).
  const isAny = niche === ANY_NICHE;

  const canSuggest = niche.trim().length > 0 && !isAny;

  /** Suggest a high-yield market for the chosen niche. Preserves the niche
   *  the operator picked — only country + city change. If we have a curated
   *  combo for the niche we use it; otherwise we fall back to a random
   *  'good'-tier non-GDPR country + 'good'-quality city. */
  function suggestMarket() {
    const result = pickHighYieldMarket(niche);
    if (!result) return;
    setCountry(result.country);
    setCity(result.city);
    setSuggestSource(result.source);
  }

  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.focus(), []);

  // Is AI research (OpenAI) available? If not, say what this batch will lack before anyone spends on it.
  const [aiDown, setAiDown] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/health/openai")
      .then((r) => r.json())
      .then((j) => setAiDown(j?.success && j.data?.state !== "ok" ? String(j.data.reason ?? j.data.state) : null))
      .catch(() => setAiDown(null));
  }, []);

  // Combobox option arrays — built once for niche (static), per-country for city.
  // The five niches that ship hand-built, operator-selectable site designs are
  // pinned to the TOP under their own group so they're the first thing the
  // operator sees. Each value keyword-matches its focus template via
  // templateForNiche (dentist→dental-site, plumber→trades-site, …), which is
  // what makes the Design picker appear. They're filtered out of their normal
  // category below to avoid showing twice.
  const nicheComboOptions = useMemo<
    ComboboxOption<{ yield?: NicheYield; hint: string; focus?: boolean }>[]
  >(() => {
    const focus = [
      { value: "dentist", hint: "Dental · 3 designs to choose" },
      { value: "chiropractor", hint: "Chiropractic · 3 designs to choose" },
      { value: "restaurant", hint: "Restaurants · 3 designs to choose" },
      { value: "auto repair shop", hint: "Auto · 3 designs to choose" },
      { value: "plumber", hint: "Trades · 3 designs to choose" },
    ];
    const focusValues = new Set(focus.map((f) => f.value));
    const top: Set<string> = new Set(["Home Services", "Trades"]);
    return [
      ...NICHE_OPTIONS.filter((n) => top.has(n.category)).map((n) => ({
        value: n.value,
        group: n.category,
        meta: { yield: n.yield, hint: n.hint },
      })),
      ...focus.map((f) => ({
        value: f.value,
        group: DESIGN_READY_GROUP,
        meta: { hint: f.hint, focus: true },
      })),
      ...NICHE_OPTIONS.filter((n) => !focusValues.has(n.value) && !top.has(n.category)).map((n) => ({
        value: n.value,
        group: n.category,
        meta: { yield: n.yield, hint: n.hint },
      })),
    ];
  }, []);

  /** Categories in display order, each with its niches. */
  const nicheGroups = useMemo(() => {
    const m = new Map<string, typeof nicheComboOptions>();
    for (const o of nicheComboOptions) {
      const g = o.group ?? "Other";
      if (!m.has(g)) m.set(g, []);
      m.get(g)!.push(o);
    }
    return [...m.entries()];
  }, [nicheComboOptions]);
  const [nicheCategory, setNicheCategory] = useState<string>(() => {
    if (pf?.custom) return CUSTOM_CATEGORY;
    const cat = (pf?.niche && NICHE_OPTIONS.find((n) => n.value === pf.niche)?.category) || "Home Services";
    // The five design-ready niches sit in their own group unless their category is one of the two top groups.
    return pf?.niche && DESIGN_READY.includes(pf.niche) && !TOP_GROUPS.includes(cat) ? DESIGN_READY_GROUP : cat;
  });
  const anyNiches = useMemo(
    () => (nicheGroups.find(([g]) => g === nicheCategory)?.[1] ?? []).map((o) => o.value),
    [nicheGroups, nicheCategory],
  );
  const anyLabel = `Any ${nicheCategory.replace(/^★\s*/, "").toLowerCase()}`;

  function applyNiche(v: string) {
    setNiche(v);
    setSuggestSource(null);
  }

  const cityComboOptions = useMemo<
    ComboboxOption<{ quality: "good" | "ok" | "saturated"; population_k: number; region: string }>[]
  >(
    () =>
      citiesForCountry.map((c) => ({
        value: c.value,
        meta: { quality: c.quality, population_k: c.population_k, region: c.region },
      })),
    [citiesForCountry],
  );

  const autopilotOn = listMode || (mode === "autopilot" && source === "local");
  const checks = autopilotOn ? apChecks : manualChecks;
  const aiLookup = checks.lookup;
  // The draft this submit completes: the uploaded list while "My own list" is picked, else the Describe draft of a
  // search (never a list draft run as a search: review fix).
  const draftId = listMode ? (listJob?.jobId ?? null) : pf ? (prefill?.jobId ?? null) : null;
  // Autopilot's estimate: the same prices and sums as its Set up card.
  const [prices, setPrices] = useState<SetupPrices | null>(null);
  const apLeads = listMode ? (listJob?.rows ?? 0) : limit;
  useEffect(() => {
    if (!autopilotOn) return;
    let gone = false;
    fetchJson<{ prices: SetupPrices }>(`/api/brain/prices?intent=${listMode ? "work_list" : "find_and_work"}&leads=${apLeads}`).then((r) => {
      if (!gone && r.success) setPrices(r.data.prices);
    });
    return () => {
      gone = true;
    };
  }, [autopilotOn, listMode, apLeads]);
  const apEst = prices ? setupEstimate(apLeads, apChecks, prices) : null;
  const apMin = apEst ? minBudget(apEst.totalUsd) : 1;
  const [budget, setBudget] = useState(10);
  const budgetUsd = Math.max(budget, apMin);
  const [includeEu, setIncludeEu] = useState(false);

  /** Cancel every draft this form knows except `keep` (nothing was spent on them but reading the words / the list). */
  function dropDrafts(keep: string | null) {
    for (const id of drafts.current) {
      if (id === keep) continue;
      void fetchJson(`/api/brain/jobs/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cancel_draft" }) });
    }
    drafts.current.clear();
  }

  /** Close: drafts the form never started are cancelled. */
  function close() {
    if (!started.current) dropDrafts(null);
    onClose();
  }
  const closeRef = useRef(close);
  closeRef.current = close;

  // Esc to close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  /** "My own list": the file goes to the server as a draft mission (rows checked against our leads there). */
  async function uploadList(file: File) {
    setUploading(true);
    setSubmitError(null);
    const fd = new FormData();
    fd.append("command", "Work the businesses in this list");
    fd.append("files", file);
    const r = await fetchJson<{ kind: "reply" | "job"; text?: string; job?: { id: string; attachments?: AttachmentNote[] | null } }>("/api/brain/jobs", { method: "POST", body: fd });
    setUploading(false);
    if (!r.success) return void setSubmitError(r.error);
    if (r.data.kind === "reply" || !r.data.job) return void setSubmitError(r.data.text ?? "That list couldn't be used.");
    const note = r.data.job.attachments?.find((a) => a.kind === "list");
    drafts.current.add(r.data.job.id);
    setListJob({ jobId: r.data.job.id, name: file.name, rows: note?.used ?? 0, skipped: (note?.skipped ?? []).reduce((n, x) => n + x.count, 0) });
  }

  /** "Autopilot works them": the mission is made (or the draft completed) and started; the plan waits for Approve. */
  async function submitAutopilot() {
    setSubmitError(null);
    if (!listMode && isAny) return void setSubmitError("Autopilot needs one kind of business. Pick a niche.");
    setSubmitting(true);
    const settings = { budgetUsd, ...(listMode ? {} : { leads: limit }), aiChecks: apChecks, includeEu };
    const form = listMode ? null : { niche: niche.trim(), place: city.trim(), countryCode: country, count: limit };
    const headers = { "Content-Type": "application/json" };
    const r = draftId
      ? await fetchJson<{ job: { batch_id: string | null } }>(`/api/brain/jobs/${draftId}`, { method: "PATCH", headers, body: JSON.stringify({ action: "form", form, settings }) })
      : await fetchJson<{ job: { batch_id: string | null } }>("/api/brain/jobs", { method: "POST", headers, body: JSON.stringify({ form, settings, gap }) });
    if (!r.success) {
      setSubmitError(r.error);
      setSubmitting(false);
      return;
    }
    started.current = true;
    dropDrafts(draftId);
    onClose();
    router.refresh();
    router.push(r.data.job.batch_id ? `/batches/${r.data.job.batch_id}?tab=autopilot` : "/batches?mode=autopilot");
  }

  // Live pricing
  useEffect(() => {
    let cancelled = false;
    setEstimating(true);
    fetchJson<Estimate>(`/api/pricing/estimate?scraper=${scraper}&limit=${limit}${aiLookup ? "" : "&ai=0"}`).then((j) => {
      if (cancelled) return;
      // A refused preview must not leave the previous source's price on screen.
      setEstimate(j.success ? j.data : null);
      setEstimating(false);
    });
    return () => {
      cancelled = true;
    };
  }, [scraper, limit, aiLookup]);

  const scraperCaption = useMemo(
    () =>
      scraper === "apify"
        ? "Default. ~$2/1,000 — includes emails + Facebook/Instagram. Best all-round."
        : scraper === "google_places"
          ? "Official Google API. Free $200/mo credit, but no emails and can't store/market the data."
          : scraper === "warn"
            ? "Free · WARN Feed, CC BY 4.0. Businesses with a filed closure/layoff notice — pitched a remaining-inventory offer, not a website."
            : scraper === "sec"
              ? "Free · SEC EDGAR. Public companies that filed bankruptcy (8-K Item 1.03) or a facility closure (Item 2.05). Looks back up to 30 days."
              : scraper === "exhibitors"
                ? "Cents per lead · companies that had a stand at conferences (ExpoFP floor plans + exhibitor pages), then the contact finder. Pitched a booth-building offer, never a website."
            : "$3 per 1,000 leads. Best at very large scale.",
    [scraper],
  );

  async function submit() {
    if (autopilotOn) return submitAutopilot();
    setSubmitError(null);
    setSubmitting(true);

    // 1. Create the batch row (status='queued'). Fast: ~200ms.
    //    `template_slug` is intentionally NOT sent — the API derives it
    //    from the niche via templateForNiche(). Stops the operator from
    //    accidentally building a site with the wrong template.
    const created = await fetchJson<{ id: string }>("/api/batches", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        niche: isReviews ? (scraper === "trustpilot" ? rvCategory.trim() : taType) : isExhibitors ? exCategory : isWarn ? warnNiche : isAny ? anyLabel : niche,
        city: isReviews ? rvCity.trim() : isExhibitors ? exCountry : isWarn ? warnState : city,
        country_code: isReviews ? rvCountry : isExhibitors ? exCountry : isWarn ? "us" : country,
        scraper,
        limit,
        ...(designVariant && !isReviews && !isExhibitors && !isWarn && !isAny ? { template_variant: designVariant } : {}),
        settings: {
          ...(isReviews
            ? { min_rating: minRating, max_rating: maxRating, min_reviews: minReviews }
            : isExhibitors
              ? { event_urls: exUrls.split(/\s+/).map((u) => u.trim()).filter((u) => /^https?:\/\//i.test(u)), year: exYear }
              : isWarn
                ? { window_days: windowDays, min_employees: minEmployees }
                : isAny
                  ? { niches: anyNiches }
                  : {}),
          ai_lookup: aiLookup,
          // The three checks (1 Dec 2026): an unticked one is skipped for this batch (lib/batch-settings.ts).
          ai_checks: manualChecks,
          auto_email: autoEmail,
        },
      }),
    });
    if (!created.success) {
      setSubmitError(created.error);
      setSubmitting(false);
      return;
    }

    // 2. Trigger the scrape and AWAIT the response. With Cloud Run Jobs the
    //    endpoint takes ~1s to mint a GCP access token and call the Run API,
    //    then returns 202 — the actual scrape continues in the background.
    //    Awaiting here is what guarantees the batch row flips queued → running
    //    before we navigate, so the user lands on a "running" page instead
    //    of a confusing "queued — click Re-run" page.
    const triggered = await fetchJson<{ status: string; runner: string }>(
      `/api/batches/${created.data.id}/run`,
      { method: "POST" },
    );
    if (!triggered.success) {
      // Trigger failed (Cloud Run misconfig, OIDC missing, etc.). The batch
      // row was created but is still 'queued'. Surface the error so the
      // operator knows; they can fix the underlying issue and click Re-run.
      setSubmitError(triggered.error);
      setSubmitting(false);
      return;
    }

    // 3. Close + navigate. Detail page polls for completion. A Describe / list draft not used is cancelled.
    started.current = true;
    dropDrafts(null);
    onClose();
    router.refresh();
    router.push(`/batches/${created.data.id}`);
  }

  return (
    <div
      className="fixed inset-0 bg-ink/40 backdrop-blur-[2px] z-[60] flex items-center justify-center p-4"
      onClick={close}
    >
      <section
        className="bg-white w-full max-w-[480px] rounded-xl border border-rule shadow-xl overflow-hidden flex flex-col max-h-[calc(100vh-2rem)]"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="px-6 py-4 border-b border-rule flex justify-between items-center flex-none">
          <h2 className="text-headline-sm text-action">Find leads</h2>
          <button onClick={close} className="text-ink-subtle hover:text-ink-muted">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="p-6 space-y-5 overflow-y-auto flex-1 min-h-0">
          <Field label="What are you looking for?">
            <div className="grid grid-cols-3 gap-2">
              {SOURCES.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => pickSource(o.value)}
                  aria-pressed={source === o.value}
                  className={[
                    "rounded-lg border px-2.5 py-2 text-left transition-colors",
                    source === o.value ? "border-action bg-action-soft" : "border-rule bg-surface hover:bg-surface-alt",
                  ].join(" ")}
                >
                  <div className={["text-[13px] font-semibold leading-tight", source === o.value ? "text-action" : "text-ink"].join(" ")}>{o.label}</div>
                  <div className="text-[10px] text-ink-muted leading-tight mt-0.5">{o.hint}</div>
                </button>
              ))}
            </div>
          </Field>

          {listMode ? (
            <div className="space-y-3">
              <label className="block rounded-lg border border-dashed border-rule-strong bg-surface-alt px-3 py-3 text-[12px] text-ink cursor-pointer">
                <span className="font-semibold">{listJob ? "Choose another file" : "Choose a CSV or Excel file"}</span>
                <span className="block text-[11px] text-ink-muted">Up to 1,000 rows. Businesses we already contacted, or that asked not to be contacted, are left out.</span>
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  className="sr-only"
                  disabled={uploading || submitting}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void uploadList(f);
                  }}
                />
              </label>
              {uploading && <p className="text-[12px] text-ink-muted">Reading the list…</p>}
              {listJob && (
                <p className="text-[12px] text-ink">
                  <span className="font-semibold">{listJob.name}</span>: {listJob.rows} businesses to work
                  {listJob.skipped ? `, ${listJob.skipped} left out` : ""}.
                </p>
              )}
              <p className="text-[12px] text-ink-muted">Lists are worked by Autopilot.</p>
            </div>
          ) : (
          <>
          {!isSource && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Category">
              <select
                value={nicheCategory}
                onChange={(e) => {
                  const cat = e.target.value;
                  setNicheCategory(cat);
                  if (cat === CUSTOM_CATEGORY) {
                    applyNiche("");
                    return;
                  }
                  const first = nicheGroups.find(([g]) => g === cat)?.[1][0];
                  if (first) applyNiche(first.value);
                }}
                className={INPUT_CLS}
              >
                {nicheGroups.map(([g]) => (
                  <option key={g} value={g}>{g}</option>
                ))}
                <option value={CUSTOM_CATEGORY}>{CUSTOM_CATEGORY}</option>
              </select>
            </Field>
            <Field
              label="Niche"
              hint={
                isAny ? (
                  <span className="text-[11px] text-ink-muted">Searches all {anyNiches.length} niches in this category; the lead limit is shared between them.</span>
                ) : matchedNiche ? (
                  <YieldHint yield={matchedNiche.yield} text={matchedNiche.hint} />
                ) : undefined
              }
            >
              {nicheCategory === CUSTOM_CATEGORY ? (
                <input
                  ref={inputRef}
                  value={niche}
                  onChange={(e) => applyNiche(e.target.value)}
                  placeholder="e.g. lawyer, personal trainer, food truck"
                  className={INPUT_CLS}
                />
              ) : (
                <select value={niche} onChange={(e) => applyNiche(e.target.value)} className={INPUT_CLS}>
                  <option value={ANY_NICHE}>Any (all {anyNiches.length} niches)</option>
                  {(nicheGroups.find(([g]) => g === nicheCategory)?.[1] ?? []).map((o) => (
                    <option key={o.value} value={o.value}>{o.value}</option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          )}

          {isExhibitors && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Conference category">
                  <select value={exCategory} onChange={(e) => setExCategory(e.target.value)} className={INPUT_CLS}>
                    {EXHIBITOR_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Where">
                  <select value={exCountry} onChange={(e) => setExCountry(e.target.value)} className={INPUT_CLS}>
                    <option value={EUROPE_ALL}>All of Europe</option>
                    {COUNTRIES.filter((c) => c.continent === "Europe").map((c) => (
                      <option key={c.code} value={c.code}>{c.label}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Year">
                  <input type="number" min={2020} max={2035} value={exYear} onChange={(e) => { const n = Number(e.target.value); if (!Number.isNaN(n)) setExYear(Math.min(2035, Math.max(2020, Math.round(n)))); }} className={INPUT_CLS} />
                </Field>
              </div>
              <Field
                label="Conference links — optional"
                hint={<span className="text-[10px] text-ink-subtle">One per line: the exhibitors page or the ExpoFP floor plan (…expofp.com). Blank = OpenAI finds the shows for this category and place.</span>}
              >
                <textarea value={exUrls} onChange={(e) => setExUrls(e.target.value)} rows={3} placeholder={"https://sigma.world/summits/world/floor-plan/\nhttps://techshowmadrid2026.expofp.com/"} className={INPUT_CLS + " h-auto py-2"} />
              </Field>
            </>
          )}

          {isReviews && (
            <>
              <Field label="Which site">
                <div className="grid grid-cols-2 gap-2">
                  {(["trustpilot", "tripadvisor"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={scraper === s}
                      onClick={() => setScraper(s)}
                      className={[
                        "rounded-lg border px-2.5 py-2 text-left transition-colors",
                        scraper === s ? "border-action bg-action-soft" : "border-rule bg-surface hover:bg-surface-alt",
                      ].join(" ")}
                    >
                      <div className={["text-[13px] font-semibold leading-tight", scraper === s ? "text-action" : "text-ink"].join(" ")}>
                        {s === "trustpilot" ? "Trustpilot" : "TripAdvisor"}
                      </div>
                      <div className="text-[10px] text-ink-muted leading-tight mt-0.5">
                        {s === "trustpilot" ? "Companies by category · ~$0.18 / 1,000" : "Restaurants, hotels, attractions · ~$2 / 1,000"}
                      </div>
                    </button>
                  ))}
                </div>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Country">
                  <select value={rvCountry} onChange={(e) => setRvCountry(e.target.value)} className={INPUT_CLS}>
                    {COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>{c.label}</option>
                    ))}
                  </select>
                </Field>
                {scraper === "trustpilot" ? (
                  <Field label="Trustpilot category">
                    <input list="tp-categories" value={rvCategory} onChange={(e) => setRvCategory(e.target.value)} placeholder="car_dealer" className={INPUT_CLS} />
                    <datalist id="tp-categories">
                      {TRUSTPILOT_CATEGORY_SUGGESTIONS.map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                  </Field>
                ) : (
                  <Field label="Type of place">
                    <select value={taType} onChange={(e) => setTaType(e.target.value)} className={INPUT_CLS}>
                      {TRIPADVISOR_TYPE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </Field>
                )}
              </div>
              <Field label={scraper === "trustpilot" ? "City — optional" : "City"}>
                <input value={rvCity} onChange={(e) => setRvCity(e.target.value)} placeholder={scraper === "trustpilot" ? "Leave blank for the whole country" : "Austin"} className={INPUT_CLS} />
              </Field>
              <div className="grid grid-cols-3 gap-3">
                <Field label="Lowest rating">
                  <input type="number" step={0.1} min={1} max={5} value={minRating} onChange={(e) => { const n = Number(e.target.value); if (!Number.isNaN(n)) setMinRating(Math.min(5, Math.max(1, n))); }} className={INPUT_CLS} />
                </Field>
                <Field label="Highest rating">
                  <input type="number" step={0.1} min={1} max={5} value={maxRating} onChange={(e) => { const n = Number(e.target.value); if (!Number.isNaN(n)) setMaxRating(Math.min(5, Math.max(1, n))); }} className={INPUT_CLS} />
                </Field>
                <Field label="Min. reviews">
                  <input type="number" min={0} value={minReviews} onChange={(e) => { const n = Number(e.target.value); if (!Number.isNaN(n)) setMinReviews(Math.max(0, Math.round(n))); }} className={INPUT_CLS} />
                </Field>
              </div>
            </>
          )}

          {isWarn && (
            <>
              <Field label="Which notices">
                <div className="grid grid-cols-2 gap-2">
                  {CLOSING_MODES.map((m) => (
                    <button
                      key={m.mode}
                      type="button"
                      aria-pressed={scraper === m.scraper && warnNiche === m.mode}
                      onClick={() => { setScraper(m.scraper); setWarnNiche(m.mode); }}
                      className={[
                        "rounded-lg border px-2.5 py-2 text-left transition-colors",
                        scraper === m.scraper && warnNiche === m.mode ? "border-action bg-action-soft" : "border-rule bg-surface hover:bg-surface-alt",
                      ].join(" ")}
                    >
                      <div className={["text-[13px] font-semibold leading-tight", scraper === m.scraper && warnNiche === m.mode ? "text-action" : "text-ink"].join(" ")}>{m.label}</div>
                      <div className="text-[10px] text-ink-muted leading-tight mt-0.5">{m.hint}</div>
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="State">
                <select value={warnState} onChange={(e) => setWarnState(e.target.value)} className={INPUT_CLS}>
                  <option value="US">All US</option>
                  {US_STATES.map((st) => (
                    <option key={st.code} value={st.code}>{st.name}</option>
                  ))}
                </select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Window (days)">
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={windowDays}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (!Number.isNaN(n)) setWindowDays(Math.min(365, Math.max(1, Math.round(n))));
                    }}
                    className={INPUT_CLS}
                  />
                </Field>
                {scraper === "warn" && <Field label="Min employees">
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={minEmployees}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (!Number.isNaN(n)) setMinEmployees(Math.min(100000, Math.max(0, Math.round(n))));
                    }}
                    className={INPUT_CLS}
                  />
                </Field>}
              </div>
            </>
          )}

          {!isSource && (
            <>
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={suggestMarket}
              disabled={!canSuggest}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-positive-soft border border-positive/30 text-positive text-[12px] font-semibold hover:bg-positive-soft transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Sparkles className="h-3.5 w-3.5" strokeWidth={2.5} />
              {canSuggest
                ? `Suggest best market for "${niche.trim()}"`
                : "Pick a niche first"}
            </button>
            {suggestSource === "combo" && (
              <p className="text-[10px] text-ink-muted">Curated combo on file for this niche.</p>
            )}
            {suggestSource === "fallback" && (
              <p className="text-[10px] text-ink-muted">
                No curated combo on file — using a high-tier {countryLabel(country)} market.
              </p>
            )}
          </div>

          <Field label="Country">
            <select
              value={country}
              onChange={(e) => {
                setCountry(e.target.value as CountryCode);
                setSuggestSource(null);
              }}
              className={INPUT_CLS}
            >
              {CONTINENTS.map((cont) => {
                const list = COUNTRIES.filter((c) => c.continent === cont);
                if (list.length === 0) return null;
                return (
                  <optgroup key={cont} label={cont}>
                    {list.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          </Field>

          <Field
            label={`City — optional, blank = whole country (${citiesForCountry.length} curated)`}
            hint={
              matchedCity ? (
                <CityHint quality={matchedCity.quality} populationK={matchedCity.population_k} region={matchedCity.region} />
              ) : (
                <span className="text-[10px] text-ink-subtle">
                  Type to search curated cities or enter your own
                </span>
              )
            }
          >
            <Combobox
              value={city}
              onChange={(v) => {
                setCity(v);
                setSuggestSource(null);
              }}
              options={cityComboOptions}
              placeholder="e.g. Mobile, AL"
              renderOption={(o) => {
                const m = o.meta as
                  | { quality: "good" | "ok" | "saturated"; population_k: number; region: string }
                  | undefined;
                return (
                  <div className="min-w-0 flex-1 flex items-center gap-2">
                    {m && (
                      <span
                        className={`shrink-0 h-1.5 w-1.5 rounded-full ${QUALITY_DOT[m.quality]}`}
                        aria-hidden
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] text-ink font-medium truncate">{o.value}</div>
                      {m && (
                        <div className="text-[10px] text-ink-muted truncate">
                          <span className="font-semibold uppercase tracking-wider">
                            {QUALITY_LABEL[m.quality]}
                          </span>
                          <span className="mx-1">·</span>
                          {m.population_k}k people · {m.region}
                        </div>
                      )}
                    </div>
                  </div>
                );
              }}
            />
          </Field>
            </>
          )}

          {!isSource && !isAny && designs.length > 0 && (
            <Field
              label="Design"
              hint={
                <span className="text-[10px] text-ink-subtle">
                  {designs.length} designs for this niche — preview opens in a new tab
                </span>
              }
            >
              <select
                value={designVariant ?? ""}
                onChange={(e) => setDesignVariant(e.target.value)}
                className={INPUT_CLS}
              >
                {designs.map((d) => (
                  <option key={d.slug} value={d.slug}>{d.name}</option>
                ))}
              </select>
              {designVariant && (
                <a
                  href={`/template-previews/${nicheTemplateSlug}/${designVariant}.html`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block mt-1 text-[11px] font-semibold text-action underline"
                >
                  Preview &quot;{designs.find((d) => d.slug === designVariant)?.name}&quot;
                </a>
              )}
            </Field>
          )}

          <div className="space-y-3">
            <div className="flex justify-between items-center">
              <label className="text-label-caps text-ink-muted uppercase tracking-wider">Limit (cap)</label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={500}
                  step={1}
                  value={limit}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isNaN(n)) return;
                    setLimit(Math.min(500, Math.max(1, Math.round(n))));
                  }}
                  className="w-20 h-8 px-2 text-right font-mono text-[13px] text-action font-bold border border-rule-strong rounded-md focus:ring-2 focus:ring-action/20 focus:border-action outline-none"
                />
                <span className="text-[12px] text-ink-muted">max</span>
              </div>
            </div>
            <input
              type="range"
              min={1}
              max={500}
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              className="w-full h-1.5 bg-rule-strong rounded-lg appearance-none cursor-pointer accent-action"
            />
            <div className="flex justify-between text-[10px] text-ink-subtle font-mono">
              <span>1</span>
              <span>500</span>
            </div>
            <p className="text-[10px] text-ink-muted leading-tight">
              Upper bound — small markets often have fewer total operators (e.g. only 5 estate sale companies in Mobile, AL). You&apos;ll see what was actually returned on the batch page.
            </p>
          </div>

          {!isSource && !autopilotOn && (
            <details className="rounded-lg border border-rule bg-surface-alt px-3 py-2">
              <summary className="cursor-pointer text-[12px] text-ink-muted">
                Data provider: <span className="font-semibold text-ink">{scraper === "apify" ? "Apify" : scraper === "google_places" ? "Google Places" : "Outscraper"}</span>
                <span className="ml-1 text-ink-subtle">(change)</span>
              </summary>
              <div className="mt-2 flex gap-2 flex-wrap">
                <ScraperButton selected={scraper === "apify"} onClick={() => setScraper("apify")}>Apify</ScraperButton>
                <ScraperButton selected={scraper === "google_places"} onClick={() => setScraper("google_places")}>Google Places</ScraperButton>
                <ScraperButton selected={scraper === "outscraper"} onClick={() => setScraper("outscraper")}>Outscraper</ScraperButton>
              </div>
              <p className="mt-2 text-[11px] text-ink-muted leading-tight">{scraperCaption}</p>
            </details>
          )}

          {!autopilotOn && (
          <label className="flex items-start gap-2 rounded-lg border border-rule px-3 py-2 text-[12px] text-ink">
            <input type="checkbox" className="mt-0.5" checked={autoEmail} onChange={(e) => setAutoEmail(e.target.checked)} />
            <span>
              <span className="font-semibold">Email this batch automatically</span>
              <span className="block text-[11px] text-ink-muted">
                24 hours after the batch finishes its emails start by themselves: 10 a day, Mon–Fri 9–17, 2 follow-ups, EU / UK left out; leads
                with no email get the contact form (10 a day in all). Cancel any time on the batch page.
              </span>
            </span>
          </label>
          )}
          </>
          )}

          <AiChecksRow
            checks={checks}
            locked={autopilotOn ? lockedChecks : []}
            disabled={submitting}
            onChange={(next) => (autopilotOn ? setApChecks(next) : setManualChecks(next))}
          />

          {(source === "local" || listMode) && (
            <fieldset className="space-y-2">
              <legend className="text-[12px] font-semibold text-ink mb-1.5">Then</legend>
              {listMode ? null : (
                <div className="grid grid-cols-2 gap-2">
                  {([
                    ["manual", "I'll work them myself", "Leads land on the batch page; you build, email and call."],
                    ["autopilot", "Autopilot works them", "It plans who to contact; you approve; it sends, fills forms and calls by itself."],
                  ] as const).map(([v, title, hint]) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={mode === v}
                      onClick={() => setMode(v)}
                      className={[
                        "rounded-lg border px-2.5 py-2 text-left transition-colors",
                        mode === v ? "border-action bg-action-soft" : "border-rule bg-surface hover:bg-surface-alt",
                      ].join(" ")}
                    >
                      <div className={["text-[13px] font-semibold leading-tight", mode === v ? "text-action" : "text-ink"].join(" ")}>{title}</div>
                      <div className="text-[10px] text-ink-muted leading-tight mt-0.5">{hint}</div>
                    </button>
                  ))}
                </div>
              )}
              {autopilotOn && (
                <AutopilotFields
                  budget={budgetUsd}
                  minBudget={apMin}
                  enough={prices && !listMode ? leadsForBudget(budgetUsd, apChecks, prices) : null}
                  includeEu={includeEu}
                  mission={gapInfo?.keeps ?? null}
                  onBudget={(n) => setBudget(Number.isFinite(n) ? n : apMin)}
                  onEu={setIncludeEu}
                  disabled={submitting}
                />
              )}
            </fieldset>
          )}

          {autopilotOn ? (
            <div className="flex items-center justify-between rounded-lg border border-rule px-3 py-2.5">
              <span className="text-body-sm font-semibold text-ink">Estimated cost</span>
              <span className="text-[14px] font-semibold text-ink">{apEst ? costShort(apEst.totalUsd, budgetUsd) : "\u2026"}</span>
            </div>
          ) : (
            <CostChip estimate={estimate} loading={estimating} />
          )}

          {aiDown && !isWarn && (
            <div className="rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-[11px] leading-relaxed text-ink" role="status">
              <span className="font-semibold text-warning">AI research is unavailable</span> ({aiDown}).{" "}
              {isExhibitors && !exUrls.trim()
                ? "Finding the conferences needs AI, so paste the conference links above or this batch will fail. "
                : ""}
              Leads will be looked up with the free website crawl only: expect fewer emails and no owner names.
            </div>
          )}

          {autopilotOn ? (
            <div className="rounded-lg bg-action-soft border border-action/30 px-3 py-2 text-[11px] text-action leading-relaxed">
              <span className="font-bold">Autopilot run.</span> It finds and checks the businesses, then makes one plan for you
              to approve. Nothing is sent before you approve it. The budget stops it.
            </div>
          ) : isReviews ? (
            <div className="rounded-lg bg-action-soft border border-action/30 px-3 py-2 text-[11px] text-action leading-relaxed">
              <span className="font-bold">Review-site run.</span> Finds businesses rated {minRating}–{maxRating} stars with at least {minReviews} reviews, then their email, phone and contact. They get the reputation-management email (from Ethan or Lily), never a website, and no AI calls yet. A business found in an earlier batch only has its rating refreshed.
            </div>
          ) : isExhibitors ? (
            <div className="rounded-lg bg-action-soft border border-action/30 px-3 py-2 text-[11px] text-action leading-relaxed">
              <span className="font-bold">Exhibitor run.</span> Finds companies that had a stand at the shows (floor plans + exhibitor pages), then their website, email, phone and contact. Sites that block automated visitors are skipped — paste their ExpoFP floor-plan link instead. These leads get the booth-building email, never a website.
            </div>
          ) : isWarn ? (
            <div className="rounded-lg bg-action-soft border border-action/30 px-3 py-2 text-[11px] text-action leading-relaxed">
              <span className="font-bold">Free run.</span> Pulls WARN closure notices into your dashboard.
              These leads are never built a website — email them the inventory offer from the lead page.
              Source: WARN Feed, CC BY 4.0.
            </div>
          ) : (
          <div className="rounded-lg bg-action-soft border border-action/30 px-3 py-2 text-[11px] text-action leading-relaxed">
            <span className="font-bold">Scrape-only run.</span> Pulls leads into your dashboard
            for review. To turn a lead into a live website, click <span className="font-bold">Build website</span> on
            its detail page. No Gemini quota or Cloudflare projects are created until you do.
          </div>
          )}

          {submitError && <SubmitErrorBlock error={submitError} />}
        </div>

        <footer className="px-6 py-4 bg-surface-alt border-t border-rule flex justify-end items-center gap-3 flex-none">
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={submit}
            loading={submitting}
            disabled={
              listMode
                ? !listJob || uploading
                : isReviews
                  ? maxRating < minRating || (scraper === "trustpilot" ? !rvCategory.trim() : !rvCity.trim())
                  : isSource
                    ? false
                    : !niche || (autopilotOn && !city.trim())
            }
          >
            {!submitting && <Rocket strokeWidth={2.5} />}
            {submitting ? "Starting…" : autopilotOn ? "Find leads and plan" : "Find leads"}
          </Button>
        </footer>
      </section>
    </div>
  );
}

const INPUT_CLS =
  "w-full h-9 px-3 text-body-base border border-rule-strong rounded-lg focus:ring-2 focus:ring-action/20 focus:border-action outline-none";

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-label-caps text-ink-muted uppercase tracking-wider">{label}</label>
      {children}
      {hint && <div className="pt-0.5">{hint}</div>}
    </div>
  );
}

function YieldHint({ yield: y, text }: { yield: NicheYield; text: string }) {
  return (
    <div className="flex items-center gap-1.5 text-[10px] text-ink-muted">
      <span className={`h-1.5 w-1.5 rounded-full ${YIELD_DOT[y]}`} />
      <span className="font-semibold uppercase tracking-wider">{YIELD_LABEL[y]}</span>
      <span className="truncate">— {text}</span>
    </div>
  );
}

function CityHint({
  quality,
  populationK,
  region,
}: {
  quality: "good" | "ok" | "saturated";
  populationK: number;
  region: string;
}) {
  return (
    <div className="flex items-center gap-1.5 text-[10px] text-ink-muted">
      <span className={`h-1.5 w-1.5 rounded-full ${QUALITY_DOT[quality]}`} />
      <span className="font-semibold uppercase tracking-wider">{QUALITY_LABEL[quality]}</span>
      <span>— {populationK}k people · {region}</span>
    </div>
  );
}

function ScraperButton({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "flex-1 flex items-center justify-center gap-2 h-10 rounded-full font-medium text-sm transition-all",
        selected
          ? "bg-action text-white"
          : "bg-surface-alt text-ink-muted border border-rule hover:bg-surface-alt",
      ].join(" ")}
    >
      {selected && <CheckCircle2 className="h-[18px] w-[18px]" strokeWidth={2.5} />}
      <span>{children}</span>
    </button>
  );
}

/**
 * SubmitErrorBlock — turns a raw API error into actionable UI. Detects the
 * "table not found / schema cache" case (very common for first-run users
 * who haven't applied db/schema.sql yet) and shows the exact fix steps.
 */
function SubmitErrorBlock({ error }: { error: string }) {
  const isSchemaError =
    /could not find the table|schema cache|relation .* does not exist/i.test(error);
  const isRlsError =
    /row-level security|row level security|violates rls|insufficient_privilege/i.test(error);
  const isPlacesBlocked =
    /API_KEY_SERVICE_BLOCKED|PERMISSION_DENIED.*places\.googleapis|places\.error 403/i.test(error);
  const isPlacesInvalidKey =
    /API_KEY_INVALID|Requests from referer .* are blocked|places\.error 401/i.test(error);

  if (isSchemaError) {
    return (
      <div className="rounded-lg bg-warning-soft border border-warning/40 px-4 py-3 text-[12px] text-warning leading-relaxed space-y-2">
        <p className="font-bold flex items-center gap-1.5">
          <AlertTriangle className="h-4 w-4" /> Database is empty — apply the schema first
        </p>
        <p>
          Your Supabase project is connected, but the tables don&apos;t exist yet. One-time setup:
        </p>
        <ol className="list-decimal pl-5 space-y-1">
          <li>
            Open your{" "}
            <a
              className="font-semibold underline"
              href="https://supabase.com/dashboard/project/nspxsyfickcaetbfzxlh/sql/new"
              target="_blank"
              rel="noreferrer"
            >
              Supabase SQL editor
            </a>
            .
          </li>
          <li>
            Copy the schema from{" "}
            <a
              className="font-semibold underline font-mono"
              href="https://raw.githubusercontent.com/Optinet-Solutions-AI/GoogleBusiness-LeadGen-Outreach/main/db/schema.sql"
              target="_blank"
              rel="noreferrer"
            >
              db/schema.sql
            </a>{" "}
            (Ctrl+A → Ctrl+C).
          </li>
          <li>Paste it into the editor and click <span className="font-semibold">Run</span>.</li>
          <li>Come back here and click <span className="font-semibold">Scrape leads</span> again.</li>
        </ol>
        <p className="text-[11px] text-warning italic mt-2">Original error: {error}</p>
      </div>
    );
  }

  if (isRlsError) {
    return (
      <div className="rounded-lg bg-warning-soft border border-warning/40 px-4 py-3 text-[12px] text-warning leading-relaxed space-y-2">
        <p className="font-bold flex items-center gap-1.5">
          <AlertTriangle className="h-4 w-4" /> Wrong Supabase key in Vercel
        </p>
        <p>
          You used the <span className="font-mono font-bold">anon</span> key. We need the{" "}
          <span className="font-mono font-bold">service_role</span> key (it bypasses RLS). Fix:
        </p>
        <ol className="list-decimal pl-5 space-y-1">
          <li>
            Open{" "}
            <a
              className="font-semibold underline"
              href="https://supabase.com/dashboard/project/nspxsyfickcaetbfzxlh/settings/api"
              target="_blank"
              rel="noreferrer"
            >
              Supabase API settings
            </a>{" "}
            → find <span className="font-mono">service_role secret</span> → Reveal → copy.
          </li>
          <li>
            In{" "}
            <a
              className="font-semibold underline"
              href="https://vercel.com/optinet-solutions-ais-andbox/google-business-lead-gen-outreach/settings/environment-variables"
              target="_blank"
              rel="noreferrer"
            >
              Vercel env vars
            </a>{" "}
            → edit <span className="font-mono">SUPABASE_SERVICE_KEY</span> → paste → Save.
          </li>
          <li>
            Vercel <span className="font-semibold">Deployments</span> → top deploy → ⋯ →{" "}
            <span className="font-semibold">Redeploy</span>.
          </li>
          <li>Try Scrape leads again.</li>
        </ol>
        <p className="text-[11px] text-warning italic mt-2">Original error: {error}</p>
      </div>
    );
  }

  if (isPlacesBlocked) {
    return (
      <div className="rounded-lg bg-warning-soft border border-warning/40 px-4 py-3 text-[12px] text-warning leading-relaxed space-y-2">
        <p className="font-bold flex items-center gap-1.5">
          <AlertTriangle className="h-4 w-4" /> Google Places API isn&apos;t enabled or is blocked
        </p>
        <p>
          Your API key works but Google rejected the call. Either Places API (New) isn&apos;t enabled
          on the GCP project, or the key has restrictions that block it.
        </p>
        <ol className="list-decimal pl-5 space-y-1">
          <li>
            <a
              className="font-semibold underline"
              href="https://console.cloud.google.com/apis/library/places.googleapis.com"
              target="_blank"
              rel="noreferrer"
            >
              Enable Places API (New)
            </a>{" "}
            on the same GCP project as your key.
          </li>
          <li>
            <a
              className="font-semibold underline"
              href="https://console.cloud.google.com/apis/credentials"
              target="_blank"
              rel="noreferrer"
            >
              Open Credentials
            </a>{" "}
            → click your key → API restrictions → either set to{" "}
            <span className="font-mono">Don&apos;t restrict</span> or include{" "}
            <span className="font-mono">Places API (New)</span> in the allowed list.
          </li>
          <li>Retry — no Vercel redeploy needed; Google takes effect immediately.</li>
        </ol>
        <p className="text-[11px] text-warning italic mt-2">Original error: {error.slice(0, 200)}…</p>
      </div>
    );
  }

  if (isPlacesInvalidKey) {
    return (
      <div className="rounded-lg bg-warning-soft border border-warning/40 px-4 py-3 text-[12px] text-warning leading-relaxed space-y-2">
        <p className="font-bold flex items-center gap-1.5">
          <AlertTriangle className="h-4 w-4" /> Google Places API key invalid
        </p>
        <p>
          The <span className="font-mono">GOOGLE_PLACES_API_KEY</span> in Vercel is rejected by Google.
          Recreate it at{" "}
          <a
            className="font-semibold underline"
            href="https://console.cloud.google.com/apis/credentials"
            target="_blank"
            rel="noreferrer"
          >
            GCP Credentials
          </a>
          , paste into{" "}
          <a
            className="font-semibold underline"
            href="https://vercel.com/optinet-solutions-ais-andbox/google-business-lead-gen-outreach/settings/environment-variables"
            target="_blank"
            rel="noreferrer"
          >
            Vercel env vars
          </a>
          , redeploy.
        </p>
        <p className="text-[11px] text-warning italic mt-2">Original error: {error.slice(0, 200)}…</p>
      </div>
    );
  }

  return (
    <div className="rounded-lg bg-urgent-soft border border-urgent/30 px-3 py-2 text-[12px] text-urgent leading-relaxed">
      <p className="font-semibold mb-0.5">Couldn&apos;t scrape</p>
      <p className="text-[11px] font-mono break-all">{error}</p>
    </div>
  );
}

function CostChip({ estimate, loading }: { estimate: Estimate | null; loading: boolean }) {
  if (!estimate && !loading) return null;
  return (
    <div className="bg-surface-alt rounded-xl p-4 border border-rule">
      <div className="flex justify-between items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-body-sm font-semibold text-ink">Estimated cost</p>
          {estimate && (
            <div className="mt-2 space-y-3">
              <CostGroupBlock
                title="Scraping"
                subtitle="Stage 1 — one-time per batch"
                group={estimate.scrape}
              />
              <CostGroupBlock
                title="Building websites"
                subtitle={`Stage 3 — per qualifying lead (~${estimate.estimated_qualifying})`}
                group={estimate.build}
              />
              {estimate.effective_limit < estimate.requested_limit && (
                <p className="text-[11px] text-ink-muted">
                  {estimate.effective_limit} leads after cap (requested {estimate.requested_limit})
                </p>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-col items-end shrink-0">
          <span className="text-lg font-mono font-bold text-action leading-none">
            {loading ? "…" : estimate ? `$${estimate.total_usd.toFixed(2)}` : "—"}
          </span>
          <span className="text-[10px] text-ink-muted mt-1 uppercase tracking-wide">total</span>
        </div>
      </div>
      {estimate && estimate.warnings.length > 0 && (
        <div className="mt-3 flex items-start gap-2 text-warning bg-warning-soft px-2 py-1.5 rounded border border-warning/20">
          <AlertTriangle className="h-4 w-4 flex-none mt-0.5" strokeWidth={2} />
          <ul className="text-[11px] italic font-medium space-y-1">
            {estimate.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function CostGroupBlock({
  title,
  subtitle,
  group,
}: {
  title: string;
  subtitle: string;
  group: CostGroup;
}) {
  return (
    <div>
      <div className="flex justify-between items-baseline">
        <div>
          <p className="text-[12px] font-semibold text-ink">{title}</p>
          <p className="text-[10px] text-ink-muted">{subtitle}</p>
        </div>
        <span className="text-[12px] font-mono font-semibold text-ink">
          ${group.subtotal_usd.toFixed(2)}
        </span>
      </div>
      <div className="mt-1 space-y-0.5">
        {group.lines.map((b) => (
          <p key={b.item} className="text-[11px] text-ink-muted">
            {b.item}: ${b.unit_usd.toFixed(4)} × {b.qty} = ${b.cost_usd.toFixed(2)}
          </p>
        ))}
      </div>
    </div>
  );
}
