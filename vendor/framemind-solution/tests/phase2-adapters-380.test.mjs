import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBrowserWebGpuSemanticAdapter,
  detectWebGpuSupport,
  LiveKitRealtimeVoiceAdapter,
  RealtimeVoiceSessionGuard,
  DataPolicy,
  TurnTakingController,
  PendingActionCoordinator,
} from '../dist/index.js';

test('3.8.0 Phase 2 BrowserWebGpuSemanticAdapter: falls back cleanly to WASM, caches embeddings, and ranks cross-lingual queries', async () => {
  assert.equal(typeof detectWebGpuSupport(), 'boolean');

  const devicesTried = [];
  const embedCalls = [];

  // Mock multilingual embedding model: maps pricing terms across CZ/EN/DE/ES to [1, 0] and contact terms to [0, 1]
  const mockFactory = async (_task, _modelId, opts) => {
    devicesTried.push(opts?.device);
    if (opts?.device === 'webgpu') {
      throw new Error('No WebGPU in Node test');
    }
    return async (text) => {
      embedCalls.push(text);
      const lower = String(text).toLowerCase();
      if (/cena|price|preis|precio|cost|kolik/.test(lower)) return { data: new Float32Array([0.98, 0.1]) };
      if (/kontakt|contact|email|telefon/.test(lower)) return { data: new Float32Array([0.1, 0.98]) };
      return { data: new Float32Array([0.5, 0.5]) };
    };
  };

  const intents = [
    { id: 'pricing', examples: ['kolik stojí web'] },
    { id: 'contact', examples: ['jaký je váš kontakt'] },
  ];

  const adapter = createBrowserWebGpuSemanticAdapter(intents, {
    device: 'auto',
    pipelineFactory: mockFactory,
    minScore: 0.85,
    minMargin: 0.05,
  });

  assert.equal(adapter.config.processing, 'local');
  assert.equal(adapter.isReady(), false);

  const warmed = await adapter.warmup();
  assert.equal(warmed, true);
  assert.equal(adapter.isReady(), true);
  assert.equal(adapter.resolvedDevice(), 'wasm');

  const scoresEs = await adapter.config.resolver('¿Cuál es el precio?');
  assert.equal(scoresEs[0].intentId, 'pricing');
  assert.ok(scoresEs[0].score > 0.95);

  const scoresEn = await adapter.config.resolver('Where is your email contact?');
  assert.equal(scoresEn[0].intentId, 'contact');
  assert.ok(scoresEn[0].score > 0.95);

  // Document embeddings were cached (2 intent examples + 2 queries = 4 total calls, not 6)
  assert.equal(embedCalls.length, 4);
});

test('3.8.0 Phase 2 LiveKitRealtimeVoiceAdapter: enforces DataPolicy fail-closed and handles adaptive barge-in', async () => {
  const tenantPolicy = {
    tenantId: 'demo-tenant',
    domain: 'framemind.cz',
    audience: 'general',
    processingMode: 'managed',
    dataMode: 'minimal',
    voice: {
      enabled: true,
      mode: 'managed',
      provider: 'livekit-webrtc',
      region: 'eu-central',
      locales: ['cs-CZ', 'en-US'],
      consentRequired: true,
    },
    retention: { transcript: false, visitorMemory: false, leads: false },
    telemetry: { enabled: true, customerContentAllowed: false },
  };

  const providerCompliance = [
    {
      id: 'livekit-webrtc',
      allowedAudiences: ['general'],
      supportedPurposes: ['speech-to-text', 'text-to-speech'],
      allowedRegions: ['eu-central'],
      retention: 'zero-retention',
      training: 'no-training',
      verifiedAt: '2026-11-27',
      documentationUrl: 'https://docs.livekit.io/',
    },
  ];

  const dataPolicy = new DataPolicy([tenantPolicy], providerCompliance);
  const coordinator = new PendingActionCoordinator();
  let cancelledActions = 0;
  const originalCancel = coordinator.cancel.bind(coordinator);
  coordinator.cancel = () => {
    cancelledActions += 1;
    originalCancel();
  };

  let roomAudioInterrupts = 0;
  let micEnabled = false;
  let disconnected = false;
  let transcriptHandler = null;
  const forwardedTranscripts = [];

  const turnTaking = new TurnTakingController(coordinator);
  const adapter = new LiveKitRealtimeVoiceAdapter({
    serverUrl: 'wss://livekit.framemind.cz',
    fetchToken: async () => ({ token: 'short-lived-jwt', roomName: 'room-42' }),
    createRoom: () => ({
      async connect() {},
      async disconnect() { disconnected = true; },
      async setMicrophoneEnabled(enabled) { micEnabled = enabled; },
      interruptAgentAudio() { roomAudioInterrupts += 1; },
      onTranscript(handler) { transcriptHandler = handler; },
    }),
    turnTaking,
    onUserTranscript: (text, decision) => {
      forwardedTranscripts.push({ text, decision });
    },
  });

  const guard = new RealtimeVoiceSessionGuard(dataPolicy, tenantPolicy, coordinator);

  // 1. Fail-closed when voiceActivated is false
  const denied = await guard.openSession(adapter, {
    provider: 'livekit-webrtc',
    transport: 'webrtc',
    locale: 'cs-CZ',
    region: 'eu-central',
    voiceActivated: false,
  });
  assert.equal(denied, null);

  // 2. Opens cleanly when explicitly activated
  const session = await guard.openSession(adapter, {
    provider: 'livekit-webrtc',
    transport: 'webrtc',
    locale: 'cs-CZ',
    region: 'eu-central',
    voiceActivated: true,
    bargeInEnabled: true,
  });
  assert.ok(session);
  assert.equal(session.id, 'room-42');
  assert.equal(session.active, true);
  assert.equal(micEnabled, true);

  // 3. Adaptive barge-in: backchannel does NOT interrupt; real question interrupts audio + cancels pending DOM actions
  turnTaking.startSpeaking(['První věta o ceně.', 'Druhá věta o dodání.']);
  transcriptHandler('jasně', true);
  assert.equal(forwardedTranscripts.length, 0);
  assert.equal(roomAudioInterrupts, 0);
  assert.equal(turnTaking.isSpeaking(), true);

  transcriptHandler('počkej, chci vědět kontakt', true);
  assert.equal(forwardedTranscripts.length, 1);
  assert.equal(forwardedTranscripts[0].decision.interrupted, true);
  assert.equal(roomAudioInterrupts, 1);
  assert.ok(cancelledActions >= 1);
  assert.equal(turnTaking.isSpeaking(), false);

  await session.close();
  assert.equal(session.active, false);
  assert.equal(disconnected, true);
  assert.equal(micEnabled, false);
});
