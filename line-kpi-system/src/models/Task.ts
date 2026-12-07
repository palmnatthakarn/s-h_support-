import { Schema, model, Document, Types } from 'mongoose';
import { DEPARTMENTS, PRIORITIES, TASK_STATUSES, type Department, type Priority, type TaskStatus } from '../types/tasks';

/** A task card on the support board (one customer issue, owned by one admin user). */
export interface ITask extends Document {
  no: number;
  title: string;
  description: string;
  department: Department;
  categoryCode: string;
  status: TaskStatus;
  priority: Priority;
  ownerId: Types.ObjectId | null;
  /** LINE group the evidence messages came from (null for a task created without messages) */
  customerGroupId: Types.ObjectId | null;
  messageIds: Types.ObjectId[];
  /** Where the task came from: '' = made on the board or from chat, 'sheet' = a Google Sheet row (task 041) */
  source: '' | 'sheet';
  /** e.g. "แจ้งงานหน้าร้าน แถว 12" */
  sourceRef: string;
  waitReason: string;
  resolutionNote: string;
  createdBy: Types.ObjectId;
  closedBy: Types.ObjectId | null;
  /** Optimistic lock: every change must send the version it saw (409 otherwise) */
  version: number;
  /** SLA clock start: the earliest attached customer message, else creation time. Transfer keeps it. */
  firstCustomerAt: Date;
  assignedAt: Date | null;
  firstResponseAt: Date | null;
  resolvedAt: Date | null;
  closedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const taskSchema = new Schema<ITask>(
  {
    no: { type: Number, required: true, unique: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: '', maxlength: 5000 },
    department: { type: String, enum: DEPARTMENTS, required: true },
    categoryCode: { type: String, default: '' },
    status: { type: String, enum: TASK_STATUSES, default: 'NEW', required: true },
    priority: { type: String, enum: PRIORITIES, default: 'NORMAL' },
    ownerId: { type: Schema.Types.ObjectId, ref: 'AdminUser', default: null },
    customerGroupId: { type: Schema.Types.ObjectId, ref: 'CustomerGroup', default: null },
    messageIds: [{ type: Schema.Types.ObjectId, ref: 'Message' }],
    source: { type: String, enum: ['', 'sheet'], default: '' },
    sourceRef: { type: String, default: '', maxlength: 200 },
    waitReason: { type: String, default: '' },
    resolutionNote: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'AdminUser', required: true },
    closedBy: { type: Schema.Types.ObjectId, ref: 'AdminUser', default: null },
    version: { type: Number, default: 1 },
    firstCustomerAt: { type: Date, required: true },
    assignedAt: { type: Date, default: null },
    firstResponseAt: { type: Date, default: null },
    resolvedAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

taskSchema.index({ status: 1, department: 1, firstCustomerAt: 1 });
taskSchema.index({ ownerId: 1, status: 1 });
taskSchema.index({ customerGroupId: 1, createdAt: -1 });

export const Task = model<ITask>('Task', taskSchema);
