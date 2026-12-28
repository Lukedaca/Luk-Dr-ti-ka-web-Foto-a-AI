// Živý osobní web = jediný zdroj faktů agenta. Čte sekce, galerie, odkazy a kontakty z HTML,
// které web právě má: v prohlížeči z otevřené stránky, na serveru ze stažené. V tomhle souboru
// není žádný fakt, název sekce, cesta ani kontakt; po změně webu zná agent hned nový stav.

const BEZ_KONCE = new Set(['area', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const NECTE_SE = new Set(['button', 'dialog', 'iframe', 'noscript', 'picture', 'script', 'style', 'svg', 'template', 'textarea', 'title']);
const HLAVNI_NADPIS = new Set(['h1', 'h2']);
const DILCI_NADPIS = new Set(['h3', 'h4', 'h5', 'h6', 'summary']);
const V_RADKU = new Set(['a', 'abbr', 'b', 'code', 'em', 'i', 'mark', 'q', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'wbr']);
const SIPKY = /[→↗↘↓↑←✓]+(?=\s|$)/g;
const DATUM = /\b\d{1,2}\.\s?\d{1,2}\.\s?\d{4}\b/;
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', middot: '·', times: '×', ndash: '–', mdash: '—', hellip: '…' };

const entity = (t) => t.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (cele, dec, hex, jmeno) => (jmeno ? ENTITY[jmeno.toLowerCase()] ?? cele : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16))));
const cisti = (t) => String(t || '').replace(/[\s\u00A0]+/g, ' ').trim();
const popisek = (t) => cisti(String(t || '').replace(/\s\+(?=\s|$)/g, ' ').replace(SIPKY, ' ')).replace(/\s+([.,;:!?])/g, '$1');

