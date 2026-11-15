// Anonymní statistika agenta: widget sem posílá typ události, kód z pevného seznamu
// a cestu stránky. Text dotazu, jméno, e-mail, IP adresa ani identifikátor návštěvníka
// se nepřijímají ani neukládají — co není v allowlistu, buildAnalyticsEvent zahodí.
// Agregaci dělá týdenní přehled (agent-weekly-digest.mjs).

import { runSecurityChecks } from "./_lib/security.mjs";
import { recordAnalyticsEvent } from "./_lib/agent-analytics-store.mjs";
import { buildAnalyticsEvent } from "../../src/lib/agent-analytics.mjs";

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 30;
const MAX_BODY_LENGTH = 600;

// IP slouží jen k okamžitému omezení počtu požadavků v paměti instance,
// do události se nezapisuje.
const buckets = new Map();
function isRateLimited(ip) {
  const now = Date.now();
  const hits = (buckets.get(ip) || []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  const limited = hits.length >= RATE_LIMIT_MAX;
  if (!limited) hits.push(now);
  buckets.set(ip, hits);
  if (buckets.size > 2000) {
    for (const [key, value] of buckets) {
      if (value.every((t) => now - t >= RATE_LIMIT_WINDOW_MS)) buckets.delete(key);
    }
  }
  return limited;
}

const empty = (status) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

export default async (req) => {
  if (req.method !== "POST") return empty(405);

  let body;
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY_LENGTH) return empty(400);
    body = JSON.parse(raw);
  } catch {
    return empty(400);
  }

  const security = await runSecurityChecks(req, body, { requireTurnstile: false, checkInjection: false });
  if (!security.ok) return empty(security.silent ? 204 : security.status || 403);
  if (isRateLimited(security.ip || "unknown")) return empty(429);

  const event = buildAnalyticsEvent(body);
  if (!event) return empty(400);
  await recordAnalyticsEvent(event);
  return empty(204);
};
