/**
 * Full-duplex WebRTC / LiveKit voice adapter implementing `RealtimeVoiceAdapter`.
 * Always pair with `RealtimeVoiceSessionGuard` so `DataPolicy` and explicit voice consent are enforced fail-closed.
 */
export class LiveKitRealtimeVoiceAdapter {
    constructor(options) {
        this.options = options;
        this.id = 'livekit-webrtc';
        this.transport = 'webrtc';
    }
    async connect(config) {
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
            var _a;
            if (!isActive)
                return;
            (_a = room.interruptAgentAudio) === null || _a === void 0 ? void 0 : _a.call(room);
            turnTaking === null || turnTaking === void 0 ? void 0 : turnTaking.interruptNow();
        };
        if (typeof room.onTranscript === 'function') {
            room.onTranscript((text, isFinal) => {
                var _a, _b, _c, _d, _e;
                if (!isActive || !text || !text.trim())
                    return;
                if (!isFinal)
                    return;
                if (turnTaking) {
                    const decision = turnTaking.handleUserUtterance(text);
                    if (decision.action === 'ignore-backchannel')
                        return;
                    if (decision.interrupted) {
                        (_a = room.interruptAgentAudio) === null || _a === void 0 ? void 0 : _a.call(room);
                    }
                    (_c = (_b = this.options).onUserTranscript) === null || _c === void 0 ? void 0 : _c.call(_b, text, decision);
                    return;
                }
                (_e = (_d = this.options).onUserTranscript) === null || _e === void 0 ? void 0 : _e.call(_d, text, {
                    action: 'process-normal',
                    classification: 'interrupt',
                    interrupted: false,
                });
            });
        }
        return {
            get id() { return sessionId; },
            get transport() { return 'webrtc'; },
            get active() { return isActive; },
            interrupt() {
                triggerInterrupt();
            },
            async close() {
                var _a;
                if (!isActive)
                    return;
                isActive = false;
                turnTaking === null || turnTaking === void 0 ? void 0 : turnTaking.finishSpeaking();
                try {
                    await ((_a = room.setMicrophoneEnabled) === null || _a === void 0 ? void 0 : _a.call(room, false));
                }
                catch { }
                await room.disconnect();
            },
        };
    }
}
//# sourceMappingURL=LiveKitRealtimeVoiceAdapter.js.map