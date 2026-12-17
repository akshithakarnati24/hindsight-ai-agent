# CONNECT AI — Organizational Memory & Incident Intelligence

**Every experience remembered. Every connection discovered. Every decision made smarter.**

CONNECT AI remembers verified incidents and resolutions, recalls related history for new problems with **Hindsight Cloud**, generates evidence-grounded investigation suggestions with **Gemini**, and keeps a human investigator in control of every decision.

---

## Current status (honest)

| Area | Status in this workspace | Notes |
| --- | --- | --- |
| Frontend (React + TypeScript + Vite + Tailwind + Lucide + Recharts) | Built and working | All 9 routes and the login screen. |
| Preview backend (Node + SQLite) | Working — **preview only, not Supabase** | Clearly labelled on every screen. Same table/column names as the Supabase schema. |
| Structured demo data | Seeded | 10 feedback, 6 incidents, 3 verified resolutions, 19 **pending** memory references. |
| Supabase PostgreSQL + Auth + RLS + Edge Functions | Implemented, **awaiting credentials** | Migrations, RLS policies, 6 Edge Functions and seed scripts are in the repo. No Supabase project is connected in this environment. |
| Hindsight Cloud (bank `connect-ai-memory`) | Implemented with the documented API, **awaiting `HINDSIGHT_API_KEY`** | No memory was simulated. Records stay "pending" until a real Retain call succeeds. |
| Gemini structured analysis | Implemented server-side, **awaiting `LLM_API_KEY`** | Model defaults to `gemini-3.5-flash` (`GEMINI_MODEL`). No fake AI result is returned on failure. |

The **preview SQLite backend is temporary** and exists only so the app runs before credentials are added. Supabase is the production database, auth and security system.

---

## See it run now (preview mode)

```bash
npm install
npm run build
npm start
```

Open http://localhost:3000 and sign in with a preview account (password `connectai123` for all):

| Email | Name | Role |
| --- | --- | --- |
| `admin@connectai.demo` | Maya Chen | Administrator |
| `investigator@connectai.demo` | Arjun Patel | Investigator |
| `viewer@connectai.demo` | Sofia Reyes | Viewer |

To turn on the real integrations in preview mode, copy `.env.example` to `.env`, add your server-side keys, and restart `npm start`:

```dotenv
HINDSIGHT_API_KEY=hsk_...
LLM_API_KEY=...
GEMINI_MODEL=gemini-3.5-flash
# HINDSIGHT_BANK_ID=connect-ai-memory   (default)
```

On startup, the preview server sends each **pending** seeded record to Hindsight through the real Retain endpoint (`POST /v1/default/banks/connect-ai-memory/memories`). A record is marked `synced` only after Hindsight confirms success. Failed records stay `failed` with a safe error message and can be retried in **Memory Explorer → Sync queue** or **Settings → Sync diagnostics**.

**Never** put `HINDSIGHT_API_KEY` or `LLM_API_KEY` in a `VITE_` variable. The browser only receives the public Supabase anon key in production mode.

---

## The signature live demonstration

1. **Historical experience** — seeded incident `INC-2026-001` (Nova X1 Pro overheating on OS v4.1.2, charging-daemon thermal-throttling defect) and its verified resolution are retained in Hindsight bank `connect-ai-memory`.
2. **New complaint** — in **Customer Feedback**, add: *"Nova X1 Pro becomes unusually hot while fast charging after extended use."* OS version `v4.1.2`.
3. **Create incident** — open the feedback and click **Create incident from feedback**. The incident is saved in the database first, then retained in Hindsight.
4. **Run AI Investigation** — open the incident and click **Run AI Investigation — Hindsight Recall** (or use **AI Investigation**). The server calls Hindsight Recall with the incident context. The actual recalled memories appear under *Historical Hindsight memories*.
5. **AI reasoning** — Gemini receives the incident, related database records and only the memories Hindsight returned. The result separates **historical evidence**, **AI hypotheses** and **needs investigation**.
6. **Human decision** — the investigator adds notes and chooses **Approve**, **Modify** or **Reject**.
7. **Learning loop** — approval opens the verified resolution form. Verifying saves the resolution, marks the incident resolved, stores the verified root cause, and retains the resolution in Hindsight. The sync badge shows the true state.
8. **Future recall** — run another investigation (or search in **Memory Explorer**) and the newly retained resolution can be recalled from Hindsight.

If Hindsight is not configured or fails, the run stops and explains why. A separate, explicit **"Run without historical memory (degraded mode)"** button reruns the analysis with no memories, labels the investigation `degraded_no_memory`, and records the missing evidence in the uncertainty notes.

---

## Pages

