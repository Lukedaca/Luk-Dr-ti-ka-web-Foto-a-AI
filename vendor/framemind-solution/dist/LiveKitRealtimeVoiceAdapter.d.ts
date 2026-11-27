import type { RealtimeVoiceAdapter, RealtimeVoiceSession, RealtimeVoiceSessionConfig } from './RealtimeVoiceAdapter.js';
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
export declare class LiveKitRealtimeVoiceAdapter implements RealtimeVoiceAdapter {
    private readonly options;
    readonly id = "livekit-webrtc";
    readonly transport: "webrtc";
    constructor(options: LiveKitRealtimeVoiceAdapterOptions);
    connect(config: RealtimeVoiceSessionConfig): Promise<RealtimeVoiceSession>;
}
//# sourceMappingURL=LiveKitRealtimeVoiceAdapter.d.ts.map