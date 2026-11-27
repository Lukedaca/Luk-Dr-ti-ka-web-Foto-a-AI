import type { DataPolicy } from './DataPolicy.js';
import type { PendingActionCoordinator } from './PendingActionCoordinator.js';
import type { TenantDeploymentPolicy } from './types.js';
export type RealtimeTransportKind = 'webrtc' | 'websocket';
export interface RealtimeVoiceSessionConfig {
    provider: string;
    transport: RealtimeTransportKind;
    locale: string;
    region?: string;
    voiceActivated: boolean;
    bargeInEnabled?: boolean;
}
export interface RealtimeVoiceSession {
    readonly id: string;
    readonly transport: RealtimeTransportKind;
    readonly active: boolean;
    interrupt(): void;
    close(): Promise<void> | void;
}
export interface RealtimeVoiceAdapter {
    readonly id: string;
    readonly transport: RealtimeTransportKind;
    connect(config: RealtimeVoiceSessionConfig): Promise<RealtimeVoiceSession>;
}
export interface RealtimeAuthorizationResult {
    allowed: boolean;
    reason: string;
}
/**
 * Fail-closed DataPolicy gate for full-duplex WebRTC/WebSocket voice adapters.
 * Requires both speech-to-text and text-to-speech egress approval and explicit consent.
 */
export declare class RealtimeVoiceSessionGuard {
    private readonly dataPolicy;
    private readonly tenantPolicy;
    private readonly coordinator?;
    constructor(dataPolicy: DataPolicy, tenantPolicy: TenantDeploymentPolicy, coordinator?: Pick<PendingActionCoordinator, "cancel"> | undefined);
    authorize(config: RealtimeVoiceSessionConfig): RealtimeAuthorizationResult;
    openSession(adapter: RealtimeVoiceAdapter, config: RealtimeVoiceSessionConfig): Promise<RealtimeVoiceSession | null>;
}
//# sourceMappingURL=RealtimeVoiceAdapter.d.ts.map