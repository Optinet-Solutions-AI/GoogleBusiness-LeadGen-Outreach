/**
 * business-name.ts — the business's own name, without the keywords some Google listings add after a "|" (4 Dec 2026,
 * operator: "it should just be 'Clearly Dirty' then put under it the full Google name": "Clearly Dirty | Window
 * Cleaning Brisbane"). Pure, safe anywhere.
 *
 * Only "|" is cut: a dash can be part of a real name ("A-1 Finchum Heating & Cooling"). The full Google name stays in
 * leads.business_name; this is what we show and say.
 *
 * Inputs:  the Google name
 * Outputs: displayName → "Clearly Dirty"; fullNameIfDifferent → the full name when it was shortened, else null
 * Used by: emails (service-templates, sequence-templates, saved templates), AI calls, sample sites, the lead page,
 *          Leads list and a search's lead table
 */

export function displayName(name: string | null | undefined): string {
  const full = (name ?? "").replace(/\s+/g, " ").trim();
  const first = full.split("|")[0].trim();
  // Never cut down to nothing or a single character ("| Foo", "A | Foo").
  return first.length >= 2 ? first : full;
}

/** The full Google name, when it differs from what we show (to print small under the short one). */
export function fullNameIfDifferent(name: string | null | undefined): string | null {
  const full = (name ?? "").replace(/\s+/g, " ").trim();
  return full && displayName(full) !== full ? full : null;
}
