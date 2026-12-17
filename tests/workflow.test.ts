import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// End-to-end preview workflow with mocked outbound HTTP only (Hindsight + Gemini).
// Nothing here contacts a real service, and no production data is involved.
const tmp = path.join(os.tmpdir(), `connectai-flow-${process.pid}.db`);
process.env.DATABASE_PATH = tmp;
process.env.HINDSIGHT_API_KEY = 'hsk_test_not_a_real_key';
process.env.LLM_API_KEY = 'test-gemini-key';
process.env.GEMINI_MODEL = 'gemini-test-model';

const { openDb, getDb } = await import('../server/db.ts');
const { seedIfEmpty } = await import('../server/seed.ts');
const { login } = await import('../server/auth.ts');
const { selectTable, insertRow, updateRow } = await import('../server/data.ts');
const { handleRpc } = await import('../server/handlers.ts');
const { DEMO_ORG_ID, DEMO_FEEDBACK, DEMO_INCIDENTS } = await import('../scripts/seed-data.ts');

openDb(tmp);
seedIfEmpty('connect-ai-memory');

const ORG_B = 'b0000000-0000-4000-8000-0000000000b1';

test.after(() => {
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.rmSync(tmp + suffix, { force: true }); } catch { /* ignore */ }
  }
});

function user(email: string) {
  const result = login(email, 'connectai123');
  assert.ok(result);
  return result!.user;
}

const originalFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = originalFetch; });

interface Captured { url: string; body: Record<string, unknown> | null }
function mockFetch(handler: (url: string, body: Record<string, unknown> | null) => Response): Captured[] {
  const calls: Captured[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url: String(url), body });
    return handler(String(url), body);
  }) as typeof fetch;
  return calls;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const validInvestigation = {
  summary: 'Historical thermal throttling evidence suggests checking the charging daemon.',
  hypotheses: [
    { statement: 'Charging daemon thermal throttling defect', basis: 'historical_evidence', confidence: 'high', supportingEvidence: ['Hindsight memory mem-own'], reasoning: 'Recalled verified resolution.' },
  ],
  possibleRootCauses: [{ cause: 'Charging daemon thermal limit', likelihood: 'high', evidenceBasis: 'Hindsight memory mem-own' }],
  suggestedSteps: [{ step: 'Inspect charging daemon logs', purpose: 'Confirm throttling', expectedSignal: 'thermal throttle events' }],
  recommendedActions: [
    { type: 'corrective', action: 'Patch charging daemon', linkedEvidence: 'INC-2026-001' },
    { type: 'preventive', action: 'Add thermal regression test', linkedEvidence: 'INC-2026-001' },
  ],
  evidenceTrace: [
    { claim: 'A verified thermal resolution exists', source: 'hindsight_memory', reference: 'Hindsight memory mem-own', quote: 'Thermal fix' },
  ],
  uncertaintyNotes: ['New incident has no verified root cause yet.'],
  confidenceExplanation: 'Based on one recalled historical memory.',
};

test('workflow: feedback -> incident -> link -> verified resolution persists in the user organization', () => {
  const investigator = user('investigator@connectai.demo');
  const feedback = insertRow('feedback', {
    product_id: DEMO_FEEDBACK[0].product_id, customer_ref: 'CUST-FLOW-1', category: 'Overheating while charging',
    severity: 'high', os_version: 'v4.1.2', description: 'Device becomes very hot while fast charging.', status: 'new',
  }, investigator);
  assert.equal(feedback.organization_id, DEMO_ORG_ID);

  const incident = insertRow('incidents', {
    incident_code: 'INC-2026-901', title: 'Nova X1 Pro overheating during fast charging', product_id: DEMO_FEEDBACK[0].product_id,
    category: 'Overheating while charging', severity: 'high', status: 'open', os_version: 'v4.1.2',
    description: 'Overheats during fast charging.', assigned_to: investigator.id, suspected_root_cause: null, verified_root_cause: null,
  }, investigator);
  assert.equal(incident.organization_id, DEMO_ORG_ID);

  insertRow('incident_feedback_links', { incident_id: incident.id, feedback_id: feedback.id }, investigator);
  updateRow('feedback', String(feedback.id), { status: 'linked' }, investigator);

  const resolution = insertRow('resolutions', {
    incident_id: incident.id, title: 'Charging daemon thermal fix', root_cause_summary: 'Charging daemon thermal limit defect',
    corrective_action: 'Ship fixed daemon', preventive_action: 'Add thermal regression test',
    effectiveness_status: 'verified', reuse_count: 0, approved_by: investigator.id, approved_at: new Date().toISOString(),
  }, investigator);
  updateRow('incidents', String(incident.id), { status: 'resolved', verified_root_cause: 'Charging daemon thermal limit defect', resolved_at: new Date().toISOString() }, investigator);

  const incidents = selectTable('incidents', investigator);
  const resolved = incidents.find((i) => i.id === incident.id)!;
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.verified_root_cause, 'Charging daemon thermal limit defect');
  assert.ok(selectTable('resolutions', investigator).some((r) => r.id === resolution.id));

  // A viewer in the same org sees the records; a viewer is still read-only.
  const viewer = user('viewer@connectai.demo');
  assert.ok(selectTable('incidents', viewer).some((i) => i.id === incident.id));
});

