/**
 * Demonstration data for CONNECT AI — smartphone manufacturing scenario.
 * Shared by the local preview database (server/seed.ts) and scripts/seed-supabase.ts.
 * All records are marked is_demo = true and are retained in Hindsight through a real
 * Retain call (never seeded as "already synced").
 */

export const DEMO_ORG_ID = 'a0000000-0000-4000-8000-000000000001';
export const DEMO_ORG = { id: DEMO_ORG_ID, name: 'Helix Mobile Devices', domain: 'helixmobile.example', created_at: '2025-11-03T08:00:00.000Z' };
export const DEMO_PASSWORD = 'connectai123';

export const ISSUE_CATEGORIES = [
  'Overheating while charging',
  'Rapid battery drainage',
  'USB-C charging failure',
  'OLED green-line display defect',
  'Camera autofocus crash',
  '5G modem connectivity drop',
] as const;

export type DemoRole = 'admin' | 'investigator' | 'viewer';

export interface DemoUser {
  id: string;
  email: string;
  full_name: string;
  role: DemoRole;
  department: string;
  created_at: string;
}

export const DEMO_USERS: DemoUser[] = [
  { id: 'a0000000-0000-4000-8000-000000000101', email: 'admin@connectai.demo', full_name: 'Maya Chen', role: 'admin', department: 'Quality & Reliability', created_at: '2025-11-03T08:05:00.000Z' },
  { id: 'a0000000-0000-4000-8000-000000000102', email: 'investigator@connectai.demo', full_name: 'Arjun Patel', role: 'investigator', department: 'Hardware Quality', created_at: '2025-11-03T08:10:00.000Z' },
  { id: 'a0000000-0000-4000-8000-000000000103', email: 'priya@connectai.demo', full_name: 'Priya Nair', role: 'investigator', department: 'Field Service Engineering', created_at: '2025-11-03T08:12:00.000Z' },
  { id: 'a0000000-0000-4000-8000-000000000104', email: 'viewer@connectai.demo', full_name: 'Sofia Reyes', role: 'viewer', department: 'Customer Support Operations', created_at: '2025-11-03T08:15:00.000Z' },
];

export const DEMO_PRODUCTS = [
  { id: 'a0000000-0000-4000-8000-000000000201', organization_id: DEMO_ORG_ID, model_name: 'Nova X1 Pro', sku: 'NX1-PRO-128', hardware_revision: 'A3', current_os_version: 'v4.1.3', created_at: '2025-11-10T09:00:00.000Z' },
  { id: 'a0000000-0000-4000-8000-000000000202', organization_id: DEMO_ORG_ID, model_name: 'Nova X2 Ultra', sku: 'NX2-ULTRA-256', hardware_revision: 'B1', current_os_version: 'v5.0.1', created_at: '2025-11-10T09:05:00.000Z' },
  { id: 'a0000000-0000-4000-8000-000000000203', organization_id: DEMO_ORG_ID, model_name: 'Apex S5', sku: 'APX-S5-64', hardware_revision: 'A2', current_os_version: 'v3.8.0', created_at: '2025-11-10T09:10:00.000Z' },
  { id: 'a0000000-0000-4000-8000-000000000204', organization_id: DEMO_ORG_ID, model_name: 'Pulse Lite', sku: 'PLS-LT-32', hardware_revision: 'C1', current_os_version: 'v2.6.3', created_at: '2025-11-10T09:15:00.000Z' },
];

const P_X1 = DEMO_PRODUCTS[0].id;
const P_X2 = DEMO_PRODUCTS[1].id;
const P_S5 = DEMO_PRODUCTS[2].id;
const P_LITE = DEMO_PRODUCTS[3].id;
const ARJUN = DEMO_USERS[1].id;
const PRIYA = DEMO_USERS[2].id;
const MAYA = DEMO_USERS[0].id;

