/**
 * Pure helpers for resilient workspace loading. Kept free of React so they can be unit-tested.
 *
 * The workspace needs ten tables. Loading them with Promise.all meant a single failing query
 * (missing table, RLS misconfiguration, transient network error) rejected the whole batch and
 * left the UI silently blank. Each table is now loaded independently and reported separately.
 */

import type {
  ActivityLog,
  Feedback,
  Incident,
  IncidentFeedbackLink,
  Investigation,
  MemoryReference,
  Organization,
  Product,
  Profile,
  Resolution,
} from './types';

export interface TableOutcome {
  table: string;
  rows: unknown[];
  error: string | null;
}

export interface TableError {
  table: string;
  message: string;
}

export function okOutcome(table: string, rows: unknown[] | null | undefined): TableOutcome {
  return { table, rows: Array.isArray(rows) ? rows : [], error: null };
}

export function failedOutcome(table: string, err: unknown): TableOutcome {
  const message = err instanceof Error && err.message ? err.message : 'The request failed.';
  return { table, rows: [], error: message };
}

/** Run independent loaders; preserves order and never rejects. */
export async function loadEach<T extends { table: string }>(
  tasks: T[],
  run: (task: T) => Promise<unknown[] | null | undefined>,
): Promise<TableOutcome[]> {
  const settled = await Promise.allSettled(tasks.map((t) => run(t)));
  return settled.map((result, index) => {
    const table = tasks[index].table;
    return result.status === 'fulfilled' ? okOutcome(table, result.value) : failedOutcome(table, result.reason);
  });
}

export function collectErrors(outcomes: TableOutcome[]): TableError[] {
  return outcomes.filter((o) => o.error !== null).map((o) => ({ table: o.table, message: o.error as string }));
}

export function rowsOf<T>(outcomes: TableOutcome[], table: string): T[] {
  return (outcomes.find((o) => o.table === table)?.rows ?? []) as T[];
}

/** Human-readable summary for the status banner. Deduplicates identical messages. */
export function summarizeErrors(errors: TableError[]): string {
  if (errors.length === 0) return '';
  const unique = Array.from(new Set(errors.map((e) => e.message)));
  const tables = errors.map((e) => e.table).join(', ');
  const head = unique.length === 1 ? unique[0] : `${unique.length} different errors occurred`;
  return `${errors.length} of the data tables could not be loaded (${tables}). ${head}`;
}

/** Shape of the workspace data (see src/lib/types.ts). */
export interface WorkspaceTables {
  organization: Organization | null;
  profiles: Profile[];
  products: Product[];
  feedback: Feedback[];
  incidents: Incident[];
  links: IncidentFeedbackLink[];
  resolutions: Resolution[];
  investigations: Investigation[];
  memoryRefs: MemoryReference[];
  activityLogs: ActivityLog[];
}

/** Build workspace data from per-table outcomes. Failed tables contribute empty arrays, never a crash. */
export function buildWorkspaceData(outcomes: TableOutcome[]): WorkspaceTables {
  const organizations = rowsOf<Organization>(outcomes, 'organizations');
  return {
    organization: organizations[0] ?? null,
    profiles: rowsOf<Profile>(outcomes, 'profiles'),
    products: rowsOf<Product>(outcomes, 'products'),
    feedback: rowsOf<Feedback>(outcomes, 'feedback'),
    incidents: rowsOf<Incident>(outcomes, 'incidents'),
    links: rowsOf<IncidentFeedbackLink>(outcomes, 'incident_feedback_links'),
    resolutions: rowsOf<Resolution>(outcomes, 'resolutions'),
    investigations: rowsOf<Investigation>(outcomes, 'investigations'),
    memoryRefs: rowsOf<MemoryReference>(outcomes, 'memory_references'),
    activityLogs: rowsOf<ActivityLog>(outcomes, 'activity_logs'),
  };
}
