/**
 * outreach/useEmailCompose.ts — the "write the message" state shared by the Send email and Contact form windows:
 * mailbox, offer (ready-made or saved template), subject, body, follow-ups, demo-link switch, Regenerate, Save as template.
 *
 * Inputs:  a lead id; GET /api/leads/:id/send-email (details the templates fill), /api/email-accounts (From list),
 *          /api/email-templates (saved templates); POST …/send-email/regenerate, POST /api/email-templates
 * Outputs: the state + actions; `used` (which email this is, + the wording test's version) for the send; nothing is
 *          sent from here
 * Used by: components/outreach/SimpleEmailModal.tsx, components/outreach/ContactFormModal.tsx (via ComposeFields)
 *
 * Dumb client logic only: the templates are pure text (lib/email/service-templates.ts, template-render.ts).
 */
"use client";

import { startMailbox, usableCount } from "@/lib/email/mailbox-pick";
import { useEffect, useMemo, useState } from "react";
import { toast } from "@/components/ui/toast-store";
import { fetchJson } from "@/lib/fetch-json";
import { spamCheck } from "@/lib/email/spam-check";
import { textToHtml } from "@/lib/email/plain-text";
import { askFirstKey, startingFollowUps, greetingLine, isServiceKey, serviceEmail, swapGreeting, type GreetingStyle, type ServiceKey } from "@/lib/email/service-templates";
import { openingFact, type LeadFacts, type OpeningFact } from "@/lib/email/opening-fact";
import { leftoverTokens, renderTemplate, tokenize, usesToken, varsForLead } from "@/lib/email/template-render";
import { startingEmail, type Variant, type WindowTest } from "@/lib/email/wording-test";

export interface ComposeContext {
  leadId: string;
  businessName: string;
  email: string | null;
  emailLabel: string;
  emailTone: "positive" | "warning" | "urgent" | "muted";
  emailHint: string;
  canEmail: boolean;
  unchecked: boolean;
  ownerName: string | null;
  city: string | null;
  category: string | null;
  demoUrl: string | null;
  /** Their site beside our sample, once published (the redesign follow-up links it). */
  compareUrl?: string | null;
  eventName: string | null;
  booth: string | null;
  platform: string | null;
  rating: number | null;
  reviewCount: number | null;
  preferredSender: string | null;
  defaultService: ServiceKey;
  /** no_website / old_website / has_website / … : which offers are recommended on top (lib/email/offer-menu.ts). */
  segment?: string | null;
  followUpsActive: boolean;
  /** Running wording tests and past winners (Templates page, 24 Nov 2026). */
  wordingTests?: WindowTest[];
  winners?: Record<string, string>;
  /** Their own-site contact page (or website): Send to "Contact page" / "Both" is offered when set (25 Nov 2026). */
  contactPage?: string | null;
  /** Google reviews + the website check's measurements: the first email's opening fact (1 Dec 2026). */
  facts?: LeadFacts;
}
/** paused = listed greyed out, can't be picked (GET /api/email-accounts?paused=1, 27 Nov 2026). */
export type Mailbox = { email: string; from_name: string | null; paused?: boolean };
/** A saved template (Templates page, migration 064). */
export type SavedTemplate = {
  id: string;
  name: string;
  service_key: string | null;
  subject: string;
  body: string;
  follow_up_1: string;
  follow_up_2: string;
  /** Migration 070: the third follow-up and each follow-up's own subject ("" = "Re: <subject>"). */
  follow_up_3?: string;
  follow_up_subject_1?: string;
  follow_up_subject_2?: string;
  follow_up_subject_3?: string;
};
/** One follow-up in the window: subject "" = a reply to the first email ("Re: <subject>"). */
export type FollowUpDraft = { subject: string; body: string };
const NO_FOLLOW_UPS: FollowUpDraft[] = [
  { subject: "", body: "" },
  { subject: "", body: "" },
  { subject: "", body: "" },
];
/** Every text a saved template holds (for {{demo_link}} / leftover checks). */
const templateTexts = (t: SavedTemplate) => [
  t.subject, t.body, t.follow_up_1, t.follow_up_2, t.follow_up_3 ?? "", t.follow_up_subject_1 ?? "", t.follow_up_subject_2 ?? "", t.follow_up_subject_3 ?? "",
];
/** Offers whose email can carry the demo-site link. */
const LINK_OFFERS = new Set<string>(["website_build", "website_redesign"]);

