import type { FrameMindEngine } from './FrameMindEngine.js';
import type { InPageActionDispatcher } from './InPageActionDispatcher.js';

export interface WebMcpToolDescriptor {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  execute?: (args: Record<string, unknown>) => Promise<unknown> | unknown;
}

export interface WebMcpModelContext {
  registerTool?: (tool: WebMcpToolDescriptor) => void | (() => void);
  unregisterTool?: (name: string) => void;
  getTools?: () => WebMcpToolDescriptor[];
  tools?: WebMcpToolDescriptor[];
}

export interface WebMcpRegistrationHandle {
  supported: boolean;
  registeredNames: string[];
  unregister: () => void;
}

function resolveModelContext(scope: Record<string, any> = globalThis as Record<string, any>): WebMcpModelContext | null {
  const navCtx = scope?.navigator?.modelContext;
  if (navCtx && typeof navCtx === 'object') return navCtx as WebMcpModelContext;
  const docCtx = scope?.document?.modelContext;
  if (docCtx && typeof docCtx === 'object') return docCtx as WebMcpModelContext;
  return null;
}

/**
 * Progressive-enhancement discovery of host WebMCP tools.
 * Returns an empty array in browsers without WebMCP support.
 */
export function discoverWebMcpTools(scope?: Record<string, any>): WebMcpToolDescriptor[] {
  const ctx = resolveModelContext(scope);
  if (!ctx) return [];
  try {
    const raw = typeof ctx.getTools === 'function' ? ctx.getTools() : ctx.tools;
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (item): item is WebMcpToolDescriptor =>
        Boolean(item) && typeof item.name === 'string' && item.name.trim().length > 0,
    );
  } catch {
    return [];
  }
}

/**
 * Registers safe, read-only / non-destructive FrameMind tools on a WebMCP-capable browser.
 * Never exposes form submission, payment, or unconfirmed lead dispatch.
 */
export function registerFrameMindWebMcpTools(options: {
  engine: Pick<FrameMindEngine, 'respond'>;
  dispatcher?: Pick<InPageActionDispatcher, 'highlightTextRange' | 'compareElements'>;
  scope?: Record<string, any>;
  prefix?: string;
}): WebMcpRegistrationHandle {
  const ctx = resolveModelContext(options.scope);
  if (!ctx || typeof ctx.registerTool !== 'function') {
    return { supported: false, registeredNames: [], unregister: () => {} };
  }

  const prefix = (options.prefix || 'framemind').replace(/[^a-z0-9_]/gi, '_');
  const cleanups: Array<() => void> = [];
  const registeredNames: string[] = [];

  const tools: WebMcpToolDescriptor[] = [
    {
      name: `${prefix}_answer`,
      description: 'Answer a question using verified local FrameMind knowledge without invoking cloud LLMs.',
      inputSchema: {
        type: 'object',
        properties: { text: { type: 'string', maxLength: 500 } },
        required: ['text'],
      },
      execute: async (args) => {
        const text = typeof args?.text === 'string' ? args.text.slice(0, 500) : '';
        if (!text.trim()) return { ok: false, reason: 'empty_query' };
        const res = await options.engine.respond({ text, now: new Date() });
        return {
          ok: res.reason === 'known',
          reason: res.reason,
          intent: res.intent,
          text: res.text,
        };
      },
    },
  ];

  if (options.dispatcher) {
    const dispatcher = options.dispatcher;
    tools.push(
      {
        name: `${prefix}_highlight_text`,
        description: 'Highlight an exact passage in the visible page DOM using CSS.highlights without mutating HTML.',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string', maxLength: 240 } },
          required: ['query'],
        },
        execute: (args) => {
          const query = typeof args?.query === 'string' ? args.query.slice(0, 240) : '';
          if (!query.trim()) return { ok: false };
          const match = dispatcher.highlightTextRange(query, {}, options.scope);
          return match ? { ok: true, excerpt: match.excerpt } : { ok: false };
        },
      },
      {
        name: `${prefix}_compare_elements`,
        description: 'Visually compare two or more page elements with numbered badges.',
        inputSchema: {
          type: 'object',
          properties: { targets: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 6 } },
          required: ['targets'],
        },
        execute: (args) => {
          const targets = Array.isArray(args?.targets)
            ? args.targets.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 6)
            : [];
          if (targets.length < 2) return { ok: false };
          const handle = dispatcher.compareElements(targets, {}, options.scope);
          return { ok: handle.items.length >= 2, count: handle.items.length };
        },
      },
    );
  }

  for (const tool of tools) {
    try {
      const dispose = ctx.registerTool(tool);
      registeredNames.push(tool.name);
      if (typeof dispose === 'function') {
        cleanups.push(dispose);
      } else if (typeof ctx.unregisterTool === 'function') {
        cleanups.push(() => ctx.unregisterTool?.(tool.name));
      }
    } catch {
      // Ignore individual registration failure; progressive enhancement only.
    }
  }

  return {
    supported: true,
    registeredNames,
    unregister: () => {
      for (const fn of cleanups) {
        try { fn(); } catch {}
      }
    },
  };
}
