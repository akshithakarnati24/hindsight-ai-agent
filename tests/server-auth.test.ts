import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Isolated preview database for this test file (deleted at the end).
const tmp = path.join(os.tmpdir(), `connectai-auth-${process.pid}.db`);
process.env.DATABASE_PATH = tmp;

const { openDb, getDb } = await import('../server/db.ts');
const { seedIfEmpty } = await import('../server/seed.ts');
const { login, getSessionUser, deleteSession } = await import('../server/auth.ts');
const { selectTable, insertRow, updateRow, deleteRow, ApiError } = await import('../server/data.ts');
const { DEMO_ORG_ID, DEMO_FEEDBACK } = await import('../scripts/seed-data.ts');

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
  assert.ok(result, `${email} should sign in`);
  return result!.user;
}

test('login accepts seeded credentials and rejects wrong passwords and unknown emails', () => {
  assert.ok(login('admin@connectai.demo', 'connectai123'));
  assert.equal(login('admin@connectai.demo', 'wrong-password'), null);
  assert.equal(login('nobody@connectai.demo', 'connectai123'), null);
});

test('sessions resolve to the right user, expire, and can be deleted', () => {
  const session = login('viewer@connectai.demo', 'connectai123')!;
  assert.equal(getSessionUser(session.token)?.role, 'viewer');

  // Expired session must not authenticate.
  getDb().prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    'expired-token', session.user.id, '2020-01-01T00:00:00.000Z', '2020-01-02T00:00:00.000Z',
  );
  assert.equal(getSessionUser('expired-token'), null);

  deleteSession(session.token);
  assert.equal(getSessionUser(session.token), null);
  assert.equal(getSessionUser('expired-token'), null);
  assert.equal(getSessionUser(null), null);
});

test('organization isolation: another organization\'s rows are never returned', () => {
  const db = getDb();
  db.prepare('INSERT INTO organizations (id, name, domain, created_at) VALUES (?, ?, ?, ?)').run(ORG_B, 'Other Org', 'other.example', '2026-01-01T00:00:00.000Z');
  db.prepare(`INSERT INTO feedback (id, organization_id, product_id, customer_ref, category, severity, os_version, description, status, is_demo, created_by, created_at)
              VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`).run('fb-org-b', ORG_B, 'CUST-B', 'Other', 'high', 'v1', 'other org secret', 'new', '2026-01-01T00:00:00.000Z');

  const admin = user('admin@connectai.demo');
  const visible = selectTable('feedback', admin);
  assert.ok(visible.length > 0);
  assert.equal(visible.some((f) => f.id === 'fb-org-b'), false);
  assert.ok(visible.every((f) => f.organization_id === DEMO_ORG_ID));

  assert.equal(selectTable('organizations', admin).length, 1);
  assert.equal(selectTable('organizations', admin)[0].id, DEMO_ORG_ID);
  assert.equal(selectTable('profiles', admin).some((p) => p.organization_id === ORG_B), false);
});

test('insertRow always pins organization_id and audit fields to the signed-in user', () => {
  const investigator = user('investigator@connectai.demo');
  const row = insertRow('feedback', {
    organization_id: ORG_B, // attempted cross-tenant write
    product_id: DEMO_FEEDBACK[0].product_id,
    customer_ref: 'CUST-TEST-1', category: 'Overheating while charging', severity: 'high',
    os_version: 'v4.1.2', description: 'test record', status: 'new',
    created_by: 'someone-else',
  }, investigator);
  assert.equal(row.organization_id, DEMO_ORG_ID);
  assert.equal(row.created_by, investigator.id);
  assert.equal(row.is_demo, false);
});

test('role-based access: viewers read only, investigators write operational data, admins manage users', () => {
  const viewer = user('viewer@connectai.demo');
  const investigator = user('investigator@connectai.demo');
  const admin = user('admin@connectai.demo');

  const payload = {
    product_id: DEMO_FEEDBACK[0].product_id, customer_ref: 'CUST-ROLE', category: 'Rapid battery drainage',
    severity: 'low', os_version: 'v1', description: 'role test', status: 'new',
  };
  assert.throws(() => insertRow('feedback', payload, viewer), (err: unknown) => err instanceof ApiError && err.status === 403);
  assert.ok(insertRow('feedback', payload, investigator));

  // Viewer and investigator cannot change roles; only admins can update profiles.
  const target = selectTable('profiles', admin).find((p) => p.email === 'viewer@connectai.demo')!;
  assert.throws(() => updateRow('profiles', String(target.id), { role: 'admin' }, investigator), (err: unknown) => err instanceof ApiError && err.status === 403);
  assert.equal(updateRow('profiles', String(target.id), { role: 'admin' }, admin).role, 'admin');
  assert.equal(updateRow('profiles', String(target.id), { role: 'viewer' }, admin).role, 'viewer');

  // The last administrator cannot be demoted by themselves.
  assert.throws(() => updateRow('profiles', admin.id, { role: 'viewer' }, admin), (err: unknown) => err instanceof ApiError && err.status === 400);

  // Investigators cannot delete investigations (admin only).
  assert.throws(() => deleteRow('investigations', { id: 'missing' }, investigator), (err: unknown) => err instanceof ApiError && err.status === 403);
});

test('cross-organization update/delete by id is treated as not found and changes nothing', () => {
  const db = getDb();
  db.prepare(`INSERT INTO feedback (id, organization_id, product_id, customer_ref, category, severity, os_version, description, status, is_demo, created_by, created_at)
              VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`).run('fb-org-b2', ORG_B, 'CUST-B2', 'Other', 'high', 'v1', 'other org secret', 'new', '2026-01-01T00:00:00.000Z');
  const admin = user('admin@connectai.demo');
  assert.throws(() => updateRow('feedback', 'fb-org-b2', { status: 'closed' }, admin), (err: unknown) => err instanceof ApiError && err.status === 404);
  assert.throws(() => deleteRow('feedback', { id: 'fb-org-b2' }, admin), (err: unknown) => err instanceof ApiError && err.status === 404);
  const still = db.prepare('SELECT status, organization_id FROM feedback WHERE id = ?').get('fb-org-b2') as { status: string; organization_id: string };
  assert.equal(still.status, 'new');
  assert.equal(still.organization_id, ORG_B);
});

test('activity logs always record the actor as the signed-in user', () => {
  const investigator = user('investigator@connectai.demo');
  const row = insertRow('activity_logs', { action: 'test.event', actor_id: 'forged-actor', organization_id: ORG_B, details_json: { a: 1 } }, investigator);
  assert.equal(row.actor_id, investigator.id);
  assert.equal(row.organization_id, DEMO_ORG_ID);
});
