import { Types } from 'mongoose';
import { Message } from '../models/Message';
import { Conversation } from '../models/Conversation';
import { TriageQueueItem } from '../models/TriageQueueItem';
import { AutoResolveLog } from '../models/AutoResolveLog';

/** How far back a newly added employee's messages are re-labelled (open chats are rarely older) */
const LOOKBACK_DAYS = 30;

/**
 * Re-classifies the last LOOKBACK_DAYS days of messages that were wrongly stored as 'customer'
 * because the employee wasn't in MasterIdCache at the time of the webhook.
 *
 * เรียกหลังเพิ่ม/แก้ไข Employee เพื่อให้สถานะ monitor ถูกต้อง
 *
 * ขั้นตอน:
 * 1. หา Message ย้อนหลัง LOOKBACK_DAYS วัน ที่มี lineUserId ตรง แต่ senderType = 'customer' (ถูก classify ผิด)
 * 2. Update senderType → 'employee' + ใส่ employeeId
 * 3. Recalculate Conversation metrics (lastCustomerMessageAt, lastEmployeeMessageAt, counts, participants)
 */
export async function reclassifyEmployeeMessages(
  lineUserId: string,
  employeeId: Types.ObjectId
): Promise<void> {
  const since = new Date(Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

  // 1. หา messages ที่ classify ผิด
  const wrongMessages = await Message.find({
    lineUserId,
    senderType: 'customer',
    timestamp: { $gte: since },
  })
    .select('conversationId')
    .lean();

  if (wrongMessages.length === 0) return;

  const affectedConversationIds = [
    ...new Set(wrongMessages.map((m) => m.conversationId.toString())),
  ].map((id) => new Types.ObjectId(id));

  // 2. Re-classify
  const { modifiedCount } = await Message.updateMany(
    {
      lineUserId,
      senderType: 'customer',
      timestamp: { $gte: since },
    },
    { $set: { senderType: 'employee', employeeId } }
  );

  console.info(
    `[EmployeeReclassifier] Re-classified ${modifiedCount} messages` +
    ` for lineUserId=${lineUserId} (employeeId=${employeeId})`
  );

  // 3. Recalculate metrics ของทุก conversation ที่ได้รับผลกระทบ
  for (const conversationId of affectedConversationIds) {
    await recalculateConversationMetrics(conversationId);
  }
}

/**
 * คำนวณ metrics ของ Conversation ใหม่จาก Message collection จริง
 * (แทนที่ค่า denormalized ที่ผิดพลาด)
 */
async function recalculateConversationMetrics(conversationId: Types.ObjectId): Promise<void> {
  // Customer stats
  const [custResult] = await Message.aggregate<{
    count: number;
    lastAt: Date | null;
    participants: string[];
  }>([
    { $match: { conversationId, senderType: 'customer' } },
    {
      $group: {
        _id: null,
        count: { $sum: 1 },
        lastAt: { $max: '$timestamp' },
        participants: { $addToSet: '$lineUserId' },
      },
    },
  ]);

  // Employee stats
  const [empResult] = await Message.aggregate<{
    count: number;
    lastAt: Date | null;
    participants: Types.ObjectId[];
  }>([
    { $match: { conversationId, senderType: 'employee', employeeId: { $ne: null } } },
    {
      $group: {
        _id: null,
        count: { $sum: 1 },
        lastAt: { $max: '$timestamp' },
        participants: { $addToSet: '$employeeId' },
      },
    },
  ]);

  const setFields: Record<string, unknown> = {
    customerMessageCount: custResult?.count ?? 0,
    employeeMessageCount: empResult?.count ?? 0,
    participantCustomerIds: custResult?.participants ?? [],
    participantEmployeeIds: empResult?.participants ?? [],
  };

  const unsetFields: Record<string, string> = {};

  if (custResult?.lastAt) {
    setFields.lastCustomerMessageAt = custResult.lastAt;
  } else {
    // ไม่มี customer message เลย — unset field เพื่อให้ monitor คำนวณถูก
    unsetFields.lastCustomerMessageAt = '';
  }

  if (empResult?.lastAt) {
    setFields.lastEmployeeMessageAt = empResult.lastAt;
  } else {
    unsetFields.lastEmployeeMessageAt = '';
  }

  const updateOp: Record<string, unknown> = { $set: setFields };
  if (Object.keys(unsetFields).length > 0) {
    updateOp.$unset = unsetFields;
  }

  await Conversation.updateOne({ _id: conversationId }, updateOp);

  // No customer message left → nothing for AI to review: drop queued/pending reviews of this chat
  if (!custResult) {
    const why = 'ข้อความเป็นของพนักงาน (เพิ่มพนักงานทีหลัง)';
    await TriageQueueItem.updateMany(
      { conversationId, status: { $in: ['pending', 'claimed'] } },
      { $set: { status: 'expired', expiredReason: why }, $unset: { leaseUntil: 1 } }
    );
    await AutoResolveLog.updateMany(
      { conversationId, status: 'pending_review' },
      { $set: { status: 'expired', expiredReason: why } }
    );
  }

  console.info(`[EmployeeReclassifier] Recalculated conversation ${conversationId}`);
}
