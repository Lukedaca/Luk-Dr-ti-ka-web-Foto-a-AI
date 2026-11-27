import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KnowledgeStore, validateKnowledgeSnapshot } from '../dist/index.js';

const onboardUrl = new URL('../scripts/onboard-client.mjs', import.meta.url);
const isolationUrl = new URL('../scripts/verify-tenant-isolation.mjs', import.meta.url);
const hasCliScripts = existsSync(onboardUrl) && existsSync(isolationUrl);

test('onboard-client generates valid KnowledgeStore snapshot and compliance profile for business and sports club', { skip: !hasCliScripts }, async () => {
  const { buildClientScaffold } = await import(onboardUrl.href);
  const businessFiles = buildClientScaffold({
    tenantId: 'truhlarstvi-novak',
    clientName: 'Truhlářství Novák',
    agentName: 'Novák AI Hybridní Agent',
    profileKind: 'business',
    siteUrl: 'https://truhlarstvi-novak.cz',
    contact: { email: 'info@truhlarstvi-novak.cz' },
    records: [
      { id: 'pricing.main', type: 'pricing', sourcePath: '/cenik', content: 'Zakázková výroba kuchyní od 95 000 Kč.' },
    ],
  }, { coreVersion: '3.5.0' });

  const bizSnapshot = JSON.parse(businessFiles['knowledge/client.snapshot.json']);
  assert.deepEqual(validateKnowledgeSnapshot(bizSnapshot), []);
  assert.doesNotThrow(() => new KnowledgeStore(bizSnapshot));

  const bizProfile = JSON.parse(businessFiles['docs/compliance/deployment-profile.json']);
  assert.equal(bizProfile.coreVersion, '3.5.0');
  assert.equal(bizProfile.deploymentId, 'truhlarstvi-novak');
  assert.equal(bizProfile.mayIncludeMinors, false);

  const clubFiles = buildClientScaffold({
    tenantId: 'sk-ukazka',
    clientName: 'SK Ukázka',
    agentName: 'Ukázka AI Hybridní Agentka',
    profileKind: 'sports-club',
    siteUrl: 'https://sk-ukazka.cz',
    contact: { email: 'klub@sk-ukazka.cz' },
  }, { coreVersion: '3.5.0' });

  const clubProfile = JSON.parse(clubFiles['docs/compliance/deployment-profile.json']);
  assert.equal(clubProfile.product, 'FrameMind Sports');
  assert.equal(clubProfile.audience, 'may-include-minors');
  assert.equal(clubProfile.mayIncludeMinors, true);
});

test('verify-tenant-isolation passes clean scaffold and flags foreign client leaks', { skip: !hasCliScripts }, async () => {
  const { writeClientScaffold } = await import(onboardUrl.href);
  const { scanTenantIsolation } = await import(isolationUrl.href);
  const dir = await mkdtemp(join(tmpdir(), 'fm-tenant-test-'));
  try {
    await writeClientScaffold({
      tenantId: 'sk-novy-klub',
      clientName: 'SK Nový Klub',
      agentName: 'Nový Klub AI Hybridní Agentka',
      profileKind: 'sports-club',
      siteUrl: 'https://sk-novy-klub.cz',
      contact: { email: 'info@sk-novy-klub.cz' },
    }, dir, { coreVersion: '3.5.0' });

    const clean = await scanTenantIsolation({ repoDir: dir, tenantId: 'sk-novy-klub' });
    assert.equal(clean.findings.length, 0);

    // Simulate accidental template leak from Viktorka Přerov
    await writeFile(
      join(dir, 'knowledge/leaked.json'),
      JSON.stringify({ phone: '+420 739 556 053', site: 'https://fcprerov.cz' }),
      'utf8',
    );
    const leaked = await scanTenantIsolation({ repoDir: dir, tenantId: 'sk-novy-klub' });
    assert.ok(leaked.findings.length >= 2);
    assert.ok(leaked.findings.some((f) => f.owner === 'viktorie-prerov'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
