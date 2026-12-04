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
 * Four screens (1 Dec 2026, operator: "I don't want a long scrollbar"; lib/find-leads/steps.ts): Source → Search →
 * AI & next step → Start. Each slides in from the side you move to, its parts arriving one after another. A click
 * outside (or Esc) never closes it silently: with anything picked, typed or read it nudges and asks "Close Find
 * leads?"; X and Cancel close at once.
 *
 * One Find leads place (1 Dec 2026, docs/superpowers/specs/2026-12-01-batches-autopilot-merge-design.md): the three
 * AI checks in one row, a "My own list" source, and a last choice "I'll work them myself" / "Autopilot works them"
 * (Autopilot → POST /api/brain/jobs { form, settings } or PATCH a "Describe it instead" draft; nothing is sent before
 * the plan is approved). Closing the window over a draft it never started cancels the draft.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Rocket,
  X,
  AlertTriangle,
  Sparkles,
  MapPin,
  DoorClosed,
  Presentation,
  Star,
  FileSpreadsheet,
  ArrowLeft,
  ArrowRight,
  Pencil,
  Check,
  type LucideIcon,
} from "lucide-react";
import { FL_STEPS, LAST_STEP, firstStep, searchReady, startRefusal, wouldLoseWork } from "@/lib/find-leads/steps";
import { fetchJson } from "@/lib/fetch-json";
import { pokeRunning } from "@/components/running/useRunning";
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
import { angiTrade } from "@/lib/angi-trades";
import { bookingType } from "@/lib/booking-types";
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

