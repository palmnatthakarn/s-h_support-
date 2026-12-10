import { Schema, model, Document, Types } from 'mongoose';
import { DEPARTMENTS, type Department } from '../types/tasks';

/**
 * Task 041 — a Google Sheet that sends its new rows to POST /webhook/sheets/:id (Apps Script in the sheet).
 * Only a hash of the secret is kept; the secret is shown once when it is made.
 */
export interface SheetColumns {
  /** Header names in row 1 of the sheet; '' = not mapped */
  title: string;
  detail: string;
  requester: string;
  department: string;
  priority: string;
}

export interface ISheetSource extends Document {
  name: string;
  enabled: boolean;
  tokenHash: string;
  /** last 4 characters of the secret, so people can tell which one is in the script */
  tokenHint: string;
  columns: SheetColumns;
  /** Link to the one tab this source accepts (…/edit#gid=N); '' = any tab */
  sheetUrl: string;
  /** gid of that tab: rows from other tabs are refused */
  sheetGid: number | null;
  /** When the department column is empty or unknown: ask AI first */
  useAi: boolean;
  /** Every row of this tab belongs to defaultDepartment (one tab = one department); AI only writes the title/category */
  lockDepartment: boolean;
  /** Used when there is no department column value and AI is off, failed or unsure */
  defaultDepartment: Department;
  /** Headers of the last row received (for the column pickers) */
  /** Columns shown, in this order, under each task in the LINE alert (header names) */
  alertColumns: string[];
  /** Date column for the script's fill-down: header name, letter used when that header cell is blank, columns that must be filled */
  dateHeader: string;
  dateColumn: string;
  dateFillRequires: string[];
  lastHeaders: string[];
  lastReceivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const sheetSourceSchema = new Schema<ISheetSource>(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    enabled: { type: Boolean, default: true },
    tokenHash: { type: String, default: '' },
    tokenHint: { type: String, default: '' },
    columns: {
      title: { type: String, default: '' },
      detail: { type: String, default: '' },
      requester: { type: String, default: '' },
      department: { type: String, default: '' },
      priority: { type: String, default: '' },
    },
    sheetUrl: { type: String, default: '' },
    sheetGid: { type: Number, default: null },
    useAi: { type: Boolean, default: true },
    lockDepartment: { type: Boolean, default: true },
    defaultDepartment: { type: String, enum: DEPARTMENTS, default: 'CS' },
    alertColumns: { type: [String], default: [] },
    dateHeader: { type: String, default: 'DATE' },
    dateColumn: { type: String, default: '' },
    dateFillRequires: { type: [String], default: [] },
    lastHeaders: { type: [String], default: [] },
    lastReceivedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const SheetSource = model<ISheetSource>('SheetSource', sheetSourceSchema);

/** One received row. Unique per (source, rowKey): a row sent twice gets the same task back. */
export type IntakeStatus = 'processing' | 'created' | 'failed';
export type DeptFrom = 'tab' | 'column' | 'ai' | 'default';

export interface ISheetIntake extends Document {
  sourceId: Types.ObjectId;
  rowKey: string;
  rowNumber: number | null;
  status: IntakeStatus;
  taskId: Types.ObjectId | null;
  taskNo: number | null;
  department: Department | null;
  departmentFrom: DeptFrom | null;
  title: string;
  requester: string;
  /** alertColumns values of this row, taken when it arrived */
  alertFields: { k: string; v: string }[];
  error: string;
  aiModel: string;
  promptTokens: number;
  completionTokens: number;
  notifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const sheetIntakeSchema = new Schema<ISheetIntake>(
  {
    sourceId: { type: Schema.Types.ObjectId, ref: 'SheetSource', required: true },
    rowKey: { type: String, required: true, maxlength: 200 },
    rowNumber: { type: Number, default: null },
    status: { type: String, enum: ['processing', 'created', 'failed'], default: 'processing' },
    taskId: { type: Schema.Types.ObjectId, ref: 'Task', default: null },
    taskNo: { type: Number, default: null },
    department: { type: String, enum: [...DEPARTMENTS, null], default: null },
    departmentFrom: { type: String, enum: ['tab', 'column', 'ai', 'default', null], default: null },
    title: { type: String, default: '' },
    requester: { type: String, default: '' },
    alertFields: { type: [{ k: String, v: String, _id: false }], default: [] },
    error: { type: String, default: '' },
    aiModel: { type: String, default: '' },
    promptTokens: { type: Number, default: 0 },
    completionTokens: { type: Number, default: 0 },
    notifiedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

sheetIntakeSchema.index({ sourceId: 1, rowKey: 1 }, { unique: true });
sheetIntakeSchema.index({ status: 1, notifiedAt: 1, createdAt: 1 });

export const SheetIntake = model<ISheetIntake>('SheetIntake', sheetIntakeSchema);
