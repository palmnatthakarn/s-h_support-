import { Schema, model, Document, Types } from 'mongoose';
import { DEPARTMENTS, PRIORITIES, type Department, type Priority } from '../types/tasks';

/**
 * pending  — waiting for a head/admin in the "รอคัดแยก" inbox
 * accepted — became a new task · appended — added to an existing task · auto — task created by AI (auto mode)
 * rejected — a person said it is not a task · skipped — rules or AI said it is not a task (never shown)
 * failed   — the AI call failed (retried on the next customer message only)
 */
export const SUGGESTION_STATUSES = ['pending', 'accepted', 'appended', 'auto', 'rejected', 'skipped', 'failed'] as const;
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

/** What AI read out of one stretch of customer chat (task 040). */
export interface ITriageSuggestion extends Document {
  conversationId: Types.ObjectId;
  customerGroupId: Types.ObjectId;
  /** The customer message the stretch ends at — one suggestion per (conversation, snapshot) */
  snapshotAt: Date;
  /** 0, 1, 2 … when AI found several tasks (departments) in the same stretch */
  part: number;
  messageIds: Types.ObjectId[];
  status: SuggestionStatus;
  skipReason: string;

  isTask: boolean;
  department: Department | null;
  categoryCode: string;
  title: string;
  summary: string;
  priority: Priority;
  confidence: number;
  /** AI thinks this continues an open task of the same group */
  appendToTaskId: Types.ObjectId | null;

  provider: string;
  aiModel: string;
  promptTokens: number;
  completionTokens: number;
  error: string;
  /** AI tries so far for this stretch (failed ones are retried) */
  attempts: number;

  /** Decision (for accuracy stats): what the person finally chose */
  decidedBy: Types.ObjectId | null;
  decidedByName: string;
  decidedAt: Date | null;
  finalDepartment: Department | null;
  /** true when the person changed department / category before accepting */
  edited: boolean;
  taskId: Types.ObjectId | null;
  notifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<ITriageSuggestion>(
  {
    conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
    customerGroupId: { type: Schema.Types.ObjectId, ref: 'CustomerGroup', required: true },
    snapshotAt: { type: Date, required: true },
    part: { type: Number, default: 0 },
    messageIds: [{ type: Schema.Types.ObjectId, ref: 'Message' }],
    status: { type: String, enum: SUGGESTION_STATUSES, required: true },
    skipReason: { type: String, default: '' },

    isTask: { type: Boolean, default: false },
    department: { type: String, enum: [...DEPARTMENTS, null], default: null },
    categoryCode: { type: String, default: '' },
    title: { type: String, default: '' },
    summary: { type: String, default: '' },
    priority: { type: String, enum: PRIORITIES, default: 'NORMAL' },
    confidence: { type: Number, default: 0 },
    appendToTaskId: { type: Schema.Types.ObjectId, ref: 'Task', default: null },

    provider: { type: String, default: '' },
    aiModel: { type: String, default: '' },
    promptTokens: { type: Number, default: 0 },
    completionTokens: { type: Number, default: 0 },
    error: { type: String, default: '' },
    attempts: { type: Number, default: 1 },

    decidedBy: { type: Schema.Types.ObjectId, ref: 'AdminUser', default: null },
    decidedByName: { type: String, default: '' },
    decidedAt: { type: Date, default: null },
    finalDepartment: { type: String, enum: [...DEPARTMENTS, null], default: null },
    edited: { type: Boolean, default: false },
    taskId: { type: Schema.Types.ObjectId, ref: 'Task', default: null },
    notifiedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

schema.index({ conversationId: 1, snapshotAt: 1, part: 1 }, { unique: true });
schema.index({ status: 1, department: 1, createdAt: -1 });
schema.index({ createdAt: -1 });

export const TriageSuggestion = model<ITriageSuggestion>('TriageSuggestion', schema);

// ---------- settings (one document) ----------

export interface ITriageSettings extends Document<string> {
  _id: string;
  enabled: boolean;
  /** suggest = everything goes to the inbox · auto = create the task when confidence ≥ autoConfidence */
  mode: 'suggest' | 'auto';
  quietMinutes: number;
  autoConfidence: number;
  /** Base URL of the admin site for links in LINE alerts ('' = no link) */
  appBaseUrl: string;
  /** Public https base the Google Sheet script calls (task 041), e.g. the Funnel URL */
  webhookBaseUrl: string;
  /** Last run, for the settings page */
  lastRunAt: Date | null;
  lastRunNote: string;
}

const settingsSchema = new Schema<ITriageSettings>(
  {
    _id: { type: String, default: 'singleton' },
    enabled: { type: Boolean, default: false },
    mode: { type: String, enum: ['suggest', 'auto'], default: 'suggest' },
    quietMinutes: { type: Number, default: 2, min: 1, max: 60 },
    autoConfidence: { type: Number, default: 0.7, min: 0.5, max: 1 },
    appBaseUrl: { type: String, default: '' },
    webhookBaseUrl: { type: String, default: '' },
    lastRunAt: { type: Date, default: null },
    lastRunNote: { type: String, default: '' },
  },
  { timestamps: false }
);

export const TriageSettings = model<ITriageSettings>('TriageSettings', settingsSchema);

export async function getTriageSettings(): Promise<ITriageSettings> {
  const s = await TriageSettings.findOneAndUpdate(
    { _id: 'singleton' },
    { $setOnInsert: { _id: 'singleton' } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  return s!;
}
