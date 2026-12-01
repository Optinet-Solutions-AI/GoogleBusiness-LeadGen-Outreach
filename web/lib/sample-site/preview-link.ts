/**
 * sample-site/preview-link.ts — the link our dashboard uses to open a sample site, so our own visits are never counted.
 * Pure (safe in client components).
 *
 * Inputs:  a demo / sample address (leads.demo_url)
 * Outputs: previewHref(url) → the same address ending in #rateup-preview
 * Used by: app/(dashboard)/leads/[id]/page.tsx, components/LeadsTable.tsx, components/BatchLeadsTables.tsx,
 *          components/crm/CrmLeadPanel.tsx (every "open the demo" link)
 *
 * The sample's bar (lib/sample-site/bar.ts) sees the mark, remembers that browser in the sample's own storage and never
 * counts it again, even when later opened without the mark.
 */

export const PREVIEW_HASH = "#rateup-preview";

export function previewHref(url: string): string {
  const u = url.trim();
  if (!u) return u;
  const at = u.indexOf("#");
  return `${at === -1 ? u : u.slice(0, at)}${PREVIEW_HASH}`;
}
