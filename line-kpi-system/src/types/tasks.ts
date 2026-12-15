/**
 * Task board rules shared by the models and TaskService (ported from Support Board, rules T01–T10).
 * The admin app keeps a copy in line-kpi-admin/src/lib/tasks.ts — change both together.
 */

/** Departments are data (collection `departments`, task 050); these three are only the first seed. */
export const SEED_DEPARTMENT_CODES = ['IT', 'ACC', 'CS'] as const;
export type Department = string;
/** 2–10 characters, A–Z then A–Z/0–9 (e.g. HR, SALES2); never changes after it is created */
export const DEPARTMENT_CODE_RE = /^[A-Z][A-Z0-9]{1,9}$/;
/** Colors the admin may pick for a department pill (the admin maps each to Tailwind classes) */
export const DEPARTMENT_COLORS = ['sky', 'violet', 'emerald', 'amber', 'rose', 'teal', 'indigo', 'orange'] as const;

export const TASK_STATUSES = [
  'NEW', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'WAITING_INTERNAL', 'RESOLVED', 'CLOSED', 'CANCELLED',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type Priority = (typeof PRIORITIES)[number];

/** admin: everything · head: assign/cancel in own departments · employee: claim and work · viewer: read only */
export const TASK_ROLES = ['admin', 'head', 'employee', 'viewer'] as const;
export type TaskRole = (typeof TASK_ROLES)[number];

/** Status changes through /transition (owner or head). Claim, close, reopen, cancel, transfer have their own actions. */
export const TRANSITIONS: Partial<Record<TaskStatus, readonly TaskStatus[]>> = {
  ASSIGNED: ['IN_PROGRESS'],
  IN_PROGRESS: ['WAITING_CUSTOMER', 'WAITING_INTERNAL', 'RESOLVED'],
  WAITING_CUSTOMER: ['IN_PROGRESS'],
  WAITING_INTERNAL: ['IN_PROGRESS'],
  RESOLVED: ['IN_PROGRESS'],
};
export const canTransition = (from: TaskStatus, to: TaskStatus) => (TRANSITIONS[from] ?? []).includes(to);
/** T05: waiting needs a reason */
export const needsReason = (to: TaskStatus) => to === 'WAITING_CUSTOMER' || to === 'WAITING_INTERNAL';

export const OPEN_STATUSES: readonly TaskStatus[] = [
  'NEW', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'WAITING_INTERNAL', 'RESOLVED',
];
/** Statuses that can still be assigned or transferred */
export const ACTIVE_STATUSES: readonly TaskStatus[] = [
  'NEW', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'WAITING_INTERNAL',
];

/** Default SLA in minutes (approved 2026-12-04): accept / first response / resolve */
export const DEFAULT_DEPARTMENTS: { code: Department; name: string; acceptMin: number; responseMin: number; resolveMin: number; color: string; order: number }[] = [
  { code: 'IT', name: 'IT', acceptMin: 10, responseMin: 15, resolveMin: 240, color: 'sky', order: 1 },
  { code: 'ACC', name: 'บัญชี', acceptMin: 10, responseMin: 30, resolveMin: 480, color: 'violet', order: 2 },
  { code: 'CS', name: 'CS', acceptMin: 5, responseMin: 15, resolveMin: 120, color: 'emerald', order: 3 },
];

/** Default task categories (Blueprint §5) — merged into IssueCategoryMaster */
export const TASK_CATEGORIES: { code: string; department: Department; name: string }[] = [
  { code: 'IT-01', department: 'IT', name: 'Error/Bug' },
  { code: 'IT-02', department: 'IT', name: 'วิธีใช้งานโปรแกรม' },
  { code: 'IT-03', department: 'IT', name: 'เข้าโปรแกรมไม่ได้' },
  { code: 'IT-04', department: 'IT', name: 'รายงานผิดจากระบบ' },
  { code: 'IT-05', department: 'IT', name: 'ขอเพิ่มฟังก์ชัน' },
  { code: 'IT-06', department: 'IT', name: 'การเชื่อมต่อ/ฐานข้อมูล' },
  { code: 'ACC-01', department: 'ACC', name: 'เดบิตเครดิต/บันทึกบัญชี' },
  { code: 'ACC-02', department: 'ACC', name: 'VAT' },
  { code: 'ACC-03', department: 'ACC', name: 'ภาษีหัก ณ ที่จ่าย' },
  { code: 'ACC-04', department: 'ACC', name: 'ความถูกต้องเอกสารบัญชี' },
  { code: 'ACC-05', department: 'ACC', name: 'กระทบยอด' },
  { code: 'ACC-06', department: 'ACC', name: 'หลักการรายงานบัญชี/ภาษี' },
  { code: 'CS-01', department: 'CS', name: 'แจ้งยอด' },
  { code: 'CS-02', department: 'CS', name: 'รับส่งรูปภาพ' },
  { code: 'CS-03', department: 'CS', name: 'รับส่งเอกสาร' },
  { code: 'CS-04', department: 'CS', name: 'ติดตามข้อมูล' },
  { code: 'CS-05', department: 'CS', name: 'ประสานงาน' },
  { code: 'CS-06', department: 'CS', name: 'ตรวจความครบถ้วน' },
];

// ---- department registry: a copy of the `departments` collection kept in memory so checks stay synchronous.
// services/Departments.ts refreshes it at startup, after every change and every 60 s.
let knownCodes = new Set<string>(SEED_DEPARTMENT_CODES);
let activeCodes = new Set<string>(SEED_DEPARTMENT_CODES);
export function setDepartmentRegistry(list: { code: string; isActive?: boolean }[]): void {
  knownCodes = new Set(list.map((d) => d.code));
  activeCodes = new Set(list.filter((d) => d.isActive !== false).map((d) => d.code));
}
/** Any department that exists, open or closed (reading, filters, history) */
export const isDepartment = (d: unknown): d is Department => typeof d === 'string' && knownCodes.has(d);
/** A department that new work may go to (create, transfer, AI, sheets, new categories) */
export const isActiveDepartment = (d: unknown): d is Department => typeof d === 'string' && activeCodes.has(d);
