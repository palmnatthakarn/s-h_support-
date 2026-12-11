import type { Request } from 'express';
import { Types } from 'mongoose';
import { readOptionalAdmin } from '../api/middleware/jwtAuth';
import { AdminUser, getEffectivePermissions } from '../models/AdminUser';
import { PermissionGroup } from '../models/PermissionGroup';
import { Employee } from '../models/Employee';

/**
 * Which LINE customer groups the caller may see (plan 043).
 *  null  = every group: superadmin, the 'all-groups' permission, or an internal caller with no
 *          login token (worker, cron, AI assistant — API key only)
 *  array = only these groups: the groups of the employee linked to the web login
 *          (AdminUser.employeeId → Employee.assignedGroupIds). No linked employee = no groups.
 */
export type GroupScope = Types.ObjectId[] | null;

export async function groupScope(req: Request): Promise<GroupScope> {
  const me = req.adminUser ?? readOptionalAdmin(req);
  if (!me) return null;
  if (me.isSuperAdmin) return null;
  // Permissions from the DB, not the token: a change on the users page applies without logging in again
  const user = await AdminUser.findById(me.sub);
  if (!user?.isActive) return [];
  const group = user.groupId ? await PermissionGroup.findById(user.groupId) : null;
  if (getEffectivePermissions(user, group).includes('all-groups')) return null;
  if (!user.employeeId) return [];
  const emp = await Employee.findById(user.employeeId).select('assignedGroupIds isActive').lean();
  if (!emp?.isActive) return [];
  return (emp.assignedGroupIds ?? []).map((id) => new Types.ObjectId(String(id)));
}

const NONE = new Types.ObjectId('000000000000000000000000');

/**
 * Mongo condition for a customer-group field: the requested group if allowed, otherwise all
 * allowed groups. Returns undefined when nothing needs filtering.
 */
export function groupCond(scope: GroupScope, requested?: unknown): unknown {
  const req = typeof requested === 'string' && Types.ObjectId.isValid(requested) ? requested : undefined;
  if (scope === null) return req;
  if (req) return canSee(scope, req) ? new Types.ObjectId(req) : NONE;
  return { $in: scope };
}

/** Adds { [field]: cond } to a filter when the scope or the request narrows it. */
export function withGroup<T extends Record<string, unknown>>(filter: T, scope: GroupScope, requested?: unknown, field = 'customerGroupId'): T {
  const cond = groupCond(scope, requested);
  if (cond !== undefined) (filter as Record<string, unknown>)[field] = cond;
  return filter;
}

export function canSee(scope: GroupScope, groupId: unknown): boolean {
  if (scope === null) return true;
  if (groupId == null) return false;
  const id = String((groupId as { _id?: unknown })._id ?? groupId);
  return scope.some((g) => String(g) === id);
}
