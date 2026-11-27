import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverWebMcpTools, registerFrameMindWebMcpTools } from '../dist/index.js';

test('discoverWebMcpTools returns empty list when WebMCP is unavailable', () => {
  assert.deepEqual(discoverWebMcpTools({}), []);
});

test('registerFrameMindWebMcpTools registers safe tools and unregisters cleanly', async () => {
  const registered = new Map();
  const scope = {
    navigator: {
      modelContext: {
        registerTool: (tool) => {
          registered.set(tool.name, tool);
          return () => registered.delete(tool.name);
        },
        getTools: () => [...registered.values()],
      },
    },
  };

  const fakeEngine = {
    respond: async ({ text }) => ({
      reason: 'known',
      intent: 'pricing',
      text: `Odpověď na: ${text}`,
    }),
  };

  const handle = registerFrameMindWebMcpTools({ engine: fakeEngine, scope });
  assert.equal(handle.supported, true);
  assert.deepEqual(handle.registeredNames, ['framemind_answer']);
  assert.equal(discoverWebMcpTools(scope).length, 1);

  const out = await registered.get('framemind_answer').execute({ text: 'Kolik stojí web?' });
  assert.equal(out.ok, true);
  assert.equal(out.intent, 'pricing');

  handle.unregister();
  assert.equal(discoverWebMcpTools(scope).length, 0);
});
