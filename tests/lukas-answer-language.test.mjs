import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLukasEngine } from '../src/config/lukas.mjs';
import { isForeignQuestion, isReadyLocalAnswer } from '../src/js/lukas-answer-language.mjs';

const ask = (text) => createLukasEngine().respond({ text });

test('česká odpověď jádra se ukáže hned', async () => {
  for (const q of ['Kolik stojí focení?', 'Fotíš zápasy?', 'ahoj']) {
    const r = await ask(q);
    assert.equal(r.reason, 'known', q);
    assert.equal(isReadyLocalAnswer(r), true, q);
  }
});

test('cizí dotaz, který jádro zná jen česky, není hotová odpověď', async () => {
  const r = await ask('Contact');
  assert.equal(r.reason, 'known');
  assert.equal(isReadyLocalAnswer(r), false);
  assert.equal(isForeignQuestion(r), true);
});

test('odmítnutí nebezpečného dotazu platí v každém jazyce', () => {
  assert.equal(isReadyLocalAnswer({ reason: 'known', intent: 'safety_refusal', text: 'x', translationMode: 'needs-verified-translation' }), true);
});

test('prohlížeč i server se ptají jádra dřív než hotových vět', () => {
  const client = readFileSync(new URL('../src/js/chatbot.js', import.meta.url), 'utf8');
  assert.match(client, /isReadyLocalAnswer\(localResult\)/);
  const server = readFileSync(new URL('../netlify/functions/chat.mjs', import.meta.url), 'utf8');
  const flow = server.slice(server.indexOf('async function streamLLMResponse'));
  const core = flow.indexOf('isReadyLocalAnswer(');
  assert.ok(core > 0 && core < flow.indexOf('buildFastPathResponse('));
});
