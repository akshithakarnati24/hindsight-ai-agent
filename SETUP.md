# CONNECT AI — Configuration Guide (Supabase + Hindsight + Gemini)

This guide connects the three production services later. You do not need to code anything. You need three accounts and their keys.

- **Supabase** — production database, authentication, Row Level Security, Edge Functions.
- **Hindsight Cloud** — long-term organizational memory. Existing bank: `connect-ai-memory`.
- **Google Gemini** — AI reasoning (called only on the server).

> **Preview vs production**
> `npm start` runs a temporary preview server with a local SQLite file (`data/connectai-preview.db`). It is labelled "Preview data mode" in the app. It is **not Supabase**. The preview backend has the same table names and role rules so the app can move to Supabase without a rewrite. Seeded preview records live only on this computer.
> When the three services below are configured, build with `VITE_DATA_MODE=supabase` and the app uses Supabase for everything.

---

## 0. What you need

1. A Supabase project — https://supabase.com/dashboard
2. A Hindsight Cloud API key (`hsk_...`) with access to bank `connect-ai-memory` — https://docs.hindsight.vectorize.io/
3. A Gemini API key — https://aistudio.google.com/app/apikey
4. Node.js 22 or newer and a terminal (Supabase CLI runs with `npx`). In Bolt.new, use its terminal tab. If your host has no terminal, the Supabase Dashboard can run SQL and the functions can be deployed from a GitHub-connected Supabase project; the CLI steps below are the simplest reliable path.

Never put `HINDSIGHT_API_KEY` or `LLM_API_KEY` in frontend code, `VITE_` variables, screenshots or chat.

---

## 1. Create the Supabase project

1. Go to https://supabase.com/dashboard → **New project**.
2. Choose a name, a strong database password, and a region.
3. Wait until the project is ready.
4. Open **Project Settings → API** and copy:
   - **Project URL** (looks like `https://abcdefgh.supabase.co`)
   - **anon public** key (safe for the browser; RLS protects data)
   - **service_role** key (SECRET — only for the seed/ingest scripts and Edge Functions. Never in the browser or `VITE_` variables.)

---

## 2. Create the tables and security policies

In the Supabase Dashboard open **SQL Editor → New query**. Paste the contents of each file and click **Run**, in this order:

1. `supabase/migrations/20261217000001_schema.sql`
2. `supabase/migrations/20261217000002_rls.sql`

What this creates:

- All tables from the product specification: `organizations`, `profiles`, `products`, `feedback`, `incidents`, `incident_feedback_links`, `resolutions`, `investigations`, `memory_references`, `activity_logs`.
- Primary keys, foreign keys, check constraints, unique keys and indexes.
- Row Level Security on every table, scoped to the caller's organization (`public.current_org_id()`).
- A trigger that stops non-admins from changing their own role.
- A trigger that creates a `viewer` profile for each new Auth user. The role is never taken from sign-up metadata.

What RLS allows:

| Role | Read | Create / update | Admin actions |
| --- | --- | --- | --- |
| `viewer` | own organization | no | no |
| `investigator` | own organization | feedback, incidents, links, resolutions, investigations, activity log | no |
| `admin` | own organization | yes | products, organization settings, users, deletes |

