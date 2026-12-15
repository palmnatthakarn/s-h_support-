/**
 * Task board rules and types for the admin app — copy of line-kpi-system/src/types/tasks.ts
 * (labels, columns, transitions). Change both together.
 */

/** Department code (IT, ACC, CS, or any added in "ฝ่ายและ SLA", task 050) — the list comes from meta.departments */
export type Department = string;
/** Same rule as the server: 2–10 chars, A–Z then A–Z/0–9 */
export const DEPARTMENT_CODE_RE = /^[A-Z][A-Z0-9]{1,9}$/;
export const DEPARTMENT_COLORS = ['sky', 'violet', 'emerald', 'amber', 'rose', 'teal', 'indigo', 'orange'] as const;
export const COLOR_LABEL: Record<string, string> = {
  sky: 'ฟ้า', violet: 'ม่วง', emerald: 'เขียว', amber: 'เหลือง', rose: 'ชมพู', teal: 'เขียวน้ำทะเล', indigo: 'คราม', orange: 'ส้ม', '': 'เทา',
};

export const TASK_STATUSES = [
  'NEW', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'WAITING_INTERNAL', 'RESOLVED', 'CLOSED', 'CANCELLED',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const TASK_ROLES = ['admin', 'head', 'employee', 'viewer'] as const;
export type TaskRole = (typeof TASK_ROLES)[number];

export const STATUS_LABEL: Record<TaskStatus, string> = {
  NEW: 'งานใหม่ (รอรับ)', ASSIGNED: 'รับแล้ว', IN_PROGRESS: 'กำลังทำ',
  WAITING_CUSTOMER: 'รอลูกค้า', WAITING_INTERNAL: 'รอภายใน',
  RESOLVED: 'แก้แล้ว (รอปิด)', CLOSED: 'ปิดแล้ว', CANCELLED: 'ยกเลิก',
};
export const PRIORITY_LABEL: Record<Priority, string> = { LOW: 'ต่ำ', NORMAL: 'ปกติ', HIGH: 'สูง', URGENT: 'ด่วน' };
export const ROLE_LABEL: Record<TaskRole, string> = {
  admin: 'ผู้ดูแล (ทุกฝ่าย)', head: 'หัวหน้าฝ่าย', employee: 'พนักงาน', viewer: 'ดูอย่างเดียว',
};

/** Board columns (approved 2026-12-04) — CANCELLED is not on the board */
export const COLUMNS: { key: 'todo' | 'doing' | 'done'; label: string; statuses: TaskStatus[] }[] = [
  { key: 'todo', label: 'To Do', statuses: ['NEW', 'ASSIGNED'] },
  { key: 'doing', label: 'Doing', statuses: ['IN_PROGRESS', 'WAITING_CUSTOMER', 'WAITING_INTERNAL'] },
  { key: 'done', label: 'Done', statuses: ['RESOLVED', 'CLOSED'] },
];

export const TRANSITIONS: Partial<Record<TaskStatus, TaskStatus[]>> = {
  ASSIGNED: ['IN_PROGRESS'],
  IN_PROGRESS: ['WAITING_CUSTOMER', 'WAITING_INTERNAL', 'RESOLVED'],
  WAITING_CUSTOMER: ['IN_PROGRESS'],
  WAITING_INTERNAL: ['IN_PROGRESS'],
  RESOLVED: ['IN_PROGRESS'],
};
export const needsReason = (to: TaskStatus) => to === 'WAITING_CUSTOMER' || to === 'WAITING_INTERNAL';
export const ACTIVE_STATUSES: TaskStatus[] = ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'WAITING_INTERNAL'];

// ---------- API shapes ----------
export interface Ref { _id: string; displayName?: string; name?: string }

