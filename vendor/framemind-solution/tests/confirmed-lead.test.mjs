import test from 'node:test';
import assert from 'node:assert/strict';
import { validateConfirmedLead, validateAgentMetric, LeadStream } from '../dist/index.js';
const lead = { requestId: '0a48d57b-c883-4a88-854e-ffae52e4743b', confirmed: true, name: 'Test Visitor', email: 'visitor@example.invalid', message: 'A visitor-approved message.' };
test('confirmed lead contract rejects hidden fields and unconfirmed submissions', () => {
  assert.deepEqual(validateConfirmedLead(lead), lead);
  for (const update of [{ confirmed: false }, { requestId: 'unsafe-id' }, { transcript: 'private' }, { to: 'elsewhere@example.invalid' }, { email: 'x@example.invalid\r\nBcc: y@example.invalid' }]) assert.equal(validateConfirmedLead({ ...lead, ...update }), null);
});
test('failed dispatch never reports a handled lead or a conversion', async () => {
  let converted = false;
  let dispatched = false;
  const stream = new LeadStream('framemind.cz', { id: 'failure', dispatch: async () => { dispatched = true; return { success: false, leadId: 'test', error: 'queue_unavailable' }; } },
    { id: 'test', record: async () => { converted = true; } });
  const result = await stream.processInput('Jmenuji se Jan Novák, můj email je jan@example.cz a mám zájem o nový web.');
  assert.equal(dispatched, true); assert.equal(result.handled, false); assert.equal(converted, false);
});
test('agent metrics accept bounded ROI codes and reject free text or PII', () => {
  assert.deepEqual(validateAgentMetric({ type: 'answer_source', name: 'local' }), { type: 'answer_source', name: 'local' });
  assert.deepEqual(validateAgentMetric({ type: 'answer_source', name: 'llm' }), { type: 'answer_source', name: 'llm' });
  assert.deepEqual(validateAgentMetric({ type: 'dom_action', name: 'compare_elements' }), { type: 'dom_action', name: 'compare_elements' });
  assert.deepEqual(validateAgentMetric({ type: 'dom_action', name: 'ground_evidence' }), { type: 'dom_action', name: 'ground_evidence' });
  assert.equal(validateAgentMetric({ type: 'answer_source', name: 'user@example.invalid' }), null);
  assert.equal(validateAgentMetric({ type: 'dom_action', name: '#secret-selector' }), null);
});
