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
export class RealtimeVoiceSessionGuard {
  constructor(
    private readonly dataPolicy: DataPolicy,
    private readonly tenantPolicy: TenantDeploymentPolicy,
    private readonly coordinator?: Pick<PendingActionCoordinator, 'cancel'>,
  ) {}

  authorize(config: RealtimeVoiceSessionConfig): RealtimeAuthorizationResult {
    if (!config?.provider || !config.locale) {
      return { allowed: false, reason: 'invalid-realtime-config' };
    }
    if (!config.voiceActivated) {
      return { allowed: false, reason: 'voice-consent-required' };
    }

    const sttDecision = this.dataPolicy.authorizeEgress({
      tenantId: this.tenantPolicy.tenantId,
      audience: this.tenantPolicy.audience,
      provider: config.provider,
      purpose: 'speech-to-text',
      dataClass: 'visitor-content',
      processingMode: this.tenantPolicy.processingMode,
      voiceActivated: config.voiceActivated,
      ...(config.region ? { region: config.region } : {}),
    });
    if (!sttDecision.allowed) {
      return { allowed: false, reason: `stt:${sttDecision.reason}` };
    }

    const ttsDecision = this.dataPolicy.authorizeEgress({
      tenantId: this.tenantPolicy.tenantId,
      audience: this.tenantPolicy.audience,
      provider: config.provider,
      purpose: 'text-to-speech',
      dataClass: 'public-data',
      processingMode: this.tenantPolicy.processingMode,
      voiceActivated: config.voiceActivated,
      ...(config.region ? { region: config.region } : {}),
    });
    if (!ttsDecision.allowed) {
      return { allowed: false, reason: `tts:${ttsDecision.reason}` };
    }

    return { allowed: true, reason: 'realtime-voice-authorized' };
  }

  async openSession(
    adapter: RealtimeVoiceAdapter,
    config: RealtimeVoiceSessionConfig,
  ): Promise<RealtimeVoiceSession | null> {
    const auth = this.authorize({ ...config, provider: adapter.id });
    if (!auth.allowed) return null;

    const session = await adapter.connect(config);
    const coordinator = this.coordinator;
    return {
      get id() { return session.id; },
      get transport() { return session.transport; },
      get active() { return session.active; },
      interrupt() {
        coordinator?.cancel();
        session.interrupt();
      },
      close() {
        coordinator?.cancel();
        return session.close();
      },
    };
  }
}
