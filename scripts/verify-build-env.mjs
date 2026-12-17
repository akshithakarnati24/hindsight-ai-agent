#!/usr/bin/env node
/**
 * Fails a production build unless the frontend is configured for Supabase.
 * Prevents the app from silently shipping in preview/demo mode or with a secret in a VITE_ variable.
 * Only reads environment variables; never prints values.
 */
const problems = [];

function jwtRole(token) {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const json = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return typeof json.role === 'string' ? json.role : null;
  } catch {
    return null;
  }
}

function looksLikeSecret(value) {
  return /^(hsk_|AIza|sbp_|sb_secret_|sk-)/.test(value);
}

const mode = process.env.VITE_DATA_MODE;
const url = process.env.VITE_SUPABASE_URL;
const anon = process.env.VITE_SUPABASE_ANON_KEY;
const allowPreview = process.env.VITE_ALLOW_PREVIEW;

if (process.env.NETLIFY === 'true' || process.env.CI === 'true' || process.argv.includes('--strict')) {
  if (mode !== 'supabase') problems.push('VITE_DATA_MODE must be "supabase" for a production build.');
  if (allowPreview === 'true') problems.push('VITE_ALLOW_PREVIEW must not be "true" in production.');
  if (!url) {
    problems.push('VITE_SUPABASE_URL is missing.');
  } else {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      problems.push('VITE_SUPABASE_URL is not a valid URL.');
    }
    if (parsed && parsed.protocol !== 'https:') problems.push('VITE_SUPABASE_URL must use https.');
  }
  if (!anon) {
    problems.push('VITE_SUPABASE_ANON_KEY is missing.');
  } else if (looksLikeSecret(anon)) {
    problems.push('VITE_SUPABASE_ANON_KEY looks like a secret key. Only the public anon/publishable key belongs in the browser.');
  } else {
    const role = jwtRole(anon);
    if (role === 'service_role') {
      problems.push('VITE_SUPABASE_ANON_KEY is a service_role key. Never expose it in the browser.');
    }
  }
  for (const name of ['VITE_SUPABASE_SERVICE_ROLE_KEY', 'VITE_HINDSIGHT_API_KEY', 'VITE_LLM_API_KEY', 'VITE_GEMINI_API_KEY']) {
    if (process.env[name]) problems.push(`${name} must not exist. Server secrets belong in Supabase Edge Function secrets.`);
  }
}

if (problems.length) {
  console.error('\nCONNECT AI build configuration check failed:');
  for (const p of problems) console.error(`  - ${p}`);
  console.error('\nSee DEPLOYMENT.md for the exact Netlify environment variables.\n');
  process.exit(1);
}

console.log(`Build configuration check passed (VITE_DATA_MODE=${mode ?? 'unset (local dev fallback)'}).`);
