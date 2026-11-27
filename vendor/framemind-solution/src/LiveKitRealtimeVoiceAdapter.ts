import type {
  RealtimeVoiceAdapter,
  RealtimeVoiceSession,
  RealtimeVoiceSessionConfig,
} from './RealtimeVoiceAdapter.js';
import type { TurnTakingController, TurnTakingDecision } from './TurnTakingController.js';

export interface LiveKitTokenResponse {
  token: string;
  url?: string;
  roomName?: string;
}

export interface LiveKitRoomLike {
  connect(url: string, token: string): Promise<void>;
  disconnect(): Promise<void> | void;
  setMicrophoneEnabled?(enabled: boolean): Promise<void> | void;
  interruptAgentAudio?(): void;
  onTranscript?(handler: (text: string, isFinal: boolean) => void): void;
}

export interface LiveKitRealtimeVoiceAdapterOptions {
  /** Default LiveKit WebRTC server URL (wss://...). Can be overridden by token endpoint response. */
  serverUrl?: string;
  /** Short-lived token fetcher calling the deployment's server endpoint. */
  fetchToken: (config: RealtimeVoiceSessionConfig) => Promise<LiveKitTokenResponse>;
  /** Factory creating a LiveKit Room instance (injected so core stays zero-dependency). */
  createRoom: () => LiveKitRoomLike;
  /** Optional TurnTakingController for adaptive barge-in (ignores backchannels, interrupts on real speech). */
  turnTaking?: TurnTakingController;
  /** Called with final user transcripts that were NOT ignored as backchannels. */
  onUserTranscript?: (text: string, decision: TurnTakingDecision) => void;
}

/**
 * Full-duplex WebRTC / LiveKit voice adapter implementing `RealtimeVoiceAdapter`.
 * Always pair with `RealtimeVoiceSessionGuard` so `DataPolicy` and explicit voice consent are enforced fail-closed.
 */
export class LiveKitRealtimeVoiceAdapter implements RealtimeVoiceAdapter {
  readonly id = 'livekit-webrtc';
  readonly transport = 'webrtc' as const;

  constructor(private readonly options: LiveKitRealtimeVoiceAdapterOptions) {}

  async connect(config: RealtimeVoiceSessionConfig): Promise<RealtimeVoiceSession> {
    if (!config.voiceActivated) {
      throw new Error('LiveKit session requires explicit voice activation');
    }

    const tokenPayload = await this.options.fetchToken(config);
    const url = tokenPayload.url || this.options.serverUrl;
    if (!url || !tokenPayload.token) {
      throw new Error('LiveKit token response must include a valid token and server URL');
    }

    const room = this.options.createRoom();
    await room.connect(url, tokenPayload.token);
    if (typeof room.setMicrophoneEnabled === 'function') {
      await room.setMicrophoneEnabled(true);
    }

    let isActive = true;
    const sessionId = tokenPayload.roomName || `lk-${Date.now()}`;
    const turnTaking = this.options.turnTaking;

    const triggerInterrupt = () => {
      if (!isActive) return;
      room.interruptAgentAudio?.();
      turnTaking?.interruptNow();
    };

    if (typeof room.onTranscript === 'function') {
      room.onTranscript((text: string, isFinal: boolean) => {
        if (!isActive || !text || !text.trim()) return;
        if (!isFinal) return;

        if (turnTaking) {
          const decision = turnTaking.handleUserUtterance(text);
          if (decision.action === 'ignore-backchannel') return;
          if (decision.interrupted) {
            room.interruptAgentAudio?.();
          }
          this.options.onUserTranscript?.(text, decision);
          return;
        }

        this.options.onUserTranscript?.(text, {
          action: 'process-normal',
          classification: 'interrupt',
          interrupted: false,
        });
      });
    }

    return {
      get id() { return sessionId; },
      get transport() { return 'webrtc' as const; },
      get active() { return isActive; },
      interrupt() {
        triggerInterrupt();
      },
      async close() {
        if (!isActive) return;
        isActive = false;
        turnTaking?.finishSpeaking();
        try {
          await room.setMicrophoneEnabled?.(false);
        } catch {}
        await room.disconnect();
      },
    };
  }
}
