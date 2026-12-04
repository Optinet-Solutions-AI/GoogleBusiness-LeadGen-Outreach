/**
 * ChannelLine.tsx — one line under a funnel: how many businesses we reached on each channel.
 *
 * Inputs:  analytics.by_channel (email, contact form, AI call, DM, text)
 * Outputs: "Contacted by: Email 3 · Contact form 1 · AI call 0 · DM 0" (Text shows only when above 0)
 * Used by: app/(dashboard)/page.tsx, app/(dashboard)/analytics/page.tsx
 */

interface Props {
  channels: { key: string; label: string; count: number }[];
}

export function ChannelLine({ channels }: Props) {
  const shown = channels.filter((c) => c.key !== "sms" || c.count > 0);
  return (
    <p className="text-[12px] text-ink-muted mt-2">
      <span className="font-semibold text-ink">Contacted by:</span>{" "}
      {shown.map((c, i) => (
        <span key={c.key}>
          {i > 0 && " · "}
          {c.label} <span className="mono-num">{c.count}</span>
        </span>
      ))}
    </p>
  );
}
