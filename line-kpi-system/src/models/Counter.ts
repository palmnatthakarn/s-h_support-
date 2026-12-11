import { Schema, model } from 'mongoose';

/** Named sequence numbers (e.g. task numbers #1, #2, ...). */
const counterSchema = new Schema({ _id: { type: String, required: true }, seq: { type: Number, default: 0 } });

export const Counter = model<{ _id: string; seq: number }>('Counter', counterSchema);

/** Atomically returns the next number of the sequence (starts at 1). */
export async function nextSeq(name: string): Promise<number> {
  const doc = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, new: true }).lean();
  return doc!.seq;
}
