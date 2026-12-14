import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { Router, Request, Response } from 'express';
import { WebhookRequestBody } from '@line/bot-sdk';
import { verifyLineSignature } from './signature';
import { dispatchEvents } from './handler';
import { oaRegistry } from '../services/OaRegistry';

const webhookRouter = Router();

/**
 * GET /webhook/status — public through the tunnel (only /webhook is), no secrets.
 * bill-hub checks it every 5 minutes and alerts the IT LINE group when the CRM is down
 * or the nightly backup is missing/failed (task 049).
 */
webhookRouter.get('/status', async (_req: Request, res: Response) => {
  let db = false;
  try {
    db = mongoose.connection.readyState === 1
      && !!(await Promise.race([mongoose.connection.db!.admin().ping(), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 5000))]));
  } catch { db = false; }
  let backup: { ok: boolean; at: string | null; lastOkAt: string | null; error?: string } | null = null;
  try {
    const dir = process.env.BACKUP_DIR || 'D:\\sah-crm-backups';
    const s = JSON.parse(fs.readFileSync(path.join(dir, 'last-backup.json'), 'utf8'));
    backup = { ok: !!s.ok, at: s.at ?? null, lastOkAt: s.ok ? s.at : s.lastOkAt ?? null, ...(s.ok ? {} : { error: String(s.error ?? '').slice(0, 200) }) };
  } catch { backup = null; }
  res.status(db ? 200 : 503).json({ ok: db, db, backup, at: new Date().toISOString() });
});

/**
 * POST /webhook/:channelId
 *
 * Receives LINE webhook events for a specific OA channel.
 * Responds 200 immediately — processing happens asynchronously.
 * Group routing is resolved per-event by GroupRegistry (keyed on lineGroupId).
 */
webhookRouter.post('/:channelId', verifyLineSignature, (req: Request, res: Response) => {
  // Respond 200 immediately so LINE does not retry
  res.status(200).send('OK');

  const oa = oaRegistry.getByChannelId(req.params.channelId);
  if (!oa) return; // verifyLineSignature already guards this — defensive check

  const body = req.body as WebhookRequestBody;
  if (!body?.events?.length) return;

  // Async — do not await (response already sent)
  dispatchEvents(body.events, oa._id, oa.channelAccessToken).catch((err) => {
    console.error('[WebhookRouter] Unhandled dispatch error:', err);
  });
});

export { webhookRouter };
