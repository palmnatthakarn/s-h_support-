import { Schema, model, Document, Types } from 'mongoose';
import { DEFAULT_DEPARTMENTS, type Department as DepartmentCode } from '../types/tasks';

/** A support department and its SLA in minutes (task board). Added and edited in the admin (task 050). */
export interface IDepartment extends Document {
  /** fixed after creation: tasks, users, categories and sheets keep this code */
  code: DepartmentCode;
  name: string;
  acceptMin: number;
  responseMin: number;
  resolveMin: number;
  /** LINE group of this department's staff: new-task alerts are pushed here (never triaged itself) */
  notifyGroupId: Types.ObjectId | null;
  /** closed departments take no new work but keep their history */
  isActive: boolean;
  /** one of DEPARTMENT_COLORS ('' = grey) */
  color: string;
  /** what this department handles, given to the AI triage prompt */
  aiHint: string;
  order: number;
  updatedAt: Date;
}

const departmentSchema = new Schema<IDepartment>(
  {
    code: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    acceptMin: { type: Number, required: true, min: 1 },
    responseMin: { type: Number, required: true, min: 1 },
    resolveMin: { type: Number, required: true, min: 1 },
    notifyGroupId: { type: Schema.Types.ObjectId, ref: 'CustomerGroup', default: null },
    isActive: { type: Boolean, default: true },
    color: { type: String, default: '' },
    aiHint: { type: String, default: '', maxlength: 300 },
    order: { type: Number, default: 100 },
  },
  { timestamps: true }
);

export const Department = model<IDepartment>('Department', departmentSchema);

/** Adds missing seed departments; never overwrites edited values (color/order only fill in when missing). */
export async function seedDepartments(): Promise<void> {
  for (const d of DEFAULT_DEPARTMENTS) {
    const { color, order, ...rest } = d;
    await Department.updateOne({ code: d.code }, { $setOnInsert: { ...rest, color, order } }, { upsert: true });
    await Department.updateOne({ code: d.code, color: { $exists: false } }, { $set: { color, order } });
  }
}
