import { SafetyShield } from './SafetyShield.js';
import { normalizeText } from './text.js';

export interface VisibleSectionInfo {
  id?: string;
  heading: string;
  selector: string;
  ratio: number;
  role?: string;
}

export interface ActiveControlInfo {
  kind: 'tab' | 'accordion';
  label: string;
  selector: string;
}

export interface PageContextSnapshot {
  pathname: string;
  visibleSections: VisibleSectionInfo[];
  primarySection: VisibleSectionInfo | null;
  activeControls: ActiveControlInfo[];
  selectedText?: string;
}

export interface DeicticResolution {
  resolved: boolean;
  enrichedQuery: string;
  anchorLabel?: string;
  source: 'selection' | 'primary-section' | 'active-control' | 'none';
}

export interface PageContextSensorOptions {
  scope?: Record<string, any>;
  sectionSelector?: string;
  maxSelectionChars?: number;
}

const SKIP_CONTEXT_SELECTOR =
  '[data-chat-panel], [data-fm-ui], [data-fm-agent-ui], [data-fm-callout], [data-private], [data-sensitive], input, textarea, select';

const DEFAULT_SECTION_SELECTOR =
  'main section[id], section[id], article.price-card, .price-card, main > article, [data-section]';

const DEICTIC_QUERY_RE =
  /\b(?:tohle|toto|tento|tato|tuto|tomhle|tomuto|tohoto|tahle|tenhle|tady|zde|to\s+nahore|to\s+dole|to\s+na\s+strance|tento\s+usek|tato\s+karta|tento\s+tarif|this|this\s+one|this\s+plan|this\s+section|that\s+one|here)\b/;

const SAFE_ID_RE = /^[A-Za-z0-9_-]+$/;

function cleanLabel(value: unknown, max = 96): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function computeViewportRatio(
  rect: { top: number; bottom: number; left: number; right: number; width: number; height: number },
  viewportW: number,
  viewportH: number,
): number {
  if (!rect || rect.height <= 0 || rect.width <= 0 || viewportH <= 0 || viewportW <= 0) return 0;
  const visibleH = Math.max(0, Math.min(rect.bottom, viewportH) - Math.max(rect.top, 0));
  const visibleW = Math.max(0, Math.min(rect.right, viewportW) - Math.max(rect.left, 0));
  if (visibleH <= 0 || visibleW <= 0) return 0;
  const area = rect.width * rect.height;
  const visibleArea = visibleW * visibleH;
  const viewportFraction = visibleH / viewportH;
  return Math.min(1, Math.max(visibleArea / area, viewportFraction));
}

function selectorForElement(el: Element): string {
  const id = (el.getAttribute?.('id') || '').trim();
  if (id && SAFE_ID_RE.test(id)) return `#${id}`;
  const dataSection = (el.getAttribute?.('data-section') || '').trim();
  if (dataSection && SAFE_ID_RE.test(dataSection)) return `[data-section="${dataSection}"]`;
  const tag = (el.tagName || 'section').toLowerCase();
  return tag;
}

function headingForSection(el: Element): string {
  const headingEl = typeof el.querySelector === 'function'
    ? el.querySelector('h1, h2, h3, h4, summary, legend')
    : null;
  const raw = headingEl?.textContent || el.getAttribute?.('aria-label') || el.getAttribute?.('data-section') || el.getAttribute?.('id') || '';
  return cleanLabel(raw, 96);
}

/**
 * 100% local, PII-free Viewport & Attention Observer (GhostPilot 4.0 / G1).
 * Observes visible sections, active tabs/accordions, and safe non-PII text selections
 * so the agent understands spatial references like "A kolik stojí tohle?".
 */
export class PageContextSensor {
  private readonly scope: Record<string, any>;
  private readonly sectionSelector: string;
  private readonly maxSelectionChars: number;
  private observer: IntersectionObserver | null = null;
  private observedRatios = new Map<Element, number>();
  private running = false;

  constructor(options: PageContextSensorOptions = {}) {
    this.scope = options.scope ?? (globalThis as Record<string, any>);
    this.sectionSelector = options.sectionSelector ?? DEFAULT_SECTION_SELECTOR;
    this.maxSelectionChars = Math.max(24, Math.min(240, options.maxSelectionChars ?? 160));
  }

  private getDocument(): Document | null {
    if (typeof this.scope.document !== 'undefined') return this.scope.document as Document;
    if (typeof this.scope.window?.document !== 'undefined') return this.scope.window.document as Document;
    return null;
  }

  private getWindow(): Window | null {
    if (typeof this.scope.window !== 'undefined') return this.scope.window as Window;
    if (typeof this.scope.document?.defaultView !== 'undefined') return this.scope.document.defaultView as Window;
    return null;
  }

  start(): boolean {
    if (this.running) return true;
    const doc = this.getDocument();
    const win = this.getWindow() as any;
    if (!doc) return false;
    this.running = true;

    const IOCtor = win?.IntersectionObserver ?? (globalThis as any).IntersectionObserver;
    if (typeof IOCtor === 'function') {
      try {
        this.observer = new IOCtor(
          (entries: Array<{ target: Element; intersectionRatio: number; isIntersecting: boolean }>) => {
            for (const entry of entries) {
              if (!entry?.target) continue;
              if (entry.isIntersecting && entry.intersectionRatio > 0) {
                this.observedRatios.set(entry.target, entry.intersectionRatio);
              } else {
                this.observedRatios.delete(entry.target);
              }
            }
          },
          { threshold: [0, 0.15, 0.35, 0.6, 0.9] },
        );
        const candidates = Array.from(doc.querySelectorAll(this.sectionSelector));
        for (const el of candidates) {
          if (el.closest?.(SKIP_CONTEXT_SELECTOR)) continue;
          this.observer!.observe(el);
        }
      } catch {
        this.observer = null;
      }
    }
    return true;
  }

