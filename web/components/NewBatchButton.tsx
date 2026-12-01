"use client";

/**
 * NewBatchButton.tsx — top-right primary action on the Batches page: "Find leads", and beside it a small ✨ button
 * that opens "Describe it" (say the search in words, or pick a ready-made mission) in a side panel (1 Dec 2026,
 * operator: the Describe box on the page was confusing; "put it in + if they want").
 *
 * Inputs:  none
 * Outputs: the Find leads form (NewBatchModal) in place; the Describe it side panel (DescribeBox)
 * Used by: app/(dashboard)/batches/page.tsx
 */

import { useState } from "react";
import { Plus, Sparkles } from "lucide-react";
import { NewBatchModal } from "./NewBatchModal";
import { Button } from "@/components/ui/Button";
import { SidePanel } from "@/components/ui/SidePanel";
import { DescribeBox } from "@/components/batches/DescribeBox";

export function NewBatchButton() {
  const [open, setOpen] = useState(false);
  const [describe, setDescribe] = useState(false);
  return (
    <>
      <div className="flex items-stretch">
        <Button variant="dark" className="group rounded-r-none" data-tour="new-batch" onClick={() => setOpen(true)}>
          <Plus className="transition-transform group-hover:rotate-90" strokeWidth={2.25} />
          Find leads
        </Button>
        <Button
          variant="dark"
          className="rounded-l-none border-l border-white/15 px-2.5"
          onClick={() => setDescribe(true)}
          title="Describe it in words"
          aria-label="Describe it in words"
        >
          <Sparkles strokeWidth={2.25} />
        </Button>
      </div>
      {open && <NewBatchModal onClose={() => setOpen(false)} />}
      <SidePanel open={describe} title="Describe it" onClose={() => setDescribe(false)} width={480}>
        <DescribeBox bare />
      </SidePanel>
    </>
  );
}
