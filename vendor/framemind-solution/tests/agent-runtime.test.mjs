import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  FrameMindEngine,
  createAgentRuntime,
  isGoalPlanningQuery,
} from '../dist/index.js';

const NOW = new Date('2026-12-27T12:00:00Z');
const PRICING_CONTENT = 'Hybridní agent Start stojí 4 990 Kč, Voice & Actions 7 990 Kč a Custom od 14 900 Kč.';
const HASH = createHash('sha256').update(PRICING_CONTENT).digest('hex');

const SNAPSHOT = {
  schemaVersion: 1,
  generatedAt: '2026-12-27T10:00:00Z',
  records: [
    {
      id: 'pricing.agents',
      type: 'pricing',
      content: PRICING_CONTENT,
      sourceUrl: 'https://framemind.cz/cenik',
      contentHash: HASH,
      fetchedAt: '2026-12-27T10:00:00Z',
      lastVerifiedAt: '2026-12-27T10:00:00Z',
    },
  ],
};

const CATALOG = [
  {
    id: 'agent-start',
    label: 'Start',
    category: 'agents',
    priceKc: 4990,
    monthlyKc: 390,
    features: ['actions'],
    selector: '#tarif-start',
  },
  {
    id: 'agent-voice',
    label: 'Voice & Actions',
    category: 'agents',
    priceKc: 7990,
    monthlyKc: 690,
    features: ['actions', 'voice'],
    selector: '#tarif-voice',
  },
  {
    id: 'agent-custom',
    label: 'Custom',
    category: 'agents',
    priceKc: 14900,
    monthlyKc: 1290,
    features: ['actions', 'voice', 'calendar', 'crm'],
    selector: '#tarif-custom',
  },
];

function createTestEngine() {
  return new FrameMindEngine(
    {
      mode: 'strict',
      locale: 'cs-CZ',
      intents: [
        {
          id: 'pricing',
          keywords: ['cena', 'cenik', 'kolik', 'stoji', 'tarif'],
        },
      ],
      responses: [
        {
          intentId: 'pricing',
          recordId: 'pricing.agents',
          template: '{{record.content}}',
        },
      ],
      actions: [],
      unknownResponse: 'Nenašel jsem odpověď.',
      staleResponse: 'Údaj je zastaralý.',
    },
    SNAPSHOT,
  );
}

test('isGoalPlanningQuery distinguishes constraint planning from simple lookup', () => {
  assert.equal(isGoalPlanningQuery('Doporuč tarif agenta do 8 000 Kč s hlasem'), true);
  assert.equal(isGoalPlanningQuery('Porovnej tarify agentů podle rozpočtu'), true);
  assert.equal(isGoalPlanningQuery('Chci variantu s hlasem bez CRM'), true);
  assert.equal(isGoalPlanningQuery('Kolik stojí agent?'), false);
  assert.equal(isGoalPlanningQuery('Dobrý den'), false);
});

test('AgentRuntime generates deterministic GoalCardPayload and revises with 1-click toggles and budget', async () => {
  const metrics = [];
  const runtime = createAgentRuntime({
    engine: createTestEngine(),
    goalCatalog: CATALOG,
    budgetPresetsKc: [6000, 10000, 16000],
    overlay: false,
    onMetric: (type, name) => metrics.push({ type, name }),
  });

  const turn = await runtime.handleTurn({
    text: 'Doporuč mi tarif agenta do 10 000 Kč',
    now: NOW,
  });

  assert.equal(turn.kind, 'goal-plan');
  assert.ok(turn.goalCard);
  assert.deepEqual(turn.goalCard.matched.map((m) => m.id), ['agent-start', 'agent-voice']);
  assert.equal(turn.goalCard.excluded.length, 1);
  assert.equal(turn.goalCard.excluded[0].option.id, 'agent-custom');
  assert.equal(turn.goalCard.actions.some((a) => a.kind === 'compare'), true);
  assert.equal(turn.goalCard.actions.some((a) => a.kind === 'prefill'), true);
  assert.deepEqual(metrics, [
    { type: 'answer_source', name: 'local' },
    { type: 'goal_planned', name: undefined },
  ]);

  // 1-click toggle "voice" narrows to Voice & Actions and reports removed delta
  const withVoice = runtime.reviseGoalCard({ toggleFeature: 'voice' });
  assert.ok(withVoice);
  assert.deepEqual(withVoice.matched.map((m) => m.id), ['agent-voice']);
  assert.deepEqual(withVoice.delta?.removed, ['Start']);

  // 1-click clear budget limit brings Custom back
  const noLimit = runtime.reviseGoalCard({ maxBudgetKc: null });
  assert.ok(noLimit);
  assert.deepEqual(noLimit.matched.map((m) => m.id), ['agent-voice', 'agent-custom']);
  assert.deepEqual(noLimit.delta?.added, ['Custom']);

  runtime.dispose();
});

test('AgentRuntime coordinates TurnTakingController backchannel, interrupt and resume', async () => {
  let stoppedCount = 0;
  const runtime = createAgentRuntime({
    engine: createTestEngine(),
    overlay: false,
    onStopSpeech: () => { stoppedCount += 1; },
  });

  runtime.beginSpeech([
    'První věta o cenách.',
    'Druhá věta o možnostech hlasu.',
    'Třetí věta o nasazení.',
  ]);
  runtime.notifySentenceSpoken(0);

  // Backchannel while speaking is ignored without interrupting speech
  const backchannel = await runtime.handleTurn({ text: 'aha', now: NOW });
  assert.equal(backchannel.kind, 'ignored-backchannel');
  assert.equal(backchannel.interrupted, false);
  assert.equal(stoppedCount, 0);
  assert.equal(runtime.turnTaking.isSpeaking(), true);

  // Real question interrupts speech, marks trace.interrupted and preserves unspoken tail
  const interrupted = await runtime.handleTurn({ text: 'Kolik stojí ceník?', now: NOW });
  assert.equal(interrupted.kind, 'answered');
  assert.equal(interrupted.interrupted, true);
  assert.equal(stoppedCount, 1);
  assert.equal(interrupted.response?.decisionTrace?.interrupted, true);

  // Explicit interrupt followed by "pokračuj" resumes remaining unspoken sentences
  runtime.beginSpeech(['Úvodní věta.', 'Zbývající detail k nasazení.']);
  runtime.notifySentenceSpoken(0);
  runtime.interruptSpeech();

  const resumed = await runtime.handleTurn({ text: 'pokračuj', now: NOW });
  assert.equal(resumed.kind, 'resume-speech');
  assert.equal(resumed.resumeText, 'Zbývající detail k nasazení.');

  // Semantic EOU holds for mid-sentence pause
  const pause = runtime.evaluateUserPause('Chci se zeptat na');
  assert.equal(pause.complete, false);
  assert.equal(pause.reason, 'dangling-connector');

  runtime.dispose();
});
