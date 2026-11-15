import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QUESTION_TOPIC_LABELS,
  aggregateWeek,
  buildAnalyticsEvent,
  buildDigestHtml,
  classifyQuestionTopic,
  createAgentTracker,
  lastNDays,
} from '../src/lib/agent-analytics.mjs';

const NOW = () => new Date('2026-11-16T05:00:00.000Z');

test('téma dotazu je vždy kód z pevného seznamu, nikdy text návštěvníka', () => {
  const questions = [
    'Kolik stojí focení zápasu?',
    'Máš volno příští sobotu?',
    'Jmenuji se Jana Nováková, můj telefon je 777 123 456 a chci rodinné focení',
    'úplně cokoli jiného xyz',
  ];
  for (const question of questions) {
    const topic = classifyQuestionTopic(question);
    assert.ok(Object.hasOwn(QUESTION_TOPIC_LABELS, topic), `${question} → ${topic}`);
  }
});

test('témata odpovídají obsahu osobního webu', () => {
  assert.equal(classifyQuestionTopic('Kolik stojí focení zápasu?'), 'ceny');
  assert.equal(classifyQuestionTopic('Máš volný termín v prosinci?'), 'termin');
  assert.equal(classifyQuestionTopic('Fotíš i hokej?'), 'sport');
  assert.equal(classifyQuestionTopic('Děláš rodinné portréty?'), 'portret');
  assert.equal(classifyQuestionTopic('Ukaž mi galerii'), 'portfolio');
  assert.equal(classifyQuestionTopic('Co děláš s umělou inteligencí?'), 'ai');
  assert.equal(classifyQuestionTopic('Jaký máš telefon?'), 'kontakt');
  assert.equal(classifyQuestionTopic('How much is a photo shoot?'), 'ceny');
  assert.equal(classifyQuestionTopic('qwertz asdf'), 'ostatni');
});

test('přitakání a poděkování se jako téma nepočítá', () => {
  for (const text of ['ano', 'Ne', 'díky', 'Děkuji!', 'ok', '  ', 'thanks', 'yes']) {
    assert.equal(classifyQuestionTopic(text), null, text);
  }
});

test('událost nese jen typ, kód, cestu a čas serveru', () => {
  const event = buildAnalyticsEvent({
    type: 'question_topic',
    name: 'ceny',
    page: 'https://lukasdrsticka.com/fotografovani/?email=jana@example.cz#cenik',
    text: 'Kolik stojí focení? Jsem Jana',
    email: 'jana@example.cz',
    ip: '203.0.113.7',
    visitor_id: 'abc',
    session_id: 'def',
    when: '1999-01-01T00:00:00.000Z',
  }, { now: NOW });
  assert.deepEqual(event, {
    type: 'question_topic',
    name: 'ceny',
    page: '/fotografovani/',
    when: '2026-11-16T05:00:00.000Z',
  });
});

test('neznámý typ, cizí téma a volný text v kódu se zahodí', () => {
  assert.equal(buildAnalyticsEvent({ type: 'page_view' }, { now: NOW }), null);
  assert.equal(buildAnalyticsEvent({ type: 'question_topic', name: 'Kolik stojí focení?' }, { now: NOW }), null);
  assert.equal(buildAnalyticsEvent({ type: 'question_topic', name: 'cenik' }, { now: NOW }), null);
  assert.equal(buildAnalyticsEvent({ type: 'lead_sent', name: 'jana@example.cz' }, { now: NOW }), null);
  assert.equal(buildAnalyticsEvent({ type: 'chat_error', name: 'spadlo to' }, { now: NOW }), null);
  assert.equal(buildAnalyticsEvent(null, { now: NOW }), null);
});

test('povolené kódy poptávek a chyb projdou, tour kód nenese', () => {
  for (const name of ['send_inquiry', 'request_callback', 'subscribe_newsletter', 'book_consultation', 'send_brief_to_email']) {
    assert.equal(buildAnalyticsEvent({ type: 'lead_sent', name }, { now: NOW })?.name, name);
  }
  for (const name of ['limit_reached', 'failed_online', 'failed_offline']) {
    assert.equal(buildAnalyticsEvent({ type: 'chat_error', name }, { now: NOW })?.name, name);
  }
  assert.deepEqual(buildAnalyticsEvent({ type: 'tour_started', name: 'restaurace u Nováků', page: '/' }, { now: NOW }), {
    type: 'tour_started', page: '/', when: '2026-11-16T05:00:00.000Z',
  });
});

test('cesta stránky je bez parametrů, bez řídicích znaků a omezené délky', () => {
  const page = (value) => buildAnalyticsEvent({ type: 'user_message', page: value }, { now: NOW }).page;
  assert.equal(page('/galerie/sigma-vs-sparta/?utm_source=x&jmeno=Jana'), '/galerie/sigma-vs-sparta/');
  assert.equal(page('javascript:alert(1)'), '/');
  assert.equal(page('/a\u0000b\nc'), '/');
  assert.equal(page(`/${'x'.repeat(500)}`), '/');
  assert.equal(page('/jana@example.cz/777123456'), '/');
  assert.equal(page(undefined), '/');
});

