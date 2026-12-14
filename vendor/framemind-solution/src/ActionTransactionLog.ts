import { canWriteField } from './ClickSafety.js';

export interface ActionTransactionRecord {
  id: string;
  tool: string;
  timestamp: number;
  verified: boolean;
  reason?: string;
}

export interface ActionTransactionEntry extends ActionTransactionRecord {
  undo: () => boolean;
}

export interface ActionVerificationResult {
  verified: boolean;
  reason: string;
}

/**
 * Bounded, PII-free transaction stack for reversible GhostPilot 3.0 DOM actions.
 * Never stores visitor text or secret values in history summaries.
 */
export class ActionTransactionLog {
  private readonly entries: ActionTransactionEntry[] = [];
  private readonly maxEntries: number;
  private seq = 0;

  constructor(maxEntries = 30) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  record(input: {
    tool: string;
    verified: boolean;
    reason?: string;
    undo: () => boolean;
  }): ActionTransactionRecord {
    this.seq += 1;
    const entry: ActionTransactionEntry = {
      id: `tx_${this.seq}`,
      tool: input.tool,
      timestamp: Date.now(),
      verified: input.verified,
      ...(input.reason ? { reason: input.reason } : {}),
      undo: input.undo,
    };
    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.shift();
    }
    return this.toPublicRecord(entry);
  }

  canUndo(): boolean {
    return this.entries.length > 0;
  }

  size(): number {
    return this.entries.length;
  }

  rollbackLast(): { undone: boolean; entry?: ActionTransactionRecord } {
    const entry = this.entries.pop();
    if (!entry) return { undone: false };
    let undone = false;
    try {
      undone = Boolean(entry.undo());
    } catch {
      undone = false;
    }
    return { undone, entry: this.toPublicRecord(entry) };
  }

  rollbackAll(): { count: number; failed: number } {
    let count = 0;
    let failed = 0;
    while (this.entries.length > 0) {
      const res = this.rollbackLast();
      if (res.undone) count += 1;
      else failed += 1;
    }
    return { count, failed };
  }

  getHistory(): ActionTransactionRecord[] {
    return this.entries.map((e) => this.toPublicRecord(e));
  }

  clear(): void {
    this.entries.length = 0;
  }

  private toPublicRecord(entry: ActionTransactionEntry): ActionTransactionRecord {
    return {
      id: entry.id,
      tool: entry.tool,
      timestamp: entry.timestamp,
      verified: entry.verified,
      ...(entry.reason ? { reason: entry.reason } : {}),
    };
  }
}

/**
 * Sets input/textarea values via native prototype descriptors so React/Vue/Next
 * controlled inputs observe the update, then dispatches input/change events.
 */
export function setFormFieldValueSafe(
  elem: HTMLInputElement | HTMLTextAreaElement,
  value: string,
  scope: Record<string, any> = globalThis as Record<string, any>,
): ActionVerificationResult {
  if (!elem || typeof value !== 'string' || !canWriteField(elem)) {
    return { verified: false, reason: 'invalid-target-or-value' };
  }
  const win = scope?.window ?? (typeof globalThis.window !== 'undefined' ? globalThis.window : null);
  const tag = String((elem as any).tagName || '').toUpperCase();

  try {
    if (typeof elem.focus === 'function') elem.focus();
    if (!canWriteField(elem)) return { verified: false, reason: 'field-unavailable' };
    const proto =
      tag === 'TEXTAREA'
        ? win?.HTMLTextAreaElement?.prototype
        : win?.HTMLInputElement?.prototype;
    const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : undefined;
    if (descriptor && typeof descriptor.set === 'function') {
      descriptor.set.call(elem, value);
    } else {
      elem.value = value;
    }

    const EventCtor = win?.Event ?? (globalThis as any).Event;
    const InputEventCtor = win?.InputEvent ?? EventCtor;
    if (typeof elem.dispatchEvent === 'function') {
      if (typeof InputEventCtor === 'function') {
        try {
          elem.dispatchEvent(new InputEventCtor('input', { bubbles: true, cancelable: true, data: value }));
        } catch {
          elem.dispatchEvent(new EventCtor('input', { bubbles: true, cancelable: true }));
        }
      }
      if (typeof EventCtor === 'function') {
        elem.dispatchEvent(new EventCtor('change', { bubbles: true, cancelable: true }));
      }
    }
  } catch {
    return { verified: false, reason: 'field-write-error' };
  }

  const actual = typeof elem.value === 'string' ? elem.value : '';
  return actual === value
    ? { verified: true, reason: 'value-matched' }
    : { verified: false, reason: 'value-mismatch-after-write' };
}

/**
 * Post-action DOM verification: checks whether an autonomous UI action produced
 * an observable DOM state transition instead of blindly claiming success.
 */
export function verifyDomActionOutcome(
  tool: string,
  elem: Element | null,
  expected?: { value?: string; open?: boolean; selected?: boolean },
): ActionVerificationResult {
  if (!elem) return { verified: false, reason: 'missing-element' };
  if ('isConnected' in elem && elem.isConnected === false) {
    return { verified: false, reason: 'element-disconnected' };
  }

  const tag = String(elem.tagName || '').toUpperCase();
  if (tool === 'fill_field') {
    const val = (elem as HTMLInputElement).value;
    if (typeof expected?.value === 'string') {
      return val === expected.value
        ? { verified: true, reason: 'field-value-verified' }
        : { verified: false, reason: 'field-value-mismatch' };
    }
    return { verified: typeof val === 'string', reason: 'field-checked' };
  }

  if (tool === 'open_accordion' || tag === 'DETAILS') {
    const details = tag === 'DETAILS'
      ? (elem as HTMLDetailsElement)
      : (typeof elem.closest === 'function' ? (elem.closest('details') as HTMLDetailsElement | null) : null);
    if (details) {
      return details.open
        ? { verified: true, reason: 'details-open-verified' }
        : { verified: false, reason: 'details-remained-closed' };
    }
    const expanded = typeof elem.getAttribute === 'function' ? elem.getAttribute('aria-expanded') : null;
    if (expanded !== null) {
      return expanded === 'true'
        ? { verified: true, reason: 'aria-expanded-verified' }
        : { verified: false, reason: 'aria-expanded-false' };
    }
  }

  if (tool === 'switch_tab' || (typeof elem.getAttribute === 'function' && elem.getAttribute('role') === 'tab')) {
    const selected = typeof elem.getAttribute === 'function' ? elem.getAttribute('aria-selected') : null;
    if (selected !== null) {
      return selected === 'true'
        ? { verified: true, reason: 'tab-selected-verified' }
        : { verified: false, reason: 'tab-not-selected' };
    }
  }

  if (tool === 'switch_tab' || tool === 'open_accordion') {
    return { verified: false, reason: 'state-unobservable' };
  }
  return { verified: true, reason: 'element-connected' };
}

/**
 * Queries a CSS selector across the document and any open Shadow DOM roots.
 */
export function querySelectorDeep(root: Document | Element | ShadowRoot | null, selector: string): Element | null {
  if (!root || typeof (root as any).querySelector !== 'function') return null;
  try {
    const direct = (root as any).querySelector(selector);
    if (direct) return direct;
  } catch {
    return null;
  }

  const all = typeof (root as any).querySelectorAll === 'function' ? (root as any).querySelectorAll('*') : [];
  const limit = Math.min(all.length || 0, 800);
  for (let i = 0; i < limit; i += 1) {
    const host = all[i];
    if (host && host.shadowRoot) {
      const found = querySelectorDeep(host.shadowRoot, selector);
      if (found) return found;
    }
  }
  return null;
}
