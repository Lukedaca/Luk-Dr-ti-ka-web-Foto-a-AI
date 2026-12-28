import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { jazykDotazu, zeptejSeWebu, nevim } from '../src/config/lukas.mjs';
import { ctenarWebu, prectiStranku, spojStranky, vynatky } from '../src/lib/zivy-osobni-web.mjs';
import { validateSteps } from '../netlify/functions/tour.mjs';

const soubor = (cesta) => readFileSync(new URL(cesta, import.meta.url), 'utf8');
const origin = 'https://web.example';
const uvod = soubor('../index.html');
const precti = (html, jazyk = 'cs') => spojStranky([prectiStranku(html, `${origin}/`, { jazyk })]);
const ptej = (dotaz, web, volby) => zeptejSeWebu(dotaz, web, volby);

// Web, který s tím skutečným nemá nic společného. Agent ho nesmí potřebovat znát předem.
const cizi = (cena = '450 Kč', posledni = ['2027-05-02', '2. 5. 2027', 'Mísa z jasanu']) => `<!doctype html><html lang="cs"><head><title>Dílna Kopretina</title></head><body><main>
<section id="uvod"><h1>Dílna Kopretina</h1><p>Točím misky ze dřeva a učím to ostatní.</p></section>
<section id="kurzy"><h2>Kurzy soustružení</h2><p>Kurzy soustružení jsou každou sobotu. Kurz stojí ${cena} za osobu.</p></section>
<section id="vystavy"><h2>Výstavy</h2><ul>
<li><a href="/vystavy/orech/"><time datetime="2026-11-10">10. 11. 2026</time> Lžíce z ořechu</a></li>
<li><a href="/vystavy/jasan/"><time datetime="${posledni[0]}">${posledni[1]}</time> ${posledni[2]}</a></li></ul></section>
<section id="napis"><h2>Napište</h2><p>Ozvu se vám.</p><a href="mailto:dilna@example.org">dilna@example.org</a></section>
</main></body></html>`;

test('odpověď se změní sama, když se změní web', async () => {
  const pred = await ptej('Kolik stojí kurz soustružení?', precti(cizi()));
  assert.equal(pred.znama, true);
  assert.match(pred.text, /450 Kč/);
  const po = await ptej('Kolik stojí kurz soustružení?', precti(cizi('620 Kč')));
  assert.match(po.text, /620 Kč/);
  assert.doesNotMatch(po.text, /450/);
});

test('agent odpovídá i po novém roce, nic v něm nevyprší', async () => {
  for (const den of ['2026-12-28', '2027-01-01', '2028-06-01', '2035-01-01']) {
    const o = await ptej('Kolik stojí kurz soustružení?', precti(cizi()), { now: new Date(`${den}T12:00:00Z`) });
    assert.equal(o.znama, true, den);
    assert.match(o.text, /450 Kč/, den);
  }
});

test('nejnovější položka se vybere podle data na webu a otevře se její skutečná adresa', async () => {
  const o = await ptej('Otevři mi nejnovější výstavu', precti(cizi()));
  assert.match(o.text, /Mísa z jasanu/);
  assert.deepEqual(o.akce.map((a) => [a.tool, a.args.path]), [['navigate', '/vystavy/jasan/']]);
  const nova = await ptej('Otevři mi nejnovější výstavu', precti(cizi('450 Kč', ['2025-01-01', '1. 1. 2025', 'Mísa z jasanu'])));
  assert.match(nova.text, /Lžíce z ořechu/);
});

