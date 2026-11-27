function resolveModelContext(scope = globalThis) {
    var _a, _b;
    const navCtx = (_a = scope === null || scope === void 0 ? void 0 : scope.navigator) === null || _a === void 0 ? void 0 : _a.modelContext;
    if (navCtx && typeof navCtx === 'object')
        return navCtx;
    const docCtx = (_b = scope === null || scope === void 0 ? void 0 : scope.document) === null || _b === void 0 ? void 0 : _b.modelContext;
    if (docCtx && typeof docCtx === 'object')
        return docCtx;
    return null;
}
/**
 * Progressive-enhancement discovery of host WebMCP tools.
 * Returns an empty array in browsers without WebMCP support.
 */
export function discoverWebMcpTools(scope) {
    const ctx = resolveModelContext(scope);
    if (!ctx)
        return [];
    try {
        const raw = typeof ctx.getTools === 'function' ? ctx.getTools() : ctx.tools;
        if (!Array.isArray(raw))
            return [];
        return raw.filter((item) => Boolean(item) && typeof item.name === 'string' && item.name.trim().length > 0);
    }
    catch {
        return [];
    }
}
/**
 * Registers safe, read-only / non-destructive FrameMind tools on a WebMCP-capable browser.
 * Never exposes form submission, payment, or unconfirmed lead dispatch.
 */
export function registerFrameMindWebMcpTools(options) {
    const ctx = resolveModelContext(options.scope);
    if (!ctx || typeof ctx.registerTool !== 'function') {
        return { supported: false, registeredNames: [], unregister: () => { } };
    }
    const prefix = (options.prefix || 'framemind').replace(/[^a-z0-9_]/gi, '_');
    const cleanups = [];
    const registeredNames = [];
    const tools = [
        {
            name: `${prefix}_answer`,
            description: 'Answer a question using verified local FrameMind knowledge without invoking cloud LLMs.',
            inputSchema: {
                type: 'object',
                properties: { text: { type: 'string', maxLength: 500 } },
                required: ['text'],
            },
            execute: async (args) => {
                const text = typeof (args === null || args === void 0 ? void 0 : args.text) === 'string' ? args.text.slice(0, 500) : '';
                if (!text.trim())
                    return { ok: false, reason: 'empty_query' };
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
        tools.push({
            name: `${prefix}_highlight_text`,
            description: 'Highlight an exact passage in the visible page DOM using CSS.highlights without mutating HTML.',
            inputSchema: {
                type: 'object',
                properties: { query: { type: 'string', maxLength: 240 } },
                required: ['query'],
            },
            execute: (args) => {
                const query = typeof (args === null || args === void 0 ? void 0 : args.query) === 'string' ? args.query.slice(0, 240) : '';
                if (!query.trim())
                    return { ok: false };
                const match = dispatcher.highlightTextRange(query, {}, options.scope);
                return match ? { ok: true, excerpt: match.excerpt } : { ok: false };
            },
        }, {
            name: `${prefix}_compare_elements`,
            description: 'Visually compare two or more page elements with numbered badges.',
            inputSchema: {
                type: 'object',
                properties: { targets: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 6 } },
                required: ['targets'],
            },
            execute: (args) => {
                const targets = Array.isArray(args === null || args === void 0 ? void 0 : args.targets)
                    ? args.targets.filter((t) => typeof t === 'string' && t.trim().length > 0).slice(0, 6)
                    : [];
                if (targets.length < 2)
                    return { ok: false };
                const handle = dispatcher.compareElements(targets, {}, options.scope);
                return { ok: handle.items.length >= 2, count: handle.items.length };
            },
        });
    }
    for (const tool of tools) {
        try {
            const dispose = ctx.registerTool(tool);
            registeredNames.push(tool.name);
            if (typeof dispose === 'function') {
                cleanups.push(dispose);
            }
            else if (typeof ctx.unregisterTool === 'function') {
                cleanups.push(() => { var _a; return (_a = ctx.unregisterTool) === null || _a === void 0 ? void 0 : _a.call(ctx, tool.name); });
            }
        }
        catch {
            // Ignore individual registration failure; progressive enhancement only.
        }
    }
    return {
        supported: true,
        registeredNames,
        unregister: () => {
            for (const fn of cleanups) {
                try {
                    fn();
                }
                catch { }
            }
        },
    };
}
//# sourceMappingURL=WebMcpBridge.js.map