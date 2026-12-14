// DataPolicy endpoint for Lukáš Drštička personal portfolio.
// Returns active tenant policy, visitor memory policy and compliance details.

import corePackage from "../../vendor/framemind-solution/package.json" with { type: "json" };
import {
  createPersonalPortfolioTenantPolicy,
  canUseManagedChat,
  canUseGeminiTts,
  createPersonalPortfolioProviderRegister,
} from "./_lib/tenant-policy.mjs";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

export default async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const tenant = createPersonalPortfolioTenantPolicy();
  const providers = createPersonalPortfolioProviderRegister();

  return new Response(
    JSON.stringify({
      coreVersion: corePackage.version,
      tenantId: tenant.tenantId,
      domain: tenant.domain,
      processingMode: tenant.processingMode,
      chatFallback: { active: canUseManagedChat() && Boolean(
        process.env.GEMMA_API_KEY || process.env.Gemma_API_Key || process.env.Gemma_Key ||
        process.env.GEMINI_API_KEY || process.env.Gemini || process.env.GEMINI
      ) },
      dataMode: tenant.dataMode,
      visitorMemory: {
        enabled: tenant.retention.visitorMemory && canUseManagedChat() &&
          Boolean(process.env.UPSTASH_REDIS_URL && process.env.UPSTASH_REDIS_TOKEN),
        ttlDays: 180,
        consentRequired: true,
        optInOnly: true,
        redaction: "fixed-topic-only",
      },
      voice: {
        enabled: canUseGeminiTts() && Boolean(process.env.GEMINI_API_KEY?.trim()) &&
          (process.env.FRAMEMIND_VOICE_CONSENT_SECRET?.trim().length || 0) >= 32,
        mode: tenant.voice.mode,
        provider: tenant.voice.provider || "local",
        locales: tenant.voice.locales,
      },
      providers,
    }),
    {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    },
  );
};