test('kontakt je ten, který stojí na webu; bez něj si agent žádný nevymyslí', async () => {
  assert.match((await ptej('Jaký máš e-mail?', precti(cizi()))).text, /dilna@example\.org/);
  const bez = precti(cizi().replace(/<a href="mailto.*?<\/a>/, ''));
  const o = await ptej('Jaký máš e-mail?', bez);
  assert.equal(o.znama, false);
  assert.doesNotMatch(nevim(bez), /@|\d{3} \d{3}/);
});

test('co na webu není, jádro nepředstírá', async () => {
  const web = precti(cizi());
  for (const q of ['Kolik stojí focení?', 'Vyrábíte housle?', 'Co je Fotograf AI?', 'Jaké bude zítra počasí?']) {
    const o = await ptej(q, web);
    assert.equal(o.znama, false, q);
    assert.deepEqual(o.akce, [], q);
  }
});

test('jiný tvar slova nevadí a co web neříká přímo, agent přizná a ukáže nejbližší místo', async () => {
  const web = precti(uvod);
  for (const q of ['Fotíš sportovní akce?', 'Které zápasy Sigmy jsi fotil?', 'Jsi člověk?']) assert.equal((await ptej(q, web)).znama, true, q);
  assert.match((await ptej('Portréty', web)).text, /Hledáte fotografa na portréty/, 'oddíl s tímhle nadpisem, ne úvod');
  assert.match(nevim(web, 'cs', 'Fotíš i fotbal?'), /^Přímo to web neuvádí\. Nejblíž k tomu má: „Fotím/);
  assert.match(nevim(web, 'cs', 'Kolik stojí focení?'), /^Cenu web neuvádí/);
  assert.doesNotMatch(nevim(web, 'cs', 'Kdo vyhraje ligu?'), /Nejblíž/);
});

test('bez přečteného webu zůstane jen zdvořilost a přiznání', async () => {
  assert.equal((await ptej('Ahoj', null)).znama, true);
  assert.equal((await ptej('Kdo je Lukáš Drštička?', null)).znama, false);
  assert.ok(nevim(null).length > 10);
  const nejde = ctenarWebu({ nacti: async () => { throw new Error('mimo provoz'); } });
  assert.equal(await nejde(origin), null);
});

test('skutečný úvod: odpověď je doslova text ze stránky, česky i anglicky', async () => {
  const cs = precti(uvod);
  const en = precti(uvod, 'en');
  for (const [web, jazyk, dotazy] of [[cs, 'cs', ['Kdo je Lukáš Drštička?', 'Co je FrameMind?', 'Fotíš portréty?']], [en, 'en', ['Who is Lukáš Drštička?', 'What is FrameMind?']]]) {
    const text = web.mista.flatMap((m) => m.radky).join(' ');
    for (const q of dotazy) {
      const o = await ptej(q, web, { jazyk });
      assert.equal(o.znama, true, q);
      const citace = o.text.match(/[„“]([^“”]+)[“”]/)?.[1];
      assert.ok(citace && text.includes(citace), `${q} → ${o.text}`);
    }
  }
});

test('česky psaný dotaz zůstane český i na anglicky přepnuté stránce', () => {
  for (const q of ['Co je FrameMind?', 'Kolik stoji foceni?', 'Ukaž portréty']) assert.equal(jazykDotazu(q, 'en'), 'cs', q);
  for (const q of ['What is FrameMind?', 'Contact', 'Who are you?', 'How much is a shoot?', 'Wie kann ich dich kontaktieren?']) assert.equal(jazykDotazu(q, 'en'), 'en', q);
  for (const q of ['fotis zapasi', 'telefon', 'super', 'Fotíte svatby?', 'Môžeš mi nafotiť zápas?']) assert.equal(jazykDotazu(q), 'cs', q);
});

test('posun na stránce jen na výslovný pokyn a jen na sekci, která existuje', async () => {
  const web = precti(uvod);
  assert.deepEqual((await ptej('Fotíš portréty?', web)).akce, []);
  const [akce] = (await ptej('Otevři portréty', web)).akce;
  assert.equal(akce.tool, 'scroll_to');
  assert.match(uvod, new RegExp(`id="${akce.args.section}"`));
});

test('scénář prohlídky smí ukázat jen na sekce živého webu', () => {
  const web = precti(cizi());
  const krok = (section) => ({ say: 'Tady je další část webu.', section });
  assert.deepEqual(validateSteps(['uvod', 'cenik', 'kurzy', 'vystavy', 'napis'].map(krok), web)?.map((s) => s.args.section), ['uvod', 'kurzy', 'vystavy', 'napis']);
  assert.equal(validateSteps(['cenik', 'reference', 'showreel'].map(krok), web), null);
});

test('v kódu agenta nezůstal uložený obsah webu ani pevný seznam sekcí', () => {
  for (const f of ['../knowledge/lukas.snapshot.json', '../knowledge/intent-training.json']) assert.equal(existsSync(new URL(f, import.meta.url)), false, f);
  const web = precti(uvod);
  const agent = ['../src/config/lukas.mjs', '../src/js/chatbot.js', '../src/lib/zivy-osobni-web.mjs', '../netlify/functions/chat.mjs', '../netlify/functions/tour.mjs', '../netlify/functions/_lib/tools.mjs', '../netlify/functions/_lib/limits.mjs'].map(soubor).join('\n');
  for (const k of web.kontakty) assert.ok(!agent.includes(k.hodnota), k.druh);
  for (const p of web.polozky) assert.ok(!agent.includes(p.cesta), p.cesta);
  for (const kotva of ['portfolio', 'portrety', 'o-mne']) assert.doesNotMatch(agent, new RegExp(`['"\`#]${kotva}['"\`]`), kotva);
  assert.doesNotMatch(agent, /validUntil|validTo|2027-/);
});

test('server: jádro nad živým webem odpoví dřív než model, model dostane text webu', async (t) => {
  const saved = process.env;
  process.env = {
    URL: origin, LUKAS_PROCESSING_MODE: 'managed', FRAMEMIND_MANAGED_LLM_ENABLED: '1', FRAMEMIND_MANAGED_LLM_PROVIDER: 'gemini',
    FRAMEMIND_GEMINI_FALLBACK_ENABLED: '1', FRAMEMIND_GEMINI_COMPLIANCE_VERIFIED: '1', FRAMEMIND_GEMINI_VERIFIED_AT: '2026-09-25',
    FRAMEMIND_GEMINI_DOCUMENTATION_URL: 'https://example.org/test', GEMINI_API_KEY: 'test-only', FRAMEMIND_VOICE_CONSENT_SECRET: randomBytes(32).toString('hex'),
  };
  t.after(() => { process.env = saved; });
  const model = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (new URL(url).origin === origin) return new Response(cizi(), { headers: { 'content-type': 'text/html' } });
    model.push(init.body);
    return new Response(null, { status: 503 });
  });
  const { default: chat } = await import('../netlify/functions/chat.mjs');
  const napis = async (content) => (await (await chat(new Request('https://lukasdrsticka-ai-and-foto.com/.netlify/functions/chat', {
    method: 'POST', headers: { origin: 'https://lukasdrsticka-ai-and-foto.com', 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (desktop)' },
    body: JSON.stringify({ messages: [{ role: 'user', content }] }),
  }))).text());
  const znama = await napis('Kolik stojí kurz soustružení?');
  assert.match(znama, /450 Kč/);
  assert.match(znama, /framemind-solution/);
  assert.equal(model.length, 0);
  await napis('Proč je na misky lepší ořech než borovice?');
  assert.ok(model.length > 0);
  assert.match(model[0], /ZIVY_WEB/);
  assert.match(model[0], /Kurz stojí 450 Kč za osobu/);
  assert.doesNotMatch(model[0], /Přerov|FrameMind stavím/);
});

test('výňatky pro model obsahují celý web včetně položek a kontaktu', () => {
  const v = vynatky(precti(cizi()));
  for (const kus of ['Kurz stojí 450 Kč', 'Mísa z jasanu', '/vystavy/jasan/', 'dilna@example.org']) assert.ok(v.includes(kus), kus);
});
