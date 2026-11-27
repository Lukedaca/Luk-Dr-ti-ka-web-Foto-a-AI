/**
 * Fail-closed DataPolicy gate for full-duplex WebRTC/WebSocket voice adapters.
 * Requires both speech-to-text and text-to-speech egress approval and explicit consent.
 */
export class RealtimeVoiceSessionGuard {
    constructor(dataPolicy, tenantPolicy, coordinator) {
        this.dataPolicy = dataPolicy;
        this.tenantPolicy = tenantPolicy;
        this.coordinator = coordinator;
    }
    authorize(config) {
        if (!(config === null || config === void 0 ? void 0 : config.provider) || !config.locale) {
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
    async openSession(adapter, config) {
        const auth = this.authorize({ ...config, provider: adapter.id });
        if (!auth.allowed)
            return null;
        const session = await adapter.connect(config);
        const coordinator = this.coordinator;
        return {
            get id() { return session.id; },
            get transport() { return session.transport; },
            get active() { return session.active; },
            interrupt() {
                coordinator === null || coordinator === void 0 ? void 0 : coordinator.cancel();
                session.interrupt();
            },
            close() {
                coordinator === null || coordinator === void 0 ? void 0 : coordinator.cancel();
                return session.close();
            },
        };
    }
}
//# sourceMappingURL=RealtimeVoiceAdapter.js.map