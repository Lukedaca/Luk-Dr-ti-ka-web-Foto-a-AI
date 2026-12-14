import { issueVoiceConsent } from "./_lib/voice-consent.mjs";
import { canUseGeminiTts } from "../../src/lib/tenant-policy.mjs";

const reply = (status, data) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export default async function voiceConsent(req) {
  if (req.method !== "POST") return reply(405, {});
  const origin = req.headers.get("origin");
  if (origin !== new URL(req.url).origin || !req.headers.get("content-type")?.startsWith("application/json")) {
    return reply(403, {});
  }
  const body = await req.json().catch(() => null);
  if (body?.activated !== true || !canUseGeminiTts(undefined, "Dobrý den", "visitor", true)) return reply(403, {});
  const receipt = issueVoiceConsent(origin);
  return receipt && process.env.GEMINI_API_KEY?.trim() ? reply(200, receipt) : reply(503, {});
}
