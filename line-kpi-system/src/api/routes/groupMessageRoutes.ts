import { Router, Request, Response } from 'express';
import { Types } from 'mongoose';
import { loadMessageItems } from '../../services/MessageStream';
import { groupScope, canSee } from '../../services/GroupScope';

const router = Router();

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

/**
 * GET /api/v1/messages?groupId=&before=<ISO timestamp>&limit=50
 *
 * Cursor-based pagination — returns messages older than `before`,
 * sorted newest-first (DESC), then reversed to chronological order.
 * Caller can detect "no more pages" when returned count < limit.
 */
router.get('/', async (req: Request, res: Response) => {
  const { groupId, before, limit: limitStr } = req.query as {
    groupId?: string;
    before?: string;
    limit?: string;
  };

  if (!groupId) {
    res.status(400).json({ error: 'groupId is required' });
    return;
  }
  if (!Types.ObjectId.isValid(groupId)) {
    res.status(400).json({ error: 'groupId must be a CustomerGroup _id (24-hex ObjectId), not a LINE group id' });
    return;
  }

  if (!canSee(await groupScope(req), groupId)) {
    res.status(404).json({ error: 'Not found' });
    return;
  }

  const limit = Math.min(Number(limitStr) || DEFAULT_LIMIT, MAX_LIMIT);

  const filter: Record<string, unknown> = { customerGroupId: groupId };
  if (before) {
    const beforeDate = new Date(before);
    if (Number.isNaN(beforeDate.getTime())) {
      res.status(400).json({ error: 'before must be an ISO timestamp' });
      return;
    }
    filter.timestamp = { $lt: beforeDate };
  }

  const messages = await loadMessageItems(filter)
    .sort({ timestamp: -1 }) // newest first for efficient pagination
    .limit(limit)
    .lean();

  // Return in chronological order (oldest first) so frontend can prepend correctly
  res.json(messages.reverse());
});

export { router as groupMessageRoutes };
