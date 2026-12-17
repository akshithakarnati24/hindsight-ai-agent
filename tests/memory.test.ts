import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFeedbackRetainItem,
  buildIncidentRetainItem,
  buildResolutionRetainItem,
  memoryDocumentId,
  withOrganization,
} from '../supabase/functions/_shared/memory.ts';

const feedback = {
  id: 'f-1', customer_ref: 'CUST-1', category: 'Overheating while charging', severity: 'high',
  os_version: 'v4.1.2', description: 'hot', status: 'new', created_at: '2026-01-01T00:00:00.000Z',
};
const incident = {
  id: 'i-1', incident_code: 'INC-2026-001', title: 'Overheating', category: 'Overheating while charging',
  severity: 'high', status: 'open', os_version: 'v4.1.2', description: 'hot', suspected_root_cause: null,
  verified_root_cause: null, created_at: '2026-01-01T00:00:00.000Z', resolved_at: null,
};
const resolution = {
  id: 'r-1', title: 'Thermal fix', root_cause_summary: 'daemon', corrective_action: 'patch',
  preventive_action: 'test', effectiveness_status: 'verified', reuse_count: 0, approved_at: null,
  created_at: '2026-01-01T00:00:00.000Z',
};

test('retain builders produce stable document ids per entity (safe retries do not duplicate)', () => {
  assert.equal(memoryDocumentId('incident', 'i-1'), 'connectai-incident-i-1');
  assert.equal(memoryDocumentId('feedback', 'f-1'), 'connectai-feedback-f-1');
  assert.equal(memoryDocumentId('resolution', 'r-1'), 'connectai-resolution-r-1');
});

test('builders keep entity metadata and document ids', () => {
  const item = buildIncidentRetainItem(incident, null, [], []);
  assert.equal(item.document_id, 'connectai-incident-i-1');
  assert.equal(item.metadata?.incident_code, 'INC-2026-001');
  assert.match(item.content, /INC-2026-001/);
});

test('withOrganization adds the tenant tag used by Recall to every memory type', () => {
  const items = [
    buildFeedbackRetainItem(feedback, null, []),
    buildIncidentRetainItem(incident, null, [], []),
    buildResolutionRetainItem(resolution, incident, null),
  ];
  for (const item of items) {
    const tagged = withOrganization(item, 'org-1');
    assert.equal(tagged.metadata?.organization_id, 'org-1');
    assert.equal(item.metadata?.organization_id, undefined, 'original item must not be mutated');
    assert.equal(tagged.document_id, item.document_id);
  }
});
