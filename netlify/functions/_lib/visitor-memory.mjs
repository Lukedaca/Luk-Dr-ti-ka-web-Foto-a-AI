// Opt-in visitor memory.
// Only predefined topics and chat modes may outlive the page.
import { classifyQuestionTopic, QUESTION_TOPIC_LABELS } from "../../../src/lib/agent-analytics.mjs";

import {
  createPersonalPortfolioDataPolicy,
  createPersonalPortfolioTenantPolicy,
  LOCAL_MEMORY_PROVIDER_ID,
} from "./tenant-policy.mjs";

const VISITOR_TTL_DAYS = 180;
const VISITOR_KEY_PREFIX = "visitor:";
const VISITOR_ID_RE = /^[a-zA-Z0-9_-]{8,96}$/;

function getUpstashConfig() {
  const url = process.env.UPSTASH_REDIS_URL;
  const token = process.env.UPSTASH_REDIS_TOKEN;
  if (!url || !token) return null;
  return { url, token };
}

async function upstashCommand(command) {
  const config = getUpstashConfig();
  if (!config) return null;
  try {
    const response = await fetch(config.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data.result;
  } catch (err) {
    return null;
  }
}

function normalizeVisitorId(visitorId) {
  const value = String(visitorId || "").trim().slice(0, 96);
  return VISITOR_ID_RE.test(value) ? value : "";
}

function visitorKey(visitorId) {
  const id = normalizeVisitorId(visitorId);
  return id ? `${VISITOR_KEY_PREFIX}${id}` : "";
}

const knownTopics = new Set(Object.values(QUESTION_TOPIC_LABELS));
const safeMode = (mode) => ["talk", "think", "build"].includes(mode) ? mode : "talk";

async function getVisitorMemory(visitorId) {
  const key = visitorKey(visitorId);
  if (!key) return null;
  const raw = await upstashCommand(["GET", key]);
  if (!raw || typeof raw !== "string") return null;
  try {
    return JSON.parse(raw);
  } catch (err) {
    return null;
  }
}

async function saveVisitorMemory(visitorId, memory, exists) {
  const key = visitorKey(visitorId);
  if (!key) return null;

  const tenant = createPersonalPortfolioTenantPolicy();
  if (tenant.processingMode !== "managed" || !knownTopics.has(memory?.summary)) return null;
  const policy = createPersonalPortfolioDataPolicy();
  const auth = policy.authorizeEgress({
    tenantId: tenant.tenantId,
    audience: "general",
    provider: LOCAL_MEMORY_PROVIDER_ID,
    purpose: "visitor-memory",
    dataClass: "visitor-content",
    processingMode: tenant.processingMode,
  });

  if (!auth.allowed) {
    console.warn("Visitor memory save rejected by DataPolicy:", auth.reason);
    return null;
  }

  // A concurrent deletion must not be undone by a late update of an existing profile.
  const result = await upstashCommand(["SET", key, JSON.stringify(memory), "EX",
    VISITOR_TTL_DAYS * 86400, exists ? "XX" : "NX"]);
  return result === "OK" ? memory : null;
}

async function deleteVisitorMemory(visitorId) {
  const key = visitorKey(visitorId);
  if (!key) return false;
  const deleted = await upstashCommand(["DEL", key]);
  return deleted === 1 || deleted === 0;
}

function buildMemorySummary({ messages }) {
  const question = Array.isArray(messages) ? messages.findLast((m) => m?.role === "user") : null;
  const topic = classifyQuestionTopic(question?.content);
  return topic ? QUESTION_TOPIC_LABELS[topic] : "";
}

function buildMemoryContext(memory) {
  // Ignore legacy free-text summaries, even when the visitor opted in.
  if (!knownTopics.has(memory?.summary)) return "";
  return [
    "OPT-IN PAMET NAVSTEVNIKA:",
    "- Navstevnik souhlasil s ulozenim kratkeho souhrnu pro kontinuitu.",
    "- Pouzij ji jen pro lepsi navazani, nikdy ji nezminuj jako sledovani.",
    `- Téma: ${memory.summary}`,
    `- Posledni rezim: ${safeMode(memory.preferences?.last_mode)}`,
  ].filter(Boolean).join("\n");
}

async function updateVisitorMemory({ visitorId, messages, mode, existing }) {
  const id = normalizeVisitorId(visitorId);
  if (!id) return null;

  const now = new Date().toISOString();
  const summary = buildMemorySummary({ messages });
  if (!summary) return null;
  const next = {
    first_seen: Number.isFinite(Date.parse(existing?.first_seen)) ? new Date(existing.first_seen).toISOString() : now,
    last_seen: now,
    consent_at: Number.isFinite(Date.parse(existing?.consent_at)) ? new Date(existing.consent_at).toISOString() : now,
    message_count: Number(existing?.message_count || 0) + 1,
    summary,
    preferences: { last_mode: safeMode(mode) },
  };

  return saveVisitorMemory(id, next, !!existing);
}

export {
  VISITOR_TTL_DAYS,
  normalizeVisitorId,
  getVisitorMemory,
  saveVisitorMemory,
  deleteVisitorMemory,
  updateVisitorMemory,
  buildMemorySummary,
  buildMemoryContext,
};
