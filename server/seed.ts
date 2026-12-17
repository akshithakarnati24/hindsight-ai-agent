import { getDb } from './db.ts';
import { hashPassword } from './auth.ts';
import {
  DEMO_ACTIVITY_LOGS,
  DEMO_FEEDBACK,
  DEMO_INCIDENT_FEEDBACK_LINKS,
  DEMO_INCIDENTS,
  DEMO_ORG,
  DEMO_PASSWORD,
  DEMO_PRODUCTS,
  DEMO_RESOLUTIONS,
  DEMO_USERS,
  buildSeedMemoryRefs,
} from '../scripts/seed-data.ts';

export function seedIfEmpty(bankId: string): boolean {
  const db = getDb();
  const existing = db.prepare('SELECT COUNT(*) AS c FROM organizations').get() as { c: number };
  if (Number(existing.c) > 0) return false;

  db.exec('BEGIN');
  try {
    db.prepare('INSERT INTO organizations (id, name, domain, created_at) VALUES (?, ?, ?, ?)').run(
      DEMO_ORG.id,
      DEMO_ORG.name,
      DEMO_ORG.domain,
      DEMO_ORG.created_at,
    );

    const insertCred = db.prepare('INSERT INTO local_credentials (user_id, password_hash, password_salt) VALUES (?, ?, ?)');
    const insertProfile = db.prepare(
      'INSERT INTO profiles (id, organization_id, full_name, email, role, department, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    for (const user of DEMO_USERS) {
      insertProfile.run(user.id, DEMO_ORG.id, user.full_name, user.email, user.role, user.department, user.created_at);
      const { hash, salt } = hashPassword(DEMO_PASSWORD);
      insertCred.run(user.id, hash, salt);
    }

    const insertProduct = db.prepare(
      'INSERT INTO products (id, organization_id, model_name, sku, hardware_revision, current_os_version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    for (const p of DEMO_PRODUCTS) {
      insertProduct.run(p.id, p.organization_id, p.model_name, p.sku, p.hardware_revision, p.current_os_version, p.created_at);
    }

    const insertFeedback = db.prepare(
      `INSERT INTO feedback (id, organization_id, product_id, customer_ref, category, severity, os_version, description, status, is_demo, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const f of DEMO_FEEDBACK) {
      insertFeedback.run(f.id, f.organization_id, f.product_id, f.customer_ref, f.category, f.severity, f.os_version, f.description, f.status, f.is_demo ? 1 : 0, f.created_by, f.created_at);
    }

    const insertIncident = db.prepare(
      `INSERT INTO incidents (id, organization_id, incident_code, title, product_id, category, severity, status, os_version, description, assigned_to, suspected_root_cause, verified_root_cause, is_demo, created_by, created_at, resolved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const i of DEMO_INCIDENTS) {
      insertIncident.run(
        i.id, i.organization_id, i.incident_code, i.title, i.product_id, i.category, i.severity, i.status, i.os_version,
        i.description, i.assigned_to, i.suspected_root_cause, i.verified_root_cause, i.is_demo ? 1 : 0, i.created_by, i.created_at, i.resolved_at,
      );
    }

    const insertLink = db.prepare('INSERT INTO incident_feedback_links (incident_id, feedback_id) VALUES (?, ?)');
    for (const l of DEMO_INCIDENT_FEEDBACK_LINKS) insertLink.run(l.incident_id, l.feedback_id);

    const insertResolution = db.prepare(
      `INSERT INTO resolutions (id, organization_id, incident_id, title, root_cause_summary, corrective_action, preventive_action, effectiveness_status, reuse_count, approved_by, approved_at, is_demo, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const r of DEMO_RESOLUTIONS) {
      insertResolution.run(
        r.id, r.organization_id, r.incident_id, r.title, r.root_cause_summary, r.corrective_action, r.preventive_action,
        r.effectiveness_status, r.reuse_count, r.approved_by, r.approved_at, r.is_demo ? 1 : 0, r.created_at,
      );
    }

    const insertLog = db.prepare(
      'INSERT INTO activity_logs (id, organization_id, actor_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const l of DEMO_ACTIVITY_LOGS) {
      insertLog.run(l.id, l.organization_id, l.actor_id, l.action, l.entity_type, l.entity_id, JSON.stringify(l.details_json), l.created_at);
    }

    // Structured records are NOT marked as synced here. Each memory reference starts as
    // pending and only becomes "synced" after a real Hindsight Retain response succeeds.
    const insertRef = db.prepare(
      `INSERT INTO memory_references (id, organization_id, entity_type, entity_id, hindsight_bank_id, sync_status, last_synced_at, error_message, idempotency_key, created_at)
       VALUES (?, ?, ?, ?, ?, 'pending', NULL, NULL, ?, ?)`,
    );
    for (const ref of buildSeedMemoryRefs(bankId)) {
      insertRef.run(ref.id, ref.organization_id, ref.entity_type, ref.entity_id, ref.hindsight_bank_id, ref.idempotency_key, ref.created_at);
    }

    db.exec('COMMIT');
    return true;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
