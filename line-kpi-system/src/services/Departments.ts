import { Department } from '../models/Department';
import { setDepartmentRegistry } from '../types/tasks';

/**
 * Task 050 — departments are data. Keeps the in-memory registry behind isDepartment() /
 * isActiveDepartment() in step with the collection: call refreshDepartments() after any change.
 */
export async function refreshDepartments(): Promise<void> {
  const list = await Department.find().select('code isActive').lean();
  if (list.length) setDepartmentRegistry(list);
}

let timer: NodeJS.Timeout | null = null;
/** Load now, then every 60 s (backstop in case the collection is edited from outside this process). */
export async function startDepartmentRegistry(): Promise<void> {
  await refreshDepartments();
  if (!timer) {
    timer = setInterval(() => { refreshDepartments().catch((e) => console.error('[departments] refresh failed:', e)); }, 60_000);
    timer.unref();
  }
}

/** Departments for pickers and reports, in the admin-set order */
export const DEPARTMENT_SORT = { order: 1, code: 1 } as const;
