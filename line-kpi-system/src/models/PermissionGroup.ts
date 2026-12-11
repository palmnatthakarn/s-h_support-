import { Schema, model, Document } from 'mongoose';

export type PermissionKey =
  | 'dashboard'
  | 'monitor'
  | 'auto-resolve'
  | 'groups'
  | 'oas'
  | 'employees'
  | 'summaries'
  | 'issue-categories'
  | 'conversations'
  | 'settings'
  | 'users'
  | 'permission-groups'
  | 'tasks'
  /** See every LINE group; without it a user sees only their linked employee's groups (plan 043) */
  | 'all-groups'
  | 'team-settings'
  | 'kpi';

export const ALL_PERMISSION_KEYS: PermissionKey[] = [
  'dashboard', 'monitor', 'auto-resolve', 'groups', 'oas', 'employees',
  'summaries', 'issue-categories', 'conversations', 'settings',
  'users', 'permission-groups', 'tasks', 'all-groups', 'team-settings', 'kpi',
];

export interface IPermissionGroup extends Document {
  name: string;
  description?: string;
  permissions: PermissionKey[];
  createdAt: Date;
  updatedAt: Date;
}

const PermissionGroupSchema = new Schema<IPermissionGroup>(
  {
    name: { type: String, required: true, unique: true, trim: true },
    description: { type: String },
    permissions: {
      type: [String],
      enum: ALL_PERMISSION_KEYS,
      default: [],
    },
  },
  { timestamps: true }
);

export const PermissionGroup = model<IPermissionGroup>('PermissionGroup', PermissionGroupSchema);
