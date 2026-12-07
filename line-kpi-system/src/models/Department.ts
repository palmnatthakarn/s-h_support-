import { Schema, model, Document, Types } from 'mongoose';
import { DEPARTMENTS, DEFAULT_DEPARTMENTS, type Department as DepartmentCode } from '../types/tasks';

/** A support department and its SLA in minutes (task board). */
export interface IDepartment extends Document {
  code: DepartmentCode;
  name: string;
  acceptMin: number;
  responseMin: number;
  resolveMin: number;
  /** LINE group of this department's staff: new-task alerts are pushed here (never triaged itself) */
  notifyGroupId: Types.ObjectId | null;
  updatedAt: Date;
}

const departmentSchema = new Schema<IDepartment>(
  {
    code: { type: String, enum: DEPARTMENTS, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    acceptMin: { type: Number, required: true, min: 1 },
    responseMin: { type: Number, required: true, min: 1 },
    resolveMin: { type: Number, required: true, min: 1 },
    notifyGroupId: { type: Schema.Types.ObjectId, ref: 'CustomerGroup', default: null },
  },
  { timestamps: true }
);

export const Department = model<IDepartment>('Department', departmentSchema);

/** Adds missing departments with the default SLA; never overwrites edited values. */
export async function seedDepartments(): Promise<void> {
  for (const d of DEFAULT_DEPARTMENTS) {
    await Department.updateOne({ code: d.code }, { $setOnInsert: d }, { upsert: true });
  }
}
