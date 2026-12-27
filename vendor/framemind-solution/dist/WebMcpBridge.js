import { GoalWorkflowEngine } from './GoalWorkflowEngine.js';
import { collectDomInteractiveTargets } from './SiteNavigation.js';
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
        }, {
            name: `${prefix}_list_targets`,
            description: 'List safe, non-destructive interactive sections, tabs, accordions, buttons, and writable fields on the current page.',
            inputSchema: { type: 'object', properties: {} },
            execute: () => {
                var _a, _b, _c, _d, _e;
                const doc = (_e = (_b = (_a = options.scope) === null || _a === void 0 ? void 0 : _a.document) !== null && _b !== void 0 ? _b : (_d = (_c = options.scope) === null || _c === void 0 ? void 0 : _c.window) === null || _d === void 0 ? void 0 : _d.document) !== null && _e !== void 0 ? _e : (typeof document !== 'undefined' ? document : null);
                const targets = collectDomInteractiveTargets(doc, { maxTargets: 60 }).map((t) => {
                    var _a;
                    return ({
                        id: t.id,
                        label: t.label,
                        kind: t.kind,
                        tool: t.tool,
                        selector: t.selector,
                        ...(((_a = t.fingerprint) === null || _a === void 0 ? void 0 : _a.sectionHeading) ? { sectionHeading: t.fingerprint.sectionHeading } : {}),
                    });
                });
                return { ok: true, count: targets.length, targets };
            },
        });
    }
    if (Array.isArray(options.goalCatalog) && options.goalCatalog.length > 0) {
        const catalog = [...options.goalCatalog];
        const planner = new GoalWorkflowEngine();
        tools.push({
            name: `${prefix}_plan_options`,
            description: 'Deterministically filter and explain verified service/product plans by budget and feature constraints (0 cloud tokens).',
            inputSchema: {
                type: 'object',
                properties: { query: { type: 'string', maxLength: 300 } },
                required: ['query'],
            },
            execute: (args) => {
                const query = typeof (args === null || args === void 0 ? void 0 : args.query) === 'string' ? args.query.slice(0, 300) : '';
                if (!query.trim())
                    return { ok: false, reason: 'empty_query' };
                const plan = planner.planGoal(query, catalog);
                return {
                    ok: true,
                    summaryText: plan.summaryText,
                    matched: plan.matched.map((m) => ({ id: m.id, label: m.label, priceKc: m.priceKc, category: m.category })),
                    excluded: plan.excluded.map((e) => ({ id: e.option.id, label: e.option.label, reasons: e.reasons })),
                    constraints: plan.constraints,
                };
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