# Message a business on Facebook or Instagram (by hand)

**Owner code:** `web/lib/leads/social-handoff.ts` (pure rules + tests), `web/lib/leads/social-handoff-load.ts`,
`app/api/leads/[id]/dm` (GET what to paste, POST "Mark as sent"), `components/AssistedDmPanel.tsx`,
`components/leads/SocialDmModal.tsx`. Operator decision: 1 Dec 2026.

## What it's for

Some local businesses live on Facebook or Instagram: no email we can use, no website or contact form of their own.
For those, the app writes the message, opens their page, and a person pastes and sends it. **Never automated, never a
bot:** Meta blocks automated cold messages and we never get around that.

## When it shows

The **Message on Facebook / Instagram** helper shows for a lead when either:

1. Its web address *is* a social page (the scraper found only a Facebook / Instagram / … page): shown as before, or
2. It has **no usable email** (none, or a bad address), **no website or contact page of its own** (so no contact
   form), and we know a **Facebook or Instagram page**, from (in this order) its web address, its contact page,
   AI Lookup's "Social" line (unless you pressed Remove on it), or the contact sources.

Never for a lead that unsubscribed / asked not to be contacted / is closed. Share links, posts, groups, logins and the
Facebook / Instagram homepage are never taken for their page.

## Where

- **Lead page:** under the Contact card.
- **Leads list:** the speech-bubble button in the **Reach out** column opens the same helper in a window.
- The older **Social** worklist (`/social`) and the Inbox thread work as before.

## Steps

1. Read the message. It is the **Send email window's ready-made email** for the lead's offer (New website, Website
   redesign, AI voice agent, …) as plain text, without the email sign-off or "reply to this email" lines. Edit it if you
   like.
2. **Copy message**, then **Open their Facebook / Instagram** (new tab), paste it into their messages and send it
   yourself, from the team's own account.
3. Back in the app, press **Mark as sent**. This records a `dm_sent` event (the message and the page) and moves a lead
   that wasn't contacted yet to **Outreached** (CRM stage event too). Nothing is sent by the app.

## Notes

- Free: no paid call anywhere in this flow.
- Replies come in on Facebook / Instagram, not the Inbox. Note them on the lead (CRM side panel) or move its stage.