export const DEMO_FEEDBACK = [
  {
    id: 'a0000000-0000-4000-8000-000000000301',
    organization_id: DEMO_ORG_ID,
    product_id: P_X1,
    customer_ref: 'CUST-1042',
    category: 'Overheating while charging',
    severity: 'critical',
    os_version: 'v4.1.2',
    description: 'Device becomes very hot during fast charging after the v4.1.2 update. The customer stopped charging because the phone was uncomfortable to hold.',
    status: 'resolved',
    is_demo: true,
    created_by: ARJUN,
    created_at: '2026-03-10T09:15:00.000Z',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000302',
    organization_id: DEMO_ORG_ID,
    product_id: P_X1,
    customer_ref: 'CUST-1108',
    category: 'Overheating while charging',
    severity: 'high',
    os_version: 'v4.1.2',
    description: 'Phone gets uncomfortably hot while charging with the 65W adapter. Charging slows down sharply after about 10 minutes.',
    status: 'resolved',
    is_demo: true,
    created_by: ARJUN,
    created_at: '2026-03-11T14:40:00.000Z',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000303',
    organization_id: DEMO_ORG_ID,
    product_id: P_X2,
    customer_ref: 'CUST-1187',
    category: 'Rapid battery drainage',
    severity: 'high',
    os_version: 'v5.0.1',
    description: 'Battery drops from 80% to 20% in under three hours of light use after installing the v5.0.1 update.',
    status: 'resolved',
    is_demo: true,
    created_by: PRIYA,
    created_at: '2026-05-04T08:30:00.000Z',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000304',
    organization_id: DEMO_ORG_ID,
    product_id: P_S5,
    customer_ref: 'CUST-1203',
    category: 'OLED green-line display defect',
    severity: 'medium',
    os_version: 'v3.8.0',
    description: 'A bright green vertical line appears on the left side of the display after two weeks of normal use.',
    status: 'closed',
    is_demo: true,
    created_by: PRIYA,
    created_at: '2026-06-15T11:05:00.000Z',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000305',
    organization_id: DEMO_ORG_ID,
    product_id: P_LITE,
    customer_ref: 'CUST-1311',
    category: 'Rapid battery drainage',
    severity: 'medium',
    os_version: 'v2.6.3',
    description: 'Standby battery drains about 25% overnight even with the always-on display turned off.',
    status: 'linked',
    is_demo: true,
    created_by: PRIYA,
    created_at: '2026-09-02T07:50:00.000Z',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000306',
    organization_id: DEMO_ORG_ID,
    product_id: P_S5,
    customer_ref: 'CUST-1344',
    category: 'USB-C charging failure',
    severity: 'high',
    os_version: 'v3.8.0',
    description: 'The USB-C cable must be held at an angle to charge, and the port feels loose after three months of use.',
    status: 'under_review',
    is_demo: true,
    created_by: PRIYA,
    created_at: '2026-09-18T16:20:00.000Z',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000307',
    organization_id: DEMO_ORG_ID,
    product_id: P_X2,
    customer_ref: 'CUST-1402',
    category: 'Camera autofocus crash',
    severity: 'high',
    os_version: 'v5.0.1',
    description: 'The camera app closes when switching from the wide lens to the telephoto lens. Autofocus freezes for a moment before the crash.',
    status: 'linked',
    is_demo: true,
    created_by: PRIYA,
    created_at: '2026-10-07T10:10:00.000Z',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000308',
    organization_id: DEMO_ORG_ID,
    product_id: P_LITE,
    customer_ref: 'CUST-1420',
    category: '5G modem connectivity drop',
    severity: 'medium',
    os_version: 'v2.6.3',
    description: '5G signal drops to no service in low-coverage areas and does not recover until the phone is restarted.',
    status: 'linked',
    is_demo: true,
    created_by: ARJUN,
    created_at: '2026-10-21T13:25:00.000Z',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000309',
    organization_id: DEMO_ORG_ID,
    product_id: P_X1,
    customer_ref: 'CUST-1477',
    category: 'Overheating while charging',
    severity: 'high',
    os_version: 'v4.1.2',
    description: 'Device overheats while fast charging after extended use and shows a temperature warning on screen.',
    status: 'new',
    is_demo: true,
    created_by: ARJUN,
    created_at: '2026-12-10T09:45:00.000Z',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000310',
    organization_id: DEMO_ORG_ID,
    product_id: P_X2,
    customer_ref: 'CUST-1502',
    category: 'Rapid battery drainage',
    severity: 'medium',
    os_version: 'v5.0.1',
    description: 'Phone loses 40% battery during a one-hour video call and becomes warm to the touch.',
    status: 'new',
    is_demo: true,
    created_by: PRIYA,
    created_at: '2026-12-14T15:30:00.000Z',
  },
];

