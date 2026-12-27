import { normalizeText } from './text.js';
const SKIP_SYNC_SELECTOR = '[data-chat-panel], [data-fm-ui], [data-fm-agent-ui], [data-fm-callout], [data-private], [data-sensitive], script, style, noscript, template';
const CONTAINER_SELECTOR = 'article.price-card, .price-card, article, .card, tr, details, section[id]';
const PRICE_RE = /(?<![\p{L}\d])(\d{1,3}(?:[\s\u00A0]\d{3})+|\d{3,6})\s*(Kč|CZK|EUR|€)(?![\p{L}\d])/giu;
const TIME_RE = /(?<![\p{L}\d])([01]?\d|2[0-3]):([0-5]\d)(?![\p{L}\d])/gu;
const STOP_WORDS = new Set([
    'a', 'aby', 'ale', 'ani', 'bez', 'bude', 'co', 'do', 'je', 'jsou', 'jak', 'jako', 'k', 'kde', 'kdo', 'kdy',
    'kolik', 'kc', 'czk', 'eur', 'ma', 'mate', 'mesicne', 'mesic', 'na', 'nebo', 'od', 'po', 'pro', 'pri',
    's', 'se', 'si', 'stoji', 'tak', 'ten', 'to', 'u', 'v', 've', 'z', 'za', 'ze', 'cena', 'ceny', 'cenik',
    'sprava', 'implementace', 'technicka', 'api', 'rocne', 'tydne', 'hodin', 'odpovida', 'obsahuje',
    'the', 'and', 'for', 'with', 'from', 'per', 'month', 'price', 'costs', 'is', 'are',
]);
function informativeWords(text) {
    const norm = normalizeText(text);
    if (!norm)
        return [];
    return [...new Set(norm
            .split(/[^a-z0-9]+/)
            .filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !STOP_WORDS.has(w)))];
}
/**
 * Extracts normalized price and time anchors from text for zero-PII fact verification.
 */
export function extractFactAnchors(text) {
    const raw = String(text !== null && text !== void 0 ? text : '');
    const out = [];
    const seen = new Set();
    let m;
    PRICE_RE.lastIndex = 0;
    while ((m = PRICE_RE.exec(raw)) !== null) {
        const digits = (m[1] || '').replace(/[\s\u00A0]+/g, '');
        const unit = (m[2] || '').toUpperCase().replace('€', 'EUR').replace('KČ', 'KC');
        const numericValue = Number(digits);
        if (!Number.isFinite(numericValue) || numericValue <= 0)
            continue;
        const normalized = `${numericValue}:${unit}`;
        if (seen.has(`price:${normalized}`))
            continue;
        seen.add(`price:${normalized}`);
        out.push({
            kind: 'price',
            raw: m[0].replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim(),
            normalized,
            numericValue,
        });
    }
    TIME_RE.lastIndex = 0;
    while ((m = TIME_RE.exec(raw)) !== null) {
        const h = Number(m[1]);
        const min = Number(m[2]);
        const normalized = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
        if (seen.has(`time:${normalized}`))
            continue;
        seen.add(`time:${normalized}`);
        out.push({
            kind: 'time',
            raw: m[0],
            normalized,
            numericValue: h * 60 + min,
        });
    }
    return out;
}
function getDocument(scope = globalThis) {
    var _a;
    if (typeof scope.document !== 'undefined')
        return scope.document;
    if (typeof ((_a = scope.window) === null || _a === void 0 ? void 0 : _a.document) !== 'undefined')
        return scope.window.document;
    return null;
}
function getWindow(scope = globalThis) {
    var _a;
    if (typeof scope.window !== 'undefined')
        return scope.window;
    if (typeof ((_a = scope.document) === null || _a === void 0 ? void 0 : _a.defaultView) !== 'undefined')
        return scope.document.defaultView;
    return null;
}
function isVisibleElement(el, win) {
    var _a, _b, _c;
    if ((_a = el.closest) === null || _a === void 0 ? void 0 : _a.call(el, SKIP_SYNC_SELECTOR))
        return false;
    if ((_b = el.hasAttribute) === null || _b === void 0 ? void 0 : _b.call(el, 'hidden'))
        return false;
    const style = (_c = win === null || win === void 0 ? void 0 : win.getComputedStyle) === null || _c === void 0 ? void 0 : _c.call(win, el);
    if (style && (style.display === 'none' || style.visibility === 'hidden'))
        return false;
    return true;
}
/**
 * Text of an element with a space between neighbouring nodes. Plain textContent glues
 * "Firemní web" and "34 900 Kč" into "Firemní web34 900 Kč", which then reads as 900 Kč.
 */