/** The opening fact for this offer, when the lead has one (never for a saved template). */
function factFor(offer: ServiceKey, c: ComposeContext): OpeningFact | null {
  return c.facts ? openingFact(offer, c.facts) : null;
}

/**
 * @param showFollowUps whether follow-ups may be chosen at all. Where they are, two start ON (DEFAULT_FOLLOW_UPS,
 *        operator decision 1 Dec 2026; was off); a saved template starts with as many as it has, up to two.
 */
export function useEmailCompose(leadId: string, showFollowUps: boolean) {
  const [ctx, setCtx] = useState<ComposeContext | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mailboxes, setMailboxes] = useState<Mailbox[] | null>(null);
  const [from, setFrom] = useState("");
  const [service, setService] = useState<ServiceKey>("custom");
  const [subject, setSubjectRaw] = useState("");
  const [body, setBodyRaw] = useState("");
  const [followCount, setFollowCount] = useState<0 | 1 | 2 | 3>(0);
  // Up to three follow-ups (Meny, 25 Nov 2026), each with its own subject and text.
  const [followUps, setFollowUps] = useState<FollowUpDraft[]>(NO_FOLLOW_UPS);
  // True once the operator types: changing the service / mailbox then asks before replacing their words.
  const [edited, setEdited] = useState(false);
  // Saved templates (Templates page) + which one is picked (null = a built-in offer template).
  const [saved, setSaved] = useState<SavedTemplate[]>([]);
  const [savedId, setSavedId] = useState<string | null>(null);
  // Website / redesign emails: include the demo-site link or not (19 Nov 2026).
  const [includeLink, setIncludeLink] = useState(true);
  const [regenerating, setRegenerating] = useState(false);
  const [savingTpl, setSavingTpl] = useState(false);
  // A saved template that mentions the demo link, filled for a lead without one (or with the link switched off):
  // it would claim a sample exists. Blocks sending until the operator rewrites the text.
  const [demoGap, setDemoGap] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The wording test whose version is filled in (null = no test, or the operator picked something else).
  const [test, setTest] = useState<{ id: string; variant: Variant } | null>(null);
  // How the email opens (Meny, 25 Nov 2026): no name by default, or the business's team, or the contact's first name.
  const [greet, setGreet] = useState<GreetingStyle>("none");
  // The ready-made email opens with one fact we measured (1 Dec 2026); the operator can leave it out.
  const [useFact, setUseFact] = useState(true);
  // A wording test's "ask first" turn (1 Dec 2026): the sample exists, the link waits for their yes.
  const [askFirst, setAskFirst] = useState(false);

  const senderName = (mailboxes ?? []).find((m) => m.email === from)?.from_name ?? null;
  // Two to start, none while the lead already has follow-ups running (sending with them would replace that plan).
  const startCount = (n: number, c: ComposeContext) => startingFollowUps({ allowed: showFollowUps, available: n, running: c.followUpsActive });

  function fill(next: ServiceKey, c: ComposeContext, sender: string | null, link: boolean = includeLink, fact: boolean = useFact, ask: boolean = false) {
    setAskFirst(ask);
    const t = serviceEmail(next, {
      opening: fact ? factFor(next, c) : null,
      askFirst: ask,
      businessName: c.businessName,
      ownerName: c.ownerName,
      city: c.city,
      category: c.category,
      demoUrl: link ? c.demoUrl : null,
      // The compare page is on the sample's address: it goes with the demo-link switch.
      compareUrl: link ? (c.compareUrl ?? null) : null,
      eventName: c.eventName,
      booth: c.booth,
      platform: c.platform,
      rating: c.rating,
      reviewCount: c.reviewCount,
      senderName: sender,
      greeting: greet,
    });
    setService(next);
    setSavedId(null);
    setDemoGap(false);
    setSubjectRaw(t.subject);
    setBodyRaw(t.body);
    setFollowUps(t.followUps.map((body) => ({ subject: "", body })));
    // Two follow-ups start ON (operator decision 1 Dec 2026; off since 24 Nov 2026 before that).
    setFollowCount(startCount(t.followUps.length, c));
    setEdited(false);
  }

  /** This lead's values for template placeholders (demo link left out when the switch is off). */
  function leadVars(c: ComposeContext, sender: string | null, link: boolean = includeLink) {
    return varsForLead({ ...c, demoUrl: link ? c.demoUrl : null, senderName: sender });
  }

  function fillSaved(t: SavedTemplate, c: ComposeContext, sender: string | null, link: boolean = includeLink) {
    const v = leadVars(c, sender, link);
    setSavedId(t.id);
    setDemoGap(usesToken(templateTexts(t), "demo_link") && !v.demo_link);
    setSubjectRaw(renderTemplate(t.subject, v));
    // A saved template that opens "Hi there," follows the Greeting picked in the window.
    const from = greetingLine({ businessName: c.businessName, ownerName: c.ownerName, greeting: "none" });
    const to = greetingLine({ businessName: c.businessName, ownerName: c.ownerName, greeting: greet });
    const greetIt = (text: string) => swapGreeting(text, from, to);
    setBodyRaw(greetIt(renderTemplate(t.body, v)));
    setFollowUps([
      { subject: renderTemplate(t.follow_up_subject_1 ?? "", v), body: greetIt(renderTemplate(t.follow_up_1, v)) },
      { subject: renderTemplate(t.follow_up_subject_2 ?? "", v), body: greetIt(renderTemplate(t.follow_up_2, v)) },
      { subject: renderTemplate(t.follow_up_subject_3 ?? "", v), body: greetIt(renderTemplate(t.follow_up_3 ?? "", v)) },
    ]);
    // The template's own follow-ups start ON, up to two (operator decision 1 Dec 2026), shown in the boxes; a template
    // without follow-ups starts with none (an empty one would block Send).
    setFollowCount(startCount([t.follow_up_1, t.follow_up_2, t.follow_up_3 ?? ""].filter((x) => x.trim()).length, c));
    setEdited(false);
  }

  /**
   * An offer was picked (or the window opened on it): fill a running wording test's version whose turn it is, else
   * the saved template that won its last test, else its ready-made email (lib/email/wording-test.ts startingEmail).
   */
  function startOffer(offer: ServiceKey, c: ComposeContext, sender: string | null, list: SavedTemplate[]) {
    const s = startingEmail(offer, c.wordingTests ?? [], c.winners ?? {});
    const t = s.key.startsWith("saved:") ? list.find((x) => `saved:${x.id}` === s.key) : undefined;
    if (t) {
      fillSaved(t, c, sender);
      setService(offer);
      setTest(s.test);
    } else if (s.key === `service:${offer}`) {
      fill(offer, c, sender);
      setTest(s.test);
    } else if (s.key === askFirstKey(offer) && c.demoUrl) {
      // The test's "ask first" version (only with a sample made; without one it is the usual email, outside the test).
      fill(offer, c, sender, includeLink, useFact, true);
      setTest(s.test);
    } else {
      // The template a test or a winner names was archived: the ready-made email, outside any test.
      fill(offer, c, sender);
      setTest(null);
    }
  }

  /** Re-fill whatever is picked (built-in or saved) — after the mailbox, the link switch or the fact switch changes. */
  function refill(c: ComposeContext, sender: string | null, link: boolean, fact: boolean = useFact) {
    const t = savedId ? saved.find((x) => x.id === savedId) : undefined;
    if (t) fillSaved(t, c, sender, link);
    else fill(service, c, sender, link, fact, askFirst);
  }

  /** AI rewrite (same offer, facts, links). `subjectOnly` = a fresh subject line, the text stays (Meny, 25 Nov 2026). */
  async function regenerate(subjectOnly = false) {
    if (!subject.trim() || !body.trim()) return;
    setRegenerating(true);
    setError(null);
    const r = await fetchJson<{ subject: string; body: string; followUps: string[] }>(`/api/leads/${leadId}/send-email/regenerate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Only the follow-ups that are switched on (the rest stay as they are).
      body: JSON.stringify({ subject, body, followUps: subjectOnly ? [] : followUps.slice(0, followCount).map((f) => f.body) }),
    });
    setRegenerating(false);
    if (!r.success) return void setError(r.error);
    setSubjectRaw(r.data.subject);
    if (!subjectOnly) {
      setBodyRaw(r.data.body);
      // Follow-up subjects stay as they are ("" keeps following the new first subject as "Re: …").
      setFollowUps((f) => f.map((x, i) => ({ subject: x.subject, body: r.data.followUps[i] ?? x.body })));
    }
    setEdited(true);
  }

  /** Delete (hide) the saved template that is picked; the window goes back to the offer's ready-made email. */
  async function deleteSaved() {
    if (!ctx || !savedId) return;
    const t = saved.find((x) => x.id === savedId);
    if (!t || !window.confirm(`Delete the template "${t.name}"? It disappears from the lists; it can be brought back on the Templates page.`)) return;
    const r = await fetchJson<SavedTemplate>(`/api/email-templates/${t.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ archived: true }),
    });
    if (!r.success) return void toast.error(r.error, { title: "Template not deleted" });
    setSaved((list) => list.filter((x) => x.id !== t.id));
    fill(isServiceKey(t.service_key) ? t.service_key : ctx.defaultService, ctx, senderName);
    toast.success(`Deleted "${t.name}". Bring it back on the Templates page if you need it.`);
  }

  async function saveAsTemplate() {
    if (!ctx || !subject.trim() || !body.trim()) return;
    // Show what gets saved: this lead's details turned back into placeholders.
    const pv = leadVars(ctx, senderName, true);
    const preview = `${tokenize(subject, pv)}

${tokenize(body, pv)}`;
    if (!window.confirm(`It will be saved like this (the {{placeholders}} fill in for each lead):

${preview.slice(0, 900)}`)) return;
    const name = window.prompt("Name this template (it's saved with a version history):", "");
    if (!name?.trim()) return;
    setSavingTpl(true);
    // This lead's details go back to placeholders so the template fits any lead.
    const v = leadVars(ctx, senderName, true);
    const r = await fetchJson<SavedTemplate>("/api/email-templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        service_key: savedId ? (saved.find((x) => x.id === savedId)?.service_key ?? null) : service === "custom" ? null : service,
        subject: tokenize(subject, v),
        body: tokenize(body, v),
        follow_up_1: followCount >= 1 ? tokenize(followUps[0].body, v) : "",
        follow_up_2: followCount >= 2 ? tokenize(followUps[1].body, v) : "",
        follow_up_3: followCount >= 3 ? tokenize(followUps[2].body, v) : "",
        follow_up_subject_1: followCount >= 1 ? tokenize(followUps[0].subject, v) : "",
        follow_up_subject_2: followCount >= 2 ? tokenize(followUps[1].subject, v) : "",
        follow_up_subject_3: followCount >= 3 ? tokenize(followUps[2].subject, v) : "",
      }),
    });
    setSavingTpl(false);
    if (!r.success) return void toast.error(r.error, { title: "Template not saved" });
    setSaved((list) => [r.data, ...list]);
    setSavedId(r.data.id);
    toast.success(`Saved as "${r.data.name}". Edit it or see its history on the Templates page.`);
  }

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetchJson<ComposeContext>(`/api/leads/${leadId}/send-email`),
      fetchJson<{ mailboxes: Mailbox[] }>("/api/email-accounts?paused=1"),
      fetchJson<{ templates: SavedTemplate[] }>("/api/email-templates"),
    ]).then(([c, m, tpl]) => {
      if (!alive) return;
      const templates = tpl.success ? tpl.data.templates : [];
      if (tpl.success) setSaved(templates);
      const list = m.success ? m.data.mailboxes : [];
      setMailboxes(list);
      // Reputation leads start on an OptiRate mailbox (Ethan / Lily); everything else on the first one.
      // Never a paused mailbox (lib/email/mailbox-pick.ts).
      const start = startMailbox(list, c.success ? c.data.preferredSender : null);
      setFrom(start?.email ?? "");
      if (!c.success) {
        setLoadError(c.error);
        return;
      }
      setCtx(c.data);
      startOffer(c.data.defaultService, c.data, start?.from_name ?? null, templates);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId]);

  function pickService(value: string) {
    if (!ctx) return;
    const current = savedId ? `saved:${savedId}` : service;
    if (value === current) return;
    if (edited && !window.confirm("Replace what you wrote with the ready-made email?")) return;
    if (value.startsWith("saved:")) {
      const t = saved.find((x) => `saved:${x.id}` === value);
      if (t) fillSaved(t, ctx, senderName);
      setTest(null);
    } else startOffer(value as ServiceKey, ctx, senderName, saved);
  }

  function pickMailbox(email: string) {
    if ((mailboxes ?? []).find((m) => m.email === email)?.paused) return;
    setFrom(email);
    // Re-sign the ready-made text with the new sender's name, unless the operator already changed it.
    if (ctx && !edited) refill(ctx, (mailboxes ?? []).find((m) => m.email === email)?.from_name ?? null, includeLink);
  }

  function toggleLink(next: boolean) {
    if (!ctx) return;
    if (edited && !window.confirm(next ? "Add the demo link back? This refills the email." : "Remove the demo link? This refills the email.")) return;
    setIncludeLink(next);
    refill(ctx, senderName, next);
  }

  /** Open with the measured fact, or leave it out (refills the ready-made email). */
  function toggleFact(next: boolean) {
    if (!ctx) return;
    if (edited && !window.confirm(next ? "Put the fact back in? This refills the email." : "Leave the fact out? This refills the email.")) return;
    setUseFact(next);
    refill(ctx, senderName, includeLink, next);
  }

  /** Switch the greeting: the first line of the email and each follow-up changes when it is the old greeting. */
  function pickGreeting(next: GreetingStyle) {
    if (!ctx || next === greet) return;
    const from = greetingLine({ businessName: ctx.businessName, ownerName: ctx.ownerName, greeting: greet });
    const to = greetingLine({ businessName: ctx.businessName, ownerName: ctx.ownerName, greeting: next });
    setGreet(next);
    setBodyRaw((b) => swapGreeting(b, from, to));
    setFollowUps((f) => f.map((x) => ({ ...x, body: swapGreeting(x.body, from, to) })));
  }

  const setSubject = (v: string) => {
    setSubjectRaw(v);
    setEdited(true);
  };
  const setBody = (v: string) => {
    setBodyRaw(v);
    setEdited(true);
    setDemoGap(false);
  };
  /** Only the operator turns follow-ups on, and never where they aren't offered (the Contact form window). */
  const chooseFollowUps = (n: 0 | 1 | 2 | 3) => setFollowCount(showFollowUps ? n : 0);
  const setFollowUp = (i: number, field: keyof FollowUpDraft, v: string) => {
    setFollowUps((f) => f.map((x, j) => (j === i ? { ...x, [field]: v } : x)));
    setEdited(true);
  };

  const savedTpl = savedId ? saved.find((x) => x.id === savedId) : undefined;
  // The link switch shows for website offers and for saved templates that mention {{demo_link}}.
  const linkOffer = savedTpl
    ? usesToken(templateTexts(savedTpl), "demo_link")
    : LINK_OFFERS.has(service);
  /** The offer this text was written for (saved template's offer, or the ready-made one). */
  const offerKey: string | null = savedTpl ? savedTpl.service_key : service === "custom" ? null : service;
  /** The measured fact this ready-made email can open with (shown with its switch); null = none for this offer / lead. */
  const opening: OpeningFact | null = !savedTpl && ctx ? factFor(service, ctx) : null;

  /** Which email this is, sent with the email for the Templates page's Results (the server adds the name). */
  const askOn = !savedId && askFirst && includeLink && !!ctx?.demoUrl;
  const used = {
    key: savedId ? `saved:${savedId}` : askOn ? askFirstKey(service) : `service:${service}`,
    edited,
    ...(test ? { testId: test.id, variant: test.variant } : {}),
  };

  const spam = useMemo(() => (subject.trim() && body.trim() ? spamCheck(subject, textToHtml(body)) : null), [subject, body]);
  const noMailbox = mailboxes !== null && usableCount(mailboxes) === 0;
  const chosenFollowUps = followUps.slice(0, followCount);
  const followUpsFilled = chosenFollowUps.every((f) => f.body.trim() !== "");
  // A {{placeholder}} still in the text (a typo, or one this lead has no value for) is never sent.
  const leftovers = leftoverTokens([subject, body, ...chosenFollowUps.flatMap((f) => [f.subject, f.body])]);
  const dirty = edited && (subject.trim() !== "" || body.trim() !== "");
  /** Everything the shared fields need is filled and nothing would be sent half-done. */
  const textReady = !noMailbox && mailboxes !== null && subject.trim() !== "" && body.trim() !== "" && followUpsFilled && leftovers.length === 0 && !demoGap;

  return {
    ctx, loadError, mailboxes, from, senderName, service, savedId, saved, subject, body, followCount, followUps, test, used, greet, pickGreeting,
    chosenFollowUps, includeLink, regenerating, savingTpl, demoGap, error, setError, linkOffer, offerKey, spam, noMailbox,
    leftovers, dirty, textReady, opening, useFact,
    setSubject, setBody, setFollowCount: chooseFollowUps, setFollowUp, pickService, pickMailbox, toggleLink, toggleFact, regenerate, saveAsTemplate, deleteSaved,
  };
}

export type EmailCompose = ReturnType<typeof useEmailCompose>;