`memory_references` is read-only for clients. Only Edge Functions (service role, after verifying the caller's JWT and role) change sync status, so a browser can never mark a memory as "synced".

> Check it: run the queries as a signed-in user and confirm another organization's rows are invisible. The policies use `public.current_org_id()` from the caller's profile.

---

## 3. Deploy the Edge Functions and set their secrets

From the project folder in a terminal:

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase functions deploy hindsight-retain hindsight-recall hindsight-reflect investigate-incident health-check admin-create-user
npx supabase secrets set HINDSIGHT_API_KEY=hsk_your_key LLM_API_KEY=your_gemini_key
```

Optional secrets:

```bash
npx supabase secrets set HINDSIGHT_BANK_ID=connect-ai-memory GEMINI_MODEL=gemini-3.5-flash
```

Notes:

- `YOUR_PROJECT_REF` is the short id in your project URL (`https://<ref>.supabase.co`).
- `HINDSIGHT_BANK_ID` defaults to `connect-ai-memory`.
- `GEMINI_MODEL` defaults to `gemini-3.5-flash`. If the health check says the model was not found, set a model that your key can use (for example another available Gemini Flash model).
- `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically to Edge Functions by Supabase. Do not set them yourself.
- The Edge Functions read secrets only on the server. Their responses never include key values.

Functions in this repo:

| Function | Purpose |
| --- | --- |
| `hindsight-retain` | Verify the caller + record, call Hindsight Retain, update `memory_references` status honestly |
| `hindsight-recall` | Call Hindsight Recall with the documented `{ "query" }` body and return real results |
| `hindsight-reflect` | Call Hindsight Reflect (`query` + `include.facts`) for a historical synthesis |
| `investigate-incident` | Load incident + related records, call Hindsight Recall, call Gemini with structured JSON output, validate, save |
| `health-check` | Check Supabase connectivity, Hindsight credentials/connectivity, Gemini credentials/model |
| `admin-create-user` | Admin-only: create a Supabase Auth user and link a profile in the admin's organization |

---

## 4. Seed the demonstration data and retain it in Hindsight

The seed script needs the **service_role** key and creates the demo Auth users. Keep these values in a local `.env` file (already ignored by git) or in your shell. Do not use `VITE_` names for the service key.

```dotenv
SUPABASE_URL=https://YOUR-PROJECT.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
```

```bash
npm install
npm run seed:supabase
```

What the script does:

1. Upserts the organization `Helix Mobile Devices`.
2. Creates four Supabase Auth users (email + password `connectai123`, email confirmed) and their profiles:
   - `admin@connectai.demo` — administrator
   - `investigator@connectai.demo` — investigator
   - `priya@connectai.demo` — investigator
   - `viewer@connectai.demo` — viewer
3. Upserts 4 products, 10 feedback records, 6 incidents, linked feedback, 3 verified resolutions and activity logs. All demo records have `is_demo = true`.
4. Creates **19 memory references with `sync_status = 'pending'`**. A database insert alone does **not** count as Hindsight integration. The records are not in Hindsight yet.

Change the demo passwords after the demo, or edit `DEMO_PASSWORD` in `scripts/seed-data.ts` before running the script.

### Now ingest into Hindsight (real Retain calls)

Option A — from the app (same server-side Edge Function the app uses):

1. Sign in as `admin@connectai.demo` or `investigator@connectai.demo`.
2. Open **Memory Explorer → Sync queue**.
3. Click **Sync pending & failed**. Watch the progress counter and the sync log.
4. A record becomes **Synced to Hindsight** only after Hindsight confirms the Retain call. Failures show a safe error and stay `failed`.

Option B — server-side script:

```bash
HINDSIGHT_API_KEY=hsk_your_key npm run ingest:supabase
```

The script retains every pending/failed reference, updates statuses, and stops with a clear message on auth or credit errors. Re-running is safe: every record has a stable Hindsight `document_id` (`connectai-<type>-<id>`), so Hindsight replaces the document instead of creating duplicates.

Check the result in **Memory Explorer** (the bank panel shows the live Hindsight status) and in **Settings → Integrations & health**.

---

## 5. Build and host the frontend in Supabase mode

Set these build-time variables in your host (Bolt.new / Vercel / Netlify / Cloudflare Pages / any static host):

```dotenv
VITE_DATA_MODE=supabase
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=your_anon_public_key
```

Then:

```bash
npm install
npm run build
```

Deploy the `dist/` folder to any static host. If you use Bolt.new, set the three variables as project environment variables and publish the built site. In the app, the amber "Preview data mode" bar is replaced by the green "Supabase mode" bar.

**What NOT to put in frontend variables:** `SUPABASE_SERVICE_ROLE_KEY`, `HINDSIGHT_API_KEY`, `LLM_API_KEY`.

---

## 6. Verify the production setup

1. `npm run build` passes (frontend + server type checks + Vite build).
2. Open the app → **Settings → Integrations & health**:
   - Database: **Connected** — "Supabase PostgreSQL is reachable. Row Level Security protects organization data."
   - Hindsight: **Connected** — bank `connect-ai-memory` found (with a fact count).
   - Gemini: **Connected** — model available.
   - Any other status (**Degraded**, **Unavailable**, **Not Configured**) includes an exact reason. Fix the secret or credit and re-run the check.
3. **Memory Explorer**: search `Nova X1 Pro overheating fast charging` and confirm real Hindsight memories appear with memory IDs and scores returned by Hindsight.
4. **AI Investigation**: open `INC-2026-004` or `INC-2026-005`, click **Run AI Investigation — Hindsight Recall**. Confirm recalled memories, hypotheses with basis labels, evidence trace and uncertainty notes. Confirm the investigation row is saved.
5. **Human loop**: approve and verify a resolution → confirm the incident becomes resolved, the verified root cause is stored, and the resolution's sync badge becomes **Synced to Hindsight**.
6. **Future recall**: search the Memory Explorer for the new resolution, or run another related investigation and confirm the newly retained resolution can be recalled.
7. **Failure path**: run with a wrong `HINDSIGHT_API_KEY` → the investigation stops with an auth error; the failed memory shows the safe error and can be retried. No fake memories or AI results appear.
8. **RLS check**: sign in as `viewer@connectai.demo`, try to create feedback (UI blocks it, and a direct REST call with the viewer's token is rejected by RLS). As `investigator`, try to update a profile role (rejected by policy/trigger).

---

## 7. Troubleshooting

| Symptom | Meaning | Fix |
| --- | --- | --- |
| Hindsight: **Not Configured** | `HINDSIGHT_API_KEY` is not visible to the server | Preview: add it to `.env` and restart `npm start`. Supabase: `npx supabase secrets set HINDSIGHT_API_KEY=...` then redeploy functions. |
| Hindsight: **Degraded**, "API key was rejected" | Key is wrong or has no access to the bank | Create/check the `hsk_...` key. Keep bank id `connect-ai-memory`. |
| Error code `insufficient_credits` | Hindsight account has no credits | Top up in Hindsight Billing, then retry from the sync queue. |
| Error code `bank_not_found` | The key cannot see `connect-ai-memory` | Check the key scope/team and `HINDSIGHT_BANK_ID`. |
| Error code `rate_limited` | HTTP 429 from Hindsight or Gemini | Wait and retry. Retries are bounded automatically. |
| Gemini: **Degraded**, "model ... was not found" | `GEMINI_MODEL` is not available for the key | Set `GEMINI_MODEL` to a model your key can use and re-run health. |
| `LLM_API_KEY` not set | AI investigations are disabled | Set the secret. No fake analysis is shown. |
| Investigation error at `llm` stage | Recall worked, Gemini failed | The recalled memories are shown for transparency; no investigation is saved. Fix Gemini and run again. |
| "The server function could not be reached" | Edge Functions not deployed, or wrong Supabase URL | Redeploy functions and check `VITE_SUPABASE_URL`. |
| Preview data missing after restart | Preview SQLite is local and temporary | That is expected. Production data lives in Supabase. |

---

## 8. Multiple organizations later

This demo uses one organization and the existing Hindsight bank `connect-ai-memory`. That is fine for the hackathon, but a shared Hindsight bank is **not** a security boundary.

To support several organizations safely:

1. Add a `hindsight_bank_id` column to `organizations` (one bank per tenant) and drop the single-org assumptions in `memory_references`.
2. In every Edge Function, read the bank id from the caller's organization instead of `HINDSIGHT_BANK_ID`.
3. Keep Supabase RLS as the access boundary for structured data, and use scoped Hindsight API keys/tags per bank for memory isolation.
4. Retain one document per entity per bank with the existing `document_id` convention.

---

## 9. Where secrets live (summary)

| Secret | Preview (`npm start`) | Supabase production |
| --- | --- | --- |
| `HINDSIGHT_API_KEY` | `.env` or project Secrets panel (server only) | Edge Function secret via `npx supabase secrets set` |
| `LLM_API_KEY` | `.env` or project Secrets panel (server only) | Edge Function secret via `npx supabase secrets set` |
| `SUPABASE_SERVICE_ROLE_KEY` | Only for `seed:supabase` / `ingest:supabase` if you use those scripts | Auto-provided to Edge Functions; never in the frontend |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | not needed | Public build variables; protected by RLS |

The frontend bundle contains only `VITE_*` variables. Check after a build with:

```bash
grep -R "hsk_\|AIza\|SERVICE_ROLE" dist/ || echo "No secrets found in dist/"
```