export interface TaskItem {
  _id: string;
  no: number;
  title: string;
  description: string;
  department: Department;
  categoryCode: string;
  status: TaskStatus;
  priority: Priority;
  ownerId: Ref | null;
  customerGroupId: Ref | null;
  messageIds: string[];
  /** 'sheet' = made from a Google Sheet row (task 041) */
  source?: '' | 'sheet';
  sourceRef?: string;
  waitReason: string;
  resolutionNote: string;
  createdBy: Ref | null;
  closedBy: Ref | null;
  version: number;
  firstCustomerAt: string;
  assignedAt: string | null;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** only in the "งานที่จบแล้ว" list: the latest close/cancel (who, when, reason or result) */
  ended?: { kind: 'close' | 'cancel'; at: string; by: string; text: string } | null;
}

export interface TaskMessage {
  _id: string;
  senderDisplayName: string;
  senderType: 'employee' | 'customer';
  messageType: string;
  textContent?: string;
  mediaId?: { _id: string; data?: string; url?: string; mimeType: string } | null;
  timestamp: string;
}

export interface TaskEventItem {
  _id: string;
  at: string;
  actorName: string;
  kind: string;
  fromStatus: string;
  toStatus: string;
  data: Record<string, unknown>;
}

export interface TaskDetail { task: TaskItem; messages: TaskMessage[]; events: TaskEventItem[] }

export interface DepartmentInfo {
  code: Department; name: string; acceptMin: number; responseMin: number; resolveMin: number; notifyGroupId: string;
  /** closed departments take no new work (task 050) */
  isActive: boolean; color: string; aiHint: string; order: number;
}
/** Departments that can take new work (create, transfer, AI, sheets) */
export const activeDepartments = (list: DepartmentInfo[]) => list.filter((d) => d.isActive !== false);
export interface StaffInfo { id: string; name: string; role: TaskRole; departments: Department[] }
export interface CategoryInfo { code: string; name: string; department: Department }
export interface TaskMeta {
  me: StaffInfo & { canManageTeam: boolean };
  departments: DepartmentInfo[];
  staff: StaffInfo[];
  categories: CategoryInfo[];
}

export interface TeamUser {
  id: string; username: string; name: string; isSuperAdmin: boolean; isActive: boolean;
  role: TaskRole; departments: Department[]; employeeId: string;
}
export interface TeamData {
  users: TeamUser[];
  employees: { id: string; name: string; employeeCode: string; department: string }[];
}

// ---------- AI คัดแยก (task 040) ----------
export interface TriageItem {
  _id: string;
  customerGroupId: Ref | null;
  messageIds: TaskMessage[];
  department: Department | null;
  categoryCode: string;
  title: string;
  summary: string;
  priority: Priority;
  confidence: number;
  appendToTaskId: { _id: string; no: number; title: string; department: Department; status: TaskStatus } | null;
  aiModel: string;
  createdAt: string;
}
export interface TriageSettings {
  enabled: boolean;
  mode: 'suggest' | 'auto';
  quietMinutes: number;
  autoConfidence: number;
  appBaseUrl: string;
  lastRunAt: string | null;
  lastRunNote: string;
  groups: { id: string; name: string }[];
}
export interface TriageStats {
  days: number;
  byStatus: Record<string, number>;
  decided: { agreed: number; edited: number; rejected: number };
  tokens: { calls: number; prompt: number; completion: number };
}
export interface TriageRun { checked: number; skipped: number; pending: number; created: number; appended: number; failed: number; alerts: number; note: string }

// ---------- สิทธิ์ (ฝั่งหน้าจอ — server ตรวจซ้ำเสมอ) ----------
export const isAdminRole = (me: StaffInfo) => me.role === 'admin';
export const canWork = (me: StaffInfo, dept: string) =>
  me.role === 'admin' || ((me.role === 'employee' || me.role === 'head') && me.departments.includes(dept as Department));
export const isHeadOf = (me: StaffInfo, dept: string) =>
  me.role === 'admin' || (me.role === 'head' && me.departments.includes(dept as Department));