test('Hindsight retain tags the tenant, marks the reference synced, and blocks viewers', async () => {
  const investigator = user('investigator@connectai.demo');
  const calls = mockFetch(() => json({ success: true, bank_id: 'connect-ai-memory', items_count: 1, async: false }));

  const res = await handleRpc('hindsight-retain', { entityType: 'incident', entityId: DEMO_INCIDENTS[0].id }, investigator);
  assert.equal(res.ok, true);
  assert.equal(res.sync_status, 'synced');
  assert.equal(calls.length, 1);
  const items = (calls[0].body as { items: Array<{ metadata: Record<string, string> }> }).items;
  assert.equal(items[0].metadata.organization_id, DEMO_ORG_ID, 'retained memory must be tagged with the tenant');

  const row = getDb().prepare('SELECT sync_status FROM memory_references WHERE entity_type = ? AND entity_id = ?').get('incident', DEMO_INCIDENTS[0].id) as { sync_status: string };
  assert.equal(row.sync_status, 'synced');

  const viewer = user('viewer@connectai.demo');
  const denied = await handleRpc('hindsight-retain', { entityType: 'incident', entityId: DEMO_INCIDENTS[0].id }, viewer);
  assert.equal(denied.ok, false);
  assert.equal((denied.error as { code: string }).code, 'forbidden');
});

test('Hindsight recall and investigation only use memories tagged with the caller organization', async () => {
  getDb().prepare('INSERT INTO organizations (id, name, domain, created_at) VALUES (?, ?, ?, ?)').run(ORG_B, 'Other Org', 'other.example', '2026-01-01T00:00:00.000Z');
  const investigator = user('investigator@connectai.demo');

  mockFetch((url) => {
    if (url.includes('/memories/recall')) {
      return json({
        results: [
          { id: 'mem-own', text: 'Own org verified thermal resolution', metadata: { organization_id: DEMO_ORG_ID } },
          { id: 'mem-other', text: 'Another organization secret', metadata: { organization_id: ORG_B } },
          { id: 'mem-legacy', text: 'Legacy untagged memory' },
        ],
      });
    }
    if (url.includes(':generateContent')) {
      return json({ candidates: [{ content: { parts: [{ text: JSON.stringify(validInvestigation) }] } }] });
    }
    return json({ error: { message: 'unexpected url' } }, 404);
  });

  const recall = await handleRpc('hindsight-recall', { query: 'overheating fast charging' }, investigator);
  assert.equal(recall.ok, true);
  assert.deepEqual((recall.results as Array<{ id: string }>).map((r) => r.id), ['mem-own']);
  assert.equal(recall.count, 1);

  const run = await handleRpc('investigate-incident', { incidentId: DEMO_INCIDENTS[1].id }, investigator);
  assert.equal(run.ok, true, JSON.stringify(run.error ?? {}));
  const inv = run.investigation as { id: string; organization_id: string; recalled_memory_ids: string[]; hindsight_mode: string };
  assert.equal(inv.organization_id, DEMO_ORG_ID);
  assert.deepEqual(inv.recalled_memory_ids, ['mem-own']);
  assert.equal(inv.hindsight_mode, 'hindsight_recall');

  const stored = getDb().prepare('SELECT organization_id, recalled_memory_ids FROM investigations WHERE id = ?').get(inv.id) as { organization_id: string; recalled_memory_ids: string };
  assert.equal(stored.organization_id, DEMO_ORG_ID);
  assert.deepEqual(JSON.parse(stored.recalled_memory_ids), ['mem-own']);

  // Reflect stays disabled until tenant isolation exists.
  const reflect = await handleRpc('hindsight-reflect', { query: 'summary' }, investigator);
  assert.equal(reflect.ok, false);
  assert.equal((reflect.error as { code: string }).code, 'tenant_isolation_required');
});

test('admin-create-user is admin-only and creates the profile inside the admin organization', async () => {
  const investigator = user('investigator@connectai.demo');
  const denied = await handleRpc('admin-create-user', { full_name: 'Nope', email: 'nope@example.com', role: 'viewer', password: 'password123' }, investigator);
  assert.equal(denied.ok, false);

  const admin = user('admin@connectai.demo');
  const created = await handleRpc('admin-create-user', {
    full_name: 'New Analyst', email: 'analyst@connectai.demo', role: 'investigator', department: 'Quality', password: 'password123',
  }, admin);
  assert.equal(created.ok, true);
  const profile = created.profile as { organization_id: string; role: string; email: string };
  assert.equal(profile.organization_id, DEMO_ORG_ID);
  assert.equal(profile.role, 'investigator');

  // The new user can sign in with the initial password.
  const session = login('analyst@connectai.demo', 'password123');
  assert.ok(session);
  assert.equal(session!.user.organization_id, DEMO_ORG_ID);

  const dup = await handleRpc('admin-create-user', { full_name: 'New Analyst', email: 'analyst@connectai.demo', role: 'viewer', password: 'password123' }, admin);
  assert.equal(dup.ok, false);
  assert.equal((dup.error as { code: string }).code, 'conflict');
});
