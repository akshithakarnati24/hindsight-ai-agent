import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { TABLES } from './tables.ts';

export type DbRow = Record<string, any>;

let database: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (!database) throw new Error('Database is not initialized.');
  return database;
}

export function openDb(filePath: string): DatabaseSync {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const db = new DatabaseSync(filePath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  initSchema(db);
  database = db;
  return db;
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      domain TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK (role IN ('admin','investigator','viewer')),
      department TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS local_credentials (
      user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      model_name TEXT NOT NULL,
      sku TEXT,
      hardware_revision TEXT,
      current_os_version TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (organization_id, sku)
    );

    CREATE TABLE IF NOT EXISTS feedback (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      customer_ref TEXT NOT NULL,
      category TEXT NOT NULL,
      severity TEXT NOT NULL CHECK (severity IN ('critical','high','medium','low')),
      os_version TEXT,
      description TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('new','under_review','linked','resolved','closed')),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS incidents (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      incident_code TEXT NOT NULL,
      title TEXT NOT NULL,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      category TEXT NOT NULL,
      severity TEXT NOT NULL CHECK (severity IN ('critical','high','medium','low')),
      status TEXT NOT NULL CHECK (status IN ('open','investigating','pending_approval','resolved','closed')),
      os_version TEXT,
      description TEXT NOT NULL,
      assigned_to TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      suspected_root_cause TEXT,
      verified_root_cause TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      UNIQUE (organization_id, incident_code)
    );

    CREATE TABLE IF NOT EXISTS incident_feedback_links (
      incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
      feedback_id TEXT NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
      PRIMARY KEY (incident_id, feedback_id)
    );

    CREATE TABLE IF NOT EXISTS resolutions (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      root_cause_summary TEXT NOT NULL,
      corrective_action TEXT NOT NULL,
      preventive_action TEXT NOT NULL,
      effectiveness_status TEXT NOT NULL DEFAULT 'unverified' CHECK (effectiveness_status IN ('unverified','verified','deprecated')),
      reuse_count INTEGER NOT NULL DEFAULT 0,
      approved_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      approved_at TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS investigations (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
      ai_summary TEXT,
      hypotheses_json TEXT,
      recalled_memory_ids TEXT,
      recalled_memories_json TEXT,
      recommended_actions_json TEXT,
      suggested_steps_json TEXT,
      root_causes_json TEXT,
      evidence_trace_json TEXT,
      uncertainty_notes TEXT,
      confidence_explanation TEXT,
      hindsight_mode TEXT NOT NULL DEFAULT 'hindsight_recall',
      decision TEXT NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending','approved','modified','rejected')),
      investigator_notes TEXT,
      decided_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS memory_references (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      entity_type TEXT NOT NULL CHECK (entity_type IN ('feedback','incident','resolution')),
      entity_id TEXT NOT NULL,
      hindsight_bank_id TEXT NOT NULL,
      sync_status TEXT NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('pending','synced','failed')),
      last_synced_at TEXT,
      error_message TEXT,
      idempotency_key TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      actor_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      entity_type TEXT,
      entity_id TEXT,
      details_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_feedback_org ON feedback(organization_id);
    CREATE INDEX IF NOT EXISTS idx_feedback_product ON feedback(product_id);
    CREATE INDEX IF NOT EXISTS idx_feedback_created ON feedback(created_at);
    CREATE INDEX IF NOT EXISTS idx_incidents_org ON incidents(organization_id);
    CREATE INDEX IF NOT EXISTS idx_incidents_product ON incidents(product_id);
    CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);
    CREATE INDEX IF NOT EXISTS idx_incidents_created ON incidents(created_at);
    CREATE INDEX IF NOT EXISTS idx_resolutions_org ON resolutions(organization_id);
    CREATE INDEX IF NOT EXISTS idx_resolutions_incident ON resolutions(incident_id);
    CREATE INDEX IF NOT EXISTS idx_investigations_incident ON investigations(incident_id);
    CREATE INDEX IF NOT EXISTS idx_investigations_org ON investigations(organization_id);
    CREATE INDEX IF NOT EXISTS idx_memory_refs_org ON memory_references(organization_id);
    CREATE INDEX IF NOT EXISTS idx_memory_refs_status ON memory_references(sync_status);
    CREATE INDEX IF NOT EXISTS idx_activity_org ON activity_logs(organization_id);
    CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_links_feedback ON incident_feedback_links(feedback_id);
  `);
}

function parseColumns(table: string): { json: Set<string>; bool: Set<string> } {
  const meta = TABLES[table];
  return { json: new Set(meta?.jsonColumns ?? []), bool: new Set(meta?.boolColumns ?? []) };
}

export function hydrateRow(table: string, row: DbRow | undefined): DbRow | null {
  if (!row) return null;
  const { json, bool } = parseColumns(table);
  const out: DbRow = {};
  for (const [key, value] of Object.entries(row)) {
    if (json.has(key)) {
      if (typeof value === 'string') {
        try {
          out[key] = JSON.parse(value);
        } catch {
          out[key] = null;
        }
      } else {
        out[key] = value ?? null;
      }
    } else if (bool.has(key)) {
      out[key] = value === 1 || value === true;
    } else {
      out[key] = value ?? null;
    }
  }
  return out;
}

export function dehydrateValue(table: string, column: string, value: unknown): unknown {
  const { json, bool } = parseColumns(table);
  if (value === undefined) return undefined;
  if (value !== null && json.has(column)) return JSON.stringify(value);
  if (bool.has(column)) return value ? 1 : 0;
  return value;
}

export function tableExists(table: string): boolean {
  return Object.prototype.hasOwnProperty.call(TABLES, table);
}
