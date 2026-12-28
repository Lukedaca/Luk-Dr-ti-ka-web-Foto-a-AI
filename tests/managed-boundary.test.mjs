import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { issueVoiceConsent, verifyVoiceConsent } from '../netlify/functions/_lib/voice-consent.mjs';
import voiceConsent from '../netlify/functions/voice-consent.mjs';
import { handler as tts } from '../netlify/functions/tts.js';
import stream from '../netlify/functions/tts-stream.mjs';
import policy from '../netlify/functions/data-policy.mjs';
import tour from '../netlify/functions/tour.mjs';
import { normalizeForSpeech } from '../src/lib/speech-text.mjs';
import { updateVisitorMemory, buildMemoryContext } from '../netlify/functions/_lib/visitor-memory.mjs';
import manageMemory from '../netlify/functions/visitor-memory.mjs';

const origin = 'https://lukasdrsticka-ai-and-foto.com';
const header = 'x-framemind-voice-consent';
const headers = { origin, 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (desktop)' };
const post = (name, body, extra) => new Request(origin + '/.netlify/functions/' + name,
  { method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(body) });

function configure(t) {
  const saved = process.env;
  process.env = {
    LUKAS_PROCESSING_MODE: 'managed',
    LUKAS_VOICE_ENABLED: '1', LUKAS_VOICE_PROVIDER: 'gemini',
    FRAMEMIND_MANAGED_LLM_ENABLED: '1', FRAMEMIND_MANAGED_LLM_PROVIDER: 'gemini',
    FRAMEMIND_GEMINI_FALLBACK_ENABLED: '1',
    FRAMEMIND_GEMINI_COMPLIANCE_VERIFIED: '1',
    FRAMEMIND_GEMINI_VERIFIED_AT: '2026-09-25',
    FRAMEMIND_GEMINI_DOCUMENTATION_URL: 'https://example.org/test',
    FRAMEMIND_VOICE_CONSENT_SECRET: randomBytes(32).toString('hex'),
    GEMINI_API_KEY: 'test-only',
  };
  t.after(() => { process.env = saved; });
  return t.mock.method(globalThis, 'fetch', async () => new Response(null, {status:503}));
}

test('voice activation is short lived and scoped to the exact site', async t => {
  configure(t);
  const now = Date.now();
  const {token} = issueVoiceConsent(origin, now);
  assert.ok(verifyVoiceConsent(origin, token, now + 299999));
  assert.equal(verifyVoiceConsent(origin, token, now + 300000), false);
  assert.equal(verifyVoiceConsent(origin, token + 'x', now), false);
  assert.equal(verifyVoiceConsent('https://www.lukasdrsticka-ai-and-foto.com', token, now), false);
  assert.equal(issueVoiceConsent(origin + '.example.org'), null);
  assert.equal((await voiceConsent(post('voice-consent', {activated:false}))).status, 403);
  process.env.FRAMEMIND_VOICE_CONSENT_SECRET = 'short';
  assert.equal(issueVoiceConsent(origin), null);
  assert.equal(verifyVoiceConsent(origin, token, now), false);
});

test('both TTS paths check activation, raw data and policy before speaking Czech', async t => {
  const upstream = configure(t);
  const res = await voiceConsent(post('voice-consent', {activated:true}));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const { token } = await res.json();
  const both = async (text, receipt) => {
    const extra = receipt ? { [header]:receipt } : {};
    const one = await tts({httpMethod:'POST', headers:{...headers,...extra}, body:JSON.stringify({text})});
    const live = await stream(post('tts-stream', {text}, extra));
    return [one.statusCode, live.status];
  };
  assert.deepEqual(await both('Dobrý den'), [403,403]);
  assert.ok((await both('Kontakt je klient@example.org', token)).every(code => code >= 400 && code < 500));
  process.env.LUKAS_PROCESSING_MODE = 'strict';
  assert.deepEqual(await both('Dobrý den', token), [403,403]);
  assert.equal(upstream.mock.callCount(), 0);
  process.env.LUKAS_PROCESSING_MODE = 'managed';
  const phrase = 'Po–Pá od devíti';
  assert.deepEqual(await both(phrase, token), [502,502]);
  assert.ok(upstream.mock.callCount() >= 2);
  for (const {arguments: [,init]} of upstream.mock.calls) assert.match(init.body, /od pondělí do pátku/);
  assert.equal(normalizeForSpeech(phrase,'en-US'), phrase);
});

test('strict mode prevents provider calls even with a complete provider profile', async t => {
  const upstream = configure(t);
  // Čtení vlastního webu není odeslání dotazu: počítá se jen to, co jde poskytovateli.
  const provider = () => upstream.mock.calls.filter(({arguments: [url]}) => new URL(url).origin !== origin);
  const {default:chat} = await import('../netlify/functions/chat.mjs');
  const question = {role:'user', content:'Jakou barvu má autobus na Mars?'};
  const active = async () => (await (await policy(new Request(origin))).json()).chatFallback.active;
  assert.equal(await active(), true);
  process.env.LUKAS_PROCESSING_MODE = 'strict';
  assert.equal(await active(), false);
  const reply = await chat(post('chat',{messages:[question]}));
  assert.equal(reply.status, 200);
  assert.ok((await reply.text()).length);
  assert.equal((await (await tour(post('tour', {lang:'cs'}))).json()).source,'fallback');
  assert.equal((await voiceConsent(post('voice-consent', {activated:true}))).status,403);
  assert.equal(provider().length,0);
  process.env.LUKAS_PROCESSING_MODE = 'managed';
  const sensitive = {role:'user',content:'Moje diagnóza je migréna.'};
  await (await chat(post('chat',{messages:[sensitive]}))).text();
  assert.equal(provider().length,0);
  await (await chat(post('chat',{messages:[{role:'user',content:'NEPOSILAT_HISTORII'},question]}))).text();
  assert.ok(provider().length>0);
  for (const {arguments: [,init]} of provider()) assert.doesNotMatch(init.body, /NEPOSILAT_HISTORII/);
  // Vlastní web dostane jen obyčejné čtení stránky, nikdy text návštěvníka.
  for (const {arguments: [url,init]} of upstream.mock.calls) if (new URL(url).origin === origin) assert.equal(init.body, undefined);
});

test('opt-in memory saves only fixed topics and confirms successful deletion', async t => {
  const upstream = configure(t);
  process.env.UPSTASH_REDIS_URL = 'https://storage.example.org';
  process.env.UPSTASH_REDIS_TOKEN = 'test-only';
  const visitorId = 'synthetic-visitor';
  const request = () => post('visitor-memory', {action:'delete', visitor_id:visitorId});
  assert.equal((await manageMemory(request())).status,503);
  upstream.mock.mockImplementation(async (_url, init) => {
    const [cmd] = JSON.parse(init.body);
    return Response.json({result: cmd === 'SET' ? 'OK' : 1});
  });
  const memory = await updateVisitorMemory({visitorId,
    messages:[{role:'user', content:'Ceny pro paní Ukázkovou'}], mode:'talk',
    existing:{summary:'Legacy private text',preferences:{private:'private'}},
  });
  assert.match(buildMemoryContext(memory), /Ceny focení/);
  const command = JSON.parse(upstream.mock.calls.at(-1).arguments[1].body);
  assert.equal(command.at(-1),'XX');
  assert.doesNotMatch(command[2], /Ukázkovou|private/);
  assert.equal((await (await manageMemory(request())).json()).deleted,true);
});
