// Netlify Scheduled Function: každé pondělí 05:00 UTC (06:00/07:00 Praha).
// Sečte anonymní události za posledních 7 dokončených UTC dní a pošle přehled e-mailem
// přes Resend; bez jeho konfigurace použije původní Gmail SMTP. Čte jen event log
// statistiky; text konverzací se neukládá, takže tu není co číst.
// Ručně jde spustit v Netlify (Functions → agent-weekly-digest → Run now).

import { aggregateWeek, buildDigestHtml, lastNDays } from "../../src/lib/agent-analytics.mjs";
import { listAnalyticsEvents } from "./_lib/agent-analytics-store.mjs";
import { sendEmail } from "./_lib/alert-sender.mjs";

const formatDay = (iso) => `${Number(iso.slice(8, 10))}. ${Number(iso.slice(5, 7))}. ${iso.slice(0, 4)}`;

async function sendDigest(subject, html) {
  const apiKey = process.env.AGENT_DIGEST_RESEND_API_KEY;
  if (!apiKey) return sendEmail(subject, html);
  const to = (process.env.AGENT_DIGEST_TO || '').split(',').map((value) => value.trim()).filter(Boolean);
  const from = process.env.AGENT_DIGEST_FROM;
  if (!to.length || !from) return { sent: false };
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to, subject, html }),
  });
  return { sent: response.ok };
}

export default async () => {
  const days = lastNDays(7);
  const range = `${formatDay(days[days.length - 1])} – ${formatDay(days[0])} (UTC)`;
  const week = aggregateWeek(await listAnalyticsEvents(days));

  let mail = null;
  try {
    mail = await sendDigest(
      `[lukasdrsticka-ai-and-foto.com] Týdenní přehled agenta (${range})`,
      buildDigestHtml({ range, week }),
    );
  } catch (err) {
    console.error("[agent-weekly-digest] sendEmail failed:", err.message);
  }

  const summary = {
    emailed: Boolean(mail && mail.sent),
    conversations: week.conversations,
    userMessages: week.userMessages,
    chatErrors: week.chatErrorCount,
  };
  console.info("[agent-weekly-digest]", summary);
  return new Response(JSON.stringify({ ok: summary.emailed, range, ...summary }), {
    status: summary.emailed ? 200 : 503,
    headers: { "Content-Type": "application/json" },
  });
};

export const config = {
  schedule: "0 5 * * 1",
};
