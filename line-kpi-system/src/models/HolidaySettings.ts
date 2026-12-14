import { Schema, model, Document } from 'mongoose';

/**
 * Task 046 — days the office is closed. A customer message sent on one of these days (Bangkok time)
 * is not counted as waiting until the next working day starts.
 * Singleton document (key 'default').
 */
export interface IHolidaySettings extends Document {
  key: 'default';
  /** Weekly days off: 0 = Sunday … 6 = Saturday */
  weekdays: number[];
  /** One-off days off, 'YYYY-MM-DD' (Bangkok), e.g. public holidays */
  dates: { date: string; name: string }[];
  updatedAt: Date;
}

const holidaySettingsSchema = new Schema<IHolidaySettings>(
  {
    key: { type: String, default: 'default', unique: true },
    weekdays: { type: [Number], default: [0, 6] },
    dates: { type: [{ date: { type: String, required: true }, name: { type: String, default: '' }, _id: false }], default: [] },
  },
  { timestamps: true }
);

export const HolidaySettings = model<IHolidaySettings>('HolidaySettings', holidaySettingsSchema);
