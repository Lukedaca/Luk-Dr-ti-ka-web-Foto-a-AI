import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  FrameMindEngine,
  TurnTakingController,
  classifyBargeIn,
  evaluateEndOfUtterance,
  detectCzechRegister,
  formatCzechSpeechProsody,
  composeNaturalCzechReply,
  detectLanguage,
  expandCrossLingualQuery,
  resolveLocalizedTemplate,
} from '../dist/index.js';

const NOW = new Date('2026-11-27T12:00:00Z');
const FUTURE = '2027-06-01T00:00:00Z';

test('Czech follow-ups preserve address, inflect amounts and wait for an unfinished thought', () => {
  assert.equal(detectCzechRegister('a cena', ['Dobrý den']), 'formal');
  assert.equal(detectCzechRegister('a cena', ['Ahoj']), 'informal');
  assert.equal(formatCzechSpeechProsody('1 Kč, 2 Kč, 5 Kč, 20 001 Kč, 1,5 % v 17:00'),
    '1 koruna, 2 koruny, 5 korun, 20 001 korun, 1,5 procenta v 17 hodin');
  assert.equal(evaluateEndOfUtterance('Chtěl bych').complete, false);
  assert.equal(evaluateEndOfUtterance('ne').recommendedWaitMs, 0);
  assert.ok(evaluateEndOfUtterance('cena webu', 600).recommendedWaitMs >
    evaluateEndOfUtterance('cena webu', 250).recommendedWaitMs);
});

test('Speech resume expires, never treats negation or a new topic as permission', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ctrl = new TurnTakingController();
  for (const text of ['nepokračuj dál', 'stop, pokračuj', 'další zápas', 'ne, pokračuj jindy']) {
    assert.equal(classifyBargeIn(text), 'interrupt');
  }
  ctrl.startSpeaking(['done', 'next']);
  ctrl.markSentenceSpoken(0);
  assert.deepEqual(ctrl.interruptNow(1).sentences, ['next']);
  t.mock.timers.tick(30000);
  assert.equal(ctrl.getInterruptedState(), null);
  ctrl.startSpeaking(['next']);
  ctrl.handleUserUtterance('stop');
  assert.equal(ctrl.handleUserUtterance('pokračuj').action, 'process-normal');
  ctrl.startSpeaking(['old']);
  ctrl.interruptNow();
  ctrl.startSpeaking(['new']);
  ctrl.finishSpeaking();
  assert.equal(ctrl.getInterruptedState(), null);
});

test('3.8.0 TurnTakingController: distinguishes backchannels from real interruptions and supports resume', () => {
  assert.equal(classifyBargeIn('jo'), 'backchannel');
  assert.equal(classifyBargeIn('jasně'), 'backchannel');
  assert.equal(classifyBargeIn('mm-hmm'), 'backchannel');
  assert.equal(classifyBargeIn('yeah'), 'backchannel');
  assert.equal(classifyBargeIn('počkej, kolik stojí web?'), 'interrupt');
  assert.equal(classifyBargeIn('pokračuj prosím'), 'resume');

  let cancelled = 0;
  let stopped = 0;
  const ctrl = new TurnTakingController(
    { cancel: () => { cancelled += 1; } },
    () => { stopped += 1; },
  );

  ctrl.startSpeaking(['První věta o ceníku.', 'Druhá věta o termínech.', 'Třetí věta o kontaktu.']);
  ctrl.markSentenceSpoken(0);

  // Casual backchannel must NOT interrupt speech
  const bc = ctrl.handleUserUtterance('aha');
  assert.equal(bc.action, 'ignore-backchannel');
  assert.equal(bc.interrupted, false);
  assert.equal(ctrl.isSpeaking(), true);
  assert.equal(stopped, 0);

  // Real interruption stops speech, cancels pending DOM actions, and saves remaining sentences
  const intr = ctrl.handleUserUtterance('počkej, zajímá mě spíš kontakt');
  assert.equal(intr.action, 'interrupt-and-process');
  assert.equal(intr.interrupted, true);
  assert.equal(ctrl.isSpeaking(), false);
  assert.equal(cancelled, 1);
  assert.equal(stopped, 1);
  assert.equal(ctrl.getInterruptedState()?.remainingText, 'Druhá věta o termínech. Třetí věta o kontaktu.');

  // Resume returns exactly the remaining unspoken text
  const res = ctrl.handleUserUtterance('pokračuj');
  assert.equal(res.action, 'resume-previous');
  assert.equal(res.resumeText, 'Druhá věta o termínech. Třetí věta o kontaktu.');
  assert.equal(ctrl.getInterruptedState(), null);
});

test('3.8.0 Semantic EOU: holds listening window on dangling connectors and ellipses', () => {
  const dangling = evaluateEndOfUtterance('Chci se zeptat na');
  assert.equal(dangling.complete, false);
  assert.equal(dangling.reason, 'dangling-connector');
  assert.ok(dangling.recommendedWaitMs >= 1200);

  const ellipsis = evaluateEndOfUtterance('Hledám web pro…');
  assert.equal(ellipsis.complete, false);
  assert.equal(ellipsis.reason, 'ellipsis');

  const complete = evaluateEndOfUtterance('Kolik stojí tvorba webu?');
  assert.equal(complete.complete, true);
  assert.equal(complete.reason, 'complete');
});

