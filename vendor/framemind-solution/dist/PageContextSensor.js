import { SafetyShield } from './SafetyShield.js';
import { normalizeText } from './text.js';
const SKIP_CONTEXT_SELECTOR = '[data-chat-panel], [data-fm-ui], [data-fm-agent-ui], [data-fm-callout], [data-private], [data-sensitive], input, textarea, select';
const DEFAULT_SECTION_SELECTOR = 'main section[id], section[id], article.price-card, .price-card, main > article, [data-section]';
const DEICTIC_QUERY_RE = /\b(?:tohle|toto|tento|tato|tuto|tomhle|tomuto|tohoto|tahle|tenhle|tady|zde|to\s+nahore|to\s+dole|to\s+na\s+strance|tento\s+usek|tato\s+karta|tento\s+tarif|this|this\s+one|this\s+plan|this\s+section|that\s+one|here)\b/;
const SAFE_ID_RE = /^[A-Za-z0-9_-]+$/;
function cleanLabel(value, max = 96) {
    return String(value !== null && value !== void 0 ? value : '')
        .replace(/[\u0000-\u001f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max);
}
function computeViewportRatio(rect, viewportW, viewportH) {
    if (!rect || rect.height <= 0 || rect.width <= 0 || viewportH <= 0 || viewportW <= 0)
        return 0;
    const visibleH = Math.max(0, Math.min(rect.bottom, viewportH) - Math.max(rect.top, 0));
    const visibleW = Math.max(0, Math.min(rect.right, viewportW) - Math.max(rect.left, 0));
    if (visibleH <= 0 || visibleW <= 0)
        return 0;
    const area = rect.width * rect.height;
    const visibleArea = visibleW * visibleH;
    const viewportFraction = visibleH / viewportH;
    return Math.min(1, Math.max(visibleArea / area, viewportFraction));
}
function selectorForElement(el) {
    var _a, _b;
    const id = (((_a = el.getAttribute) === null || _a === void 0 ? void 0 : _a.call(el, 'id')) || '').trim();
    if (id && SAFE_ID_RE.test(id))
        return `#${id}`;
    const dataSection = (((_b = el.getAttribute) === null || _b === void 0 ? void 0 : _b.call(el, 'data-section')) || '').trim();
    if (dataSection && SAFE_ID_RE.test(dataSection))
        return `[data-section="${dataSection}"]`;
    const tag = (el.tagName || 'section').toLowerCase();
    return tag;
}
function headingForSection(el) {
    var _a, _b, _c;
    const headingEl = typeof el.querySelector === 'function'
        ? el.querySelector('h1, h2, h3, h4, summary, legend')
        : null;
    const raw = (headingEl === null || headingEl === void 0 ? void 0 : headingEl.textContent) || ((_a = el.getAttribute) === null || _a === void 0 ? void 0 : _a.call(el, 'aria-label')) || ((_b = el.getAttribute) === null || _b === void 0 ? void 0 : _b.call(el, 'data-section')) || ((_c = el.getAttribute) === null || _c === void 0 ? void 0 : _c.call(el, 'id')) || '';
    return cleanLabel(raw, 96);
}
/**
 * 100% local, PII-free Viewport & Attention Observer (GhostPilot 4.0 / G1).
 * Observes visible sections, active tabs/accordions, and safe non-PII text selections
 * so the agent understands spatial references like "A kolik stojí tohle?".
 */
export class PageContextSensor {
    constructor(options = {}) {
        var _a, _b, _c;
        this.observer = null;
        this.observedRatios = new Map();
        this.running = false;
        this.scope = (_a = options.scope) !== null && _a !== void 0 ? _a : globalThis;
        this.sectionSelector = (_b = options.sectionSelector) !== null && _b !== void 0 ? _b : DEFAULT_SECTION_SELECTOR;
        this.maxSelectionChars = Math.max(24, Math.min(240, (_c = options.maxSelectionChars) !== null && _c !== void 0 ? _c : 160));
    }
    getDocument() {
        var _a;
        if (typeof this.scope.document !== 'undefined')
            return this.scope.document;
        if (typeof ((_a = this.scope.window) === null || _a === void 0 ? void 0 : _a.document) !== 'undefined')
            return this.scope.window.document;
        return null;
    }
    getWindow() {
        var _a;
        if (typeof this.scope.window !== 'undefined')
            return this.scope.window;
        if (typeof ((_a = this.scope.document) === null || _a === void 0 ? void 0 : _a.defaultView) !== 'undefined')
            return this.scope.document.defaultView;
        return null;
    }
    start() {
        var _a, _b;
        if (this.running)
            return true;
        const doc = this.getDocument();
        const win = this.getWindow();
        if (!doc)
            return false;
        this.running = true;
        const IOCtor = (_a = win === null || win === void 0 ? void 0 : win.IntersectionObserver) !== null && _a !== void 0 ? _a : globalThis.IntersectionObserver;
        if (typeof IOCtor === 'function') {
            try {
                this.observer = new IOCtor((entries) => {
                    for (const entry of entries) {
                        if (!(entry === null || entry === void 0 ? void 0 : entry.target))
                            continue;
                        if (entry.isIntersecting && entry.intersectionRatio > 0) {
                            this.observedRatios.set(entry.target, entry.intersectionRatio);
                        }
                        else {
                            this.observedRatios.delete(entry.target);
                        }
                    }
                }, { threshold: [0, 0.15, 0.35, 0.6, 0.9] });
                const candidates = Array.from(doc.querySelectorAll(this.sectionSelector));
                for (const el of candidates) {
                    if ((_b = el.closest) === null || _b === void 0 ? void 0 : _b.call(el, SKIP_CONTEXT_SELECTOR))
                        continue;
                    this.observer.observe(el);
                }
            }
            catch {
                this.observer = null;
            }
        }
        return true;
    }
    stop() {
        var _a;
        this.running = false;
        try {
            (_a = this.observer) === null || _a === void 0 ? void 0 : _a.disconnect();
        }
        catch { }
        this.observer = null;
        this.observedRatios.clear();
    }
    readSafeSelection(doc, win) {
        var _a, _b, _c;
        try {
            const sel = (_b = (_a = win === null || win === void 0 ? void 0 : win.getSelection) === null || _a === void 0 ? void 0 : _a.call(win)) !== null && _b !== void 0 ? _b : (_c = doc.getSelection) === null || _c === void 0 ? void 0 : _c.call(doc);
            if (!sel || sel.isCollapsed)
                return undefined;
            const anchor = sel.anchorNode;
            const anchorEl = anchor && (anchor.nodeType === 1 ? anchor : anchor.parentElement);
            if (anchorEl && typeof anchorEl.closest === 'function' && anchorEl.closest(SKIP_CONTEXT_SELECTOR)) {
                return undefined;
            }
            const raw = cleanLabel(sel.toString(), this.maxSelectionChars);
            if (raw.length < 3)
                return undefined;
            // Never capture visitor-entered or page-embedded PII into context
            if (SafetyShield.sanitizePii(raw) !== raw)
                return undefined;
            return raw;
        }
        catch {
            return undefined;
        }
    }
    collectActiveControls(doc) {
        var _a, _b, _c, _d, _e;
        const out = [];
        const seen = new Set();
        try {
            const tabs = Array.from(doc.querySelectorAll('[role="tab"][aria-selected="true"], [data-tab].active, [data-filter].active'));
            for (const tab of tabs) {
                if ((_a = tab.closest) === null || _a === void 0 ? void 0 : _a.call(tab, SKIP_CONTEXT_SELECTOR))
                    continue;
                const label = cleanLabel(tab.textContent || ((_b = tab.getAttribute) === null || _b === void 0 ? void 0 : _b.call(tab, 'aria-label')) || '', 80);
                if (!label || seen.has(`tab:${label}`))
                    continue;
                seen.add(`tab:${label}`);
                out.push({ kind: 'tab', label, selector: selectorForElement(tab) });
            }
            const openDetails = Array.from(doc.querySelectorAll('details[open] > summary, button[aria-expanded="true"]'));
            for (const el of openDetails) {
                if (((_c = el.closest) === null || _c === void 0 ? void 0 : _c.call(el, SKIP_CONTEXT_SELECTOR)) || ((_d = el.closest) === null || _d === void 0 ? void 0 : _d.call(el, 'nav, header')))
                    continue;
                const label = cleanLabel(el.textContent || ((_e = el.getAttribute) === null || _e === void 0 ? void 0 : _e.call(el, 'aria-label')) || '', 80);
                if (!label || seen.has(`acc:${label}`))
                    continue;
                seen.add(`acc:${label}`);
                out.push({ kind: 'accordion', label, selector: selectorForElement(el) });
            }
        }
        catch { }
        return out.slice(0, 6);
    }
    snapshot() {
        var _a, _b, _c, _d, _e, _f, _g, _h;
        const doc = this.getDocument();
        const win = this.getWindow();
        const pathname = ((_a = win === null || win === void 0 ? void 0 : win.location) === null || _a === void 0 ? void 0 : _a.pathname) || '/';
        if (!doc) {
            return {
                pathname,
                visibleSections: [],
                primarySection: null,
                activeControls: [],
            };
        }
        const viewportW = (win === null || win === void 0 ? void 0 : win.innerWidth) || 1280;
        const viewportH = (win === null || win === void 0 ? void 0 : win.innerHeight) || 720;
        const visible = [];
        const seenHeadings = new Set();
        const candidates = Array.from(doc.querySelectorAll(this.sectionSelector));
        for (const el of candidates) {
            if ((_b = el.closest) === null || _b === void 0 ? void 0 : _b.call(el, SKIP_CONTEXT_SELECTOR))
                continue;
            if ((_c = el.hasAttribute) === null || _c === void 0 ? void 0 : _c.call(el, 'hidden'))
                continue;
            const style = (_d = win === null || win === void 0 ? void 0 : win.getComputedStyle) === null || _d === void 0 ? void 0 : _d.call(win, el);
            if (style && (style.display === 'none' || style.visibility === 'hidden'))
                continue;
            let ratio = (_e = this.observedRatios.get(el)) !== null && _e !== void 0 ? _e : 0;
            if (ratio <= 0 && typeof el.getBoundingClientRect === 'function') {
                ratio = computeViewportRatio(el.getBoundingClientRect(), viewportW, viewportH);
            }
            if (ratio <= 0.05)
                continue;
            const heading = headingForSection(el);
            if (!heading || seenHeadings.has(heading))
                continue;
            seenHeadings.add(heading);
            const id = (((_f = el.getAttribute) === null || _f === void 0 ? void 0 : _f.call(el, 'id')) || '').trim();
            const role = (((_g = el.getAttribute) === null || _g === void 0 ? void 0 : _g.call(el, 'role')) || '').trim();
            visible.push({
                ...(id ? { id } : {}),
                heading,
                selector: selectorForElement(el),
                ratio: Math.round(ratio * 100) / 100,
                ...(role ? { role } : {}),
            });
        }
        visible.sort((a, b) => b.ratio - a.ratio);
        const topSections = visible.slice(0, 3);
        const activeControls = this.collectActiveControls(doc);
        const selectedText = this.readSafeSelection(doc, win);
        return {
            pathname,
            visibleSections: topSections,
            primarySection: (_h = topSections[0]) !== null && _h !== void 0 ? _h : null,
            activeControls,
            ...(selectedText ? { selectedText } : {}),
        };
    }
}
/**
 * Resolves a deictic visitor reference ("A kolik stojí tohle?", "Vysvětli tento úsek")
 * against the live local viewport snapshot without sending DOM text to any cloud model.
 */
export function resolveDeicticReference(query, context) {
    var _a, _b;
    const trimmed = String(query !== null && query !== void 0 ? query : '').trim();
    if (!trimmed || !context) {
        return { resolved: false, enrichedQuery: trimmed, source: 'none' };
    }
    const norm = normalizeText(trimmed);
    const words = norm.split(' ').filter(Boolean);
    if (words.length === 0 || words.length > 14 || !DEICTIC_QUERY_RE.test(norm)) {
        return { resolved: false, enrichedQuery: trimmed, source: 'none' };
    }
    if (context.selectedText) {
        return {
            resolved: true,
            enrichedQuery: `${trimmed} (${context.selectedText})`,
            anchorLabel: context.selectedText,
            source: 'selection',
        };
    }
    if ((_a = context.primarySection) === null || _a === void 0 ? void 0 : _a.heading) {
        return {
            resolved: true,
            enrichedQuery: `${trimmed} (${context.primarySection.heading})`,
            anchorLabel: context.primarySection.heading,
            source: 'primary-section',
        };
    }
    if ((_b = context.activeControls[0]) === null || _b === void 0 ? void 0 : _b.label) {
        return {
            resolved: true,
            enrichedQuery: `${trimmed} (${context.activeControls[0].label})`,
            anchorLabel: context.activeControls[0].label,
            source: 'active-control',
        };
    }
    return { resolved: false, enrichedQuery: trimmed, source: 'none' };
}
//# sourceMappingURL=PageContextSensor.js.map