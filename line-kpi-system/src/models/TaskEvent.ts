import { Schema, model, Document, Types } from 'mongoose';

export type TaskEventKind =
  | 'create' | 'claim' | 'assign' | 'transition' | 'close' | 'reopen' | 'transfer' | 'cancel' | 'edit' | 'note' | 'append';

/** Append-only history of a task: who did what, when (never updated or deleted). */
export interface ITaskEvent extends Document {
  taskId: Types.ObjectId;
  at: Date;
  actorId: Types.ObjectId;
  actorName: string;
  kind: TaskEventKind;
  fromStatus: string;
  toStatus: string;
  data: Record<string, unknown>;
}

const taskEventSchema = new Schema<ITaskEvent>(
  {
    taskId: { type: Schema.Types.ObjectId, ref: 'Task', required: true },
    at: { type: Date, required: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'AdminUser', required: true },
    actorName: { type: String, required: true },
    kind: { type: String, required: true },
    fromStatus: { type: String, default: '' },
    toStatus: { type: String, default: '' },
    data: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: false, minimize: false }
);

taskEventSchema.index({ taskId: 1, at: 1 });

export const TaskEvent = model<ITaskEvent>('TaskEvent', taskEventSchema);