function readableText(node) {
    var _a, _b, _c;
    if (node.nodeType === 3)
        return (_a = node.nodeValue) !== null && _a !== void 0 ? _a : '';
    if (node.nodeType !== 1 || ((_c = (_b = node).matches) === null || _c === void 0 ? void 0 : _c.call(_b, SKIP_SYNC_SELECTOR)))
        return '';
    return Array.from(node.childNodes).map(readableText).join(' ');
}
function containerHeading(el) {
    var _a;
    const h = typeof el.querySelector === 'function'
        ? el.querySelector('h1, h2, h3, h4, summary, th, strong')
        : null;
    return String((h && readableText(h)) || ((_a = el.getAttribute) === null || _a === void 0 ? void 0 : _a.call(el, 'aria-label')) || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);
}
/**
 * Live Fact Drift Guard (S2): verifies price & time facts from a local snapshot answer
 * against the live host DOM. Prevents an agent from silently stating outdated figures
 * when a website owner updates prices or schedules before regenerating the snapshot.
 */
export function verifyAnswerAgainstLiveDom(answerText, options = {}, scope = globalThis) {
    var _a, _b, _c, _d;
    const answerAnchors = extractFactAnchors(answerText);
    if (answerAnchors.length === 0) {
        return { status: 'not-on-page' };
    }
    const doc = getDocument(scope);
    const win = getWindow(scope);
    if (!doc)
        return { status: 'not-on-page' };
    const root = (_c = (_a = options.root) !== null && _a !== void 0 ? _a : (typeof doc.querySelector === 'function' ? ((_b = doc.querySelector('main')) !== null && _b !== void 0 ? _b : doc.body) : doc.body)) !== null && _c !== void 0 ? _c : null;
    if (!root || typeof root.querySelectorAll !== 'function') {
        return { status: 'not-on-page' };
    }
    const answerWords = informativeWords(answerText);
    if (answerWords.length === 0)
        return { status: 'not-on-page' };
    const minOverlap = (_d = options.minTopicOverlap) !== null && _d !== void 0 ? _d : Math.min(2, answerWords.length);
    const containers = Array.from(root.querySelectorAll(CONTAINER_SELECTOR))
        .filter((el) => isVisibleElement(el, win));
    // Prefer leaf/card containers (avoid matching an outer <section> that wraps 6 different cards)
    const leafContainers = containers.filter((el) => {
        var _a;
        const nestedCards = (_a = el.querySelectorAll) === null || _a === void 0 ? void 0 : _a.call(el, 'article.price-card, .price-card, .card, tr');
        return !nestedCards || nestedCards.length <= 1;
    });
    const candidates = [];
    for (const el of leafContainers) {
        const text = readableText(el).replace(/\s+/g, ' ').trim();
        if (!text)
            continue;
        const domAnchors = extractFactAnchors(text);
        if (domAnchors.length === 0)
            continue;
        const heading = containerHeading(el);
        const headingWords = new Set(informativeWords(heading));
        const bodyWords = new Set(informativeWords(text));
        let overlap = 0;
        let headingOverlap = 0;
        for (const w of answerWords) {
            if (bodyWords.has(w))
                overlap += 1;
            if (headingWords.has(w))
                headingOverlap += 1;
        }
        // The container must be about the same thing as the answer: a single shared word also links
        // an unrelated FAQ entry or a neighbouring product, so every heading word has to be covered.
        if (overlap >= minOverlap && headingWords.size > 0 && headingOverlap === headingWords.size) {
            candidates.push({ el, heading, overlap, headingOverlap, anchors: domAnchors });
        }
    }
    if (candidates.length === 0) {
        return { status: 'not-on-page' };
    }
    candidates.sort((a, b) => (b.headingOverlap * 10 + b.overlap) - (a.headingOverlap * 10 + a.overlap));
    const best = candidates[0];
    // If multiple containers tie at the exact same heading+overlap score, refuse to guess.
    const second = candidates[1];
    if (second && (second.headingOverlap * 10 + second.overlap) === (best.headingOverlap * 10 + best.overlap)) {
        return { status: 'not-on-page' };
    }
    // First check whether all primary anchors of a given kind match live DOM
    const primaryAnchor = answerAnchors[0];
    const sameKindLive = best.anchors.filter((a) => a.kind === primaryAnchor.kind);
    if (sameKindLive.length === 0) {
        return { status: 'not-on-page' };
    }
    const exactMatch = sameKindLive.some((a) => a.normalized === primaryAnchor.normalized);
    if (exactMatch) {
        return {
            status: 'verified',
            kind: primaryAnchor.kind,
            snapshotValue: primaryAnchor.raw,
            liveValue: primaryAnchor.raw,
            ...(best.heading ? { containerLabel: best.heading } : {}),
        };
    }
    // Also check if ANY answer anchor matches live DOM (e.g. monthly vs implementation price)
    const anyVerified = answerAnchors.some((aa) => best.anchors.some((da) => da.kind === aa.kind && da.normalized === aa.normalized));
    if (anyVerified) {
        return {
            status: 'verified',
            kind: primaryAnchor.kind,
            snapshotValue: primaryAnchor.raw,
            liveValue: primaryAnchor.raw,
            ...(best.heading ? { containerLabel: best.heading } : {}),
        };
    }
    // The stated figure is still published elsewhere on the page, so this container is about another
    // figure and the answer is not outdated.
    const onPage = new Set(extractFactAnchors(readableText(root)).map((a) => `${a.kind}:${a.normalized}`));
    if (answerAnchors.some((a) => a.kind === primaryAnchor.kind && onPage.has(`${a.kind}:${a.normalized}`))) {
        return {
            status: 'verified',
            kind: primaryAnchor.kind,
            snapshotValue: primaryAnchor.raw,
            liveValue: primaryAnchor.raw,
        };
    }
    // Confirmed drift: same entity card on page now shows a different figure of the same kind
    const livePrimary = sameKindLive[0];
    const isEn = options.locale === 'en';
    const disclaimerText = isEn
        ? `Note: this page now shows ${livePrimary.raw} for ${best.heading}, while my stored data says ${primaryAnchor.raw}. The figure on the page applies.`
        : `Upozornění: na této stránce je teď u položky ${best.heading} uvedeno ${livePrimary.raw}, v mých uložených údajích je ${primaryAnchor.raw}. Platí údaj na stránce.`;
    return {
        status: 'drifted',
        kind: primaryAnchor.kind,
        snapshotValue: primaryAnchor.raw,
        liveValue: livePrimary.raw,
        ...(best.heading ? { containerLabel: best.heading } : {}),
        disclaimerText,
    };
}
/**
 * Batch-audits an array of knowledge records against the live DOM.
 */
export function auditSnapshotAgainstDom(records, options = {}, scope = globalThis) {
    let verified = 0;
    let drifted = 0;
    let notOnPage = 0;
    const findings = [];
    for (const record of records) {
        const result = verifyAnswerAgainstLiveDom(record.content, options, scope);
        if (result.status === 'verified')
            verified += 1;
        else if (result.status === 'drifted')
            drifted += 1;
        else
            notOnPage += 1;
        findings.push({ recordId: record.id, result });
    }
    return {
        totalChecked: records.length,
        verified,
        drifted,
        notOnPage,
        findings,
    };
}
//# sourceMappingURL=LiveDomKnowledgeSync.js.map