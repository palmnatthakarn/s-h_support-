import { messagingApi } from '@line/bot-sdk';
import { Types } from 'mongoose';
import { CustomerGroup } from '../models/CustomerGroup';
import { LineOa } from '../models/LineOa';
import { Message } from '../models/Message';

/**
 * Push a text message into a LINE group the bot is in (task 040 staff alerts).
 * The token is the OA assigned to the group, else the OA that last received a message there.
 * Push messages count against the OA's monthly quota — callers batch.
 */
export async function pushTextToGroup(customerGroupId: Types.ObjectId | string, text: string): Promise<void> {
  const group = await CustomerGroup.findById(customerGroupId).select('lineGroupId assignedOaId name').lean();
  if (!group) throw new Error('ไม่พบกลุ่ม LINE ที่ตั้งไว้');

  let oaId = group.assignedOaId ?? null;
  if (!oaId) {
    const last = await Message.findOne({ customerGroupId: group._id }).sort({ timestamp: -1 }).select('oaId').lean();
    oaId = last?.oaId ?? null;
  }
  const oa = oaId
    ? await LineOa.findOne({ _id: oaId, isActive: true }).select('channelAccessToken').lean()
    : null;
  if (!oa) throw new Error(`ไม่รู้ว่าบอทตัวไหนอยู่ในกลุ่ม "${group.name}" — ให้ใครก็ได้พิมพ์ในกลุ่มนั้น 1 ข้อความก่อน`);

  const client = new messagingApi.MessagingApiClient({ channelAccessToken: oa.channelAccessToken });
  await client.pushMessage({
    to: group.lineGroupId,
    messages: [{ type: 'text', text: text.slice(0, 4900) }],
  });
}
