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

test('výpadek dat zastaví digest a selhání e-mailu se nehlásí jako úspěch', async () => {
  const result = await build({
    stdin: {
      contents: `export { default, config } from './netlify/functions/agent-weekly-digest.mjs';
        export { state } from '@netlify/blobs';`,
      resolveDir: fileURLToPath(new URL('..', import.meta.url)),
    },
    bundle: true, platform: 'node', format: 'esm', write: false,
    plugins: [{ name: 'local-digest-test', setup(builder) {
      builder.onResolve({ filter: /^@netlify\/blobs$/ }, () => ({ path: 'sdk', namespace: 'test' }));
      builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: `
        export const state = { offline: false, sent: true, calls: 0 };
        export function getStore() { return {
          async list() { if (state.offline) throw new Error('offline'); return { blobs: [] }; }
        }; }`, loader: 'js' }));
      builder.onLoad({ filter: /alert-sender\.mjs$/ }, () => ({ contents: `
        import { state } from '@netlify/blobs';
        export async function sendEmail(subject, html) {
          state.calls++; state.html = html; return { sent: state.sent };
        }`, loader: 'js' }));
    } }],
  });
  const { default: digest, config, state } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
  assert.equal(config.schedule, '0 5 * * 1');
  assert.equal((await digest()).status, 200);
  assert.match(state.html, /UTC/);
  state.sent = false;
  const failure = await digest();
  assert.equal(failure.status, 503);
  assert.equal((await failure.json()).ok, false);
  state.offline = true;
  await assert.rejects(digest, /offline/);
  assert.equal(state.calls, 2, 'při chybě čtení se e-mail vůbec neodesílá');

  // Produkční cesta přes Resend, včetně izolace příjemce od ostatních integrací.
  const originalFetch = globalThis.fetch;
  const keys = ['AGENT_DIGEST_RESEND_API_KEY', 'AGENT_DIGEST_TO', 'AGENT_DIGEST_FROM'];
  const previousEnv = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    process.env.AGENT_DIGEST_RESEND_API_KEY = 'local-test-only';
    process.env.AGENT_DIGEST_TO = 'owner@example.invalid';
    process.env.AGENT_DIGEST_FROM = 'Agent <agent@example.invalid>';
    state.offline = false;
    globalThis.fetch = async (url, init) => {
      assert.equal(url, 'https://api.resend.com/emails');
      const payload = JSON.parse(init.body);
      assert.deepEqual(payload.to, ['owner@example.invalid']);
      assert.equal(payload.from, 'Agent <agent@example.invalid>');
      assert.match(payload.html, /UTC/);
      return { ok: true };
    };
    assert.equal((await digest()).status, 200);
    assert.equal(state.calls, 2, 'Resend nezapíná SMTP upozornění');
    globalThis.fetch = async () => ({ ok: false });
    assert.equal((await digest()).status, 503);
    delete process.env.AGENT_DIGEST_TO;
    globalThis.fetch = async () => { assert.fail('bez příjemce nesmí odejít požadavek'); };
    assert.equal((await digest()).status, 503);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