test('týden obsahuje jen dokončené UTC dny, sousední přehledy nic nevynechají', () => {
  assert.deepEqual(lastNDays(3, new Date('2026-11-16T05:00:00.000Z')), ['2026-11-15', '2026-11-14', '2026-11-13']);
  const current = lastNDays(7, NOW());
  const previous = lastNDays(7, new Date('2026-11-09T05:00:00Z'));
  assert.equal(new Set([...current, ...previous]).size, 14);
  assert.equal(current.at(-1), '2026-11-09');
});

test('widget počítá začátek jednou, každou zprávu a jen povolený kód tématu', () => {
  const requests = [];
  const tracker = createAgentTracker({
    fetch: (url, init) => { requests.push({ url, ...init }); return Promise.resolve(); },
    getPage: () => '/index.html',
  });
  tracker.message('Kolik stojí focení? jana@example.cz');
  tracker.message('Díky');
  const events = requests.map((request) => JSON.parse(request.body));
  assert.deepEqual(events, [
    { type: 'conversation_started', page: '/index.html' },
    { type: 'user_message', page: '/index.html' },
    { type: 'question_topic', name: 'ceny', page: '/index.html' },
    { type: 'user_message', page: '/index.html' },
  ]);
  assert.ok(requests.every((request) => request.url === '/api/track' && request.credentials === 'omit'));
  assert.doesNotMatch(JSON.stringify(requests), /jana@example/);
});

test('selhání analytiky ani chybějící fetch nepřeruší agenta', async () => {
  for (const fetch of [null, () => { throw new Error('sync'); }, () => Promise.reject(new Error('offline'))]) {
    const tracker = createAgentTracker({ fetch, getPage: () => '/' });
    assert.doesNotThrow(() => tracker.message('Ahoj'));
    assert.doesNotThrow(() => tracker.track('tour_started'));
  }
  await new Promise((resolve) => setImmediate(resolve));
});

test('týdenní agregace spočítá konverzace, témata, chyby, tour a poptávky', () => {
  const events = [
    { type: 'conversation_started', page: '/' },
    { type: 'conversation_started', page: '/fotografovani/' },
    { type: 'user_message', page: '/' },
    { type: 'user_message', page: '/' },
    { type: 'user_message', page: '/fotografovani/' },
    { type: 'question_topic', name: 'ceny', page: '/' },
    { type: 'question_topic', name: 'ceny', page: '/' },
    { type: 'question_topic', name: 'sport', page: '/' },
    { type: 'question_topic', name: 'vymyslene', page: '/' },
    { type: 'tour_started', page: '/' },
    { type: 'chat_error', name: 'limit_reached', page: '/' },
    { type: 'chat_error', name: 'failed_online', page: '/' },
    { type: 'chat_error', name: 'failed_online', page: '/' },
    { type: 'lead_sent', name: 'send_inquiry', page: '/' },
    { type: 'lead_sent', name: 'send_inquiry', page: '/' },
    { type: 'lead_sent', name: 'subscribe_newsletter', page: '/' },
    { type: 'lead_sent', name: 'podvrh', page: '/' },
    null,
  ];
  assert.deepEqual(aggregateWeek(events), {
    conversations: 2,
    userMessages: 3,
    toursStarted: 1,
    leadCount: 3,
    chatErrorCount: 3,
    topics: [['ceny', 2], ['sport', 1]],
    leads: [['send_inquiry', 2], ['subscribe_newsletter', 1]],
    chatErrors: [['failed_online', 2], ['limit_reached', 1]],
    pages: [['/', 1], ['/fotografovani/', 1]],
  });
});

test('prázdný týden dá nuly, ne chybu', () => {
  assert.deepEqual(aggregateWeek([]), {
    conversations: 0,
    userMessages: 0,
    toursStarted: 0,
    leadCount: 0,
    chatErrorCount: 0,
    topics: [],
    leads: [],
    chatErrors: [],
    pages: [],
  });
});

test('e-mail přehledu ukazuje čísla i popisky a escapuje cesty', () => {
  const html = buildDigestHtml({
    range: '9. 11. 2026 – 16. 11. 2026',
    week: aggregateWeek([
      { type: 'conversation_started', page: '/<script>alert(1)</script>' },
      { type: 'user_message', page: '/' },
      { type: 'question_topic', name: 'ceny', page: '/' },
      { type: 'lead_sent', name: 'send_inquiry', page: '/' },
      { type: 'chat_error', name: 'limit_reached', page: '/' },
    ]),
  });
  assert.match(html, /9\. 11\. 2026 – 16\. 11\. 2026/);
  assert.match(html, /Konverzace/);
  assert.match(html, new RegExp(QUESTION_TOPIC_LABELS.ceny));
  assert.match(html, /Poptávka/);
  assert.match(html, /limit/i);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
});

test('e-mail prázdného týdne říká, že se nic nestalo, a neobsahuje undefined', () => {
  const html = buildDigestHtml({ range: '9. 11. 2026 – 16. 11. 2026', week: aggregateWeek([]) });
  assert.match(html, /žádná témata/i);
  assert.doesNotMatch(html, /undefined|NaN|null/);
});