| Route | Page |
| --- | --- |
| `/` | Executive Dashboard — KPI cards from real records, incident trend, product distribution, category breakdown, resolution effectiveness, activity timeline, recurring alerts, latest investigations |
| `/feedback` | Customer Feedback Intelligence — create, search, filter, link to incidents, create incidents from feedback, retain in Hindsight |
| `/incidents` | Incident Management — list, details, status workflow `open → investigating → pending_approval → resolved → closed`, assignment, linked feedback, root causes, launch investigation |
| `/investigate` | AI Investigation Assistant — Hindsight memories, related incidents, patterns, hypotheses, root causes, steps, recommended actions, evidence trace, uncertainty, human decision and verified resolution |
| `/memory` | Organizational Memory Explorer — real Hindsight search and Reflect synthesis, sync queue with retries, product → incident → resolution map |
| `/patterns` | Pattern and Trend Intelligence — recurring product/category patterns, OS analysis, severity mix, repeated root causes, resolution reuse, emerging signals, with record counts and incident codes |
| `/resolutions` | Resolution Knowledge Base — verified vs unverified, root cause, corrective/preventive actions, approvals, reuse count, related incidents, retain/retry |
| `/reports` | AI Insights and Reports — executive, recurring, product, resolution effectiveness and investigation history reports with print support |
| `/settings` | Users, Roles and System Health — user list, role management, add user, organization settings, active bank info, Supabase/Hindsight/Gemini diagnostics, sync statistics, failed retries |

Role rules (enforced by the server and by Supabase RLS, not only by the UI):

- **Admin** — manages users, products and organization settings; can investigate and approve.
- **Investigator** — creates feedback/incidents, runs investigations, approves resolutions, retains memories.
- **Viewer** — read only.

---

## Architecture

```
Browser (React + TS + Vite + Tailwind)
   │
   ├── Production: VITE_DATA_MODE=supabase
   │      ├── Supabase Auth (email + password)
   │      ├── Supabase PostgreSQL via supabase-js + Row Level Security
   │      └── Supabase Edge Functions (server-side, JWT verified)
   │             ├── investigate-incident  → Hindsight Recall → Gemini → save
   │             ├── hindsight-recall      → POST /memories/recall
   │             ├── hindsight-retain      → POST /memories
   │             ├── hindsight-reflect     → POST /reflect
   │             ├── health-check          → Supabase / Hindsight / Gemini status
   │             └── admin-create-user     → Supabase Auth admin + profile
   │
   └── Preview (temporary): local Node server + SQLite
          ├── same tables/columns and role checks as production
          ├── same shared Hindsight + Gemini modules (supabase/functions/_shared)
          └── clearly labelled "Preview data mode — not Supabase"
```

Key Hindsight calls (exact documented schemas — no invented fields):

- Retain: `POST /v1/default/banks/connect-ai-memory/memories` with `{ "items": [{ "content", "context", "timestamp", "metadata", "document_id" }], "async": false }`
- Recall: `POST /v1/default/banks/connect-ai-memory/memories/recall` with `{ "query": "…" }`
- Reflect: `POST /v1/default/banks/connect-ai-memory/reflect` with `{ "query": "…", "include": { "facts": {} } }`
- Base URL: `https://api.hindsight.vectorize.io`, auth `Authorization: Bearer ${HINDSIGHT_API_KEY}` (server-side only).

Reliability details:

- Structured record saved **before** Hindsight retain; a Hindsight failure never loses data.
- `memory_references` tracks `pending`, `synced`, `failed`, safe `error_message`, `last_synced_at`, `idempotency_key` (unique per entity), and the bank id. Clients cannot mark a memory synced (RLS blocks updates; Edge Functions use the service role after checking the caller).
- Retries reuse a stable Hindsight `document_id` (`connectai-<type>-<id>`). Hindsight documents upsert on the same id, so retries do not duplicate memories.
- Per-request timeouts and bounded retries (no short timeout on the whole investigation).
- Error classification: auth error, insufficient credits, rate limit, invalid request, bank not found, unavailable, timeout, Gemini blocked/invalid output. Error messages are sanitized; keys never appear in responses, logs or the frontend bundle.

---

## Project layout

```
src/                         React frontend (pages, components, lib)
server/                      PREVIEW-ONLY Node + SQLite backend
supabase/migrations/         Production schema + RLS SQL
supabase/functions/          Production Edge Functions + shared Hindsight/Gemini modules
scripts/seed-data.ts         Demo dataset (shared by preview and Supabase seed)
scripts/seed-supabase.ts     Creates demo Auth users + records + pending memory refs in Supabase
scripts/ingest-supabase.ts   Real Hindsight ingestion for pending/failed Supabase memory refs
.env.example                 All environment variables (server secrets + build variables)
SETUP.md                     Beginner-friendly production setup guide
```

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run build` | Typecheck frontend + server + build with Vite |
| `npm start` | Preview server on port 3000 (serves `dist/` and `/api`) |
| `npm run dev` + `npm run dev:api` | Vite dev server with API proxy (development) |
| `npm run seed:supabase` | Seed production Supabase (auth users, records, pending memory refs) |
| `npm run ingest:supabase` | Retain pending/failed references in Hindsight (server-side script) |
| `npm run typecheck` / `typecheck:server` | Type checks |

Production setup: see [SETUP.md](SETUP.md).
