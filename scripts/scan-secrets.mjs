#!/usr/bin/env node
/**
 * Scans the built frontend (dist/) for credential-shaped strings.
 * Fails the build if a Hindsight, Gemini, Supabase service_role or other secret reaches the browser bundle.
 */
import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve(process.cwd(), 'dist');
if (!fs.existsSync(dist)) {
  console.log('No dist/ directory to scan.');
  process.exit(0);
}

const patterns = [
  { name: 'Hindsight API key', re: /hsk_[A-Za-z0-9_-]{12,}/g },
  { name: 'Google API key', re: /AIza[0-9A-Za-z_-]{20,}/g },
  { name: 'OpenAI-style key', re: /\bsk-[A-Za-z0-9_-]{20,}/g },
  { name: 'Supabase secret key', re: /sb_secret_[A-Za-z0-9_-]{10,}/g },
];

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(js|mjs|css|html|json|map|txt)$/i.test(entry.name)) out.push(full);
  }
  return out;
}

function jwtRoles(text) {
  const roles = [];
  const re = /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    try {
      const payload = JSON.parse(Buffer.from(m[0].split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
      if (payload && typeof payload.role === 'string') roles.push(payload.role);
    } catch {
      // Not a decodable JWT; ignore.
    }
  }
  return roles;
}

let failures = 0;
for (const file of walk(dist)) {
  const text = fs.readFileSync(file, 'utf8');
  for (const { name, re } of patterns) {
    if (re.test(text)) {
      console.error(`SECRET FOUND in ${path.relative(process.cwd(), file)}: ${name}`);
      failures += 1;
    }
    re.lastIndex = 0;
  }
  if (jwtRoles(text).includes('service_role')) {
    console.error(`SECRET FOUND in ${path.relative(process.cwd(), file)}: a Supabase service_role JWT`);
    failures += 1;
  }
}

if (failures > 0) {
  console.error(`Secret scan failed (${failures} finding${failures === 1 ? '' : 's'}). Remove the credential from the frontend build.`);
  process.exit(1);
}
console.log('Secret scan passed: no credential-shaped strings in dist/.');
