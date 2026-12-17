import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { openDb } from './db.ts';
import { seedIfEmpty } from './seed.ts';
import { deleteSession, getSessionUser, login, type AuthUser } from './auth.ts';
import { ApiError, selectTable, insertRow, updateRow, deleteRow } from './data.ts';
import { handleRpc, syncPendingOnBoot } from './handlers.ts';
import { readHindsightConfig } from '../supabase/functions/_shared/hindsight.ts';
import { readGeminiConfig } from '../supabase/functions/_shared/gemini.ts';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Baseline security headers for the preview server (Netlify sets stronger ones in netlify.toml).
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  next();
});

// Safe request logging: method, path, status only. No headers, bodies or secrets.
app.use((req, res, next) => {
  const started = Date.now();
  res.on('finish', () => {
    if (req.path.startsWith('/api/')) {
      console.log(`${req.method} ${req.path} ${res.statusCode} ${Date.now() - started}ms`);
    }
  });
  next();
});

function bearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

type AuthedRequest = Request & { user?: AuthUser };

const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction) => {
  const user = getSessionUser(bearer(req));
  if (!user) {
    res.status(401).json({ error: { code: 'unauthorized', message: 'Sign in is required.' } });
    return;
  }
  req.user = user;
  next();
};

app.get('/api/ping', (_req, res) => {
  res.json({ ok: true, mode: 'preview-sqlite', previewOnly: true });
});

app.post('/api/auth/login', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) {
    res.status(400).json({ error: { code: 'validation_error', message: 'Email and password are required.' } });
    return;
  }
  const result = login(email, password);
  if (!result) {
    res.status(401).json({ error: { code: 'auth_error', message: 'Email or password is incorrect.' } });
    return;
  }
  res.json({ token: result.token, user: result.user });
});

app.post('/api/auth/logout', (req, res) => {
  const token = bearer(req);
  if (token) deleteSession(token);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  const user = getSessionUser(bearer(req));
  if (!user) {
    res.status(401).json({ error: { code: 'unauthorized', message: 'Sign in is required.' } });
    return;
  }
  res.json({ user });
});

app.post('/api/db/select', requireAuth, (req: AuthedRequest, res) => {
  const table = String(req.body?.table ?? '');
  res.json({ rows: selectTable(table, req.user!) });
});

app.post('/api/db/insert', requireAuth, (req: AuthedRequest, res) => {
  const table = String(req.body?.table ?? '');
  const row = req.body?.row ?? {};
  res.status(201).json({ row: insertRow(table, row, req.user!) });
});

app.post('/api/db/update', requireAuth, (req: AuthedRequest, res) => {
  const table = String(req.body?.table ?? '');
  const id = String(req.body?.id ?? '');
  const patch = req.body?.patch ?? {};
  res.json({ row: updateRow(table, id, patch, req.user!) });
});

app.post('/api/db/delete', requireAuth, (req: AuthedRequest, res) => {
  const table = String(req.body?.table ?? '');
  const match = req.body?.match && typeof req.body.match === 'object' ? req.body.match : {};
  res.json(deleteRow(table, match, req.user!));
});

app.post('/api/rpc/:name', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const result = await handleRpc(req.params.name, req.body && typeof req.body === 'object' ? req.body : {}, req.user!);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Static frontend (production build) with SPA fallback.
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir, { index: false }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res
      .status(200)
      .type('text/plain')
      .send('CONNECT AI API is running. The frontend build (dist/) was not found. Run "npm run build" first.');
  });
}

app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) {
    res.status(404).json({ error: { code: 'not_found', message: 'API route not found.' } });
    return;
  }
  next();
});

app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ApiError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  const message = err instanceof Error ? err.message : 'Unexpected error';
  console.error(`[server] ${req.method} ${req.path} failed: ${message.slice(0, 200)}`);
  if (!res.headersSent) {
    res.status(500).json({ error: { code: 'unknown', message: 'The server could not complete the request.' } });
  }
});

const dbPath = process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'connectai-preview.db');
openDb(dbPath);
const bootCfg = readHindsightConfig(process.env);

// Demo accounts share a publicly known password. In production the preview server
// must never create them unless the operator explicitly opts in for a demo instance.
const demoSeedAllowed = process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEMO_SEED === 'true';
const seeded = demoSeedAllowed ? seedIfEmpty(bootCfg.bankId) : false;
if (!demoSeedAllowed) {
  console.warn('[server] NODE_ENV=production: demo seeding is disabled. Set ALLOW_DEMO_SEED=true only for an intentional demo instance.');
}
const port = Number(process.env.PORT || 3000);

app.listen(port, '0.0.0.0', () => {
  console.log('──────────────────────────────────────────────────────────────');
  console.log('CONNECT AI — running in PREVIEW-SQLITE mode');
  console.log(`  URL:            http://localhost:${port}`);
  console.log(`  Database:       ${dbPath} (preview only; production target is Supabase PostgreSQL + RLS)`);
  console.log(`  Hindsight bank: ${bootCfg.bankId} — ${bootCfg.apiKey ? 'API key configured' : 'NOT CONFIGURED (no simulated memory)'}`);
  const gemini = readGeminiConfig(process.env);
  console.log(`  Gemini model:   ${gemini.model} — ${gemini.apiKey ? 'API key configured' : 'NOT CONFIGURED'}`);
  if (seeded) console.log('  Demo data:      seeded 10 feedback, 6 incidents, 3 verified resolutions, 19 pending memory references');
  console.log(`  Login:          admin@connectai.demo / investigator@connectai.demo / viewer@connectai.demo`);
  console.log('──────────────────────────────────────────────────────────────');
  void syncPendingOnBoot().catch((err) => {
    console.error('[memory] Startup ingestion error:', err instanceof Error ? err.message : 'unknown');
  });
});
