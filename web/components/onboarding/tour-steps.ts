/**
 * onboarding/tour-steps.ts — static step config for the first-time guided tour.
 *
 * Inputs:  none (static).
 * Outputs: ordered TOUR_STEPS array — one source of truth for what the spotlight
 *          highlights and the copy shown at each step.
 * Used by: components/onboarding/OnboardingTour.tsx
 *
 * Each step either targets a real element by `data-tour` selector (spotlight) or
 * has no target (centered card — welcome / closing / mobile fallback).
 */

export type Placement = "center" | "right" | "bottom";

export interface TourStep {
  key: string;
  /** CSS selector of the element to spotlight; omit for a centered card. */
  target?: string;
  title: string;
  body: string;
  placement: Placement;
}

export const TOUR_STEPS: TourStep[] = [
  {
    key: "welcome",
    title: "Welcome to RateUp 👋",
    body: "This is your lead-gen control room. In about a minute I'll walk you through the whole loop: scrape local businesses → build them a demo site → email them → close. Let's go.",
    placement: "center",
  },
  {
    key: "today",
    target: '[data-tour="needs-you"]',
    title: "Today — your mission control",
    body: "Start here every day. The “Needs you” card surfaces everything waiting on a decision: replies to triage, leads missing an email, meetings to confirm.",
    placement: "right",
  },
  {
    key: "scrape",
    target: '[data-tour="new-batch"]',
    title: "Step 1 — Scrape leads",
    body: "Click “Find leads”. First choose what you’re looking for (local businesses, closing businesses, or conference exhibitors), then the niche, city and a limit — and hit Find leads. It costs a little, so you review the results before spending more.",
    placement: "bottom",
  },
  {
    key: "batches",
    target: '[data-tour="nav-pipeline"]',
    title: "Lead Finder — your searches",
    body: "Pipeline (top menu) → Lead Finder: every search you run shows up there, with its status and cost. Open a search to see the businesses it found.",
    placement: "bottom",
  },
  {
    key: "leads",
    target: '[data-tour="nav-pipeline"]',
    title: "Leads — review everything",
    body: "Pipeline (top menu) → Leads: every business lands there with its contact details — email (and whether it’s ready to send), phone, owner. Each row has three buttons: Send email, Call with AI, AI Lookup. Send email and Call with AI show you a preview first, so you see the exact email (and can edit it) or what the AI caller will know, before anything goes out. Each lead is also auto-classified into a segment that tells you the right offer (next slide).",
    placement: "bottom",
  },
  {
    key: "segments",
    title: "Segments decide the offer",
    body: "Three segments, three pitches:  •  No website → build them a demo site.  •  Weak / outdated site → pitch a modern rebuild.  •  Healthy site already → don't pitch a website; offer AI services instead (booking, receptionist, chat). Matching the offer to the segment is what makes outreach land.",
    placement: "center",
  },
  {
    key: "build",
    title: "Step 2 — Build a demo site",
    body: "On a lead that needs a site, click “Build”. RateUp auto-generates a personalized demo, deploys it to a live URL, and captures a screenshot — about a minute, ~$0.05. No design work from you.",
    placement: "center",
  },
  {
    key: "outreach",
    target: '[data-tour="nav-outreach"]',
    title: "Step 3 — Submit outreach",
    body: "On a lead, click Send email: pick what you're offering (website, redesign, AI voice agent, AI booking, SEO…) and a ready-made email fills in. Edit it, add 1–2 follow-ups if you like, and send. Or Call with AI. Replies, bounces and unsubscribes stop follow-ups automatically. For many leads at once, use Campaigns. Watch the Inbox for responses to triage.",
    placement: "bottom",
  },
  {
    key: "resources",
    target: '[data-tour="resources"]',
    title: "Help is always here",
    body: "The gear opens the user manual, API docs and support. You can replay this tour any time with “Take the tour” there.",
    placement: "bottom",
  },
  // The "Ask how" step is out while the assistant is switched off (operator, 1 Dec 2026).
  {
    key: "done",
    title: "You're all set 🚀",
    body: "That's the loop: scrape → build → email → close. Start with Step 1 — run your first search from “Find leads”.",
    placement: "center",
  },
];
