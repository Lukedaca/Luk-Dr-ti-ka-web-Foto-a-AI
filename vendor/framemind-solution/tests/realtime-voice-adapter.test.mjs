import test from 'node:test';
import assert from 'node:assert/strict';
import { DataPolicy, PendingActionCoordinator, RealtimeVoiceSessionGuard } from '../dist/index.js';

const tenant = {
  tenantId: 'demo-agency',
  audience: 'general',
  processingMode: 'managed',
  dataMode: 'minimal',
  telemetry: { enabled: true, customerContentAllowed: false },
  retention: { transcript: false, leads: false, visitorMemory: false },
  voice: {
    enabled: true,
    mode: 'managed',
    provider: 'realtime-demo',
    locales: ['cs-CZ'],
    consentRequired: true,
    region: 'eu-central-1',
  },
};

const providerProfile = {
  id: 'realtime-demo',
  verifiedAt: '2026-11-20',
  documentationUrl: 'https://example.invalid/realtime-voice-dpa',
  retention: 'zero-retention',
  training: 'disabled',
  allowedAudiences: ['general'],
  allowedRegions: ['eu-central-1'],
  supportedPurposes: ['speech-to-text', 'text-to-speech'],
};

test('RealtimeVoiceSessionGuard fails closed without consent and cancels coordinator on barge-in', async () => {
  const policy = new DataPolicy([tenant], [providerProfile]);
  const coordinator = new PendingActionCoordinator();
  let cancelled = false;
  const guard = new RealtimeVoiceSessionGuard(policy, tenant, {
    cancel: () => { cancelled = true; coordinator.cancel(); },
  });

  const denied = guard.authorize({
    provider: 'realtime-demo',
    transport: 'webrtc',
    locale: 'cs-CZ',
    region: 'eu-central-1',
    voiceActivated: false,
  });
  assert.equal(denied.allowed, false);

  let interrupted = false;
  const adapter = {
    id: 'realtime-demo',
    transport: 'webrtc',
    connect: async () => ({
      id: 'sess-1',
      transport: 'webrtc',
      active: true,
      interrupt: () => { interrupted = true; },
      close: () => {},
    }),
  };

  const session = await guard.openSession(adapter, {
    provider: 'realtime-demo',
    transport: 'webrtc',
    locale: 'cs-CZ',
    region: 'eu-central-1',
    voiceActivated: true,
    bargeInEnabled: true,
  });
  assert.ok(session);
  session.interrupt();
  assert.equal(cancelled, true);
  assert.equal(interrupted, true);
});
