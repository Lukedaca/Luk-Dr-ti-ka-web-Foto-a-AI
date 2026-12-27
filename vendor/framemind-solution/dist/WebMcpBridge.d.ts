import type { FrameMindEngine } from './FrameMindEngine.js';
import { type WorkflowOption } from './GoalWorkflowEngine.js';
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
/**
 * Progressive-enhancement discovery of host WebMCP tools.
 * Returns an empty array in browsers without WebMCP support.
 */
export declare function discoverWebMcpTools(scope?: Record<string, any>): WebMcpToolDescriptor[];
/**
 * Registers safe, read-only / non-destructive FrameMind tools on a WebMCP-capable browser.
 * Never exposes form submission, payment, or unconfirmed lead dispatch.
 */
export declare function registerFrameMindWebMcpTools(options: {
    engine: Pick<FrameMindEngine, 'respond'>;
    dispatcher?: Pick<InPageActionDispatcher, 'highlightTextRange' | 'compareElements'>;
    goalCatalog?: WorkflowOption[];
    budgetPresetsKc?: number[];
    locale?: 'cs' | 'en';
    scope?: Record<string, any>;
    prefix?: string;
}): WebMcpRegistrationHandle;
//# sourceMappingURL=WebMcpBridge.d.ts.map