type Scraper = "apify" | "google_places" | "outscraper" | "warn" | "sec" | "exhibitors" | "trustpilot" | "tripadvisor" | "yelp" | "angi" | "booking";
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
const SOURCES: { value: Source; label: string; hint: string; icon: LucideIcon }[] = [
  { value: "local", label: "Local businesses", hint: "Google Maps · any niche, any city", icon: MapPin },
  { value: "closing", label: "Closing businesses", hint: "US closure + bankruptcy notices · free", icon: DoorClosed },
  { value: "exhibitors", label: "Conference exhibitors", hint: "Companies with a stand · Europe", icon: Presentation },
  { value: "reviews", label: "Review sites", hint: "Low-rated businesses · Trustpilot or TripAdvisor · reputation offer", icon: Star },
  { value: "list", label: "My own list", hint: "CSV or Excel · up to 1,000 rows · worked by Autopilot", icon: FileSpreadsheet },
];
/** Each screen's question, by source. */
const SEARCH_TITLE: Record<Source, string> = {
  local: "Which businesses, and where?",
  closing: "Which notices, and where?",
  exhibitors: "Which shows?",
  reviews: "Which review site, and which ratings?",
  list: "Add your list",
};
const CHECK_NAMES: Record<keyof AiChecks, string> = { website: "Website check", lookup: "AI Lookup", analysis: "AI analysis" };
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
  // Drawn at the top of the page: inside the strip's scaled button a `fixed` overlay was sized to that button.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const pf = prefill?.form;
  // Default to a known-good combo so first-time users land on something
  // that actually returns leads (the previous default was plumber/Austin,
  // which has ~95% website saturation).
  const [niche, setNiche] = useState(pf?.niche || "locksmith");
  const [country, setCountry] = useState<CountryCode>((pf?.countryCode as CountryCode) || "us");
  const [city, setCity] = useState(pf ? pf.place : "Mobile, AL");
  const [scraper, setScraper] = useState<Scraper>("apify");
  const [limit, setLimit] = useState(pf?.count ?? 5);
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
  // The window exists only once mounted (portal), so focus then, not on the first (empty) render.
  useEffect(() => {
    if (mounted) inputRef.current?.focus();
  }, [mounted]);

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

  // The four screens (lib/find-leads/steps.ts) and which way we moved (the slide's direction).
  const prefilled = !!prefill;
  const [step, setStep] = useState(() => firstStep(prefilled));
  const [dir, setDir] = useState<"next" | "back">("next");
  function go(to: number) {
    const next = Math.max(0, Math.min(LAST_STEP, to));
    setDir(next >= step ? "next" : "back");
    setStep(next);
  }

  // Closing loses work once anything was picked or typed, the form was filled in from words, or a list was read.
  const sig = JSON.stringify([
    listMode, scraper, niche, nicheCategory, country, city, limit, warnState, warnNiche, windowDays, minEmployees,
    exCategory, exCountry, exYear, exUrls, rvCountry, rvCategory, rvCity, taType, minRating, maxRating, minReviews,
    mode, manualChecks, apChecks, budget, includeEu, autoEmail,
  ]);
  const [startSig] = useState(sig);
  const losing = wouldLoseWork({ changed: sig !== startSig, prefilled, listRead: !!listJob });
  const [confirmClose, setConfirmClose] = useState(false);
  const [nudging, setNudging] = useState(false);
  /** A click outside or Esc: close only when nothing would be lost; otherwise nudge the window and ask. */
  function outside() {
    if (submitting) return;
    if (!losing) return close();
    setNudging(false);
    requestAnimationFrame(() => setNudging(true));
    setConfirmClose(true);
  }
  const outsideRef = useRef(outside);
  outsideRef.current = outside;
  const confirmRef = useRef(confirmClose);
  confirmRef.current = confirmClose;

  // Esc: closes the "Close Find leads?" question first, then behaves like a click outside.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (confirmRef.current) setConfirmClose(false);
      else outsideRef.current();
    };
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
    pokeRunning();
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
        : scraper === "booking"
          ? "~$0.03 per place kept · small independent places to stay on Booking.com (type B&B, guest house, holiday home… as the niche). Chains left out. Pitched their own booking website."
        : scraper === "angi"
          ? "~$2/1,000 · US home-service pros on Angi (plumbers, HVAC, roofers…) in one city. One trade at a time; national chains left out."
        : scraper === "yelp"
          ? "~$5/1,000 · businesses listed on Yelp in one city (a city is needed). Finds some that Google Maps misses; same checks and offers."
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
    pokeRunning();
    router.refresh();
    router.push(`/batches/${created.data.id}`);
  }

  // ---- What each screen needs to move on, and the Start screen's summary.
  const ready = searchReady({
    source,
    niche,
    list: { ready: !!listJob, uploading },
    reviews: isReviews ? { site: scraper === "tripadvisor" ? "tripadvisor" : "trustpilot", category: rvCategory, city: rvCity, minRating, maxRating } : undefined,
  });
  // Angi searches one of its own trades (lib/angi-trades.ts): say so before Start instead of failing the search.
  const angiRefusal =
    listMode || autopilotOn
      ? null
      : scraper === "angi"
        ? isAny
          ? "Angi searches one trade at a time. Pick one niche on Search."
          : !angiTrade(niche)
            ? `Angi has no trade for "${niche.trim() || "this niche"}". Try plumber, HVAC, roofer, electrician…`
            : null
        : scraper === "booking"
          ? isAny || !bookingType(niche)
            ? "Booking.com searches one kind of place. Type B&B, guest house, holiday home, hotel or motel as the niche."
            : null
          : null;
  const refusal = angiRefusal ?? startRefusal({ autopilot: autopilotOn, list: listMode, anyNiche: isAny, city, needsCity: scraper === "yelp" ? "Yelp" : scraper === "angi" ? "Angi" : scraper === "booking" ? "Booking.com" : undefined });
  // Source and Search are always open; the later screens once the search is complete.
  const reachable = (i: number) => i <= 1 || ready;
  const canNext = step === 1 ? ready : true;
  const nameOf = (code: string) => countryLabel(code) ?? code.toUpperCase();
  const searchLine = listMode
    ? listJob
      ? `${listJob.name}: ${listJob.rows} businesses${listJob.skipped ? `, ${listJob.skipped} left out` : ""}`
      : "No file yet"
    : isWarn
      ? `${CLOSING_MODES.find((m) => m.scraper === scraper && m.mode === warnNiche)?.label ?? "Notices"} · ${warnState === "US" ? "all US" : warnState} · last ${windowDays} days · up to ${limit}`
      : isExhibitors
        ? `${EXHIBITOR_CATEGORIES.find((c) => c.value === exCategory)?.label ?? exCategory} · ${exCountry === EUROPE_ALL ? "all of Europe" : nameOf(exCountry)} · ${exYear} · up to ${limit}`
        : isReviews
          ? `${scraper === "trustpilot" ? `Trustpilot · ${rvCategory.trim()}` : `TripAdvisor · ${TRIPADVISOR_TYPE_OPTIONS.find((o) => o.value === taType)?.label ?? taType}`} · ${rvCity.trim() || nameOf(rvCountry)} · ${minRating}–${maxRating}★ · up to ${limit}`
          : `${isAny ? anyLabel : niche.trim()} in ${city.trim() || `all of ${nameOf(country)}`} · up to ${limit}`;
  const checksLine = (Object.keys(CHECK_NAMES) as (keyof AiChecks)[]).filter((k) => checks[k]).map((k) => CHECK_NAMES[k]).join(", ") || "None";
  const thenLine = listMode
    ? `Autopilot works the list · budget $${budgetUsd}`
    : source === "local"
      ? autopilotOn
        ? `Autopilot works them · budget $${budgetUsd}${includeEu ? " · EU / UK included" : ""}`
        : "I'll work them myself (on the search page)"
      : "You work them from the search page";
  const costNow = autopilotOn ? (apEst ? costShort(apEst.totalUsd, budgetUsd) : "…") : estimating ? "…" : estimate ? `$${estimate.total_usd.toFixed(2)}` : "";

  const limitField = (
    <Field label="How many (cap)" hint={<span className="text-[10px] text-ink-subtle">Up to 500. Small markets may return fewer.</span>}>
      <div className="flex items-center gap-2">
        <input
          type="number"
          min={1}
          max={500}
          step={1}
          value={limit}
          aria-label="How many leads at most"
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isNaN(n)) return;
            setLimit(Math.min(500, Math.max(1, Math.round(n))));
          }}
          className="w-20 h-9 px-2 text-right font-mono text-[13px] text-action font-bold border border-rule-strong rounded-lg focus:ring-2 focus:ring-action/20 focus:border-action outline-none"
        />
        <input
          type="range"
          min={1}
          max={500}
          value={limit}
          aria-label="How many leads at most (slider)"
          onChange={(e) => setLimit(Number(e.target.value))}
          className="min-w-0 flex-1 h-1.5 bg-rule-strong rounded-lg appearance-none cursor-pointer accent-action"
        />
      </div>
    </Field>
  );

  const screenTitle = (title: string, sub?: string) => (
    <div>
      <h3 className="text-[16px] font-semibold text-ink">{title}</h3>
      {sub && <p className="mt-0.5 text-[12px] text-ink-muted">{sub}</p>}
    </div>
  );

  // ---- Screen 1: Source
  const sourceScreen = (
    <>
      {screenTitle("What are you looking for?")}
      <div className="grid grid-cols-2 gap-2.5">
        {SOURCES.map((o) => {
          const on = source === o.value;
          const Icon = o.icon;
          return (
            <button
              key={o.value}
              type="button"
              onClick={() => {
                pickSource(o.value);
                // A short beat on the picked card, then on to Search.
                window.setTimeout(() => go(1), 160);
              }}
              aria-pressed={on}
              className={[
                "group rounded-xl border px-3.5 py-3 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm",
                o.value === "list" ? "col-span-2" : "",
                on ? "border-action bg-action-soft ring-2 ring-action/15" : "border-rule bg-surface hover:border-rule-strong",
              ].join(" ")}
            >
              <span className="flex items-center gap-2">
                <span className={["flex h-7 w-7 flex-none items-center justify-center rounded-lg", on ? "bg-action text-white" : "bg-surface-alt text-ink-muted group-hover:text-ink"].join(" ")}>
                  <Icon className="h-4 w-4" strokeWidth={2} aria-hidden />
                </span>
                <span className={["text-[13.5px] font-semibold leading-tight", on ? "text-action" : "text-ink"].join(" ")}>{o.label}</span>
                {on && <Check className="ml-auto h-4 w-4 text-action" strokeWidth={2.5} aria-hidden />}
              </span>
              <span className="mt-1.5 block text-[11px] leading-snug text-ink-muted">{o.hint}</span>
            </button>
          );
        })}
      </div>
    </>
  );

  // ---- Screen 2: Search (only what this source needs)
  const searchScreen = (
    <>
      {screenTitle(SEARCH_TITLE[source], prefilled && step === 1 ? "Filled in from what you wrote. Check it, change anything, then go on." : undefined)}
      {listMode ? (
        <div className="space-y-3">
          <label className="block rounded-xl border-2 border-dashed border-rule-strong bg-surface-alt px-4 py-6 text-center text-[12px] text-ink cursor-pointer hover:border-action hover:bg-action-soft transition-colors">
            <FileSpreadsheet className="mx-auto mb-2 h-6 w-6 text-ink-muted" strokeWidth={1.75} aria-hidden />
            <span className="font-semibold">{listJob ? "Choose another file" : "Choose a CSV or Excel file"}</span>
            <span className="mt-1 block text-[11px] text-ink-muted">Up to 1,000 rows. Businesses we already contacted, or that asked not to be contacted, are left out.</span>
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
            <p className="ap-pop flex items-center gap-2 rounded-lg border border-positive/30 bg-positive-soft px-3 py-2 text-[12px] text-ink">
              <CheckCircle2 className="h-4 w-4 flex-none text-positive" strokeWidth={2.5} aria-hidden />
              <span>
                <span className="font-semibold">{listJob.name}</span>: {listJob.rows} businesses to work
                {listJob.skipped ? `, ${listJob.skipped} left out` : ""}.
              </span>
            </p>
          )}
          <p className="text-[12px] text-ink-muted">Lists are worked by Autopilot.</p>
          {submitError && <SubmitErrorBlock error={submitError} />}
        </div>
      ) : isExhibitors ? (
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
            {limitField}
          </div>
          <Field
            label="Conference links — optional"
            hint={<span className="text-[10px] text-ink-subtle">One per line: the exhibitors page or the ExpoFP floor plan (…expofp.com). Blank = OpenAI finds the shows for this category and place.</span>}
          >
            <textarea value={exUrls} onChange={(e) => setExUrls(e.target.value)} rows={2} placeholder={"https://sigma.world/summits/world/floor-plan/\nhttps://techshowmadrid2026.expofp.com/"} className={INPUT_CLS + " h-auto py-2"} />
          </Field>
        </>
      ) : isReviews ? (
        <>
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
          <div className="grid grid-cols-3 gap-3">
            <Field label="Lowest ★">
              <input type="number" step={0.1} min={1} max={5} value={minRating} onChange={(e) => { const n = Number(e.target.value); if (!Number.isNaN(n)) setMinRating(Math.min(5, Math.max(1, n))); }} className={INPUT_CLS} />
            </Field>
            <Field label="Highest ★">
              <input type="number" step={0.1} min={1} max={5} value={maxRating} onChange={(e) => { const n = Number(e.target.value); if (!Number.isNaN(n)) setMaxRating(Math.min(5, Math.max(1, n))); }} className={INPUT_CLS} />
            </Field>
            <Field label="Min. reviews">
              <input type="number" min={0} value={minReviews} onChange={(e) => { const n = Number(e.target.value); if (!Number.isNaN(n)) setMinReviews(Math.max(0, Math.round(n))); }} className={INPUT_CLS} />
            </Field>
          </div>
          {maxRating < minRating && <p className="text-[11px] text-urgent">The lowest rating is above the highest.</p>}
          <div className="grid grid-cols-2 gap-3">
            <Field label={scraper === "trustpilot" ? "City — optional" : "City"}>
              <input value={rvCity} onChange={(e) => setRvCity(e.target.value)} placeholder={scraper === "trustpilot" ? "Blank = whole country" : "Austin"} className={INPUT_CLS} />
            </Field>
            {limitField}
          </div>
        </>
      ) : isWarn ? (
        <>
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
          <div className="grid grid-cols-2 gap-3">
            <Field label="State">
              <select value={warnState} onChange={(e) => setWarnState(e.target.value)} className={INPUT_CLS}>
                <option value="US">All US</option>
                {US_STATES.map((st) => (
                  <option key={st.code} value={st.code}>{st.name}</option>
                ))}
              </select>
            </Field>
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
          </div>
          <div className="grid grid-cols-2 gap-3">
            {scraper === "warn" ? (
              <Field label="Min employees">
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
              </Field>
            ) : (
              <span />
            )}
            {limitField}
          </div>
        </>
      ) : (
        <>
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
                  <span className="text-[11px] text-ink-muted">Searches all {anyNiches.length} niches in this category; the limit is shared.</span>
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
                  placeholder="e.g. lawyer, food truck"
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

          <div className="grid grid-cols-2 gap-3">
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
              label="City — optional"
              hint={
                matchedCity ? (
                  <CityHint quality={matchedCity.quality} populationK={matchedCity.population_k} region={matchedCity.region} />
                ) : (
                  <span className="text-[10px] text-ink-subtle">Blank = the whole country · {citiesForCountry.length} suggested</span>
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
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-[10.5px] text-ink-muted">
              {suggestSource === "combo"
                ? "Picked from our list of good markets for this niche."
                : suggestSource === "fallback"
                  ? `No list for this niche: a good ${nameOf(country)} market instead.`
                  : ""}
            </span>
            <button
              type="button"
              onClick={suggestMarket}
              disabled={!canSuggest}
              className="flex flex-none items-center gap-1.5 rounded-full border border-positive/30 bg-positive-soft px-3 py-1.5 text-[11.5px] font-semibold text-positive transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Sparkles className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden />
              {canSuggest ? "Suggest the best market" : "Pick a niche first"}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {!isAny && designs.length > 0 ? (
              <Field
                label="Design"
                hint={
                  designVariant ? (
                    <a
                      href={`/template-previews/${nicheTemplateSlug}/${designVariant}.html`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] font-semibold text-action underline"
                    >
                      Preview it
                    </a>
                  ) : undefined
                }
              >
                <select value={designVariant ?? ""} onChange={(e) => setDesignVariant(e.target.value)} className={INPUT_CLS}>
                  {designs.map((d) => (
                    <option key={d.slug} value={d.slug}>{d.name}</option>
                  ))}
                </select>
              </Field>
            ) : (
              <span />
            )}
            {limitField}
          </div>
        </>
      )}
    </>
  );

  // ---- Screen 3: AI & next step
  const workScreen = (
    <>
      {screenTitle("How should each lead be checked?")}
      <AiChecksRow
        checks={checks}
        locked={autopilotOn ? lockedChecks : []}
        disabled={submitting}
        onChange={(next) => (autopilotOn ? setApChecks(next) : setManualChecks(next))}
      />
      {source === "local" || listMode ? (
        <fieldset className="space-y-2">
          <legend className="text-[12px] font-semibold text-ink mb-1.5">Then</legend>
          {listMode ? null : (
            <div className="grid grid-cols-2 gap-2">
              {([
                ["manual", "I'll work them myself", "Leads land on the search page; you build, email and call."],
                ["autopilot", "Autopilot works them", "It plans who to contact; you approve; it sends, fills forms and calls by itself."],
              ] as const).map(([v, title, hint]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={mode === v}
                  onClick={() => setMode(v)}
                  className={[
                    "rounded-lg border px-2.5 py-2 text-left transition-all",
                    mode === v ? "border-action bg-action-soft ring-2 ring-action/15" : "border-rule bg-surface hover:bg-surface-alt",
                  ].join(" ")}
                >
                  <div className={["text-[13px] font-semibold leading-tight", mode === v ? "text-action" : "text-ink"].join(" ")}>{title}</div>
                  <div className="text-[10px] text-ink-muted leading-tight mt-0.5">{hint}</div>
                </button>
              ))}
            </div>
          )}
          {autopilotOn && (
            <div className="ap-rise">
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
            </div>
          )}
        </fieldset>
      ) : (
        <p className="rounded-lg border border-rule bg-surface-alt px-3 py-2 text-[12px] text-ink-muted">
          These leads land on the search page and you work them from there.
        </p>
      )}
    </>
  );

  // ---- Screen 4: Start (what will happen, the cost, then go)
  const summary: { label: string; value: string; to: number }[] = [
    { label: "Looking for", value: SOURCES.find((o) => o.value === source)?.label ?? "", to: 0 },
    { label: listMode ? "List" : "Search", value: searchLine, to: 1 },
    { label: "AI checks", value: checksLine, to: 2 },
    { label: "Then", value: thenLine, to: 2 },
  ];
  const startScreen = (
    <>
      {screenTitle("Ready to start?")}
      <dl className="divide-y divide-rule rounded-xl border border-rule">
        {summary.map((r) => (
          <div key={r.label} className="flex items-start gap-3 px-3.5 py-2.5">
            <dt className="w-24 flex-none text-[11px] font-semibold uppercase tracking-wider text-ink-subtle pt-0.5">{r.label}</dt>
            <dd className="min-w-0 flex-1 text-[13px] text-ink break-words">{r.value}</dd>
            <button type="button" onClick={() => go(r.to)} className="flex flex-none items-center gap-1 text-[11.5px] font-semibold text-action hover:underline">
              <Pencil className="h-3 w-3" strokeWidth={2.25} aria-hidden />
              Edit
            </button>
          </div>
        ))}
      </dl>

      {!autopilotOn && !listMode && (
        <label className="flex items-start gap-2 rounded-lg border border-rule px-3 py-2 text-[12px] text-ink">
          <input type="checkbox" className="mt-0.5" checked={autoEmail} onChange={(e) => setAutoEmail(e.target.checked)} />
          <span>
            <span className="font-semibold">Email this search automatically</span>
            <span
              className="block text-[11px] text-ink-muted"
              title="10 a day, Mon–Fri 9–17, 2 follow-ups, EU / UK left out; leads with no email get the contact form."
            >
              Starts 24 h after it finishes. Cancel any time on the search page.
            </span>
          </span>
        </label>
      )}

      {!isSource && !autopilotOn && !listMode && (
        <details className="rounded-lg border border-rule bg-surface-alt px-3 py-2">
          <summary className="cursor-pointer text-[12px] text-ink-muted">
            Data provider: <span className="font-semibold text-ink">{scraper === "apify" ? "Google Maps (Apify)" : scraper === "google_places" ? "Google Places" : scraper === "yelp" ? "Yelp" : scraper === "angi" ? "Angi" : scraper === "booking" ? "Booking.com" : "Outscraper"}</span>
            <span className="ml-1 text-ink-subtle">(change)</span>
          </summary>
          <div className="mt-2 flex gap-2 flex-wrap">
            <ScraperButton selected={scraper === "apify"} onClick={() => setScraper("apify")}>Google Maps (Apify)</ScraperButton>
            <ScraperButton selected={scraper === "yelp"} onClick={() => setScraper("yelp")}>Yelp</ScraperButton>
            <ScraperButton selected={scraper === "angi"} onClick={() => setScraper("angi")}>Angi</ScraperButton>
            <ScraperButton selected={scraper === "booking"} onClick={() => setScraper("booking")}>Booking.com</ScraperButton>
            <ScraperButton selected={scraper === "google_places"} onClick={() => setScraper("google_places")}>Google Places</ScraperButton>
            {/* Outscraper hidden (operator, 1 Dec 2026: paid, not used). The code path stays for old searches. */}
          </div>
          <p className="mt-2 text-[11px] text-ink-muted leading-tight">{scraperCaption}</p>
        </details>
      )}

      {autopilotOn ? (
        <div className="flex items-center justify-between rounded-xl border border-rule bg-surface-alt px-4 py-3">
          <span className="text-body-sm font-semibold text-ink">Estimated cost</span>
          <span className="text-[14px] font-semibold text-ink">{apEst ? costShort(apEst.totalUsd, budgetUsd) : "…"}</span>
        </div>
      ) : (
        <CostChip estimate={estimate} loading={estimating} />
      )}

      {aiDown && !isWarn && (
        <div className="rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-[11px] leading-relaxed text-ink" role="status">
          <span className="font-semibold text-warning">AI research is unavailable</span> ({aiDown}).{" "}
          {isExhibitors && !exUrls.trim()
            ? "Finding the conferences needs AI, so paste the conference links on Search or this search will fail. "
            : ""}
          Leads will be looked up with the free website crawl only: expect fewer emails and no owner names.
        </div>
      )}

      {/* One short line only where the run differs from a plain search (operator, 1 Dec 2026: "too many words"). */}
      {(autopilotOn || isReviews || isExhibitors || isWarn) && (
        <p className="text-[11.5px] text-ink-muted">
          {autopilotOn
            ? "Nothing is sent before you approve the plan. The budget stops it."
            : isReviews
              ? "They get the reputation email: never a website, no AI calls yet."
              : isExhibitors
                ? "They get the booth-building email, never a website. Sites that block automated visits are skipped."
                : "They get the inventory offer, never a website. Free (WARN Feed, CC BY 4.0)."}
        </p>
      )}

      {refusal && (
        <p className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-[12px] text-ink" role="status">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-none text-warning" aria-hidden />
          <span className="flex-1">{refusal}</span>
          <button type="button" onClick={() => go(1)} className="flex-none font-semibold text-action hover:underline">Go to Search</button>
        </p>
      )}
      {submitError && <SubmitErrorBlock error={submitError} />}
    </>
  );

  const screens = [sourceScreen, searchScreen, workScreen, startScreen];

  if (!mounted) return null;
  return createPortal(
    <div className="fixed inset-0 bg-ink/40 backdrop-blur-[2px] z-[60] flex items-center justify-center p-4 ap-fade" onClick={outside}>
      <div className="fl-window w-full max-w-[560px]" onClick={(e) => e.stopPropagation()}>
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby="find-leads-title"
          onAnimationEnd={(e) => {
            if (e.animationName === "fl-nudge") setNudging(false);
          }}
          className={[
            "relative bg-white w-full rounded-xl border border-rule shadow-xl overflow-hidden flex flex-col h-[min(660px,calc(100vh-2rem))]",
            nudging ? "fl-nudge" : "",
          ].join(" ")}
        >
          <header className="flex-none border-b border-rule px-6 pt-4 pb-3">
            <div className="flex items-center justify-between">
              <h2 id="find-leads-title" className="text-headline-sm text-action">Find leads</h2>
              <button type="button" onClick={close} aria-label="Close Find leads" className="text-ink-subtle hover:text-ink-muted">
                <X className="h-5 w-5" />
              </button>
            </div>
            <ol className="mt-3 grid grid-cols-4 gap-2" aria-label="Steps">
              {FL_STEPS.map((st, i) => {
                const done = i < step;
                const cur = i === step;
                const can = reachable(i);
                return (
                  <li key={st.key}>
                    <button
                      type="button"
                      disabled={!can || submitting}
                      onClick={() => go(i)}
                      aria-current={cur ? "step" : undefined}
                      className="flex w-full items-center gap-1.5 text-left disabled:cursor-not-allowed"
                    >
                      <span
                        className={[
                          "flex h-5 w-5 flex-none items-center justify-center rounded-full text-[10px] font-bold transition-colors",
                          cur ? "bg-action text-white" : done ? "bg-positive text-white" : "bg-surface-alt text-ink-subtle",
                        ].join(" ")}
                      >
                        {done ? <Check className="h-3 w-3" strokeWidth={3} aria-hidden /> : i + 1}
                      </span>
                      <span className={["truncate text-[11.5px]", cur ? "font-semibold text-ink" : done ? "text-ink-muted" : "text-ink-subtle"].join(" ")}>{st.label}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <div className="mt-2.5 h-0.5 overflow-hidden rounded bg-rule" aria-hidden>
              <div className="fl-steps-bar h-full bg-action" style={{ width: `${(step / LAST_STEP) * 100}%` }} />
            </div>
          </header>

          <div className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
            <div key={step} className={["space-y-4 p-6", dir === "next" ? "fl-next" : "fl-back"].join(" ")}>
              {screens[step]}
            </div>
          </div>

          <footer className="flex flex-none items-center gap-3 border-t border-rule bg-surface-alt px-6 py-3.5">
            {step === 0 ? (
              <Button variant="ghost" onClick={close}>
                Cancel
              </Button>
            ) : (
              <Button variant="ghost" onClick={() => go(step - 1)} disabled={submitting}>
                <ArrowLeft strokeWidth={2.25} />
                Back
              </Button>
            )}
            <span className="flex-1 text-right text-[11.5px] text-ink-muted" aria-live="polite">
              {step > 0 && step < LAST_STEP && costNow ? (
                <>
                  Estimated <span className="font-mono font-semibold text-ink">{costNow}</span>
                </>
              ) : null}
            </span>
            {step < LAST_STEP ? (
              <Button variant="primary" onClick={() => go(step + 1)} disabled={!canNext}>
                Next
                <ArrowRight strokeWidth={2.25} />
              </Button>
            ) : (
              <Button variant="primary" onClick={submit} loading={submitting} disabled={!ready || !!refusal}>
                {!submitting && <Rocket strokeWidth={2.5} />}
                {submitting ? "Starting…" : autopilotOn ? "Find leads and plan" : "Find leads"}
              </Button>
            )}
          </footer>

          {confirmClose && (
            <div className="ap-fade absolute inset-0 z-10 flex items-center justify-center bg-white/75 backdrop-blur-[1px] p-6">
              <div role="alertdialog" aria-modal="true" aria-labelledby="fl-close-title" className="ap-pop w-full max-w-[360px] space-y-3 rounded-xl border border-rule bg-white p-5 shadow-xl">
                <h3 id="fl-close-title" className="text-[15px] font-semibold text-ink">Close Find leads?</h3>
                <p className="text-[12.5px] leading-relaxed text-ink-muted">
                  {listJob ? "The list you added and what you picked" : prefilled ? "What was filled in from your words" : "What you picked and typed"} will be
                  lost. Nothing has been searched yet.
                </p>
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => setConfirmClose(false)} autoFocus>
                    Keep editing
                  </Button>
                  <Button variant="danger" onClick={close}>
                    Discard and close
                  </Button>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>,
    document.body,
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
    <div className="bg-surface-alt rounded-xl px-4 py-3 border border-rule">
      <div className="flex justify-between items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-body-sm font-semibold text-ink">Estimated cost</p>
          {estimate && (
            <details className="mt-1 group">
              <summary className="cursor-pointer text-[11px] font-semibold text-action">Show what it&apos;s made of</summary>
            <div className="mt-2 space-y-3">
              <CostGroupBlock
                title="Scraping"
                subtitle="Stage 1 — one-time per search"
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
            </details>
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