export const isOwner = (me: StaffInfo, t: TaskItem) => t.ownerId?._id === me.id;
export const isOwnerOrHead = (me: StaffInfo, t: TaskItem) => (isOwner(me, t) && canWork(me, t.department)) || isHeadOf(me, t.department);

// ---------- เวลา / SLA ----------
export function dur(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m} นาที`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} ชม. ${m % 60} นาที`;
  return `${Math.floor(h / 24)} วัน ${h % 24} ชม.`;
}

const fmt = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
export const when = (iso: string | null | undefined) => (iso ? fmt.format(new Date(iso)) : '-');

export type SlaLevel = 'ok' | 'warn' | 'late' | 'none';
/**
 * Card SLA (real time; business hours not deducted yet).
 * Waiting to be claimed → accept · claimed but no first response → response · otherwise → resolve. ≥ 75% = warn.
 */
export function slaOf(t: TaskItem, departments: DepartmentInfo[], now: number): { level: SlaLevel; label: string } {
  const p = departments.find((d) => d.code === t.department);
  if (!p || ['RESOLVED', 'CLOSED', 'CANCELLED'].includes(t.status)) return { level: 'none', label: '' };
  const waiting = now - new Date(t.firstCustomerAt).getTime();
  const [limit, what] =
    t.status === 'NEW' ? [p.acceptMin, 'รับงาน']
      : !t.firstResponseAt ? [p.responseMin, 'ตอบครั้งแรก']
        : [p.resolveMin, 'แก้ไข'];
  const left = limit * 60000 - waiting;
  if (left < 0) return { level: 'late', label: `เกินเวลา${what} ${dur(-left)}` };
  return { level: waiting >= limit * 60000 * 0.75 ? 'warn' : 'ok', label: `เหลือเวลา${what} ${dur(left)}` };
}

// ---------- งานจาก Google Sheets (task 041) ----------
export type SheetColumnKey = 'title' | 'detail' | 'requester' | 'department' | 'priority';
export interface SheetSourceInfo {
  id: string;
  name: string;
  enabled: boolean;
  tokenHint: string;
  columns: Record<SheetColumnKey, string>;
  useAi: boolean;
  /** every row of this tab goes to defaultDepartment */
  lockDepartment: boolean;
  defaultDepartment: Department;
  sheetUrl: string;
  /** headers shown in the LINE alert, in order */
  alertColumns: string[];
  dateHeader: string;
  dateColumn: string;
  dateFillRequires: string[];
  sheetGid: number | null;
  lastHeaders: string[];
  lastReceivedAt: string | null;
  createdAt: string;
}
export interface SheetIntakeRow {
  id: string;
  sourceId: string;
  rowNumber: number | null;
  status: 'processing' | 'created' | 'failed';
  taskId: string;
  taskNo: number | null;
  department: Department | null;
  departmentFrom: 'tab' | 'column' | 'ai' | 'default' | null;
  title: string;
  requester: string;
  error: string;
  notifiedAt: string | null;
  createdAt: string;
}
export interface SheetsData { webhookBaseUrl: string; sources: SheetSourceInfo[]; recent: SheetIntakeRow[] }

export const deptName = (departments: DepartmentInfo[], code: string) => departments.find((d) => d.code === code)?.name ?? code;
export const categoryName = (categories: CategoryInfo[], code: string) =>
  code ? `${code} ${categories.find((c) => c.code === code)?.name ?? ''}`.trim() : '';

/** GET /tasks/kpi — per-person board KPI for a range of Bangkok days */
export interface PersonKpi {
  userId: string;
  name: string;
  received: number;
  receivedOnTime: number;
  closed: number;
  closedOnTime: number;
  avgResolveMin: number | null;
  openNow: number;
  byDepartment: Partial<Record<Department, number>>;
}
export interface TaskKpiReport {
  from: string;
  to: string;
  people: PersonKpi[];
  departments: { code: Department; name: string; created: number; closed: number; unassignedNow: number }[];
}
