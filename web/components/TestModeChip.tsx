/**
 * TestModeChip.tsx — the small "Test mode" / "Live" chip with its switch, on every dashboard page (30 Nov 2026).
 *
 * Inputs:  the setting as the server read it ({ on, contacts }); POST /api/test-mode { action: "set", on }
 * Outputs: the chip, an (i) with what Test mode does, and a warning window (Proceed / Cancel) before either switch
 * Used by: components/TestModeBanner.tsx (the server wrapper; the layout puts it in the top bar beside the bell)
 *
 * Operator decision (30 Nov 2026): a switch in the app with a simple confirm. Dumb: the server saves and reports.
 */
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FlaskConical, Radio } from "lucide-react";
import { cx } from "@/lib/cx";
import { fetchJson } from "@/lib/fetch-json";
import { switchText, testModeInfo } from "@/lib/test-mode-rules";
import { toast } from "@/components/ui/toast-store";
import { InfoTip } from "@/components/ui/InfoTip";
import { ConfirmModal } from "@/components/ui/ConfirmModal";

/** `top` (1 Dec 2026): the chip in the top bar beside the bell; `nav`: a full-width row (a menu); `page`: above a page. */
export function TestModeChip({ on: serverOn, contacts, placement = "page" }: { on: boolean; contacts: number; placement?: "page" | "nav" | "top" }) {
  const router = useRouter();
  // What the switch just saved shows at once; the server's (fresh) read takes over whenever the page loads again.
  const [on, setOn] = useState(serverOn);
  useEffect(() => setOn(serverOn), [serverOn]);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const next = !on;
  const text = switchText(next);

  async function flip() {
    setBusy(true);
    const r = await fetchJson<{ on: boolean }>("/api/test-mode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "set", on: next }),
    });
    setBusy(false);
    setAsking(false);
    if (!r.success) {
      toast.warning(r.error);
      return;
    }
    setOn(r.data.on);
    toast.success(r.data.on ? "Test mode is on." : "Live: sends now reach real businesses.");
    router.refresh();
  }

  const Icon = on ? FlaskConical : Radio;
  return (
    <div className={placement === "page" ? "flex justify-end px-6 pt-3 lg:px-10" : ""}>
      <div
        role="status"
        className={cx(
          "flex items-center gap-2 border text-[12px] font-semibold",
          placement === "nav" ? "w-full rounded-lg px-3 py-2" : "inline-flex rounded-full py-1 pl-2.5 pr-2",
          on ? "border-action/30 bg-action/10 text-action" : "border-warning/40 bg-warning-soft text-ink",
        )}
      >
        <Icon className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
        {/* In the top bar on a phone: icon + switch only, so the page title keeps its room. */}
        <span className={placement === "nav" ? "flex-1" : placement === "top" ? "hidden sm:inline" : ""}>{on ? "Test mode" : "Live"}</span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={on ? "Test mode is on. Switch to live" : "Live. Switch Test mode on"}
          onClick={() => setAsking(true)}
          className={cx("relative h-4 w-7 rounded-full transition-colors", on ? "bg-action" : "bg-ink-subtle")}
        >
          <span className={cx("absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all", on ? "left-3.5" : "left-0.5")} />
        </button>
        <InfoTip side={placement === "top" ? "left" : "right"} label="About Test mode">
          {testModeInfo(on, contacts)}{" "}
          <Link href="/test-list" className="font-semibold text-action hover:underline">
            Open the test list
          </Link>
        </InfoTip>
      </div>
      <ConfirmModal
        open={asking}
        title={text.title}
        body={text.body}
        confirm={text.confirm}
        tone={next ? "normal" : "warning"}
        busy={busy}
        onConfirm={() => void flip()}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}
