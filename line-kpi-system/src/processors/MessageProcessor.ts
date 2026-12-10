import { Types } from 'mongoose';
import { masterIdCache } from '../services/MasterIdCache';
import { lineProfileService } from '../services/LineProfileService';
import { ConversationResolver } from './ConversationResolver';
import { ResponsePairer } from './ResponsePairer';
import { MetricsUpdater } from './MetricsUpdater';
import { Message, MessageType } from '../models/Message';
import { Conversation } from '../models/Conversation';
import { fetchAndStoreImage } from '../services/ImageFetchService';
import { publishMessage } from '../services/MessageStream';
import { Employee } from '../models/Employee';

export interface IncomingMessage {
  lineMessageId: string;
  lineGroupId: string;
  lineUserId: string;
  oaId: string;
  oaAccessToken: string;
  customerGroupId: string;
  messageType: string;
  textContent?: string;
  timestamp: Date;
  rawEvent: Record<string, unknown>;
}

const resolver = new ConversationResolver();
const pairer = new ResponsePairer();
const updater = new MetricsUpdater();

export class MessageProcessor {
  async process(incoming: IncomingMessage): Promise<void> {
    const {
      lineMessageId,
      lineGroupId,
      lineUserId,
      oaId,
      oaAccessToken,
      customerGroupId,
      messageType,
      textContent,
      timestamp,
      rawEvent,
    } = incoming;

    // 1. Identify sender
    const employee = masterIdCache.getEmployee(lineUserId);
    const senderType = employee ? 'employee' : 'customer';
    const employeeId = employee ? new Types.ObjectId(employee._id) : undefined;

    // Staff who post in a group are "in" it: add it to their groups so their web login sees it (plan 043)
    const gid = String(customerGroupId);
    if (employee && !employee.assignedGroupIds.includes(gid)) {
      employee.assignedGroupIds.push(gid);
      Employee.updateOne({ _id: employee._id }, { $addToSet: { assignedGroupIds: customerGroupId } })
        .catch((err) => console.warn('[MessageProcessor] add group to employee failed:', err));
    }

    // Fetch display name from LINE API (cached in MongoDB)
    const senderDisplayName = await lineProfileService.getDisplayName(
      lineUserId,
      lineGroupId,
      oaAccessToken
    );

    // 2. Resolve conversation thread
    const conversation = await resolver.resolve({
      lineGroupId,
      oaId,
      customerGroupId,
      timestamp,
    });
    const conversationId = conversation._id as Types.ObjectId;

    // 3. Determine response pairing (staff replies only)
    let respondsToMessageId: Types.ObjectId | undefined;
    let responseGapMs: number | undefined;

    if (senderType === 'employee') {
      const pair = await pairer.findLastUnansweredCustomerMessage(conversationId, timestamp);
      if (pair) {
        respondsToMessageId = pair.messageId;
        responseGapMs = pair.gapMs;
      }
    }

    // 4. Check if this is the first employee response in this conversation
    const isFirstResponseFromEmployee =
      senderType === 'employee' && !conversation.firstResponseAt;

    const firstResponseMs =
      isFirstResponseFromEmployee
        ? timestamp.getTime() - conversation.startedAt.getTime()
        : undefined;

    // 5. Persist message (idempotent — unique index on lineMessageId)
    let savedMsg;
    try {
      savedMsg = await Message.create({
        conversationId,
        customerGroupId: new Types.ObjectId(customerGroupId),
        lineGroupId,
        oaId: new Types.ObjectId(oaId),
        lineMessageId,
        lineUserId,
        senderDisplayName,
        senderType,
        employeeId,
        messageType: normalizeMessageType(messageType),
        textContent,
        rawEvent,
        timestamp,
        receivedAt: new Date(),
        respondsToMessageId,
        responseGapMs,
      });
    } catch (err: unknown) {
      if (isMongoUniqueError(err)) {
        // Duplicate delivery from LINE retry — silently discard
        console.info(`[MessageProcessor] Duplicate message ignored: ${lineMessageId}`);
        return;
      }
      throw err;
    }

    // 5a. Live stream for the assistant app (no-op when nobody watches this group).
    publishMessage('message', savedMsg._id as Types.ObjectId, customerGroupId);

    // 5b. Fire-and-forget: ดึงรูปและเก็บใน MessageMedia collection (best-effort)
    if (messageType === 'image') {
      fetchAndStoreImage({
        messageDocId: savedMsg._id as Types.ObjectId,
        lineMessageId,
        oaAccessToken,
      })
        .then((stored) => {
          // The image arrives after the message: send it again with its media.
          if (stored) publishMessage('message_update', savedMsg._id as Types.ObjectId, customerGroupId);
        })
        .catch(() => {}); // catch ป้องกัน UnhandledPromiseRejection (fetchAndStoreImage catch ภายในอยู่แล้ว)
    }

    // 6. Update conversation metrics atomically
    await updater.update({
      conversationId,
      senderType,
      employeeId,
      lineUserId,
      timestamp,
      isFirstResponseFromEmployee,
      firstResponseMs,
      responseGapMs,
    });
  }
}

function normalizeMessageType(raw: string): MessageType {
  const known: MessageType[] = ['text', 'image', 'sticker', 'file', 'audio', 'video', 'location'];
  return known.includes(raw as MessageType) ? (raw as MessageType) : 'other';
}

function isMongoUniqueError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: number }).code === 11000
  );
}