test('3.8.0 CzechConversationEngine: detects register, formats spoken prosody, and adapts after interrupt', () => {
  assert.equal(detectCzechRegister('Ahoj, kolik bereš za web?'), 'informal');
  assert.equal(detectCzechRegister('Dobrý den, můžete mi prosím poslat ceník?'), 'formal');
  assert.equal(detectCzechRegister('cena webu'), 'concise');
  assert.equal(detectCzechRegister('A termín?', ['Dobrý den, máte volno?']), 'formal');

  const spoken = formatCzechSpeechProsody('Otevřeno Po–Pá 8:00–16:00, cena cca 14 900 Kč (např. [ceník](https://framemind.cz/cenik)).');
  assert.ok(spoken.includes('od pondělí do pátku'));
  assert.ok(spoken.includes('od 8:00 do 16:00'));
  assert.ok(spoken.includes('zhruba 14 900 korun'));
  assert.ok(spoken.includes('například'));
  assert.ok(!spoken.includes('https://'));

  const replied = composeNaturalCzechReply({
    coreText: 'Weby začínají na 19 900 Kč.',
    register: 'informal',
    afterInterrupt: true,
    seed: 'web',
  });
  assert.ok(replied.includes('Weby začínají na 19 900 Kč.'));
  assert.notEqual(replied, 'Weby začínají na 19 900 Kč.');
});

test('3.8.0 MultilingualBridge & FrameMindEngine: detects EN/DE/UK/SK, resolves cross-lingual intents locally, and enriches DecisionTrace', async () => {
  assert.equal(detectLanguage('How much does a website cost?').lang, 'en');
  assert.equal(detectLanguage('Wie viel kostet eine Webseite?').lang, 'de');
  assert.equal(detectLanguage('Скільки коштує сайт?').lang, 'uk');
  assert.equal(detectLanguage('Koľko stojí web, ďakujem?').lang, 'sk');
  assert.equal(detectLanguage('Kolik stojí tvorba webu?').lang, 'cs');

  const expandedEn = expandCrossLingualQuery('How much does a website cost?', 'en');
  assert.ok(expandedEn.includes('cena'));
  assert.ok(expandedEn.includes('web'));

  const loc = resolveLocalizedTemplate({ en: 'Websites start at 19,900 CZK.' }, 'en', 'cs');
  assert.equal(loc.translationMode, 'cross-lingual-local');
  assert.equal(loc.template, 'Websites start at 19,900 CZK.');

  const engine = new FrameMindEngine(
    {
      mode: 'strict',
      locale: 'cs-CZ',
      intents: [
        {
          id: 'pricing',
          examples: ['kolik stojí web', 'ceník webů'],
          keywords: ['cena', 'cenik', 'kolik', 'web'],
        },
      ],
      responses: [
        {
          intentId: 'pricing',
          recordId: 'rec-pricing',
          template: '{{record.content}}',
          responsesByLang: {
            en: 'Verified pricing: websites start at 19,900 CZK.',
            de: 'Verifizierte Preise: Webseiten starten ab 19.900 CZK.',
          },
        },
      ],
      actions: [],
      unknownResponse: 'Nevím.',
      staleResponse: 'Zastaralé.',
      answerGate: { enabled: false },
    },
    {
      schemaVersion: 1,
      generatedAt: NOW.toISOString(),
      records: [
        {
          id: 'rec-pricing',
          type: 'pricing',
          content: 'Tvorba webu začíná od 19 900 Kč.',
          sourceUrl: 'https://framemind.cz/cenik',
          contentHash: createHash('sha256').update('Tvorba webu začíná od 19 900 Kč.').digest('hex'),
          fetchedAt: NOW.toISOString(),
          lastVerifiedAt: NOW.toISOString(),
          expiresAt: FUTURE,
        },
      ],
    },
  );

  // English query resolved 100% locally at 0 cloud tokens with localized response
  const enRes = await engine.respond({ text: 'How much does a website cost?', now: NOW });
  assert.equal(enRes.intent, 'pricing');
  assert.equal(enRes.reason, 'known');
  assert.equal(enRes.text, 'Verified pricing: websites start at 19,900 CZK.');
  assert.equal(enRes.detectedLanguage?.lang, 'en');
  assert.equal(enRes.decisionTrace?.version, '3.8.0');
  assert.equal(enRes.decisionTrace?.language, 'en');
  assert.equal(enRes.decisionTrace?.locale, 'en-US');
  assert.equal(enRes.decisionTrace?.translationMode, 'cross-lingual-local');
  assert.equal(enRes.decisionTrace?.cloudTokensUsed, 0);

  // German query resolved locally
  const deRes = await engine.respond({ text: 'Wie viel kostet eine Webseite?', now: NOW });
  assert.equal(deRes.intent, 'pricing');
  assert.equal(deRes.text, 'Verifizierte Preise: Webseiten starten ab 19.900 CZK.');
  assert.equal(deRes.decisionTrace?.language, 'de');

  // Czech query after interrupt includes natural opener + interrupted flag in DecisionTrace
  const csIntr = await engine.respond({
    text: 'Ahoj, kolik stojí web?',
    now: NOW,
    afterInterrupt: true,
  });
  assert.equal(csIntr.intent, 'pricing');
  assert.equal(csIntr.register, 'informal');
  assert.equal(csIntr.decisionTrace?.interrupted, true);
  assert.equal(csIntr.decisionTrace?.register, 'informal');
  assert.ok(csIntr.text.includes('Tvorba webu začíná od 19 900 Kč.'));
});
