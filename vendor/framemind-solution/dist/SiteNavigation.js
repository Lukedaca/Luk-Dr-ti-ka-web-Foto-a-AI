import { isUnsafeAutonomousClick } from './ClickSafety.js';
const MAX_TARGET_LENGTH = 320;
function isHostMatchingApex(hostname, apex) {
    const host = hostname.toLowerCase().replace(/\.$/, '');
    const cleanApex = apex.toLowerCase().replace(/\.$/, '');
    return host === cleanApex || host.endsWith(`.${cleanApex}`);
}
export function normalizeNavTarget(value, baseOrigin = 'https://framemind.invalid', allowedApex) {
    const raw = String(value !== null && value !== void 0 ? value : '').trim();
    if (!raw || raw.length > MAX_TARGET_LENGTH || /[\u0000-\u001f]/.test(raw))
        return null;
    if (raw.includes('/..') || raw.includes('../') || raw.split('/').includes('..'))
        return null;
    // Relative paths without apex restriction
    if (raw.startsWith('/') && !raw.startsWith('//') && !/[?#\\]/.test(raw)) {
        return raw;
    }
    let url;
    try {
        url = new URL(raw, baseOrigin);
    }
    catch {
        return null;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:')
        return null;
    // Disallow insecure HTTP unless local test origin
    if (url.protocol === 'http:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1')
        return null;
    if (allowedApex) {
        if (!isHostMatchingApex(url.hostname, allowedApex))
            return null;
        const cleanApex = allowedApex.toLowerCase().replace(/\.$/, '');
        const host = url.hostname.toLowerCase();
        if (host === cleanApex || host === `www.${cleanApex}`) {
            const path = url.pathname.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/';
            return `${path}${url.search}${url.hash}`;
        }
    }
    else {
        // If no apex restriction, allow same origin or relative paths
        try {
            const base = new URL(baseOrigin);
            if (url.origin === base.origin) {
                const path = url.pathname.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/';
                return `${path}${url.search}${url.hash}`;
            }
        }
        catch { }
    }
    return url.href;
}
export function sanitizeNavLinks(raw, maxLinks = 160, normalizer) {
    if (!Array.isArray(raw))
        return [];
    const seen = new Set();
    const out = [];
    const normalize = normalizer !== null && normalizer !== void 0 ? normalizer : ((p) => normalizeNavTarget(p));
    for (const item of raw) {
        if (!item || typeof item.path !== 'string')
            continue;
        const path = normalize(item.path);
        if (!path || path === '/' || path.startsWith('/embed') || seen.has(path))
            continue;
        const label = typeof item.label === 'string'
            ? item.label.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
            : '';
        if (!label)
            continue;
        seen.add(path);
        out.push({ label, path });
        if (out.length >= maxLinks)
            break;
    }
    return out;
}
export function normalizeNavText(value) {
    return String(value !== null && value !== void 0 ? value : '')
        .toLocaleLowerCase('cs-CZ')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\be[\s-]*shop(?=[a-z]*\b)/g, 'eshop')
        .replace(/\bu[\s-]+(\d{1,2})\b/g, 'u$1')
        .replace(/[^a-z0-9]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}
const DEFAULT_STOP_WORDS = new Set([
    'a', 'aby', 'ale', 'by', 'bych', 'chci', 'chtel', 'chtela', 'chteli', 'do', 'doved', 'dovedte',
    'je', 'ja', 'ji', 'jsem', 'k', 'kam', 'co', 'jak', 'jaka', 'jake', 'jaky', 'kde', 'kdo', 'kdy',
    'kolik', 'klub', 'klubu', 'klubovy', 'ma', 'mate', 'mi', 'me', 'mohl', 'mohla', 'muze', 'muzete',
    'myslel', 'myslela', 'na', 'nabizi', 'nabidka', 'nabidce', 'nabidku', 'o', 'najdi', 'najde', 'najdes',
    'najdete', 'nam', 'naviguj', 'navigujte', 'odkaz', 'otevri', 'otevrit', 'otevrete', 'prosim',
    'prehled', 'prejdi', 'prejdete', 'se', 'sekce', 'sekci', 'stoji', 'stranka', 'stranku', 'ukaz',
    'ukazat', 'ukazte', 'tam', 'uvnitr', 'v', 've', 'vsechno', 'web', 'webu', 'zobraz', 'zobrazit',
    'zobrazte', 'proklikni', 'prokliknete', 'sroluj', 'srolujte', 'scrolluj', 'scrollujte',
    'rozbal', 'rozbalte', 'klikni', 'kliknete', 'prepni', 'prepnete', 'vyber', 'vyberte', 'oznac', 'oznacte',
    'menu', 'to', 'ten', 'ta', 'ty', 'tom', 'tomu', 'tento', 'tuto', 'tahle',
    'videt', 'otevrit', 'prejit', 'prohlidnout', 'najit',
]);
const DEFAULT_TOKEN_ALIASES = {
    obchod: 'eshop',
    fanshop: 'eshop',
    shop: 'eshop',
    merch: 'eshop',
    fotky: 'galerie',
    fotografie: 'galerie',
    foto: 'galerie',
    galerii: 'galerie',
    cenik: 'cenik',
    ceny: 'cenik',
    tarify: 'cenik',
};
function meaningfulTokens(value, aliases = DEFAULT_TOKEN_ALIASES, stopWords = DEFAULT_STOP_WORDS) {
    return normalizeNavText(value)
        .split(' ')
        .map((token) => aliases[token] || token)
        .filter((token) => token && !stopWords.has(token) && (token.length >= 2 || /^\d+$/.test(token)));
}
function tokenMatches(query, candidate) {
    if (query === candidate)
        return true;
    if (query.length < 4 || candidate.length < 4)
        return false;
    if (query.startsWith(candidate) || candidate.startsWith(query))
        return true;
    let shared = 0;
    while (shared < query.length && shared < candidate.length && query[shared] === candidate[shared])
        shared += 1;
    return shared >= 5 && shared >= Math.min(query.length, candidate.length) - 2;
}
export function hasExplicitUiActionIntent(value) {
    const text = normalizeNavText(value);
    return /\b(otevri|otevrete|ukaz|ukazte|prejdi|prejdete|doved|dovedte|naviguj|navigujte|proklikni|prokliknete|klikni|kliknete|prepni|prepnete|vyber|vyberte|oznac|oznacte|zobraz|zobrazte|sroluj|srolujte|scrolluj|scrollujte|rozbal|rozbalte)\b/.test(text)
        || /^(?:prosim\s+)?(?:najdi|najdete)\b/.test(text)
        || /\bchci\b.{0,20}\b(videt|otevrit|prejit)\b/.test(text);
}
export function findSiteLinkIntent(userText, siteLinks, options) {
    var _a, _b;
    const queryText = normalizeNavText(userText);
    const aliases = (options === null || options === void 0 ? void 0 : options.aliases) ? { ...DEFAULT_TOKEN_ALIASES, ...options.aliases } : DEFAULT_TOKEN_ALIASES;
    const stopWords = (_a = options === null || options === void 0 ? void 0 : options.stopWords) !== null && _a !== void 0 ? _a : DEFAULT_STOP_WORDS;
    const queryTokens = meaningfulTokens(userText, aliases, stopWords);
    if (!queryText || queryTokens.length === 0 || !Array.isArray(siteLinks))
        return null;
    const normalize = (_b = options === null || options === void 0 ? void 0 : options.normalizer) !== null && _b !== void 0 ? _b : ((p) => normalizeNavTarget(p));
    let best = null;
    let bestScore = -1;
    for (const link of siteLinks) {
        const path = normalize(link === null || link === void 0 ? void 0 : link.path);
        const label = typeof (link === null || link === void 0 ? void 0 : link.label) === 'string' ? link.label.trim() : '';
        if (!path || !label)
            continue;
        const labelText = normalizeNavText(label);
        const candidateTokens = meaningfulTokens(`${label} ${path}`, aliases, stopWords);
        const everyTokenMatches = queryTokens.every((query) => candidateTokens.some((candidate) => tokenMatches(query, candidate)));
        if (!everyTokenMatches)
            continue;
        let score = 50 + queryTokens.length * 10;
        if (labelText && queryText.includes(labelText))
            score += 100 + labelText.length;
        if (queryTokens.length === candidateTokens.length)
            score += 5;
        if (score > bestScore) {
            bestScore = score;
            best = { label, path };
        }
    }
    return best;
}
export function findSiteMenuIntent(userText, siteMenus, options) {
    var _a;
    const queryText = normalizeNavText(userText);
    const aliases = (options === null || options === void 0 ? void 0 : options.aliases) ? { ...DEFAULT_TOKEN_ALIASES, ...options.aliases } : DEFAULT_TOKEN_ALIASES;
    const stopWords = (_a = options === null || options === void 0 ? void 0 : options.stopWords) !== null && _a !== void 0 ? _a : DEFAULT_STOP_WORDS;
    const queryTokens = meaningfulTokens(userText, aliases, stopWords);
    if (!queryText || !Array.isArray(siteMenus))
        return null;
    const wantsMenu = /\b(?:menu|nabidk\w*|rozcestnik\w*|polozk\w*|podsekc\w*|sekc\w*)\b/.test(queryText)
        || /\b(?:otevr\w*|ukaz\w*|rozbal\w*|zobraz\w*)\b/.test(queryText);
    if (!wantsMenu)
        return null;
    if (/\b(?:moje|muj|me|vlastni)\s+projekt\w*/.test(queryText)
        && !/\bklub\w*/.test(queryText))
        return null;
    let best = null;
    let bestScore = -1;
    for (const menu of siteMenus) {
        const label = typeof (menu === null || menu === void 0 ? void 0 : menu.label) === 'string' ? menu.label.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
        const links = sanitizeNavLinks(menu === null || menu === void 0 ? void 0 : menu.links, 50, options === null || options === void 0 ? void 0 : options.normalizer);
        if (!label || links.length === 0)
            continue;
        const labelText = normalizeNavText(label);
        const labelTokens = meaningfulTokens(label, aliases, stopWords);
        const directLabelMatch = Boolean(labelText && queryText.includes(labelText));
        const everyTokenMatches = queryTokens.length > 0
            && queryTokens.every((query) => labelTokens.some((candidate) => tokenMatches(query, candidate)));
        const menuTokens = labelTokens.concat(links.flatMap((link) => meaningfulTokens(link.label, aliases, stopWords)));
        const uncovered = queryTokens.filter((query) => !menuTokens.some((candidate) => tokenMatches(query, candidate)));
        if (!everyTokenMatches && (!directLabelMatch || uncovered.length > 0))
            continue;
        let score = 50 + queryTokens.length * 10;
        if (directLabelMatch)
            score += 100 + labelText.length;
        if (queryTokens.length === labelTokens.length)
            score += 5;
        if (score > bestScore) {
            bestScore = score;
            best = { label, links };
        }
    }
    return best;
}
export function collectDomSiteLinks(rootDoc, options) {
    var _a, _b, _c, _d, _e;
    try {
        const doc = rootDoc !== null && rootDoc !== void 0 ? rootDoc : (typeof document !== 'undefined' ? document : null);
        if (!doc || typeof doc.querySelectorAll !== 'function')
            return [];
        const seen = new Set();
        const out = [];
        const max = (_a = options === null || options === void 0 ? void 0 : options.maxLinks) !== null && _a !== void 0 ? _a : 160;
        const normalize = (_b = options === null || options === void 0 ? void 0 : options.normalizer) !== null && _b !== void 0 ? _b : ((p) => normalizeNavTarget(p));
        const anchors = Array.from(doc.querySelectorAll('a[href]'));
        for (const a of anchors) {
            const raw = (((_c = a.getAttribute) === null || _c === void 0 ? void 0 : _c.call(a, 'href')) || a.href || '').trim();
            const path = normalize(raw);
            if (!path || path === '/' || path.startsWith('/embed') || seen.has(path))
                continue;
            const label = (a.textContent || ((_d = a.getAttribute) === null || _d === void 0 ? void 0 : _d.call(a, 'aria-label')) || ((_e = a.getAttribute) === null || _e === void 0 ? void 0 : _e.call(a, 'title')) || '')
                .trim()
                .replace(/\s+/g, ' ')
                .slice(0, 80);
            if (!label || label.length < 2)
                continue;
            seen.add(path);
            out.push({ label, path });
            if (out.length >= max)
                break;
        }
        return out;
    }
    catch {
        return [];
    }
}
export function collectDomSiteMenus(rootDoc, options) {
    var _a, _b, _c, _d;
    try {
        const doc = rootDoc !== null && rootDoc !== void 0 ? rootDoc : (typeof document !== 'undefined' ? document : null);
        if (!doc || typeof doc.querySelectorAll !== 'function')
            return [];
        const triggers = Array.from(doc.querySelectorAll('.nav-item-top, nav span, .nav-item > span, .nav-item > a, [data-menu-trigger]'));
        const out = [];
        const seen = new Set();
        const normalize = (_a = options === null || options === void 0 ? void 0 : options.normalizer) !== null && _a !== void 0 ? _a : ((p) => normalizeNavTarget(p));
        for (const trigger of triggers) {
            const label = (trigger.textContent || '')
                .replace(/[>›▼▲]/g, ' ')
                .trim()
                .replace(/\s+/g, ' ')
                .slice(0, 80);
            const key = label.toLocaleLowerCase('cs-CZ');
            if (!label || label.length < 2 || seen.has(key))
                continue;
            const container = ((_b = trigger.closest) === null || _b === void 0 ? void 0 : _b.call(trigger, '.nav-item, li, div')) || trigger.parentElement;
            const anchors = container ? Array.from(container.querySelectorAll('a[href]')) : [];
            const links = [];
            const seenPaths = new Set();
            for (const a of anchors) {
                const raw = (((_c = a.getAttribute) === null || _c === void 0 ? void 0 : _c.call(a, 'href')) || a.href || '').trim();
                const path = normalize(raw);
                if (!path || path === '/' || seenPaths.has(path))
                    continue;
                const linkLabel = (a.textContent || ((_d = a.getAttribute) === null || _d === void 0 ? void 0 : _d.call(a, 'aria-label')) || '')
                    .trim()
                    .replace(/\s+/g, ' ')
                    .slice(0, 80);
                if (!linkLabel)
                    continue;
                seenPaths.add(path);
                links.push({ label: linkLabel, path });
            }
            if (links.length > 0) {
                seen.add(key);
                out.push({ label, links });
            }
        }
        return out;
    }
    catch {
        return [];
    }
}
const SAFE_ID_RE = /^[a-zA-Z0-9_-]+$/;
const AGENT_UI_SELECTOR = '[data-fm-agent-ui], [data-chat-panel]';
/**
 * Selektor, který v aktuální stránce ukazuje právě na tento prvek. Skutečné weby id
 * většinou nemají, proto se cesta skládá za běhu ze živé struktury stránky.
 */
function liveSelectorFor(el, doc, preferred = []) {
    var _a, _b, _c;
    const hits = (selector) => {
        var _a;
        try {
            return ((_a = doc.querySelector) === null || _a === void 0 ? void 0 : _a.call(doc, selector)) === el;
        }
        catch {
            return false;
        }
    };
    const id = String(((_a = el.getAttribute) === null || _a === void 0 ? void 0 : _a.call(el, 'id')) || el.id || '').trim();
    if (SAFE_ID_RE.test(id))
        preferred = [`#${id}`, ...preferred];
    const direct = preferred.find(hits);
    if (direct)
        return direct;
    const path = [];
    for (let node = el; (node === null || node === void 0 ? void 0 : node.parentElement) && path.length < 40; node = node.parentElement) {
        const nodeId = String(((_b = node.getAttribute) === null || _b === void 0 ? void 0 : _b.call(node, 'id')) || '').trim();
        if (node !== el && SAFE_ID_RE.test(nodeId)) {
            const selector = [`#${nodeId}`, ...path].join(' > ');
            if (hits(selector))
                return selector;
        }
        const tag = String(node.tagName || '').toLowerCase();
        if (tag === 'body')
            return hits(['body', ...path].join(' > ')) ? ['body', ...path].join(' > ') : '';
        if (!/^[a-z][a-z0-9-]*$/.test(tag))
            return '';
        const same = Array.from((_c = node.parentElement.children) !== null && _c !== void 0 ? _c : []).filter((item) => item.tagName === node.tagName);
        path.unshift(`${tag}:nth-of-type(${same.indexOf(node) + 1})`);
    }
    return '';
}
export function collectDomInteractiveTargets(rootDoc, options) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q;
    try {
        const doc = rootDoc !== null && rootDoc !== void 0 ? rootDoc : (typeof document !== 'undefined' ? document : null);
        if (!doc || typeof doc.querySelectorAll !== 'function')
            return [];
        const max = (_a = options === null || options === void 0 ? void 0 : options.maxTargets) !== null && _a !== void 0 ? _a : 120;
        const out = [];
        const seen = new Set();
        const pushTarget = (target) => {
            if (out.length >= max)
                return;
            const cleanLabel = target.label.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ')
                .replace(/[\s+×▾▼▲▸►›»]+$/u, '').trim().slice(0, 80);
            if (!cleanLabel || cleanLabel.length < 2 || !target.selector)
                return;
            const dedupeKey = `${target.kind}:${target.selector}`;
            if (seen.has(dedupeKey))
                return;
            seen.add(dedupeKey);
            out.push({ ...target, label: cleanLabel });
        };
        // 1. Named sections with headings
        const sections = Array.from(doc.querySelectorAll('section[id], [data-section][id]'));
        for (const sec of sections) {
            const id = (((_b = sec.getAttribute) === null || _b === void 0 ? void 0 : _b.call(sec, 'id')) || sec.id || '').trim();
            if (!id || !/^[a-zA-Z0-9_-]+$/.test(id))
                continue;
            const heading = (_c = sec.querySelector) === null || _c === void 0 ? void 0 : _c.call(sec, 'h1, h2, h3, h4');
            const label = ((heading === null || heading === void 0 ? void 0 : heading.textContent) || ((_d = sec.getAttribute) === null || _d === void 0 ? void 0 : _d.call(sec, 'aria-label')) || ((_e = sec.getAttribute) === null || _e === void 0 ? void 0 : _e.call(sec, 'data-section')) || id).trim();
            pushTarget({
                id,
                label,
                selector: `#${id}`,
                kind: 'section',
                tool: 'scroll_to',
            });
        }
        // 2. Tabs & category filters
        const tabs = Array.from(doc.querySelectorAll('[role="tab"], [data-tab], [data-filter], [data-service]'));
        for (const tab of tabs) {
            const id = (((_f = tab.getAttribute) === null || _f === void 0 ? void 0 : _f.call(tab, 'id')) || tab.id || '').trim();
            const dataTab = (((_g = tab.getAttribute) === null || _g === void 0 ? void 0 : _g.call(tab, 'data-tab')) || '').trim();
            const dataFilter = (((_h = tab.getAttribute) === null || _h === void 0 ? void 0 : _h.call(tab, 'data-filter')) || '').trim();
            const dataService = (((_j = tab.getAttribute) === null || _j === void 0 ? void 0 : _j.call(tab, 'data-service')) || '').trim();
            if ((_k = tab.closest) === null || _k === void 0 ? void 0 : _k.call(tab, AGENT_UI_SELECTOR))
                continue;
            const label = (tab.textContent || ((_l = tab.getAttribute) === null || _l === void 0 ? void 0 : _l.call(tab, 'aria-label')) || dataTab || dataFilter || dataService || id).trim();
            const byData = [['data-tab', dataTab], ['data-filter', dataFilter], ['data-service', dataService]]
                .filter(([, value]) => SAFE_ID_RE.test(value))
                .map(([name, value]) => `[${name}="${value}"]`);
            const selector = liveSelectorFor(tab, doc, byData);
            if (!selector)
                continue;
            pushTarget({
                id: id || dataTab || dataFilter || dataService || selector,
                label,
                selector,
                kind: 'tab',
                tool: 'switch_tab',
            });
        }
        // 3. Accordions: <details> and buttons with aria-expanded (site menus are handled separately)
        const summaries = Array.from(doc.querySelectorAll('details > summary'));
        const expanders = Array.from(doc.querySelectorAll('button[aria-expanded], [role="button"][aria-expanded]'))
            .filter(el => {
            var _a, _b, _c;
            return !((_a = el.closest) === null || _a === void 0 ? void 0 : _a.call(el, 'nav, header, [role="menubar"]'))
                && ((_b = el.getAttribute) === null || _b === void 0 ? void 0 : _b.call(el, 'aria-haspopup')) == null
                && ((_c = el.getAttribute) === null || _c === void 0 ? void 0 : _c.call(el, 'role')) !== 'tab';
        });
        [...summaries, ...expanders].forEach((summary, idx) => {
            var _a, _b, _c, _d;
            if ((_a = summary.closest) === null || _a === void 0 ? void 0 : _a.call(summary, AGENT_UI_SELECTOR))
                return;
            const details = summaries.includes(summary) ? summary.parentElement : summary;
            const id = (((_b = details === null || details === void 0 ? void 0 : details.getAttribute) === null || _b === void 0 ? void 0 : _b.call(details, 'id')) || (details === null || details === void 0 ? void 0 : details.id) || ((_c = summary.getAttribute) === null || _c === void 0 ? void 0 : _c.call(summary, 'id')) || summary.id || '').trim();
            const label = (summary.textContent || ((_d = summary.getAttribute) === null || _d === void 0 ? void 0 : _d.call(summary, 'aria-label')) || '').trim();
            const selector = liveSelectorFor(details, doc);
            if (!selector)
                return;
            pushTarget({
                id: id || `accordion-${idx}`,
                label,
                selector,
                kind: 'accordion',
                tool: 'open_accordion',
            });
        });
        // 4. Explicit agent action buttons
        const buttons = Array.from(doc.querySelectorAll('[data-fm-action], button[id]'));
        for (const btn of buttons) {
            if (isUnsafeAutonomousClick(btn) || expanders.includes(btn) || ((_m = btn.closest) === null || _m === void 0 ? void 0 : _m.call(btn, AGENT_UI_SELECTOR)))
                continue;
            const id = (((_o = btn.getAttribute) === null || _o === void 0 ? void 0 : _o.call(btn, 'id')) || btn.id || '').trim();
            const fmAction = (((_p = btn.getAttribute) === null || _p === void 0 ? void 0 : _p.call(btn, 'data-fm-action')) || '').trim();
            const label = (btn.textContent || ((_q = btn.getAttribute) === null || _q === void 0 ? void 0 : _q.call(btn, 'aria-label')) || fmAction || id).trim();
            let selector = '';
            if (fmAction && /^[a-zA-Z0-9_-]+$/.test(fmAction))
                selector = `[data-fm-action="${fmAction}"]`;
            else if (id && /^[a-zA-Z0-9_-]+$/.test(id))
                selector = `#${id}`;
            if (!selector)
                continue;
            pushTarget({
                id: fmAction || id,
                label,
                selector,
                kind: 'button',
                tool: 'click_element',
            });
        }
        return out;
    }
    catch {
        return [];
    }
}
export function findInteractiveTargetIntent(userText, targets, options) {
    var _a;
    const queryText = normalizeNavText(userText);
    const aliases = (options === null || options === void 0 ? void 0 : options.aliases) ? { ...DEFAULT_TOKEN_ALIASES, ...options.aliases } : DEFAULT_TOKEN_ALIASES;
    const stopWords = (_a = options === null || options === void 0 ? void 0 : options.stopWords) !== null && _a !== void 0 ? _a : DEFAULT_STOP_WORDS;
    const queryTokens = meaningfulTokens(userText, aliases, stopWords).filter((t) => !['klikni', 'kliknete', 'prepni', 'prepnete', 'vyber', 'vyberte', 'oznac', 'oznacte', 'karta', 'kartu', 'zalozka', 'zalozku', 'tab'].includes(t));
    if (!queryText || queryTokens.length === 0 || !Array.isArray(targets))
        return null;
    let best = null;
    let bestScore = -1;
    for (const target of targets) {
        if (!target || !target.selector || !target.label)
            continue;
        const labelText = normalizeNavText(target.label);
        const candidateTokens = meaningfulTokens(`${target.label} ${target.id}`, aliases, stopWords);
        if (candidateTokens.length === 0)
            continue;
        const everyTokenMatches = queryTokens.every((query) => candidateTokens.some((candidate) => tokenMatches(query, candidate)));
        if (!everyTokenMatches)
            continue;
        let score = 50 + queryTokens.length * 10;
        if (labelText && queryText.includes(labelText))
            score += 100 + labelText.length;
        if (queryTokens.length === candidateTokens.length)
            score += 5;
        if (score > bestScore) {
            bestScore = score;
            best = target;
        }
    }
    return best;
}
export class PendingNavigationManager {
    constructor() {
        this.pending = null;
        this.timer = null;
        this.onExecute = null;
        this.isVoiceActive = null;
    }
    schedule(action, onExecute, isVoiceActive, failsafeMs = 4000) {
        this.cancel();
        this.pending = action;
        this.onExecute = onExecute;
        this.isVoiceActive = isVoiceActive;
        const armFailsafe = () => {
            this.timer = setTimeout(() => {
                var _a;
                this.timer = null;
                if ((_a = this.isVoiceActive) === null || _a === void 0 ? void 0 : _a.call(this)) {
                    armFailsafe();
                    return;
                }
                this.flush();
            }, failsafeMs);
        };
        armFailsafe();
    }
    flush() {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        const action = this.pending;
        const execute = this.onExecute;
        this.pending = null;
        this.onExecute = null;
        this.isVoiceActive = null;
        if (action && execute) {
            execute(action);
            return true;
        }
        return false;
    }
    cancel() {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        this.pending = null;
        this.onExecute = null;
        this.isVoiceActive = null;
    }
    isPending() {
        return this.pending !== null;
    }
    getPending() {
        return this.pending;
    }
}
//# sourceMappingURL=SiteNavigation.js.map