export const DEMO_INCIDENTS = [
  {
    id: 'a0000000-0000-4000-8000-000000000401',
    organization_id: DEMO_ORG_ID,
    incident_code: 'INC-2026-001',
    title: 'Nova X1 Pro overheats during fast charging',
    product_id: P_X1,
    category: 'Overheating while charging',
    severity: 'critical',
    status: 'resolved',
    os_version: 'v4.1.2',
    description:
      'Multiple Nova X1 Pro units on OS v4.1.2 become uncomfortably hot while fast charging with the 65W adapter. Thermal logs show that charging current did not step down when battery temperature passed 41°C, and charging slowed sharply after about 10 minutes.',
    assigned_to: ARJUN,
    suspected_root_cause: 'Charging daemon thermal throttling not engaging after the v4.1.2 update.',
    verified_root_cause:
      'Charging-daemon thermal-throttling defect: the v4.1.2 firmware update reset the thermal_mitigation flag in the charging daemon, so fast charging continued at full current without throttling until battery temperature exceeded 45°C.',
    is_demo: true,
    created_by: ARJUN,
    created_at: '2026-03-12T08:00:00.000Z',
    resolved_at: '2026-03-20T17:00:00.000Z',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000402',
    organization_id: DEMO_ORG_ID,
    incident_code: 'INC-2026-002',
    title: 'Nova X2 Ultra rapid battery drainage after v5.0.1 update',
    product_id: P_X2,
    category: 'Rapid battery drainage',
    severity: 'high',
    status: 'resolved',
    os_version: 'v5.0.1',
    description:
      'Battery drains from 80% to 20% within three hours of light use after updating to v5.0.1. Battery statistics attribute most of the drain to the telemetry service.',
    assigned_to: PRIYA,
    suspected_root_cause: 'Telemetry wake-lock not released after upload.',
    verified_root_cause:
      '5G telemetry service held a partial wake-lock after the v5.0.1 update, preventing deep sleep and draining the battery.',
    is_demo: true,
    created_by: PRIYA,
    created_at: '2026-05-06T09:00:00.000Z',
    resolved_at: '2026-05-14T12:30:00.000Z',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000403',
    organization_id: DEMO_ORG_ID,
    incident_code: 'INC-2026-003',
    title: 'Apex S5 OLED green-line display defect',
    product_id: P_S5,
    category: 'OLED green-line display defect',
    severity: 'medium',
    status: 'resolved',
    os_version: 'v3.8.0',
    description:
      'A bright green vertical line appears on the left side of the display after about two weeks of use. Affected units use OLED display panels from supplier batch B2.',
    assigned_to: PRIYA,
    suspected_root_cause: 'Display panel batch B2 flex-cable issue.',
    verified_root_cause:
      'Flex-cable micro-fracture in the display bonding on OLED panel supplier batch B2; confirmed by the supplier 8D report.',
    is_demo: true,
    created_by: PRIYA,
    created_at: '2026-06-17T10:00:00.000Z',
    resolved_at: '2026-06-28T15:00:00.000Z',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000404',
    organization_id: DEMO_ORG_ID,
    incident_code: 'INC-2026-006',
    title: 'Pulse Lite 5G modem drops connection in weak signal areas',
    product_id: P_LITE,
    category: '5G modem connectivity drop',
    severity: 'medium',
    status: 'investigating',
    os_version: 'v2.6.3',
    description:
      'Pulse Lite units lose 5G service in weak coverage areas and do not recover until the device restarts. Field reports cluster around LTE/5G handover.',
    assigned_to: ARJUN,
    suspected_root_cause: 'Modem firmware handover timeout during 5G to LTE fallback.',
    verified_root_cause: null,
    is_demo: true,
    created_by: ARJUN,
    created_at: '2026-10-22T09:20:00.000Z',
    resolved_at: null,
  },
  {
    id: 'a0000000-0000-4000-8000-000000000405',
    organization_id: DEMO_ORG_ID,
    incident_code: 'INC-2026-005',
    title: 'Nova X2 Ultra camera autofocus crashes when switching lenses',
    product_id: P_X2,
    category: 'Camera autofocus crash',
    severity: 'high',
    status: 'pending_approval',
    os_version: 'v5.0.1',
    description:
      'The camera app closes when switching from the wide lens to the telephoto lens. Autofocus freezes briefly before the crash. Reproduced on 4 of 20 test units.',
    assigned_to: PRIYA,
    suspected_root_cause: 'Camera HAL timeout during lens switch while autofocus is active.',
    verified_root_cause: null,
    is_demo: true,
    created_by: PRIYA,
    created_at: '2026-10-08T11:00:00.000Z',
    resolved_at: null,
  },
  {
    id: 'a0000000-0000-4000-8000-000000000406',
    organization_id: DEMO_ORG_ID,
    incident_code: 'INC-2026-004',
    title: 'Pulse Lite rapid battery drainage in standby',
    product_id: P_LITE,
    category: 'Rapid battery drainage',
    severity: 'medium',
    status: 'open',
    os_version: 'v2.6.3',
    description: 'Pulse Lite loses about 25% battery overnight in standby mode with the always-on display off.',
    assigned_to: null,
    suspected_root_cause: null,
    verified_root_cause: null,
    is_demo: true,
    created_by: ARJUN,
    created_at: '2026-09-03T09:00:00.000Z',
    resolved_at: null,
  },
];

