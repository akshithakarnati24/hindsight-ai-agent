import crypto from 'node:crypto';
import { getDb, hydrateRow, dehydrateValue, type DbRow } from './db.ts';
import { TABLES, type TableMeta } from './tables.ts';
import type { AuthUser } from './auth.ts';

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function metaFor(table: string): TableMeta {
  const meta = TABLES[table];
  if (!meta) throw new ApiError(400, 'validation_error', `Unknown table: ${table}`);
  return meta;
}

function columnsOf(table: string): Set<string> {
  const rows = getDb().prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

function ordering(meta: TableMeta, alias = ''): string {
  if (!meta.orderBy) return '';
  const col = `${alias ? `${alias}.` : ''}${meta.orderBy.column}`;
  return ` ORDER BY ${col} ${meta.orderBy.dir}`;
}

export function selectTable(table: string, user: AuthUser): DbRow[] {
  const meta = metaFor(table);
  const db = getDb();
  let rows: unknown[] = [];
  if (table === 'organizations') {
    rows = db.prepare('SELECT * FROM organizations WHERE id = ?').all(user.organization_id);
  } else if (table === 'incident_feedback_links') {
    rows = db
      .prepare(
        `SELECT l.incident_id, l.feedback_id FROM incident_feedback_links l
         JOIN incidents i ON i.id = l.incident_id
         WHERE i.organization_id = ?`,
      )
      .all(user.organization_id);
  } else if (meta.orgColumn) {
    rows = db.prepare(`SELECT * FROM ${meta.name} WHERE organization_id = ?${ordering(meta)}`).all(user.organization_id);
  }
  return (rows as DbRow[]).map((r) => hydrateRow(table, { ...r })!);
}

export function getRowById(table: string, id: string, user: AuthUser): DbRow | null {
  const meta = metaFor(table);
  const db = getDb();
  if (table === 'organizations') {
    const row = db.prepare('SELECT * FROM organizations WHERE id = ?').get(user.organization_id) as DbRow | undefined;
    return hydrateRow(table, row ? { ...row } : undefined);
  }
  if (!meta.orgColumn) throw new ApiError(400, 'validation_error', `Table ${table} does not support lookup by id.`);
  const row = db.prepare(`SELECT * FROM ${meta.name} WHERE id = ? AND organization_id = ?`).get(id, user.organization_id) as DbRow | undefined;
  return hydrateRow(table, row ? { ...row } : undefined);
}

function requireField(table: string, payload: DbRow, field: string, label = field): void {
  const value = payload[field];
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
    throw new ApiError(400, 'validation_error', `${label} is required.`);
  }
  void table;
}

function validateInsert(table: string, payload: DbRow): void {
  if (table === 'feedback') {
    requireField(table, payload, 'product_id', 'Product');
    requireField(table, payload, 'customer_ref', 'Customer reference');
    requireField(table, payload, 'category', 'Category');
    requireField(table, payload, 'severity', 'Severity');
    requireField(table, payload, 'description', 'Description');
  }
  if (table === 'incidents') {
    requireField(table, payload, 'incident_code', 'Incident code');
    requireField(table, payload, 'title', 'Title');
    requireField(table, payload, 'product_id', 'Product');
    requireField(table, payload, 'category', 'Category');
    requireField(table, payload, 'severity', 'Severity');
    requireField(table, payload, 'description', 'Description');
  }
  if (table === 'resolutions') {
    requireField(table, payload, 'incident_id', 'Incident');
    requireField(table, payload, 'title', 'Title');
    requireField(table, payload, 'root_cause_summary', 'Root cause summary');
    requireField(table, payload, 'corrective_action', 'Corrective action');
    requireField(table, payload, 'preventive_action', 'Preventive action');
  }
  if (table === 'products') {
    requireField(table, payload, 'model_name', 'Model name');
  }
  if (table === 'activity_logs') {
    requireField(table, payload, 'action', 'Action');
  }
}

export function insertRow(table: string, payload: DbRow, user: AuthUser, opts: { system?: boolean } = {}): DbRow {
  const meta = metaFor(table);
  if (!opts.system && !meta.insertRoles.includes(user.role)) {
    throw new ApiError(403, 'forbidden', 'Your role cannot create this record.');
  }
  const data: DbRow = {};
  for (const col of meta.insertable) {
    if (payload[col] !== undefined) data[col] = payload[col];
  }
  const cols = columnsOf(table);
  const db = getDb();
  const id = table === 'organizations' ? user.organization_id : crypto.randomUUID();
  const now = new Date().toISOString();

  if (table !== 'organizations' && cols.has('organization_id')) {
    data.organization_id = user.organization_id;
  }
  if (table === 'incident_feedback_links') {
    // Verify both ends belong to the caller's organization.
    const incident = db.prepare('SELECT id FROM incidents WHERE id = ? AND organization_id = ?').get(data.incident_id, user.organization_id);
    const feedback = db.prepare('SELECT id FROM feedback WHERE id = ? AND organization_id = ?').get(data.feedback_id, user.organization_id);
    if (!incident || !feedback) throw new ApiError(404, 'not_found', 'Incident or feedback was not found.');
    if (meta.insertRoles.indexOf(user.role) === -1) throw new ApiError(403, 'forbidden', 'Your role cannot link records.');
    data.id = undefined;
  } else {
    validateInsert(table, data);
    // Audit fields are always the signed-in user, never client-supplied values.
    if (cols.has('created_by')) data.created_by = user.id;
    if (table === 'activity_logs' && cols.has('actor_id')) data.actor_id = user.id;
    if (cols.has('created_at') && !data.created_at) data.created_at = now;
  }

  delete data.id;
  const keys = Object.keys(data);
  if (table !== 'incident_feedback_links') keys.unshift('id');
  const values = keys.map((k) => (k === 'id' ? id : dehydrateValue(table, k, data[k])));
  const placeholders = keys.map(() => '?').join(', ');
  try {
    db.prepare(`INSERT INTO ${meta.name} (${keys.join(', ')}) VALUES (${placeholders})`).run(...(values as any[]));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/UNIQUE constraint failed/i.test(message)) {
      throw new ApiError(409, 'conflict', 'A record with this unique value already exists.');
    }
    if (/FOREIGN KEY constraint failed/i.test(message)) {
      throw new ApiError(400, 'validation_error', 'A related record does not exist.');
    }
    if (/CHECK constraint failed/i.test(message)) {
      throw new ApiError(400, 'validation_error', 'One of the values is not allowed.');
    }
    throw err;
  }

  if (table === 'incident_feedback_links') {
    return hydrateRow(table, { incident_id: data.incident_id, feedback_id: data.feedback_id })!;
  }
  return getRowById(table, id, user)!;
}

