import { createHmac, timingSafeEqual } from "node:crypto";
import { isAllowedOrigin } from "./security.mjs";

const ttl = 300_000;

function signature(origin, expiresAt) {
  const secret = process.env.FRAMEMIND_VOICE_CONSENT_SECRET?.trim();
  if (!secret || secret.length < 32 || !isAllowedOrigin(origin) || new URL(origin).origin !== origin) return null;
  return createHmac("sha256", secret)
    .update(["lukas-tts-v1", origin, expiresAt].join("|"))
    .digest("base64url");
}

export function issueVoiceConsent(origin, now = Date.now()) {
  const expiresAt = now + ttl;
  const mac = signature(origin, expiresAt);
  return mac ? { token: expiresAt + "." + mac, expiresAt } : null;
}

export function verifyVoiceConsent(origin, token, now = Date.now()) {
  const match = /^(\d{13})\.([\w-]{43})$/.exec(token || "");
  if (!match) return false;
  const expiresAt = Number(match[1]);
  if (expiresAt <= now || expiresAt > now + ttl) return false;
  const expected = signature(origin, expiresAt);
  return !!expected && timingSafeEqual(Buffer.from(expected), Buffer.from(match[2]));
}