function vlastnosti(text) {
  const out = {};
  for (const m of text.matchAll(/([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) out[m[1].toLowerCase()] = entity(m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}

/** Strom značek z HTML. Stačí na vlastní web, nahrazuje DOM, který na serveru není. */
export function stromHtml(html) {
  const koren = { tag: '', a: {}, deti: [], rodic: null };
  let ted = koren;
  const znacky = /<!--[\s\S]*?-->|<![^>]*>|<(script|style)\b[\s\S]*?<\/\1\s*>|<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</gi;
  for (const [cele, , konec, jmeno, zbytek] of String(html || '').matchAll(znacky)) {
    if (!jmeno) {
      if (cele[0] !== '<') ted.deti.push(entity(cele));
      continue;
    }
    const tag = jmeno.toLowerCase();
    if (konec) {
      let e = ted;
      while (e.rodic && e.tag !== tag) e = e.rodic;
      if (e.rodic) ted = e.rodic;
      continue;
    }
    const uzel = { tag, a: vlastnosti(zbytek), deti: [], rodic: ted };
    ted.deti.push(uzel);
    if (!BEZ_KONCE.has(tag) && !/\/\s*$/.test(zbytek)) ted = uzel;
  }
  return koren;
}

const skryte = (u) => NECTE_SE.has(u.tag) || 'hidden' in u.a || u.a['aria-hidden'] === 'true' || 'data-fm-agent-ui' in u.a || 'data-fm-ui' in u.a || 'data-private' in u.a;
const najdi = (u, test, out = []) => {
  for (const d of u.deti) if (typeof d === 'object') { if (test(d)) out.push(d); najdi(d, test, out); }
  return out;
};

/**
 * Přečte jednu stránku. `jazyk: 'en'` bere překlad, který má web přímo u textu (`data-en`).
 * Vrací místa (nadpis a jeho text), galerie a jiné položky s datem, odkazy a kontakty.
 */
export function prectiStranku(html, adresa, { jazyk = '' } = {}) {
  const koren = stromHtml(html);
  const zde = new URL(adresa);
  const [htmlUzel] = najdi(koren, (u) => u.tag === 'html');
  const [telo] = najdi(koren, (u) => u.tag === 'body');
  // Stránka bez překladu zůstává ve svém jazyce, i když se čte pro anglický dotaz.
  const vlastniJazyk = (htmlUzel?.a.lang || '').slice(0, 2).toLowerCase();
  const web = { nazev: '', titulek: '', jazyk: jazyk === 'en' && /\sdata-en=/.test(html) ? 'en' : vlastniJazyk || jazyk, mista: [], polozky: [], odkazy: [], kontakty: [] };
  const deti = (u) => (jazyk === 'en' && u.a['data-en'] ? [u.a['data-en']] : u.deti);
  const text = (u) => (typeof u === 'string' ? u : skryte(u) ? ' ' : `${V_RADKU.has(u.tag) ? '' : ' '}${deti(u).map(text).join('')}${V_RADKU.has(u.tag) ? '' : ' '}`);
  web.titulek = popisek(najdi(koren, (u) => u.tag === 'title')[0]?.deti.join(''));
  web.nazev = cisti(najdi(koren, (u) => u.tag === 'meta' && u.a.property === 'og:site_name')[0]?.a.content);

  let misto = null;
  let pred = [];
  let radek = '';
  let mimoOdkaz = false;
  let vVyctu = false;
  let sekce = '';
  let hlavni = '';
  const ukonci = () => {
    const t = popisek(radek);
    // Řádek, který je celý odkazem („Prohlédnout fotografie“), je tlačítko, ne informace.
    if (t && mimoOdkaz) (misto ? (vVyctu ? misto.vycet : misto.radky) : pred).push(t);
    radek = '';
    mimoOdkaz = false;
  };
  const noveMisto = (nadpis, uroven, druh = '') => {
    misto = { nadpis, uroven, druh, rodic: uroven > 1 ? hlavni : '', nad: uroven === 1 ? pred.join(' ') : '', kotva: sekce, url: zde.origin + zde.pathname, jazyk: web.jazyk, radky: [], vycet: [], ukazky: [] };
    if (uroven === 1) { hlavni = nadpis; pred = []; }
    web.mista.push(misto);
  };
  const odkaz = (u) => {
    const href = u.a.href || '';
    const [druh] = href.match(/^(mailto|tel):/i) || [];
    if (druh) {
      const hodnota = cisti(druh === 'tel:' ? text(u) || href.slice(4) : decodeURIComponent(href.slice(7).split('?')[0]));
      if (hodnota && !web.kontakty.some((k) => k.hodnota === hodnota)) web.kontakty.push({ druh: druh.slice(0, -1).toLowerCase(), hodnota, kotva: sekce });
      return cisti(text(u)).includes(hodnota) ? 'kontakt' : 'odkaz';
    }
    let cil;
    try { cil = new URL(href, zde); } catch { return ''; }
    if (!/^https?:$/.test(cil.protocol)) return '';
    const vlastni = cil.origin === zde.origin;
    const nadpis = najdi(u, (x) => DILCI_NADPIS.has(x.tag))[0];
    const cas = najdi(u, (x) => x.tag === 'time')[0];
    const nazev = popisek(nadpis ? text(nadpis) : deti(u).filter((d) => typeof d === 'string' || (d.tag !== 'time' && !skryte(d))).map(text).join(' '));
    if (!nazev) return '';
    if (vlastni && (cas || nadpis) && cil.pathname !== zde.pathname) {
      const cesta = cil.pathname;
      const kdy = cisti(cas ? text(cas) : (text(u).match(DATUM) || [''])[0]);
      const mam = web.polozky.find((p) => p.cesta === cesta);
      if (!mam) web.polozky.push({ nazev, kdy: DATUM.test(kdy) ? kdy : '', datum: cas?.a.datetime || '', cesta, kotva: sekce, skupina: '' });
      else Object.assign(mam, { kdy: mam.kdy || (DATUM.test(kdy) ? kdy : ''), datum: mam.datum || cas?.a.datetime || '' });
      // Skupina = nadpis nad seznamem s daty, ne nadpis samotné karty.
      if (cas && misto) web.polozky.find((p) => p.cesta === cesta).skupina = misto.nadpis;
      return 'polozka';
    }
    if (vlastni && /\.(?:avif|gif|jpe?g|png|webp)$/i.test(cil.pathname)) {
      misto?.ukazky.push(nazev);
      return 'odkaz';
    }
    if (vlastni) {
      const cesta = cil.pathname === zde.pathname && cil.hash ? cil.hash : cil.pathname;
      if (!web.odkazy.some((o) => o.cesta === cesta && o.nazev === nazev)) web.odkazy.push({ nazev, cesta });
    } else if (!web.odkazy.some((o) => o.cesta === cil.href)) web.odkazy.push({ nazev, cesta: cil.href, ven: true, kotva: sekce });
    return 'odkaz';
  };
  const projdi = (u, vOdkazu) => {
    if (typeof u === 'string') {
      radek += u;
      if (!vOdkazu && cisti(u)) mimoOdkaz = true;
      return;
    }
    if (skryte(u)) return;
    if (u.tag === 'nav') { najdi(u, (x) => x.tag === 'a').forEach(odkaz); return; }
    if (u.tag === 'form') {
      // Formulář není text webu, ale nabídka témat v něm ano. Slouží jen jako podklad.
      for (const s of najdi(u, (x) => x.tag === 'select')) {
        const volby = najdi(s, (x) => x.tag === 'option').map((o) => popisek(text(o))).filter(Boolean);
        const jmeno = popisek(text(najdi(u, (x) => x.tag === 'label' && x.a.for === s.a.id)[0] || ''));
        if (volby.length) web.mista.push({ nadpis: jmeno, uroven: 2, druh: 'volby', rodic: hlavni, nad: '', kotva: sekce, url: zde.origin + zde.pathname, jazyk: web.jazyk, radky: [], vycet: volby, ukazky: [] });
      }
      return;
    }
    if (HLAVNI_NADPIS.has(u.tag) || DILCI_NADPIS.has(u.tag)) {
      ukonci();
      if (!vOdkazu) noveMisto(popisek(text(u)), HLAVNI_NADPIS.has(u.tag) ? 1 : 2, u.tag === 'summary' ? 'seznam' : '');
      return;
    }
    if (u.tag === 'section' || u.tag === 'footer' || u.tag === 'header') {
      ukonci();
      [misto, pred, sekce, hlavni] = [null, [], u.a.id || '', ''];
      const byl = web.mista.length;
      for (const d of deti(u)) projdi(d, vOdkazu);
      ukonci();
      // Jméno webu nese první odkaz v hlavičce (logo).
      if (!web.nazev && u.tag === 'header') web.nazev = popisek(text(najdi(u, (x) => x.tag === 'a')[0] || ''));
      if (u.tag === 'footer' && pred.length && web.mista.length === byl) web.mista.push({ nadpis: '', uroven: 1, druh: 'paticka', rodic: '', nad: '', kotva: '', url: zde.origin + zde.pathname, jazyk: web.jazyk, radky: pred, vycet: [], ukazky: [] });
      [misto, pred, sekce, hlavni] = [null, [], '', ''];
      return;
    }
    if (u.tag === 'a') {
      const druh = odkaz(u);
      if (druh === 'polozka') return;
      for (const d of deti(u)) projdi(d, druh !== 'kontakt');
      radek += ' ';
      return;
    }
    const radkovy = V_RADKU.has(u.tag);
    if (!radkovy) ukonci();
    const bylVycet = vVyctu;
    vVyctu ||= u.tag === 'li';
    for (const d of deti(u)) projdi(d, vOdkazu);
    if (!radkovy) ukonci();
    vVyctu = bylVycet;
  };
  if (telo) projdi(telo, false);
  ukonci();
  web.nazev ||= cisti(web.titulek.split(/\s[|–—·-]\s/)[0]);
  web.odkazy = web.odkazy.filter((o) => !web.polozky.some((p) => p.cesta === o.cesta));
  web.mista = web.mista.filter((m) => m.radky.length || m.vycet.length || m.uroven === 1 || m.druh === 'seznam');
  return web;
}

/** Text místa přesně tak, jak stojí na webu. */
export const textMista = (m) => [m.radky.join(' '), m.vycet.join(', ')].filter(Boolean).join(' ');

/** Úvod a stránky, na které odkazuje, dohromady. Místa ze stejných textů jen jednou. */
export function spojStranky([uvod, ...dalsi]) {
  const klic = (m) => `${m.nadpis}|${textMista(m)}`;
  const web = { ...uvod, mista: [...uvod.mista], polozky: [...uvod.polozky], odkazy: [...uvod.odkazy], kontakty: [...uvod.kontakty] };
  for (const s of dalsi) {
    web.mista.push(...s.mista.filter((m) => m.druh !== 'paticka' && !web.mista.some((x) => klic(x) === klic(m))));
    web.kontakty.push(...s.kontakty.filter((k) => !web.kontakty.some((x) => x.hodnota === k.hodnota)).map((k) => ({ ...k, kotva: '' })));
  }
  return web;
}

/** Stránky webu, které stojí za přečtení spolu s úvodem. Galerie jsou v něm už vypsané. */
export const dalsiStranky = (web, kolik = 4) => [...new Set(web.odkazy.filter((o) => !o.ven && o.cesta.startsWith('/') && o.cesta !== '/' && !/\.(?!html?$)\w{2,5}$/i.test(o.cesta)).map((o) => o.cesta))].slice(0, kolik);

const PLATNOST_MS = 5 * 60 * 1000;

/**
 * Stáhne úvod a stránky, na které odkazuje, a drží je v paměti nejvýš pět minut.
 * Když web nejde přečíst, vrátí `null`; agent to přizná a nic si nedomýšlí.
 */
export function ctenarWebu({ nacti = (...a) => globalThis.fetch(...a), ted = () => Date.now() } = {}) {
  const pamet = new Map();
  const stahni = (url) => {
    const mam = pamet.get(url);
    if (mam && ted() - mam.kdy < PLATNOST_MS) return mam.html;
    const html = (async () => {
      try {
        const o = await nacti(url, { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(5000) });
        return o.ok && /text\/html/i.test(o.headers.get('content-type') || '') ? await o.text() : '';
      } catch { return ''; }
    })();
    pamet.set(url, { kdy: ted(), html });
    // Výpadek se nepamatuje, příští dotaz to zkusí znovu.
    html.then((h) => { if (!h) pamet.delete(url); });
    return html;
  };
  /** @param {{ jazyk?: string, uvodHtml?: string }} [volby] `uvodHtml` = právě otevřená stránka z prohlížeče */
  return async function web(origin, { jazyk = 'cs', uvodHtml = '' } = {}) {
    const html = uvodHtml || await stahni(`${origin}/`);
    if (!html) return null;
    const uvod = prectiStranku(html, `${origin}/`, { jazyk });
    const dalsi = await Promise.all(dalsiStranky(uvod).map(async (cesta) => {
      const h = await stahni(origin + cesta);
      return h ? prectiStranku(h, origin + cesta, { jazyk }) : null;
    }));
    return spojStranky([uvod, ...dalsi.filter(Boolean)]);
  };
}

/** Celý text webu pro záložní model: jen to, co na webu opravdu je. */
export function vynatky(web, max = 9000) {
  if (!web) return '';
  const casti = web.mista.map((m) => {
    const hlava = [m.kotva && `[${m.kotva}]`, m.rodic, m.nad, m.nadpis].filter(Boolean).join(' · ');
    return `${hlava}: ${textMista(m)}${m.ukazky.length ? ` (${m.ukazky.join(', ')})` : ''}`;
  });
  if (web.polozky.length) casti.push(`Galerie a položky: ${web.polozky.map((p) => `${p.nazev}${p.kdy ? ` (${p.kdy})` : ''} ${p.cesta}`).join('; ')}`);
  if (web.kontakty.length) casti.push(`Kontakty: ${web.kontakty.map((k) => k.hodnota).join(', ')}`);
  const ven = web.odkazy.filter((o) => o.ven);
  if (ven.length) casti.push(`Odkazy: ${ven.map((o) => `${o.nazev} ${o.cesta}`).join('; ')}`);
  return casti.join('\n').slice(0, max);
}
