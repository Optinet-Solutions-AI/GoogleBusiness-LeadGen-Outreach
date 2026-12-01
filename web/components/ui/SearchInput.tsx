"use client";

/**
 * ui/SearchInput.tsx — debounced text filter that sets ?<param>= on a list page
 * while preserving sibling params. Display-only; navigates ~300ms after typing.
 *
 * Inputs:  value (current term), param (default "q"), placeholder, basePath, current.
 * Outputs: router.push to the next URL after the debounce.
 * Used by: dashboard list pages via <FilterBar>.
 */
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { buildFilterUrl } from "@/lib/url-params";

export function SearchInput({
  value,
  param = "q",
  placeholder = "Search…",
  basePath,
  current,
  autoFocus,
  onBlurEmpty,
}: {
  value: string;
  param?: string;
  placeholder?: string;
  basePath: string;
  current: Record<string, string | undefined>;
  /** Focus the box when it appears (an icon that opens into a search box). */
  autoFocus?: boolean;
  /** Called when the box loses focus while empty (the icon can fold it away again). */
  onBlurEmpty?: () => void;
}) {
  const router = useRouter();
  const [text, setText] = useState(value);

  // Always hold the freshest nav context so the debounced push never uses a
  // stale current/basePath (which would clobber a sibling filter changed
  // mid-debounce). Updated after every render, before the 300ms timer fires.
  const ctx = useRef({ current, basePath, param });
  useEffect(() => {
    ctx.current = { current, basePath, param };
  });

  // Resync the box when the URL-provided value changes (back/forward, clear
  // filters) — without firing a navigation.
  useEffect(() => {
    setText(value);
  }, [value]);

  // Debounced navigate — only when the typed text differs from the URL value,
  // which also skips the initial mount and the resync above (no nav loop).
  useEffect(() => {
    if (text === value) return;
    const id = setTimeout(() => {
      const { current: cur, basePath: bp, param: p } = ctx.current;
      router.push(buildFilterUrl(bp, cur, { [p]: text.trim() || undefined }));
    }, 300);
    return () => clearTimeout(id);
    // Intentionally keyed on [text, value] only; ctx.current carries fresh nav state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, value]);

  return (
    <div className="relative inline-flex items-center">
      <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-ink-subtle" aria-hidden />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoFocus={autoFocus}
        onBlur={() => {
          if (!text.trim()) onBlurEmpty?.();
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="rounded-md border border-rule bg-surface pl-8 pr-3 py-1.5 text-[12px] text-ink placeholder:text-ink-subtle hover:border-rule-strong focus:border-action min-w-[180px]"
      />
    </div>
  );
}
