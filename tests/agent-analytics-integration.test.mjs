import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

test('formulář započítá jen úspěšně odeslanou poptávku, bez údajů klienta', async () => {
  const source = await readFile(new URL('../src/js/chatbot.js', import.meta.url), 'utf8');
  const start = source.indexOf('  function chatbotPostAgentForm(');
  const end = source.indexOf('  // ===== Engine:', start);
  assert.ok(start >= 0 && end > start);
  for (const outcome of ['success', 'http_error', 'offline']) {
    const events = [];
    const send = runInNewContext(`${source.slice(start, end)}; chatbotPostAgentForm`, {
      URLSearchParams,
      CHATBOT_AGENT_FORM_NAME: 'test-form',
      CHATBOT_AGENT_FORM_URL: '/',
      fetch: async () => {
        if (outcome === 'offline') throw new Error('offline');
        return { ok: outcome === 'success' };
      },
      chatbotTrack: (...args) => events.push(args),
      console: { warn() {} },
    });
    await send('Poptávka', { type: 'send_inquiry', email: 'jana@example.cz', message: 'Soukromý text' });
    assert.deepEqual(events, outcome === 'success' ? [['lead_sent', 'send_inquiry']] : []);
  }
});

test('track endpoint validuje vstup, původ a limit; do úložiště předá jen povolená pole', async () => {
  // Nahrazeno je jen úložiště a bezpečnostní log, aby test nic neodesílal ven.
  const result = await build({
    stdin: {
      contents: `export { default } from './netlify/functions/track.mjs';
        export { events } from './netlify/functions/_lib/agent-analytics-store.mjs';`,
      resolveDir: fileURLToPath(new URL('..', import.meta.url)),
    },
    bundle: true, platform: 'node', format: 'esm', write: false,
    plugins: [{ name: 'local-test-only', setup(builder) {
      builder.onLoad({ filter: /agent-analytics-store\.mjs$/ }, () => ({ contents:
        'export const events = []; export async function recordAnalyticsEvent(event) { events.push(event); return true; }', loader: 'js' }));
      builder.onLoad({ filter: /security-monitor\.mjs$/ }, () => ({ contents:
        'export async function recordEvent() {}', loader: 'js' }));
    } }],
  });
  const { default: handler, events } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
  const request = (body, overrides = {}) => new Request('https://lukasdrsticka.netlify.app/api/track', {
    method: 'POST',
    headers: { origin: 'https://lukasdrsticka.netlify.app', 'user-agent': 'Mozilla/5.0',
      'accept-language': 'cs', 'x-forwarded-for': '203.0.113.1', ...overrides },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  assert.equal((await handler(new Request('https://lukasdrsticka.netlify.app/api/track'))).status, 405);
  assert.equal((await handler(request('{'))).status, 400);
  assert.equal((await handler(request('x'.repeat(601)))).status, 400);
  assert.equal((await handler(request({ type: 'question_topic', name: 'jana@example.cz' }))).status, 400);
  assert.equal((await handler(request({ type: 'page_view' }))).status, 400);
  assert.equal((await handler(request({ type: 'user_message' }, { origin: 'https://cizi.example' }))).status, 403);
  assert.equal((await handler(request({ type: 'question_topic', name: 'ceny',
    text: 'Soukromý text', email: 'jana@example.cz', page: '/fotografovani/?email=jana@example.cz' }))).status, 204);
  assert.equal(events.length, 1);
  assert.deepEqual(Object.keys(events[0]).sort(), ['name', 'page', 'type', 'when']);
  assert.equal(events[0].page, '/fotografovani/');
  assert.doesNotMatch(JSON.stringify(events), /jana@example|Soukromý/);
  for (let i = 0; i < 30; i += 1) {
    assert.equal((await handler(request({ type: 'user_message' }, { 'x-forwarded-for': '203.0.113.2' }))).status, 204);
  }
  assert.equal((await handler(request({ type: 'user_message' }, { 'x-forwarded-for': '203.0.113.2' }))).status, 429);
});

test('statistiky osobního agenta jdou na vlastní server a starý digest se neplánuje', async () => {
  const { createAgentTracker, OWN_ANALYTICS_ENDPOINT } = await import('../src/lib/agent-analytics.mjs');
  const { default: digest, config } = await import('../netlify/functions/agent-weekly-digest.mjs');
  const calls = [];
  const tracker = createAgentTracker({
    endpoint: OWN_ANALYTICS_ENDPOINT,
    getPage: () => '/galerie/sigma-vs-sparta/',
    fetch: (url, init) => { calls.push([url, JSON.parse(init.body)]); },
  });
  tracker.message('Kolik stojí focení? visitor@example.invalid');
  assert.deepEqual(calls, [
    [OWN_ANALYTICS_ENDPOINT, { type: 'conversation_started' }],
    [OWN_ANALYTICS_ENDPOINT, { type: 'user_message' }],
    [OWN_ANALYTICS_ENDPOINT, { type: 'question_topic', name: 'ceny' }],
  ]);
  assert.equal(config.schedule, undefined);
  assert.equal((await digest()).status, 410);
});
