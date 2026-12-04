/**
 * assistant/knowledge.ts — what the in-app assistant knows: a plain operator guide to the RateUp app.
 *
 * Inputs:  none (static text)
 * Outputs: SYSTEM_GUIDE (sent to the model as its only source of truth), SUGGESTED_QUESTIONS (chips in the panel)
 * Used by: lib/assistant/prompt.ts, components/assistant/AssistantWidget.tsx
 *
 * Keep this in step with the app: when a page, button or rule changes, change the line here too.
 * Links use real app paths ([Leads](/leads)) so the panel can turn them into clickable links.
 */

export const SUGGESTED_QUESTIONS: string[] = [
  "What is the fastest way from a new search to a client?",
  "How do I build a website for a lead?",
  "How do I email or call one lead?",
  "How do I find companies exhibiting at iGaming conferences?",
  "A lead has no email. What can I do?",
  "How do I start AI phone calls?",
  "What should I do on this page?",
];

export const SYSTEM_GUIDE = `
# RateUp app — operator guide

RateUp turns "a type of business + a place" into paying clients. It finds businesses (Google Maps, conference
exhibitor lists, closure notices), sorts them by what they need, builds a free demo website for the ones that need
one, reaches out (email sequence, AI phone calls), and tracks every deal to "won".

## The pages (left sidebar)

The menu is across the top (since 1 Dec 2026): Overview, Pipeline, Clients, Outreach; each opens a list of its
pages. On the right: the bell, the gear (Test mode switch, Test list, help) and your profile icon. The left side only
shows **Running now** while a search or mission is working. (Before: the sidebar had one section open at a time.) The section of the page you're on is open; click another
section name (Overview, Pipeline, Clients, Outreach) to open it and close the rest; click the open one to close it.
Inbox's unread count shows on a closed Outreach. The gear next to your name (bottom of the sidebar) is Settings: the
**Test mode** switch, **Test list**, User manual, API docs, Support and Take the tour. Under your name it says
"Test mode" or "Live", so the state is always visible. On a phone the same things are at the bottom of the menu.
**Test label** (since 1 Dec 2026): a batch made while Test mode is on is a test batch. It and its leads show a small
"Test" tag in Batches and Leads, and are left out of every number (Today, Analytics, Cost per reply, Revenue, Status,
the CRM board). The **Test** switch on a batch's page turns the label on or off for the batch and all its leads.
**Stop** (the circle-with-an-X icon in Lead Finder's toolbar; greyed out while nothing is set to go out) is the emergency stop: after a confirm (with an optional reason) no email, contact form or AI
call goes out anywhere until someone presses **Resume** (same button, or on the red strip every page then shows).
What is waiting is kept, not lost; emails already sent and calls already ringing can't be taken back. A **watchdog**
checks what went out every 10 minutes or so and presses Stop by itself for a clear mistake: leftover template text, a
business emailed twice within 12 hours or after it opted out, a bounce storm (20%+ of 10+ emails), 2 spam complaints,
sending that keeps failing, repeated calls to one business, a form sent twice, or a mistake the AI found and could
quote from the message. In Test mode it only reports, it never stops. The **bell** (top bar) lists what's new: who
said yes or opened their sample, stops and resumes, watchdog findings, paused mailboxes. While a batch or an Autopilot mission is working, **Running now** sits at the top of the sidebar on
every page: its steps with ticks, the live line ("checking websites… 12 of 42") and a clock. It also lists a batch
that is paused or a plan ready to approve (for a day), and for 10 minutes one that just finished or stopped. Click one
to open it. The arrow on "Running now" folds the card.

Overview
- [Today](/) — home. The "Needs you" card lists what waits on a person: replies, leads missing an email, meetings,
  running batches. Every card is clickable.
- [Needs you](/today) — everything waiting for a person on one page, most urgent first: businesses that said yes
  (replied Interested / Question, ended an AI call interested, or pressed "Yes, I want it" on their sample site),
  owners looking at their sample site right now, interested calls to ring back, Autopilot leads held, contact forms
  to send by hand (CAPTCHA), follow-up dates due, paused mailboxes. Each line opens where you act.
- [Analytics](/analytics) — the funnel (Found, Contacted, Replied, Interested, Won), conversion rates and the Cost per reply section.
- [Revenue](/revenue) — setup fees and monthly hosting from won clients.
- [Status](/status) — plain-English activity summary for a week, month or year.
- Autopilot is part of [Batches](/batches) since 1 Dec 2026 (it was its own page, and before that "Brain"): when you
  find leads you choose "I'll work them myself" or "Autopilot works them". See "Autopilot" below.

Pipeline
- [Batches](/batches) — every search you ran ("batch"), with status (queued, running, done, failed, paused, cancelled)
  and cost. Open a batch to see its leads: a "Qualified" table and a "Rejected" table with the reason.
  The small icons beside **Find leads** (since 1 Dec 2026): magnifier = search niche or city, sliders = filters
  (Status, Scraper, Mode; a number shows how many are on), arrows = sort (newest, oldest, most leads, highest cost,
  niche A–Z, status; clicking a column header sorts too), calendar = **Daily batches** (opens on the right), (!) =
  missions that stopped before finding anyone (only when there are some). The ✨ joined to Find leads = **Describe it**.
  **Find leads** is four short screens: Source → Search → AI & next step → Start (Back / Next at the bottom, Edit on
  the Start screen jumps back). A click outside or Esc asks "Close Find leads?" once you picked or typed anything;
  X and Cancel close at once.
- [Leads](/leads) — under each name: what happens next (Not contacted / Emailed 28 Nov / Follow-up 3 Dec / Follow-up
  due / Replied: answer them / Interested: answer them / Meeting booked / Won / Opted out …), how to reach them (Email ready / Email not checked / Contact form / Phone only /
  Facebook only / No way to reach), the gap when the website badge doesn't already say it (No online booking, Low
  rating), and one line on why this lead ("No website · 52 reviews at 4.8★"). Also — every lead from every batch in one list. The **Contact** column shows email + its status, phone
  and the owner. The **Reach out** column has three small buttons per lead: Send email, Call with AI, Research
  business (sparkle). Send email and Call with AI always open a window first; nothing goes out until you confirm there.
  Tick several leads for the bulk bar: **AI Lookup** (up to 25), **Call selected** (up to 25),
  **Build demos**, **Add to campaign**. Filters: Stage, Email (has / none), Email status (Ready to send / Not checked
  / Bad address), Lead type (closing / exhibitor). Click a row to open the lead page.
- [CRM](/crm) — the deal board. One column per sales stage; drag a card to move it. Click a card for the side panel:
  phone, email, offer, demo link, timeline of emails / calls / stage changes / notes, next follow-up date, owner, tags.
  The strip on top shows follow-ups overdue / today / this week. Dragging never sends anything, it only records.
  By default the board shows only leads someone reached (contacted, replied, meetings, won / lost); click **Show not
  contacted (N)** to add the "Not contacted" column (every scraped lead), **Hide not contacted** to remove it.

Clients
- [Clients](/clients) (hidden from the menu since 1 Dec 2026; the page still opens at /clients) — businesses you work with. Each client has a Brand Brain (a sourced profile of the business),
  products, images, and a Posts tab (Creative Studio) for social posts and Reels.
- [Ad Library](/ads) (hidden from the sidebar since 1 Dec 2026; the page still opens at /ads) — competitors' image and video ads pulled from the Meta Ad Library. Save the good ones, then
  "Make our version" turns one into a draft post + video script for a client. It never copies their media or words.

Outreach
- [Campaigns](/campaigns) — bulk outreach. Channels: Email, SMS (not switched on yet), DM, and AI call.
- [Inbox](/inbox) — replies and form submissions to follow up. "Sync replies" pulls new mail.
- [Email](/email-accounts) — the sending mailboxes (connect, **Send test**, warm-up caps).
- [Social](/social) (hidden from the sidebar since 1 Dec 2026; the page still opens at /social) — manual Facebook / Instagram DM worklist.

Help (the gear next to your name, bottom of the sidebar): [User manual](/manual), API docs, Support, Take the tour.

## The main path: batch → leads → client → website / outreach

1. **Create a batch.** Click **+ Find leads** on [Batches](/batches) (it was "New search"). First choose what you are
   looking for: **Local businesses** (Google Maps), **Closing businesses** (US notices) or **Conference exhibitors**
   (Europe). For local businesses pick the category and niche (e.g. Home Services → locksmith), the country and
   city, and a limit. Check the cost shown, then click **Find leads**. The batch runs in the background (a few
   minutes). It only finds and researches leads; it never builds or emails on its own.
2. **See the leads.** Open the batch from [Batches](/batches): its "Qualified" table lists the leads it found.
   The same leads are also in [Leads](/leads) (filter by that batch) and in the "Not contacted" column of [CRM](/crm)
   (hidden until you click Show not contacted). Once you email or call them they move to Contacted on the CRM.
   You do not need to go back and forth: open the batch once, then click each lead in its table.
3. **Review a lead.** The lead page shows the business, then a **Contact** card: phone (tap to call), email with its
   status in words (Ready to send / Not checked / Bad address / Catch-all / No email), the owner or contact person,
   their contact page and "where this came from". Below the Contact card is the Outreach log (every
   email and call). The right side has **Build website** (when a demo can be built), the **Website check** (what AI
   found on their homepage) and **Make client** (Brand Brain). (The Next step banner,
   journey bar, Stage timeline, Skip / Triage, Meeting, Close out, Billing and follow-up panels are hidden for now;
   move a lead's stage on the [CRM](/crm) board.) In the Batches and Leads tables, the business name opens the lead
   page; the small "Google ↗" link next to it opens the Google listing.
   The Contact card has three buttons: **Send email** (the Send email window: pick what you're offering, check the
   ready-made email, optionally add follow-ups, send; see "Sending an email" below), **Call with AI** (opens the call
   preview, then queues an AI phone call; the number is editable for a test), **AI Lookup** (OpenAI web search + a free scan of their own website, about 2–5 cents, up to a minute) and,
   and **Contact page** (one button since 24 Nov 2026: on their own website it opens the contact-form window below,
   which also links to the page; a contact page that isn't on their own site just opens).
   **Train the voice agent**: in the Test voice agent window click **Train this agent** (that is the way in: the Voice agents
   page, which has a **Train an agent** button, is not in the menu). Type, or click the mic and speak (English or Hebrew, Chrome), what the
   agent should say differently, one thing at a time, e.g. "don't mention price on the first call". It answers in
   the same box and shows the lines it would change (says now → will say). Nothing changes until you press **Save
   change**; a saved change is used from the agent's next call, and **Undo** (or "Show recent changes") puts the old
   wording back. It can only reword what the agent already says; adding new steps to a call is done in Voizo's
   Script Builder. IMPORTANT: the answers to "who's calling?", "not interested", "don't call me" and "is this a
   scam?" are shared by all the offers' agents, so changing one changes it for every offer; the window shows a yellow
   warning before you save. A line that is also used by other Voizo campaigns can't be changed here (it says so when
   you ask); an offer's own goodbye line can. Limits: 40 questions per offer per day, and a
   suggestion must be saved within 30 minutes (after that, ask again).
   **Contact page** (when the lead has a website or contact page on its own site) sends a message through the "Contact us"
   form on THEIR website: it first shows a screenshot of their form (free, about a minute), then you pick the
   mailbox and what you're offering (same ready-made emails and saved templates as Send email), edit the message,
   and press **Send via their form**. AI fills in the form with your mailbox's name and address and clicks send
   once (a few cents, about a minute); you then see the filled form and their page after sending. Phone and
   anything we don't know stay empty; a CAPTCHA or a required field we can't fill means it stops and sends
   nothing. "May have been sent, check their page" means it couldn't confirm: look before trying again so they
   don't get it twice. A sent form shows as "Contact form sent" on the timeline and moves the lead to Contacted.
   The same pause switch and unsubscribe rules as email apply. "Run database update 065 first" = ask the developer.
   AI Lookup replaced "Find contacts (AI)" and "AI profile". Its findings appear in an **AI Lookup**
   box under the Contact card: a short summary, then one line per detail (emails, phones, owner, contact page, what
   they do, other people, website, address, hours, social pages, services, founded, size, reviews), each marked
   **In use** (the lead already uses it), **New** or **Checked**, with **Verify** and **✕ Remove**:
   - Verify on an email or phone makes it the lead's main email / phone. The previous one is NOT deleted: it moves to
     **More emails / More phones** on the Contact card, where **Use this** switches back.
   - Verify on the owner or contact page saves it on the lead. Verify on anything else marks it checked.
   - Remove hides that detail (nothing on the lead changes).
   It fills email / phone / owner / contact page by itself only when the lead has none, adds a note to the CRM
   timeline, and is saved (reopening the page is free). Running it again keeps your earlier Verify / Remove choices.
4. **Act on the lead.** Depending on the offer:
   - Needs a website (no website or an old one): optionally click **Build website** first (about 1–2 minutes, gives
     a live demo link). Then **Send email** with "New website" or "Website redesign": the demo link is put in the
     email when there is one; without one the email offers to make them a sample.
   - Has a good website: offer AI services (AI voice agent, AI booking) or SEO from the Send email list. You can still
     Build a site manually.
   - Exhibitor or closure lead: no website. Send email opens with the stand / inventory offer, or add the lead to an
     AI-call campaign.
5. **Make it a client** when they say yes (or earlier, if you want to prepare their brand): on the lead page click
   **Make client**. That creates the client with the lead's website, demo site and socials attached as sources.
   Then **Open client** → **Build Brand Brain** → Posts tab for social content. Making a client does not send
   anything and is not needed to build a website.
6. **Follow up.** Replies land in [Inbox](/inbox). Drag the lead on the [CRM](/crm) board to meeting booked, won or
   lost (the lead page's Meeting / Close out panels are hidden for now). The old Rebuild site, Improve form and Hand over panels were removed from the
   lead page.

## Batch sources (the first choice in the New batch form: "What are you looking for?")

- **Local businesses** — Google Maps. Pick category + niche, country, city. Niche **Any (all N niches)** searches
  every niche in that category in one batch (e.g. Home Services → locksmith, plumber, electrician…), sharing the lead
  limit between them; the same business found twice is kept once. The data provider sits in a collapsed
  "Data provider" row: **Apify** (default, about $3–4 per 1,000, cap 300), **Google Places** (cap 60) or
  **Outscraper** (cap 500). Only this source shows the niche, city and design fields.
- **Closing businesses** — US notices, free. Pick which notices: Closures / Closures + layoffs (WARN notices) or
  Bankruptcies / Bankruptcies + closures (SEC filings), then the state and the time window. For the "we buy your
  inventory" offer. Never a website.
- **Conference exhibitors** — companies that had a stand (booth) at a conference or trade show in Europe. For the
  booth-building offer. Pick the conference category (iGaming, gaming, technology, fintech, food, marketing, health,
  real estate, any), where (one country or all of Europe), the year, and optionally paste conference links (one per
  line: the exhibitors page or the ExpoFP floor plan, an address ending in expofp.com). Leave links blank and the
  system finds the shows itself with OpenAI web search (about 5–10 cents). Exhibitors are read from the public floor
  plan or the exhibitors page. Sites that block automated visitors are skipped, never forced; paste the floor-plan
  link instead. Every lead is a company with a stand at that show (the show, dates and stand number are on the lead).
  Contact details come from AI research first, then the company's own site. About 1–3 cents per lead.
  Never a website.

## Segments and offers (decided automatically for each lead)

- **No website** → build a demo website, then the screenshot email sequence.
- **Old / weak website** → build a modern rebuild demo ("improve").
- **Good website** → do not pitch a website; offer AI services (AI booking, AI receptionist / phone, AI chat).
- Who decides No / Old / Good website: the **AI website check**. While scraping, OpenAI opens each lead's homepage,
  takes a screenshot and decides (about 1 cent a site, in the batch estimate). The lead page's **Website check** box
  shows the verdict and score, the screenshot, "How it looks", the reasons ("Why"), what to pitch and why with ideas,
  and **Technical checks** (https, works on phones, load time, newest year on the page, contact form, online booking,
  site builder). There is no manual Good / Old / No website dropdown any more: if the verdict looks wrong, press
  **Check website again** (takes about a minute). Older leads show the free check until you press it.
  On the Leads and batch tables the website badge shows the AI verdict and score (e.g. "Old website · 45");
  hover it to read why and what to pitch, so you can decide without opening the lead.
- **Lead score** (0–100): how likely a business is to reply and buy the offer we'd pitch it. While scraping, OpenAI
  reads what we already know (rating, website check, research, whether an email / phone / contact form was found; never
  the address or number itself) and gives a score, 2–3 reasons and what's holding it back (about half a cent a lead,
  in the batch estimate). **Hot** 70–100, **Warm** 40–69, **Cold** 0–39. The Leads list has a **Score** column you can
  sort by (hover it for the reasons); the batch table shows it too; the lead page has a **Lead score** box with
  **Score again** (waits 2 minutes between scores). Older batches: the batch page's **Score this batch** button shows
  how many leads and the cost first. The score only orders leads (the Brain and batch emails start with high scores);
  it never skips or contacts anyone by itself.
- **Dead links**: while scraping, the app opens each lead's contact page once to check it works. On the lead page the
  Contact card shows a note under a contact page that doesn't open (page gone, or the address doesn't exist), or that
  it couldn't be checked. LinkedIn / Facebook / Instagram pages can't be checked automatically (they block it): open
  them yourself before using them.
- **Results fill in**: on a running batch the lead table fills in as each lead is checked (every ~10 seconds); on the
  Brain page the plan's rows appear while it judges (read-only until the full plan is ready).
- **Live progress**: while a batch runs (batch page) or the Brain searches and judges (Brain page) you see the steps
  with ticks (Find businesses → Check each business → Save the leads; on the Brain page also Judge each lead → Plan
  ready) and one live line, e.g. "checking websites and researching contacts… 12 of 42 (Joe's Plumbing)". It
  updates by itself every few seconds; you can leave the page.
- **AI reply handling**: when a business replies, the AI reads it within a few minutes and labels it (Interested,
  Question, Not now, Wrong person, Not interested, Asked to stop, Other), writes a one-line summary and a **draft
  answer**. Open the reply in the **Inbox**: the draft is already in the reply box; check it, edit it, send. The AI
  never sends anything. Interested and Question replies are at the top; there's a filter by label. **Redraft** asks
  for a new draft (once a minute); **Draft with AI** does it for an older reply. "Asked to stop" unsubscribes the
  lead at once; "Not now" sets a follow-up in 30 days. The "Sync replies" button reads replies but the drafts come
  a few minutes later. For Interested and Question replies the draft proposes a 10-minute call and asks which day
  and time suits and the best number (no booking link yet; it never invents a time).
- **"They said yes" alert** (since 1 Dec 2026): an Interested or Question reply, an AI call that ends interested, or
  an owner pressing "Yes, I want it" on their sample site sends the team a **Telegram** message and a **team email**
  at once (the email includes the drafted answer), once per event; in Test mode it says [TEST]. A **red strip on every
  page** counts the businesses still waiting for an answer and how long the oldest has waited; it goes away when you
  answer or close them in the Inbox. Telegram and the team email work once the developer has set them up.
- **Mailbox auto-pause**: every 15 minutes the app checks each sending mailbox's last 7 days. With 2 or more spam
  complaints, or at least 20 emails with 5% or more hard bounces (and at least 2), it **pauses that mailbox** and a
  yellow strip on every page says which one and why. Its emails wait (new ones use the other mailboxes; follow-ups
  from it wait); replies to it are still read. It stays paused until you press **Resume** on **Email accounts**
  (there's a **Pause** button too). After Resume only new bounces count.
- **Cost per reply** (Analytics page): per niche, city or offer (switch at the top right) over 30 / 90 days / all:
  leads found, contacted, emails sent, replies, reply rate, interested AI calls, spend and **cost per reply**. Spend is
  an estimate (each batch's estimate shared over its leads, plus contact form costs). Anything done while Test mode
  was on is left out, so it stays mostly empty until the app goes live. Scale the rows where a reply is cheap.
- **Closure / liquidation lead** → "we buy your remaining inventory" email or AI call. Never a website.
- **Conference exhibitor** → "we design and build exhibition stands" email (names the show and stand) or AI call.
  Never a website.
The **Build website** button is on every normal lead (any niche, even with a website) **at any stage**, as long
as it has no demo yet: a lead you already emailed or that replied can still get its sample site, and it stays in its
current stage. Five niches have their own design (trades, dental, chiropractic, restaurant, auto); every other niche
uses the general premium design. Exhibitor, closure and review-site leads never have Build.

**Already emailed?** On the Leads page, under each lead's Reach out buttons: "Emailed 25 Nov" (or "Emailed 3x, last
25 Nov") when we already sent it an email, and where a contact form send stands ("Form: AI is filling it…", "Form
sent", "Form needs you"). The ready-made emails close with "Best regards," and the sender's first name.

**Contact form progress and Cancel:** after you start a contact form send you can close the window. The lead page's
Contact box shows a "Contact form" line that updates by itself (and the Leads list shows a mark). **Cancel** on that
line (or in the window) stops it before AI presses Send; if Send was already pressed, the message is out and the
result still shows. After Send, AI waits for their page to show its thank-you message and the "after" screenshot
shows it.

## Lead stages (in order)

scraped → enriched → generated → deployed → outreached → replied → meeting booked → meeting done → improved →
handed over → closed won (or closed lost / dead). "needs email" = the demo is ready but no email was found.

## Sending an email (the Send email window)

Opened by **Send email** on the lead's Contact card, or the envelope button on a Leads list row.
- **To** with the address status, and **From**: pick the mailbox.
- **What are you offering?** New website, Website redesign, AI voice agent (answers their calls), AI booking /
  calendar agent, SEO, We buy their inventory (closing business), Exhibition stand (trade-show exhibitor), or Write
  my own. The one that fits the lead is picked for you, marked "(fits this lead)". Picking a service fills in a
  ready-made email with the business name, the city, the demo link (website emails, when a demo exists) and your
  name. It opens **"Hi there,"** (no name) by default; the **Greeting** choice switches it to **"Hey {business} team,"**
  or the contact's first name (when we know it). **New subject line** asks AI for a fresh subject only. Edit anything;
  it is sent exactly as written.
- **Open with what we measured** (since 1 Dec 2026): for New website, Website redesign and AI booking, the ready-made
  email's first line names one fact we checked ourselves: "52 reviews on Google (4.8★), but I couldn't find a
  website", or the first problem the website check found (the page doesn't fit a phone, browsers say "Not secure",
  it took about 7 seconds to load, the newest year on it is 2017, no online booking on the homepage). The window shows
  the fact and when it was checked, with a switch to leave it out. Never the AI's opinion, never a check older than
  90 days; without a fact the email is the usual one. Batch emails and Autopilot use the same text.
- **Send to: Email / Contact page / Both** (in Send email, when the lead has a contact page or website): Contact page
  sends the same subject and message through their website's contact form (AI fills it with the mailbox's name and
  address and presses Send once, about 10 cents); Both sends the email and the form at the same time. A form with a
  CAPTCHA (also one that pops up after Send) is never solved: open the lead's **Contact page** window, which shows the
  message ready to copy, then **I sent it myself**. See the result in the Contact page window about 2 minutes later.
- **Test contact form:** [/test-form](/test-form) is a RateUp "Contact us" page with no CAPTCHA for testing; what it
  receives shows on [Test form: received](/test-form-received). Point a test lead's website at this app and its
  contact page at /test-form, never a real business.
- **Follow-ups if they don't reply**: a switch in Send email, **on with 2 follow-ups by default** since 1 Dec 2026
  (day 4 and 8; untick it to send just one email). Pick 1, 2 or 3 (day 4, 8 and 12). Each has its **own subject**
  (leave it empty to send it as a reply, "Re: <subject>", in the same thread) and text, pre-written (a saved
  template's own follow-ups fill in) and editable, from the same mailbox. **Save as template** keeps them too.
  They stop by themselves on a reply, a bounce or an unsubscribe. The lead page's follow-up card
  and **Email selected** stay hidden for now.
- **Autopilot samples and gap missions**: the "Find by gap" buttons start a mission that keeps only businesses with
  that gap (no website but good reviews, old website but busy, good website without online booking, low Google
  rating). Leads offered a new website or a redesign get a sample site built before their first email, which then
  includes the link. If the build fails, the lead waits for you: press "Try again" or "Send without a sample" on the
  running mission (it is also listed on Needs you). Each lead shows why it's in the plan and its steps (for example
  "Email sent", "Call Thu").
- **Sample sites**: every demo has a bar "This sample was made for {business}. Want it live?" with "Yes, I want it"
  and "Reply by email". When a real person opens their sample (10 seconds or a scroll) or clicks Yes, the team gets an
  alert and the lead's timeline shows it; Yes also puts the lead in Inbox → Needs reply. Your own visits from the
  app's "Open demo website" links never count. Leads with a website check also get a "Their site beside our sample"
  page (lead page, Website check box); the Website redesign follow-up links it.
- **Message on Facebook / Instagram**: when a business has no email and no website of its own but we found its
  Facebook or Instagram page, the lead page (under Contact) and the Leads list (speech-bubble button) show the message
  to paste. Copy it, Open their page, send it yourself, then press Mark as sent. The app never sends it.
- **Call back brief**: after an AI call ends interested, the lead page shows "Call back brief": their exact words,
  their questions and three ways to open the call back (also in Call logs). No brief yet? Press "Write the brief"
  (about 1 cent).
- Every cold email ends with a small grey line: our postal address (once it is set) and "Not interested? Reply "no"
  and we won't email again." (US law). It isn't added to answers to their reply. A reply that only says "No" (or
  "No thanks", "Nope", "Not interested") unsubscribes the lead at once. If the lead already has follow-ups running,
  Send email starts with follow-ups off (ticking them replaces the running ones).
- The first email goes right away. A never-checked address is checked first (under 1 cent); unsubscribed or bad
  addresses are never emailed. Replies land in the Inbox.

## Emails

- All email goes out through Ongage, from a connected mailbox address ([Email](/email-accounts)). Replies are read
  from that mailbox.
- Send email checks a never-checked address first, for free: it must be written correctly, must not be a typo
  (gmial.com), a throwaway, a placeholder (you@example.com) or a no-reply address, and the company's domain must
  still exist and take email. Passing that shows **Looks OK** and the email can go out. It's not proof the mailbox
  exists, so a few may still bounce. Hunter, ZeroBounce or MillionVerifier add a stronger check (**Ready to send**)
  when one has credits; none is needed to send. Use **Verify emails** on [Leads](/leads) for many at once, or
  **Re-verify email** on one lead after editing its email.
- "This address failed the email check": a typo, a throwaway or placeholder address, or a company domain that no
  longer exists; find another address. "Couldn't be checked right now": the domain didn't answer; try again.
- An AI-call campaign cannot call leads in Malta, the UK, Ireland, Germany, France, Spain, Italy, Portugal, the
  Netherlands, Sweden, Norway, Poland or Greece (GDPR rule); email them instead.
- Follow-ups and the classic sequence stop by themselves on a reply, a bounce or an unsubscribe.
- **Templates** ([Templates](/email-templates)): save your own emails with placeholders like {{business}},
  {{first_name}}, {{city}}, {{demo_link}}. Every save keeps the old version: open History to see or restore one.
  **Delete** hides a template (tick "Show deleted" and press **Bring back** to restore it); in Send email, pick a
  saved template and press **Delete this template**. In Send email they appear under "Saved templates"; **Save as template** saves what's
  in the window, **Regenerate** rewrites it with AI (same facts and links), and website emails have an
  **Include the demo website link** switch.
- **Call logs** ([Call logs](/call-logs)): every AI call we placed. Click one to play the recording, read the
  transcript and download both (recording + .txt) — for training the voice agents. Filters: voice agent, result, dates,
  test numbers only. Recordings arrive within ~15 minutes of the call. Also on the CRM panel: "Listen · transcript".
  Our calls are kept here only, never in Voizo's reports.
- **Test voice agent** (lead page / Leads list row): talk to the voice agent from your browser (microphone) with that
  lead's name, business, type and offer — no phone call, any lead, any time. A warning shows if the script uses a detail
  the lead doesn't have (the agent would skip those words). Up to 50 test calls a day.
- **Voice agent:** AI calls use one script, **Lead Gen API (shadow)** — the only one we're allowed to use. Call with AI
  shows it as the voice agent; there's nothing to pick or set up. To hear it before calling a real lead, use Call with
  AI on a lead outside Europe with your own number in "Number it dials".
- **Review sites** (New batch → Review sites): businesses with a low rating on Trustpilot or TripAdvisor (default
  1–3.5 stars, at least 5 reviews). Trustpilot searches a country by category (e.g. car_dealer, city optional);
  TripAdvisor searches a city for restaurants, hotels or attractions. They're pitched **reputation management**
  (OptiRate) with Send email, which starts on Ethan or Lily. They're never built a website, can't be AI-called yet,
  and the lead shows "Found on TripAdvisor · 2.4★ · 38 reviews · View profile". Found again later = rating refreshed.
- Bounces, unsubscribes and "marked as spam" reports come back from Ongage every 10 minutes (once its webhook is set
  up): a hard bounce marks the address bad so it's never emailed again; an unsubscribe or spam report blocks the lead.
  They show in the lead's Outreach log and CRM history.
- Replies are read from our mailboxes (grace@, ethan@, lily@) every 5 minutes, or straight away with **Sync replies**
  in the Inbox. A real reply shows in the [Inbox](/inbox) as needing a reply and moves the lead to **Replied** (Leads
  list and CRM). The reply is matched to the lead by the sender's address, or by the email it answers.
- New mailboxes warm up for 2–3 weeks; their daily cap rises by itself.
- For a bulk send use [Campaigns](/campaigns) → **+ New campaign** → channel Email → filters → schedule → review →
  **Launch** (it first sends a test to you, then starts on your confirmation). Pause / Resume any time.

## A lead has no email

- During a batch, AI research runs first on each lead (up to 100 per batch): OpenAI web search looks for the business
  email, phone, contact page and the owner's name and role, and keeps only what a public page shows. Then the free
  crawl of the business's own website fills gaps; an email on their own site wins over one from a directory.
- If OpenAI is unavailable (no key, key expired, no credit) an amber banner shows at the top of every page and in the
  New batch form, and the batch page says its leads were looked up with the free crawl only: expect fewer emails
  and no owner names. Ask the admin to fix the OpenAI key or credit.
- On any lead, click **AI Lookup** (Contact card, or the sparkle button in the Leads list): OpenAI web
  search plus their own website, about 2–5 cents, up to a minute. It fills in email, phone, owner and contact page
  when the lead has none and never overwrites; everything it found shows under the Contact card to verify or
  remove. Results are from public pages; the sources are listed under "where this came from". On a local
  business, an email that reaches its head office, franchisor or an agency is listed but never made the main email
  by itself: press Verify on it if you want to use it. Pressing AI Lookup again within 2 minutes is refused, so
  you don't pay twice. It also runs on closing businesses (WARN / SEC batches) while scraping.
- Or type an email, phone, website or contact page in by hand (pencil icons on the Contact card). Emails are
  checked when you send; a new website clears the old website check, so press **Check website again** in the Website check box.
- A yellow note under the email means it isn't on their website's domain (for example a web designer's or a
  hosting company's address): check it is really theirs before sending.
- No email is not a dead end: **Call with AI**, or DM them from [Social](/social).

## Email a whole batch automatically

- Open a finished batch (Batches → click it) → **Email this batch**. It shows how many leads will get an email, who
  is skipped and why (no email, emailed before, replied, unsubscribed, bad address, a head-office email, EU / UK),
  and for each offer the email that goes out with a sample. Pick a saved template per offer if you like.
- Defaults: **10 first emails a day**, Monday to Friday 9:00–17:00 in the batch's country time, **2 follow-ups**
  (day 4 and 8; choose none, 1 or 3 instead), **EU / UK leads left out** (only switch on if Meny said so).
- **Start sending** sets it up; nothing goes out at that moment. Never-checked emails are checked right before their
  first email. A reply, bounce or unsubscribe stops the emails to that lead.
- It shows on the Campaigns page as "Search email · …": pause, resume or delete it there. Results on the Templates
  page count its emails. If it says it needs database update 067, tell the developer.
- **Fully automatic (batches that run and email by themselves):** tick **Email this batch automatically** in the New
  batch form (off by default) and its emails start 24 hours after it finishes (Cancel on the batch page).
  **Daily batches** on the Batches page runs a 100-lead batch each weekday and stops for the month at $40. Leads with
  no email get the offer through their own contact form (10 a day in all); a form with a CAPTCHA is left for you:
  **Contact page** → Copy message → open their page → paste, tick the box, send → **I sent it myself**.
  More in "Automation (runs on its own)" below.

## Test mode (nothing reaches a real business)

When the **Test mode** switch (the gear next to your name → Settings) is on, the app sends nothing to a real business: everything
is **sent to the test list instead**. Emails go to a test address with the subject "[TEST → the business's address] …",
contact forms are filled on the RateUp test form (see Test form received), AI calls ring a test phone. The same rules
as live decide who gets contacted; only the recipient changes, so real batches and Brain jobs can be tested end to end.
How to test: (1) open [Test list](/test-list) (the gear next to your name, or the (i) on the Test mode switch) and add YOUR OWN email and phone
(with the country code); (2) test as normal with real batches; (3) reply from the test inbox to test replies: the reply
lands on the right lead. A tester's "remove me" is labelled Asked to stop but never unsubscribes the real business.
"Test mode is on and the Test list has no test …" means a test email or phone is missing from the list: nothing was
sent. Leads used in testing count as contacted. The Test mode switch sits in the gear menu next to your name (on a phone: at the bottom of the menu): flipping it asks you to confirm first (going live means real businesses get everything from then on).

## Autopilot (give it a mission in plain words; it was called "Brain")

**Where it is now (1 Dec 2026):** Autopilot lives in [Batches](/batches); it is no longer in the sidebar and old
/brain links open the right batch. Three ways in:
- **Find leads** → fill the search (Local businesses, or **My own list** for a CSV / Excel file) → under **Then** pick
  **Autopilot works them** → Budget and EU / UK appear → **Find leads and plan**. ("I'll work them myself" is the
  usual batch.) The three AI checks are one row for both; Autopilot starts with them off unless the mission needs one.
- **Describe it** (the ✨ button joined to Find leads; it opens on the right, the gap buttons are under **Ready-made
  missions**): type or say the mission, attach a list or a brief; it opens the Find leads form filled in for you to check. "Work the Austin dentists search"
  opens that batch's hand-over window instead. Nothing starts from the box itself.
- **Let Autopilot work this batch** (a finished batch's page): budget and EU / UK, then **Plan it**.
In the Batches list an Autopilot batch shows "Autopilot" in the Mode column (filter Mode: Manual / Autopilot) and its
stage as Status (Setting up, Finding businesses, Picking the best leads, Ready for you, Running, Paused, Done,
Cancelled, Stopped). Open it: the **Autopilot** section at the top is the plan, Approve, Pause / Resume / Cancel /
Raise budget / Send now, exactly as before; earlier missions on the same batch are folded under it. Missions that
stopped before finding anyone are in a fold at the bottom of Batches.
It goes one step at a time: Describe → Set up → Find & check → Review → Running. It shows ONE plan to approve, then
sends by itself. When asked how Autopilot (or "the Brain") works, give all of these parts:
- **Two jobs it understands:** "Get me 100 plumbers in Texas and work them" (a new Google Maps search, 300 leads at
  most) or "Work the leads from the Austin dentists search" (a finished batch you already have). Anything else gets a
  short reply saying what it can do, and nothing happens.
- **Files and voice:** press **+** (or drag files onto the box) to attach a **list of businesses** (CSV or Excel, up
  to 1,000 rows, needs a business-name column) — the job then works that list instead of searching Google, skipping
  businesses already contacted or that asked not to be — and/or a **brief** (PDF, Word, text or an image: your notes
  or offer sheet) that the AI reads when it judges each lead (it can't add offers or channels). Up to 5 files, 4 MB.
  The **mic** button types what you say (Chrome voice typing, in the browser's language); press Send or Enter to send, Shift+Enter for
  a new line. The job shows "Using: …" with what it took from the files. Once a mission exists the box folds away:
  **+ New mission** (top right) opens it again. Your missions are in the **Library** (the ☰ button, top right);
  every mission is listed, also one that stopped or was cancelled (open it to read why it stopped).
- **Set up the mission:** **Leads** (a new search, 1–300) and **Budget** follow each other: the budget can't go
  under the estimate, and a smaller budget lowers the leads to what it is enough for. Three **AI checks** are off
  unless you tick them: check their websites with AI, AI Lookup (emails, phones, owner) and AI analysis of each lead
  (the score; it needs the other two). EU / UK only shows when the place is there. Then **Continue**; the cost line
  beside it is short ("≈ $0.59 · stops at $10") and its (i) has the breakdown.
- **On the plan:** the chips above the table switch a channel (email / contact form / AI call) for every lead, there
  is a follow-ups choice and **Select all / Unselect all**. There are no "how many a day" boxes: Autopilot paces
  itself (10 emails, 10 contact forms, 5 calls a day). Per lead you can change the **Offer** (the same list as Send
  email, with your saved templates; a saved template means no AI call for that lead), press **View** under Email to
  read or edit that lead's exact email (sent as you leave it; the contact form says the same) and read the **AI
  analysis**. **Approve** starts it.
- **While it searches** the line counts what it has found and a clock runs; ⏸ pauses, **Cancel** is beside it.
- **Lead scores wait for the website check:** a lead with a website shows "Waiting for the website check" (or "Website
  check failed — Check website again") instead of a score until the AI has looked at its site.
- **Test mode cap:** each test inbox gets at most 5 test emails a day; the rest wait for the next day.
- **Send now:** a running Brain job (beside Pause) and a running batch email (its campaign page) have **Send now**: the
  first emails and contact forms still waiting go right away, ignoring business hours; in Test mode the AI calls too
  (they ring the test phone). The Test list page shows **Sent in Test mode**: everything the app sent to the test list
  and what's coming up next. Emails are spread over the least-used mailbox. Live AI calls only go Mon–Fri 9:00–17:00 in
  the lead's local time.
- **The plan:** after the search it judges each lead (contact or skip, which offer, which channels, one sentence of
  why). You can untick leads or channels, change an offer, tick a skipped lead back in when it can be reached, and
  **View the emails**. **Approve ticked** starts it; **Cancel job** drops it. Nothing is sent before Approve, and a
  call only goes out for a row whose phone box stays ticked.
- **Pause or cancel while it works:** while it searches or judges, the job shows **Pause** and **Cancel job**. Pause
  during the search lets the Google part finish, then nothing more is checked or spent until **Resume**; Pause while
  judging keeps the leads already judged and Resume carries on without paying for them again. Cancel stops it; nothing
  was sent.
- **Then it runs by itself:** day 0 the email and the contact form, day 2 the AI call, then any follow-up emails. A
  reply or an "interested" call is a win: everything else for that lead stops and it lands in the Inbox. Unsubscribe,
  "not interested" and do-not-call stop every channel.
- **The job page** shows emailed / forms / calls / wins, the money spent of the budget, leads that **need a person**
  (a contact form with a CAPTCHA: open the lead, Contact page, copy the message, send it yourself, "I sent it
  myself"), and **Pause / Resume / Cancel job / Raise budget**. At the budget the job pauses until you raise it.
- **What it never does:** contact someone who unsubscribed, solve a CAPTCHA, pitch a website to a business with a
  good one, call EU/UK or review-site leads, build demo websites, rewrite the emails (it sends the usual tested
  ones), or spend past the budget. A batch that is already being emailed can't be given to it.
- **Cost:** the search and AI checks as for any batch, about 1 cent per lead judged, about 10 cents per contact
  form. AI calls are limited by number, not money.
- Contact forms and calls from a job go out only when the automatic runner is switched on (ask the admin); its
  emails go either way.

## Automation (runs on its own)

When asked how batches run or email by themselves, give all four parts below: the box in New batch (off by default,
24 hours), contact forms for leads with no email (10 a day; a CAPTCHA form is left for you: **Contact page** →
**Copy message** → open their page → paste, tick the box, send → **I sent it myself**), **Daily batches** on
[Batches](/batches) (100 leads each weekday, stops at $40 a month), and how to stop it.

- **New batch → "Email this search automatically"** (off by default; tick it to use it): 24 hours after the batch finishes its emails
  start by themselves with the usual settings (10 a day, Mon–Fri 9–17, 2 follow-ups, EU / UK out). The batch page
  shows when, with **Cancel**.
- **Contact forms for leads with no email**: a running batch email also sends its offer through their own-site contact
  form, at most 10 a day in all, about 10 cents each. A form with a CAPTCHA is never solved: open the lead's
  **Contact page** window, press **Copy message**, open their page, paste, tick the box, send, then **I sent it myself**.
- **Daily batches** (Batches page, the calendar icon): add niche + city rows. Each weekday from 6:00 New York time the next row runs as a
  100-lead batch and emails itself 24 hours later. Stops for the month at $40. Pause or remove a row any time.
- To stop everything at once, tell the developer (kill switch or pausing the automation job).

## Which emails work (Templates page → Results) and wording tests

- Outreach → Templates → **Results** shows, for each email used (a ready-made one like "SEO", or a saved template):
  how many were sent, how many got a reply, the reply rate, how many were edited before sending, unsubscribes and
  bounces. Pick last 30 days, 90 days or all time. A reply counts for the last email sent to that lead before it.
  Emails sent before 24 Nov 2026 show as "Before tracking". With under about 50 sends the rate swings a lot.
- **Wording test**: compare two versions of one offer's email. Write version B as a saved template first (New
  template, set its offer), then Results → **Start a wording test**, pick the offer, version A (what you use now) and
  version B. For **New website** and **Website redesign** version B can also be the ready-made **"ask first"** email:
  it says a sample was made and asks "Want me to send it over?", and the link follows their yes (only for leads with a
  sample built; others get the usual email). While it runs, Send email for that offer fills A or B taking turns and says which; you can still edit.
  When each version has 30 sends, compare and press **Keep A** or **Keep B**. If you keep a saved template, Send
  email starts that offer with it from then on. One test per offer at a time. If the page says it needs database
  update 066, tell the developer.

## The classic sequence preview (Email selected, several leads)

**Email selected** on [Leads](/leads) (several leads at once) opens the classic 4-email sequence preview. (One lead:
use the Send email window above.) It shows:
- **To** (with the address status), **From** (the mailbox, or the ones it rotates between), **When** it goes out
  (within ~15 minutes in sending hours, otherwise the next opening, in the lead's time) and the **Pitch**.
- **The first email, editable.** Change the subject or any word. It is sent exactly as shown; **Back to our
  wording** undoes edits. A blank line starts a new paragraph. {{demo_link}} becomes the live link.
- If the business probably speaks another language: **Translate to …** puts the translation in the box for you to
  read before sending. Otherwise the first email goes in English as shown.
- **Then, if they don't reply:** the follow-ups (day 4 with the screenshot, day 8 with the link, day 12 soft close),
  read-only. Follow-ups use the standard wording and are translated when sent.
- A spam-filter warning appears under the email if the wording looks risky.
Press **Send first email** (or **Send to N** for several leads; untick any you want to skip). A never-checked
address is checked first (under 1 cent).
**No demo built yet?** You can still send. A lead with no website (or a weak one) and no demo gets a short 2-email
version: the first offers to make them a free sample site, the second is one soft follow-up 4 days later. No
screenshot, no link. Build the demo first if you want the full 4-email version with the screenshot and live link.
Good-website leads always get the 2-email AI-services pitch, no demo needed.

## AI phone calls (Voizo)

- **One lead:** click **Call with AI** on the lead's Contact card, or the phone button in the Leads list. A preview
  opens first: the number it will dial (the agent never uses the person's name; it opens "Hi, how are you? Lucas
  here from RateUp"). Press **Queue the call**.
- **Test the agent on yourself:** change the number in the preview to your own (with the country code, e.g.
  +1 512 555 0123). Only that call goes to it; the lead's saved number is not changed, and the result is saved on the
  lead. Works on a lead with no phone too, and can be repeated. The lead's country rules still apply (GDPR countries
  are never called), so test with a lead from an allowed country such as the US. The lead
  joins the standing "Quick calls (AI) · <country>" campaign and the AI calls within about 15 minutes, between 9:00
  and 20:00 in the lead's country time. The button says why when a lead can't be called (no phone, GDPR country,
  asked not to be called, wrong number, already interested).
- **Many leads:** tick them in [Leads](/leads) → **Call selected**. Or [Campaigns](/campaigns) → **+ New campaign**
  → channel **AI call** → pick leads, days and hours → **Activate**, when you want your own schedule.
- Every 15 minutes the system calls one lead at a time, up to 100 a day, inside the campaign's hours.
- Results land on the lead and its CRM timeline: interested (goes to [Inbox](/inbox) for a person to follow up),
  not interested, no answer (retried later), wrong number (never called again).
- A call someone answered moves the lead to **Contacted** (Leads list stage + CRM column), and "interested" moves it
  to **Replied**, the same way an email does. No answer / wrong number leaves the stage as it was.
What the AI agent says is ONE fixed script set inside the Voizo app (one per offer). Per lead it is told the business
name, its type and the offer, plus **the email for that offer as background** ("talking points"): the email this lead
got when it was for the same offer, else that offer's ready-made email. It uses a point or two in its own words and
never reads it out (Test voice agent shows the text under "Background from…"). It never says the person's name. To
change the script's wording, edit it in Voizo or use **Train this agent**. Leads in GDPR countries (Malta,
UK, most of the EU) are not called.

## Clients, Brand Brain and Creative Studio

- **Make client** on a lead, or **New client** on [Clients](/clients).
- Client page → Overview / Brain / Products / Assets / Intake / Posts / History.
- Add sources (website, Facebook, Instagram, Google Maps, the intake form), then **Build Brand Brain**: the system
  reads them and writes a profile with the source of every fact. Later rebuilds come as a draft you accept, merge
  or discard.
- Posts tab → **Plan a month** (platforms, posts per week, products, AI backgrounds on/off) → review the proposed
  ideas → confirm the cost → posts are written and rendered in 3 sizes. Approve each post, then **Download pack**
  (images + captions file). Every claim is checked against the Brand Brain; a blocked claim must be fixed first.
- **Make a Reel** strings 2–12 approved posts into one vertical video (free, about a minute or two).

## Ad Library

[Ad Library](/ads) → **Pull ads** (a competitor's Facebook page or a keyword, country, how many; about $0.006 per ad)
→ browse → **Save** the useful ones (saving keeps a copy, since Meta links expire) → tag / note →
**Make our version** for a client: a draft post + a video script in the client's own brand, in Creative Studio.

## Costs (approximate)

Google Maps scrape $3–4 per 1,000 leads (Apify). Demo website about 5 cents. Email verification fractions of a cent.
AI research 1–3 cents per lead (up to 100 leads a batch; included in the batch cost estimate). Conference discovery 5–10 cents per batch. Creative Studio max $5 per month plan.
Ad pulls about $0.006 per ad. Reels free. Anything paid shows its cost before you confirm.

## Troubleshooting

- **Batch failed** — open it; the reason is shown in the red box on the batch page and on each lead ("last error"). Fix the cause, then
  **Re-run**. If the error mentions OpenAI ("API key expired" / "insufficient quota"), the OpenAI key needs replacing
  or topping up — ask the admin.
- **Build website did nothing** — wait 1–2 minutes and refresh. If the lead shows a "last error" or "skipped" note,
  it explains why (for example a missing niche: set the lead's niche, then Build again).
- **No Build button** — the lead is an exhibitor or closure lead (they never get a website).
- **Email won't send** — check a mailbox is connected and tested on [Email](/email-accounts), the lead has a verified
  email, and sending is not paused.
- **Replies not showing** — click **Sync replies** in [Inbox](/inbox).
- **A batch of junk results** — make sure the source button matches what you want (Google Maps vs Conference
  exhibitors vs WARN / SEC).
- **Assistant voice not working** — use Chrome. Allow the microphone when Chrome asks (choose "Allow on every visit").
  If you blocked it: click the icon left of the web address → Microphone → Allow, then reload.
`.trim();