export const DEMO_INCIDENT_FEEDBACK_LINKS = [
  { incident_id: DEMO_INCIDENTS[0].id, feedback_id: DEMO_FEEDBACK[0].id },
  { incident_id: DEMO_INCIDENTS[0].id, feedback_id: DEMO_FEEDBACK[1].id },
  { incident_id: DEMO_INCIDENTS[1].id, feedback_id: DEMO_FEEDBACK[2].id },
  { incident_id: DEMO_INCIDENTS[2].id, feedback_id: DEMO_FEEDBACK[3].id },
  { incident_id: DEMO_INCIDENTS[3].id, feedback_id: DEMO_FEEDBACK[7].id },
  { incident_id: DEMO_INCIDENTS[4].id, feedback_id: DEMO_FEEDBACK[6].id },
  { incident_id: DEMO_INCIDENTS[5].id, feedback_id: DEMO_FEEDBACK[4].id },
];

export const DEMO_RESOLUTIONS = [
  {
    id: 'a0000000-0000-4000-8000-000000000501',
    organization_id: DEMO_ORG_ID,
    incident_id: DEMO_INCIDENTS[0].id,
    title: 'Charging-daemon thermal throttling hotfix v4.1.3',
    root_cause_summary:
      'The v4.1.2 update reset the charging daemon thermal_mitigation flag. The daemon allowed full fast-charge current above 40°C and did not throttle charging as battery temperature rose.',
    corrective_action:
      'Ship OS update v4.1.3 that restores the thermal_mitigation flag and caps fast-charge current to 3 A when battery temperature is 40°C or higher. Added a regression test to the charging daemon CI suite.',
    preventive_action:
      'Add a thermal-throttling regression check to the release gate for every charging-daemon change and monitor charging temperature telemetry from field devices for 14 days after each OS release.',
    effectiveness_status: 'verified',
    reuse_count: 4,
    approved_by: MAYA,
    approved_at: '2026-03-20T17:00:00.000Z',
    is_demo: true,
    created_at: '2026-03-20T17:00:00.000Z',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000502',
    organization_id: DEMO_ORG_ID,
    incident_id: DEMO_INCIDENTS[1].id,
    title: 'Telemetry wake-lock release in service v2.3',
    root_cause_summary:
      'The telemetry service released its wake-lock only in the network-idle callback, so the 5G telemetry session kept the modem awake after v5.0.1.',
    corrective_action:
      'Release the telemetry wake-lock in a finally block after each upload and ship telemetry service v2.3 with the fix. Added battery-drain regression tests to the OS release checklist.',
    preventive_action:
      'Add an automated wake-lock leak test to nightly builds and alert when standby drain exceeds 4% over 8 hours in the lab.',
    effectiveness_status: 'verified',
    reuse_count: 2,
    approved_by: MAYA,
    approved_at: '2026-05-14T12:30:00.000Z',
    is_demo: true,
    created_at: '2026-05-14T12:30:00.000Z',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000503',
    organization_id: DEMO_ORG_ID,
    incident_id: DEMO_INCIDENTS[2].id,
    title: 'Display assembly replacement and panel batch B2 screening',
    root_cause_summary: 'Flex-cable micro-fracture in the display bonding on OLED panels from supplier batch B2.',
    corrective_action:
      'Replace the display assembly on affected Apex S5 units under warranty and quarantine remaining batch B2 panels.',
    preventive_action:
      'Add a flex-cable bend test to incoming quality inspection for OLED panels and schedule a supplier process audit for batch B2.',
    effectiveness_status: 'verified',
    reuse_count: 1,
    approved_by: MAYA,
    approved_at: '2026-06-28T15:00:00.000Z',
    is_demo: true,
    created_at: '2026-06-28T15:00:00.000Z',
  },
];

