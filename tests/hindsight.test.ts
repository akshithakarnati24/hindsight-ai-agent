import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterMemoriesForOrganization,
  readHindsightConfig,
  recallMemories,
  retainForOrganization,
  type RecallMemory,
  type RetainItem,
} from '../supabase/functions/_shared/hindsight.ts';
import { withOrganization, memoryDocumentId } from '../supabase/functions/_shared/memory.ts';

const ORG_A = 'a0000000-0000-4000-8000-000000000001';
const ORG_B = 'b0000000-0000-4000-8000-000000000002';

function mem(id: string, organizationId?: string): RecallMemory {
  return {
    id,
    text: `memory ${id}`,
    type: null,
    context: null,
    entities: null,
    occurred_start: null,
    occurred_end: null,
    mentioned_at: null,
    document_id: null,
    metadata: organizationId ? { organization_id: organizationId } : null,
    tags: null,
    chunk_id: null,
    proof_count: null,
    scores: null,
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

const cfg = { apiKey: 'hsk_test_only', baseUrl: 'https://hindsight.invalid', bankId: 'connect-ai-memory' };

test('filterMemoriesForOrganization keeps only exact tenant matches and drops legacy untagged memories', () => {
  const list = [mem('a', ORG_A), mem('b', ORG_B), mem('legacy'), mem('a2', ` ${ORG_A} `)];
  assert.deepEqual(filterMemoriesForOrganization(list, ORG_A).map((m) => m.id), ['a', 'a2']);
  assert.deepEqual(filterMemoriesForOrganization(list, ORG_B).map((m) => m.id), ['b']);
});

test('filterMemoriesForOrganization fails closed without an organization id', () => {
  assert.deepEqual(filterMemoriesForOrganization([mem('a', ORG_A)], ''), []);
  assert.deepEqual(filterMemoriesForOrganization([mem('a', ORG_A)], '   '), []);
});

test('withOrganization adds the tag without mutating the input and rejects empty org ids', () => {
  const item: RetainItem = { content: 'x', metadata: { entity_type: 'incident' } };
  const tagged = withOrganization(item, ORG_A);
  assert.equal(tagged.metadata?.organization_id, ORG_A);
  assert.equal(tagged.metadata?.entity_type, 'incident');
  assert.equal(item.metadata?.organization_id, undefined);
  assert.throws(() => withOrganization(item, '  '));
});

test('retainForOrganization tags every item and sends one request to the documented bank URL', async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; body: { items: RetainItem[] } }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return jsonResponse({ success: true, bank_id: 'connect-ai-memory', items_count: 2, async: false });
  }) as typeof fetch;
  try {
    const result = await retainForOrganization(cfg, ORG_A, [
      { content: 'one', document_id: memoryDocumentId('incident', 'id-1') },
      { content: 'two' },
    ], { retries: 0 });
    assert.equal(result.success, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://hindsight.invalid/v1/default/banks/connect-ai-memory/memories');
    assert.deepEqual(calls[0].body.items.map((i) => i.metadata?.organization_id), [ORG_A, ORG_A]);
  } finally {
    globalThis.fetch = original;
  }
});

test('retainForOrganization refuses to retain without an organization scope (no request sent)', async () => {
  const original = globalThis.fetch;
  let called = false;
  globalThis.fetch = (async () => {
    called = true;
    return jsonResponse({});
  }) as typeof fetch;
  try {
    await assert.rejects(() => retainForOrganization(cfg, '', [{ content: 'x' }], { retries: 0 }));
    assert.equal(called, false);
  } finally {
    globalThis.fetch = original;
  }
});

test('recallMemories returns only the caller organization memories from a shared bank', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async () =>
    jsonResponse({
      results: [
        { id: 'm1', text: 'own org', metadata: { organization_id: ORG_A } },
        { id: 'm2', text: 'other org', metadata: { organization_id: ORG_B } },
        { id: 'm3', text: 'legacy untagged' },
      ],
    })) as typeof fetch;
  try {
    const results = await recallMemories(cfg, 'overheating', ORG_A, { retries: 0 });
    assert.deepEqual(results.map((r) => r.id), ['m1']);
  } finally {
    globalThis.fetch = original;
  }
});

test('readHindsightConfig defaults to the documented base URL and bank, and never invents a key', () => {
  const a = readHindsightConfig({});
  assert.equal(a.apiKey, null);
  assert.equal(a.baseUrl, 'https://api.hindsight.vectorize.io');
  assert.equal(a.bankId, 'connect-ai-memory');
  const b = readHindsightConfig({ HINDSIGHT_API_KEY: ' k ', HINDSIGHT_BANK_ID: 'bank-x' });
  assert.equal(b.apiKey, 'k');
  assert.equal(b.bankId, 'bank-x');
});
