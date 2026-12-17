import test from 'node:test';
import assert from 'node:assert/strict';
import { checkGemini, generateJson, listGeminiModels, readGeminiConfig } from '../supabase/functions/_shared/gemini.ts';
import { sanitizeErrorMessage } from '../supabase/functions/_shared/errors.ts';
import { validateInvestigationResult } from '../supabase/functions/_shared/investigation.ts';

const cfg = { apiKey: 'test-key-not-real', model: 'gemini-not-real', baseUrl: 'https://gemini.invalid' };

test('readGeminiConfig reads LLM_API_KEY first, then GEMINI_API_KEY', () => {
  assert.equal(readGeminiConfig({ LLM_API_KEY: 'a' }).apiKey, 'a');
  assert.equal(readGeminiConfig({ GEMINI_API_KEY: 'b' }).apiKey, 'b');
  assert.equal(readGeminiConfig({ LLM_API_KEY: 'a', GEMINI_API_KEY: 'b' }).apiKey, 'a');
  assert.equal(readGeminiConfig({}).apiKey, null);
  assert.equal(readGeminiConfig({}).model, 'gemini-3.5-flash');
});

test('sanitizeErrorMessage redacts credentials', () => {
  const text = sanitizeErrorMessage('bad key hsk_abcdefghijklmnop and AIzaSyA1234567890123456789012345 Bearer abc.def-ghi api_key=secret123');
  assert.ok(!text.includes('hsk_abcdefghijklmnop'));
  assert.ok(!text.includes('AIzaSyA1234567890123456789012345'));
  assert.ok(!text.includes('abc.def-ghi'));
  assert.ok(text.includes('[redacted]'));
});

test('generateJson sends the key in a header (never the URL) and parses JSON output', async () => {
  const original = globalThis.fetch;
  let seenUrl = '';
  let seenKey: string | null = null;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    seenUrl = String(url);
    seenKey = new Headers(init?.headers).get('x-goog-api-key');
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] }), { status: 200 });
  }) as typeof fetch;
  try {
    const out = await generateJson(cfg, { systemInstruction: 's', prompt: 'p', schema: { type: 'object' } }, { retries: 0 });
    assert.deepEqual(out, { ok: true });
    assert.equal(seenKey, cfg.apiKey);
    assert.ok(!seenUrl.includes(cfg.apiKey));
  } finally {
    globalThis.fetch = original;
  }
});

test('generateJson classifies a blocked prompt', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }), { status: 200 })) as typeof fetch;
  try {
    await assert.rejects(
      () => generateJson(cfg, { systemInstruction: 's', prompt: 'p', schema: {} }, { retries: 0 }),
      (err: { code?: string }) => err.code === 'llm_blocked',
    );
  } finally {
    globalThis.fetch = original;
  }
});

test('checkGemini lists available models when the configured model is not found', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request) => {
    if (String(url).includes('/models?')) {
      return new Response(JSON.stringify({ models: [{ name: 'models/gemini-x-flash', supportedGenerationMethods: ['generateContent'] }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: { message: 'not found' } }), { status: 404 });
  }) as typeof fetch;
  try {
    const health = await checkGemini(cfg);
    assert.equal(health.status, 'Degraded');
    assert.match(health.detail, /gemini-x-flash/);
    assert.deepEqual(await listGeminiModels(cfg), ['gemini-x-flash']);
  } finally {
    globalThis.fetch = original;
  }
});

test('validateInvestigationResult rejects AI output that is missing required evidence sections', () => {
  assert.throws(() => validateInvestigationResult({ summary: 'x' }), (err: { code?: string }) => err.code === 'invalid_response');
});
