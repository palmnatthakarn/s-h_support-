import { Schema, model, Document } from 'mongoose';
import { DEPARTMENTS, DEFAULT_DEPARTMENTS, type Department as DepartmentCode } from '../types/tasks';

/** A support department and its SLA in minutes (task board). */
export interface IDepartment extends Document {
  code: DepartmentCode;
  name: string;
  acceptMin: number;
  responseMin: number;
  resolveMin: number;
  updatedAt: Date;
}

const departmentSchema = new Schema<IDepartment>(
  {
    code: { type: String, enum: DEPARTMENTS, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    acceptMin: { type: Number, required: true, min: 1 },
    responseMin: { type: Number, required: true, min: 1 },
    resolveMin: { type: Number, required: true, min: 1 },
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