export function updateRow(table: string, id: string, patch: DbRow, user: AuthUser): DbRow {
  const meta = metaFor(table);
  if (!meta.updateRoles.includes(user.role)) {
    throw new ApiError(403, 'forbidden', 'Your role cannot update this record.');
  }
  const existing = getRowById(table, id, user);
  if (!existing) throw new ApiError(404, 'not_found', 'Record was not found.');
  const data: DbRow = {};
  for (const col of meta.editable) {
    if (patch[col] !== undefined) data[col] = patch[col];
  }
  if (!Object.keys(data).length) throw new ApiError(400, 'validation_error', 'No editable fields were provided.');
  const cols = columnsOf(table);
  if (table === 'incidents' && data.status === 'resolved' && !data.resolved_at && cols.has('resolved_at')) {
    data.resolved_at = new Date().toISOString();
  }
  if (table === 'profiles' && data.role && user.id === id && data.role !== 'admin') {
    // Keep one administrator in the preview organization.
    const admins = getDb().prepare("SELECT COUNT(*) AS c FROM profiles WHERE organization_id = ? AND role = 'admin'").get(user.organization_id) as { c: number };
    if (Number(admins.c) <= 1) throw new ApiError(400, 'validation_error', 'You cannot remove the last administrator.');
  }
  const keys = Object.keys(data);
  const assigns = keys.map((k) => `${k} = ?`).join(', ');
  const values = keys.map((k) => dehydrateValue(table, k, data[k]));
  try {
    if (table === 'organizations') {
      getDb().prepare(`UPDATE organizations SET ${assigns} WHERE id = ?`).run(...(values as any[]), user.organization_id);
      return getRowById(table, user.organization_id, user)!;
    }
    getDb().prepare(`UPDATE ${meta.name} SET ${assigns} WHERE id = ? AND organization_id = ?`).run(...(values as any[]), id, user.organization_id);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/UNIQUE constraint failed/i.test(message)) throw new ApiError(409, 'conflict', 'A record with this unique value already exists.');
    if (/FOREIGN KEY constraint failed/i.test(message)) throw new ApiError(400, 'validation_error', 'A related record does not exist.');
    if (/CHECK constraint failed/i.test(message)) throw new ApiError(400, 'validation_error', 'One of the values is not allowed.');
    throw err;
  }
  return getRowById(table, id, user)!;
}

export function deleteRow(table: string, match: Record<string, string>, user: AuthUser): { deleted: number } {
  const meta = metaFor(table);
  const allowedRoles: Record<string, AuthUser['role'][]> = {
    feedback: ['admin', 'investigator'],
    incidents: ['admin', 'investigator'],
    resolutions: ['admin', 'investigator'],
    incident_feedback_links: ['admin', 'investigator'],
    investigations: ['admin'],
  };
  if (!allowedRoles[table]?.includes(user.role)) {
    throw new ApiError(403, 'forbidden', 'Your role cannot delete this record.');
  }
  const db = getDb();
  if (table === 'incident_feedback_links') {
    const { incident_id, feedback_id } = match;
    if (!incident_id || !feedback_id) throw new ApiError(400, 'validation_error', 'Link identifiers are required.');
    const incident = db.prepare('SELECT id FROM incidents WHERE id = ? AND organization_id = ?').get(incident_id, user.organization_id);
    if (!incident) throw new ApiError(404, 'not_found', 'Incident was not found.');
    const res = db.prepare('DELETE FROM incident_feedback_links WHERE incident_id = ? AND feedback_id = ?').run(incident_id, feedback_id);
    return { deleted: Number(res.changes) };
  }
  const id = match.id;
  if (!id) throw new ApiError(400, 'validation_error', 'Record id is required.');
  const res = db.prepare(`DELETE FROM ${meta.name} WHERE id = ? AND organization_id = ?`).run(id, user.organization_id);
  if (Number(res.changes) === 0) throw new ApiError(404, 'not_found', 'Record was not found.');
  if (table === 'resolutions') {
    // Keep memory references from pointing at deleted records.
    db.prepare("DELETE FROM memory_references WHERE entity_type = 'resolution' AND entity_id = ?").run(id);
  }
  return { deleted: Number(res.changes) };
}

export function logActivity(
  user: Pick<AuthUser, 'id' | 'organization_id'> | { id: string | null; organization_id: string },
  action: string,
  entityType: string | null,
  entityId: string | null,
  details: Record<string, unknown>,
): void {
  const db = getDb();
  db.prepare(
    'INSERT INTO activity_logs (id, organization_id, actor_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(crypto.randomUUID(), user.organization_id, user.id, action, entityType, entityId, JSON.stringify(details), new Date().toISOString());
}
