import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { repo } from './repo';
import { buildWorkspaceData, collectErrors, loadEach, summarizeErrors, type TableError } from './workspaceMerge';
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

export interface WorkspaceData {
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

const EMPTY: WorkspaceData = {
  organization: null,
  profiles: [],
  products: [],
  feedback: [],
  incidents: [],
  links: [],
  resolutions: [],
  investigations: [],
  memoryRefs: [],
  activityLogs: [],
};

/** Tables loaded for the workspace, in display order. */
export const WORKSPACE_TABLES = [
  'organizations',
  'profiles',
  'products',
  'feedback',
  'incidents',
  'incident_feedback_links',
  'resolutions',
  'investigations',
  'memory_references',
  'activity_logs',
] as const;

export interface WorkspaceContextValue {
  data: WorkspaceData;
  loading: boolean;
  /** First error message (kept for compatibility). */
  error: string | null;
  /** Per-table load failures. Empty when everything loaded. */
  tableErrors: TableError[];
  /** True when the request finished and some tables failed: the data shown is partial. */
  partial: boolean;
  refresh: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<WorkspaceData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [tableErrors, setTableErrors] = useState<TableError[]>([]);

  const refresh = useCallback(async () => {
    const tasks = WORKSPACE_TABLES.map((table) => ({ table }));
    const outcomes = await loadEach(tasks, (task) => repo.select(task.table));
    // Keep whatever loaded. A failed table shows an error banner instead of emptying the app.
    setData(buildWorkspaceData(outcomes));
    setTableErrors(collectErrors(outcomes));
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const error = tableErrors.length > 0 ? summarizeErrors(tableErrors) : null;
  const partial = tableErrors.length > 0 && tableErrors.length < WORKSPACE_TABLES.length;

  const value = useMemo(
    () => ({ data, loading, error, tableErrors, partial, refresh }),
    [data, loading, error, tableErrors, partial, refresh],
  );
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider.');
  return ctx;
}

export function productName(data: WorkspaceData, productId: string | null | undefined): string {
  if (!productId) return 'Unknown product';
  return data.products.find((p) => p.id === productId)?.model_name ?? 'Unknown product';
}

export function profileName(data: WorkspaceData, profileId: string | null | undefined): string {
  if (!profileId) return 'Unassigned';
  return data.profiles.find((p) => p.id === profileId)?.full_name ?? 'Unknown user';
}

export function incidentByCode(data: WorkspaceData, incidentId: string | null | undefined): Incident | undefined {
  return data.incidents.find((i) => i.id === incidentId);
}

export function memoryRefFor(data: WorkspaceData, entityType: string, entityId: string): MemoryReference | undefined {
  return data.memoryRefs.find((r) => r.entity_type === entityType && r.entity_id === entityId);
}

export function latestInvestigationFor(data: WorkspaceData, incidentId: string): Investigation | undefined {
  return data.investigations
    .filter((inv) => inv.incident_id === incidentId)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];
}
