/**
 * services/telegram.ts — post one message to the team's Telegram group through a bot (1 Dec 2026).
 *
 * Inputs:  TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID; the message (Telegram HTML)
 * Outputs: { sent: true } or { sent: false, reason }; never throws
 * Used by: lib/alerts/notify.ts
 *
 * Free. Unset token or chat id = off (reason "not_configured"). The token is a secret: it is never logged.
 */
import "@/lib/server-guard";
import { env } from "@/lib/config";
import { getLogger } from "@/lib/logger";
import { retry } from "@/lib/retry";

const log = getLogger("telegram");

export function telegramConfigured(): boolean {
  return !!env.TELEGRAM_BOT_TOKEN.trim() && !!env.TELEGRAM_CHAT_ID.trim();
}

class Permanent extends Error {}

export async function sendTelegram(html: string): Promise<{ sent: true } | { sent: false; reason: string }> {
  if (!telegramConfigured()) return { sent: false, reason: "not_configured" };
  const started = Date.now();
  try {
    await retry(
      async () => {
        const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN.trim()}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID.trim(), text: html, parse_mode: "HTML", disable_web_page_preview: true }),
          signal: AbortSignal.timeout(10_000),
        });
        if (res.ok) return;
        const why = `telegram ${res.status}`;
        // 4xx (bad token, bot not in the group, bad chat id) won't fix itself; 429 / 5xx are retried.
        if (res.status >= 400 && res.status < 500 && res.status !== 429) throw new Permanent(why);
        throw new Error(why);
      },
      { maxAttempts: 3, initialMs: 1000, retryOn: (e) => !(e instanceof Permanent) },
    );
    log.info({ ms: Date.now() - started }, "telegram.sent");
    return { sent: true };
  } catch (err) {
    const reason = String(err instanceof Error ? err.message : err).slice(0, 120);
    log.warn({ ms: Date.now() - started, reason }, "telegram.failed");
    return { sent: false, reason };
  }
}
