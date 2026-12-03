import { Schema, model, Document, Types } from 'mongoose';

export type DailyIssueSource = 'internal' | 'external';

export interface IDailyIssue extends Document {
  date: Date;
  customerGroupId: Types.ObjectId;
  conversationId: Types.ObjectId;
  issueCategory: string;
  issueSummary: string;
  startedAt: Date;
  lastMessageAt: Date;
  participantEmployeeIds: Types.ObjectId[];
  avgResponseMs?: number;
  source: DailyIssueSource;
  createdAt: Date;
  updatedAt: Date;
}

const dailyIssueSchema = new Schema<IDailyIssue>(
  {
    date: { type: Date, required: true },
    customerGroupId: { type: Schema.Types.ObjectId, ref: 'CustomerGroup', required: true },
    conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
    issueCategory: { type: String, required: true },
    issueSummary: { type: String, default: '' },
    startedAt: { type: Date, required: true },
    lastMessageAt: { type: Date, required: true },
    participantEmployeeIds: [{ type: Schema.Types.ObjectId, ref: 'Employee' }],
    avgResponseMs: { type: Number },
    source: { type: String, enum: ['internal', 'external'], default: 'internal' },
  },
  { timestamps: true }
);

dailyIssueSchema.index({ date: 1, startedAt: 1 });
dailyIssueSchema.index({ date: 1, customerGroupId: 1 });
dailyIssueSchema.index({ date: 1, issueCategory: 1 });
dailyIssueSchema.index({ conversationId: 1 });

export const DailyIssue = model<IDailyIssue>('DailyIssue', dailyIssueSchema);