export const DEMO_ACTIVITY_LOGS = [
  { id: 'c0000000-0000-4000-8000-000000000001', actor_id: ARJUN, action: 'feedback.created', entity_type: 'feedback', entity_id: DEMO_FEEDBACK[0].id, details_json: { ref: 'CUST-1042', title: 'New critical feedback: overheating during fast charging' }, created_at: '2026-03-10T09:15:00.000Z' },
  { id: 'c0000000-0000-4000-8000-000000000002', actor_id: ARJUN, action: 'incident.created', entity_type: 'incident', entity_id: DEMO_INCIDENTS[0].id, details_json: { code: 'INC-2026-001', title: 'Nova X1 Pro overheats during fast charging' }, created_at: '2026-03-12T08:00:00.000Z' },
  { id: 'c0000000-0000-4000-8000-000000000003', actor_id: MAYA, action: 'resolution.verified', entity_type: 'resolution', entity_id: DEMO_RESOLUTIONS[0].id, details_json: { code: 'INC-2026-001', title: 'Charging-daemon thermal throttling hotfix v4.1.3' }, created_at: '2026-03-20T17:00:00.000Z' },
  { id: 'c0000000-0000-4000-8000-000000000004', actor_id: MAYA, action: 'resolution.verified', entity_type: 'resolution', entity_id: DEMO_RESOLUTIONS[1].id, details_json: { code: 'INC-2026-002', title: 'Telemetry wake-lock release in service v2.3' }, created_at: '2026-05-14T12:30:00.000Z' },
  { id: 'c0000000-0000-4000-8000-000000000005', actor_id: PRIYA, action: 'incident.created', entity_type: 'incident', entity_id: DEMO_INCIDENTS[4].id, details_json: { code: 'INC-2026-005', title: 'Nova X2 Ultra camera autofocus crashes when switching lenses' }, created_at: '2026-10-08T11:00:00.000Z' },
  { id: 'c0000000-0000-4000-8000-000000000006', actor_id: MAYA, action: 'resolution.verified', entity_type: 'resolution', entity_id: DEMO_RESOLUTIONS[2].id, details_json: { code: 'INC-2026-003', title: 'Display assembly replacement and panel batch B2 screening' }, created_at: '2026-06-28T15:00:00.000Z' },
  { id: 'c0000000-0000-4000-8000-000000000007', actor_id: ARJUN, action: 'feedback.created', entity_type: 'feedback', entity_id: DEMO_FEEDBACK[8].id, details_json: { ref: 'CUST-1477', title: 'New feedback: device overheats while fast charging after extended use' }, created_at: '2026-12-10T09:45:00.000Z' },
  { id: 'c0000000-0000-4000-8000-000000000008', actor_id: PRIYA, action: 'feedback.created', entity_type: 'feedback', entity_id: DEMO_FEEDBACK[9].id, details_json: { ref: 'CUST-1502', title: 'New feedback: battery drain during video calls' }, created_at: '2026-12-14T15:30:00.000Z' },
  { id: 'c0000000-0000-4000-8000-000000000009', actor_id: PRIYA, action: 'resolution.verified', entity_type: 'resolution', entity_id: DEMO_RESOLUTIONS[2].id, details_json: { code: 'INC-2026-003', title: 'Resolution approved after supplier 8D report' }, created_at: '2026-06-28T15:05:00.000Z' },
].map((log) => ({ ...log, organization_id: DEMO_ORG_ID }));

export interface SeedMemoryRef {
  id: string;
  organization_id: string;
  entity_type: 'feedback' | 'incident' | 'resolution';
  entity_id: string;
  hindsight_bank_id: string;
  sync_status: 'pending';
  last_synced_at: null;
  error_message: null;
  idempotency_key: string;
  created_at: string;
}

/** One pending memory reference per demo record. Sync happens only through real Hindsight Retain. */
export function buildSeedMemoryRefs(bankId = 'connect-ai-memory'): SeedMemoryRef[] {
  const entities: Array<{ type: 'feedback' | 'incident' | 'resolution'; id: string; createdAt: string }> = [
    ...DEMO_FEEDBACK.map((f) => ({ type: 'feedback' as const, id: f.id, createdAt: f.created_at })),
    ...DEMO_INCIDENTS.map((i) => ({ type: 'incident' as const, id: i.id, createdAt: i.created_at })),
    ...DEMO_RESOLUTIONS.map((r) => ({ type: 'resolution' as const, id: r.id, createdAt: r.created_at })),
  ];
  return entities.map((e, index) => ({
    id: `b0000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    organization_id: DEMO_ORG_ID,
    entity_type: e.type,
    entity_id: e.id,
    hindsight_bank_id: bankId,
    sync_status: 'pending' as const,
    last_synced_at: null,
    error_message: null,
    idempotency_key: `${e.type}:${e.id}`,
    created_at: e.createdAt,
  }));
}