  stop(): void {
    this.running = false;
    try {
      this.observer?.disconnect();
    } catch {}
    this.observer = null;
    this.observedRatios.clear();
  }

  private readSafeSelection(doc: Document, win: Window | null): string | undefined {
    try {
      const sel = win?.getSelection?.() ?? doc.getSelection?.();
      if (!sel || sel.isCollapsed) return undefined;
      const anchor = sel.anchorNode as Node | null;
      const anchorEl = anchor && (anchor.nodeType === 1 ? (anchor as Element) : anchor.parentElement);
      if (anchorEl && typeof anchorEl.closest === 'function' && anchorEl.closest(SKIP_CONTEXT_SELECTOR)) {
        return undefined;
      }
      const raw = cleanLabel(sel.toString(), this.maxSelectionChars);
      if (raw.length < 3) return undefined;
      // Never capture visitor-entered or page-embedded PII into context
      if (SafetyShield.sanitizePii(raw) !== raw) return undefined;
      return raw;
    } catch {
      return undefined;
    }
  }

  private collectActiveControls(doc: Document): ActiveControlInfo[] {
    const out: ActiveControlInfo[] = [];
    const seen = new Set<string>();
    try {
      const tabs = Array.from(doc.querySelectorAll('[role="tab"][aria-selected="true"], [data-tab].active, [data-filter].active'));
      for (const tab of tabs) {
        if (tab.closest?.(SKIP_CONTEXT_SELECTOR)) continue;
        const label = cleanLabel(tab.textContent || tab.getAttribute?.('aria-label') || '', 80);
        if (!label || seen.has(`tab:${label}`)) continue;
        seen.add(`tab:${label}`);
        out.push({ kind: 'tab', label, selector: selectorForElement(tab) });
      }

      const openDetails = Array.from(doc.querySelectorAll('details[open] > summary, button[aria-expanded="true"]'));
      for (const el of openDetails) {
        if (el.closest?.(SKIP_CONTEXT_SELECTOR) || el.closest?.('nav, header')) continue;
        const label = cleanLabel(el.textContent || el.getAttribute?.('aria-label') || '', 80);
        if (!label || seen.has(`acc:${label}`)) continue;
        seen.add(`acc:${label}`);
        out.push({ kind: 'accordion', label, selector: selectorForElement(el) });
      }
    } catch {}
    return out.slice(0, 6);
  }

  snapshot(): PageContextSnapshot {
    const doc = this.getDocument();
    const win = this.getWindow();
    const pathname = (win as any)?.location?.pathname || '/';
    if (!doc) {
      return {
        pathname,
        visibleSections: [],
        primarySection: null,
        activeControls: [],
      };
    }

    const viewportW = (win as any)?.innerWidth || 1280;
    const viewportH = (win as any)?.innerHeight || 720;
    const visible: VisibleSectionInfo[] = [];
    const seenHeadings = new Set<string>();

    const candidates = Array.from(doc.querySelectorAll(this.sectionSelector));
    for (const el of candidates) {
      if (el.closest?.(SKIP_CONTEXT_SELECTOR)) continue;
      if (el.hasAttribute?.('hidden')) continue;
      const style = win?.getComputedStyle?.(el);
      if (style && (style.display === 'none' || style.visibility === 'hidden')) continue;

      let ratio = this.observedRatios.get(el) ?? 0;
      if (ratio <= 0 && typeof el.getBoundingClientRect === 'function') {
        ratio = computeViewportRatio(el.getBoundingClientRect(), viewportW, viewportH);
      }
      if (ratio <= 0.05) continue;

      const heading = headingForSection(el);
      if (!heading || seenHeadings.has(heading)) continue;
      seenHeadings.add(heading);

      const id = (el.getAttribute?.('id') || '').trim();
      const role = (el.getAttribute?.('role') || '').trim();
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
      primarySection: topSections[0] ?? null,
      activeControls,
      ...(selectedText ? { selectedText } : {}),
    };
  }
}

/**
 * Resolves a deictic visitor reference ("A kolik stojí tohle?", "Vysvětli tento úsek")
 * against the live local viewport snapshot without sending DOM text to any cloud model.
 */
export function resolveDeicticReference(
  query: string,
  context: PageContextSnapshot | null | undefined,
): DeicticResolution {
  const trimmed = String(query ?? '').trim();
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

  if (context.primarySection?.heading) {
    return {
      resolved: true,
      enrichedQuery: `${trimmed} (${context.primarySection.heading})`,
      anchorLabel: context.primarySection.heading,
      source: 'primary-section',
    };
  }

  if (context.activeControls[0]?.label) {
    return {
      resolved: true,
      enrichedQuery: `${trimmed} (${context.activeControls[0].label})`,
      anchorLabel: context.activeControls[0].label,
      source: 'active-control',
    };
  }

  return { resolved: false, enrichedQuery: trimmed, source: 'none' };
}
