import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FrameMindEngine,
  GoalWorkflowEngine,
  InPageActionDispatcher,
  querySelectorDeep,
  sha256Hex,
} from '../dist/index.js';

const CATALOG = [
  { id: 'agent-start', label: 'Hybridní agent Start', category: 'agents', priceKc: 4990, features: ['actions'] },
  { id: 'agent-voice', label: 'Hybridní agent Voice & Actions', category: 'agents', priceKc: 7990, features: ['actions', 'voice'] },
  { id: 'agent-custom', label: 'Hybridní agent Custom', category: 'agents', priceKc: 11990, features: ['actions', 'voice', 'calendar', 'crm'] },
  { id: 'sports-regional', label: 'Regional Club', category: 'sports', priceKc: 2990, features: ['actions'] },
  { id: 'sports-plus', label: 'Club Plus', category: 'sports', priceKc: 5990, features: ['actions', 'live_data'] },
];

test('GhostPilot 3.0 verifies DOM mutations, supports React-safe fillField, and rolls back via Undo', () => {
  const dispatcher = new InPageActionDispatcher();
  const events = [];
  const inputEl = {
    tagName: 'INPUT',
    value: 'původní text',
    isConnected: true,
    classList: { add() {}, remove() {} },
    focus() {},
    scrollIntoView() {},
    dispatchEvent(evt) { events.push(evt.type); return true; },
  };
  const detailsEl = {
    tagName: 'DETAILS',
    open: false,
    isConnected: true,
    classList: { add() {}, remove() {} },
    scrollIntoView() {},
    getAttribute() { return null; },
  };
  const scope = {
    document: {
      getElementById(id) {
        if (id === 'note') return inputEl;
        if (id === 'faq-1') return detailsEl;
        return null;
      },
      querySelector() { return null; },
    },
    window: { Event: class { constructor(t) { this.type = t; } } },
  };

  assert.equal(dispatcher.clickElement('#faq-1', { highlight: false, scroll: false }, scope), true);
  assert.equal(detailsEl.open, true);

  assert.equal(dispatcher.fillField('#note', 'nový návrh zadání', { highlight: false, scroll: false }, scope), true);
  assert.equal(inputEl.value, 'nový návrh zadání');
  assert.ok(events.includes('input') && events.includes('change'));

  assert.equal(dispatcher.canUndo(), true);
  assert.equal(dispatcher.getActionHistory().length, 2);
  assert.equal(dispatcher.getActionHistory()[0].verified, true);
  assert.equal(dispatcher.getActionHistory()[1].verified, true);

  const undoFill = dispatcher.undoLastAction();
  assert.equal(undoFill.undone, true);
  assert.equal(inputEl.value, 'původní text');

  const undoDetails = dispatcher.undoLastAction();
  assert.equal(undoDetails.undone, true);
  assert.equal(detailsEl.open, false);
  assert.equal(dispatcher.canUndo(), false);
});

test('querySelectorDeep traverses open Shadow DOM roots', () => {
  const shadowTarget = { id: 'deep-btn', tagName: 'BUTTON' };
  const fakeDoc = {
    querySelector() { return null; },
    querySelectorAll() {
      return [
        { shadowRoot: { querySelector: (sel) => (sel === '#deep-btn' ? shadowTarget : null), querySelectorAll: () => [] } },
      ];
    },
  };
  assert.equal(querySelectorDeep(fakeDoc, '#deep-btn'), shadowTarget);
});

test('GoalWorkflowEngine plans multi-constraint goals with explainable exclusions and live revision', () => {
  const planner = new GoalWorkflowEngine();
  const plan = planner.planGoal('Potřebuji agenta do 8 000 Kč s hlasem a připravit zadání', CATALOG);

  assert.equal(plan.matched.length, 1);
  assert.equal(plan.matched[0].id, 'agent-voice');
  assert.ok(plan.excluded.some((e) => e.option.id === 'agent-custom' && /Nad limitem/i.test(e.reasons[0])));
  assert.ok(plan.excluded.some((e) => e.option.id === 'agent-start' && /hlasový výstup/i.test(e.reasons[0])));
  assert.equal(plan.steps.find((s) => s.kind === 'prefill_brief')?.status, 'ready');

  const revised = planner.reviseConstraint(plan, 'Vlastně do 12 tisíc', CATALOG);
  assert.equal(revised.matched.length, 2);
  assert.deepEqual(revised.delta?.added, ['Hybridní agent Custom']);
  assert.deepEqual(revised.delta?.removed, []);
  assert.match(revised.summaryText, /přibylo: Hybridní agent Custom/i);
});

test('FrameMindEngine attaches PII-free DecisionTrace with latency and SHA-256 source hash', async () => {
  const content = 'Hybridní agent Start stojí 4 990 Kč a správa 390 Kč měsíčně.';
  const hash = sha256Hex(content);
  const now = '2026-11-27T12:00:00.000Z';
  const engine = new FrameMindEngine(
    {
      mode: 'strict',
      locale: 'cs-CZ',
      intents: [{ id: 'pricing', keywords: ['cena', 'cenik', 'stoji', 'kolik'], examples: ['Kolik stojí agent?'] }],
      responses: [{ intentId: 'pricing', recordId: 'pricing.agents', template: '{{record.content}}' }],
      actions: [],
      unknownResponse: 'Nevím.',
      staleResponse: 'Zastaralé.',
    },
    {
      schemaVersion: 1,
      generatedAt: now,
      records: [
        {
          id: 'pricing.agents',
          type: 'pricing',
          content,
          sourceUrl: 'https://framemind.cz/cenik',
          contentHash: hash,
          fetchedAt: now,
          lastVerifiedAt: now,
        },
      ],
    },
  );

  const res = await engine.respond({ text: 'Kolik stojí agent?', now: new Date(now) });
  assert.equal(res.reason, 'known');
  assert.ok(res.decisionTrace);
  assert.equal(res.decisionTrace.version, '3.8.0');
  assert.equal(res.decisionTrace.resolutionPath, 'local-deterministic');
  assert.equal(res.decisionTrace.cloudTokensUsed, 0);
  assert.equal(res.decisionTrace.piiFreeGuaranteed, true);
  assert.equal(res.decisionTrace.source?.contentHash, hash);
  assert.ok(res.decisionTrace.latencyMs >= 0);
});
