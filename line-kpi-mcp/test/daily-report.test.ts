import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { SmllineCrmClient } from '../src/client.js';
import { createSmllineCrmMcpServer } from '../src/server.js';

const KEY = 'test-daily-report-key';
const FAKE_BASE64 = 'B'.repeat(2048);

describe('MCP daily-report external analysis tools', () => {
  let srv: http.Server;
  let baseUrl = '';
  let calls: Array<{ method: string; url: string; body?: unknown }> = [];

  beforeAll(async () => {
    srv = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      const raw = Buffer.concat(chunks).toString('utf8');
      const body = raw ? JSON.parse(raw) : undefined;
      calls.push({ method: req.method ?? 'GET', url: req.url ?? '', body });

      if (req.headers['x-api-key'] !== KEY) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }

      const u = new URL(req.url ?? '/', 'http://127.0.0.1');
      const send = (code: number, data: unknown) => {
        res.writeHead(code, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(data));
      };

      if (req.method === 'GET' && u.pathname === '/api/v1/daily-report/mode') {
        return send(200, { mode: 'external', enabled: true });
      }

      if (req.method === 'GET' && u.pathname === '/api/v1/daily-report/pending') {
        return send(200, {
          count: 1,
          items: [
            {
              date: '2026-12-01',
              requestedAt: '2026-12-02T13:40:00.000Z',
              generatedAt: null,
            },
          ],
        });
      }

      if (req.method === 'GET' && u.pathname === '/api/v1/daily-report') {
        const date = u.searchParams.get('date');
        return send(200, date === '2026-12-01'
          ? { _id: 'rep_1', date: '2026-12-01T00:00:00.000+07:00', status: 'complete', jobCount: 2 }
          : null);
      }

      if (req.method === 'GET' && u.pathname === '/api/v1/issue-categories') {
        return send(200, [
          { _id: 'cat_1', name: 'ปัญหาการติดตั้ง', description: 'ติดตั้งไม่ได้', keywords: ['install'], isActive: true },
          { _id: 'cat_2', name: 'หมวดเก่า', description: 'ไม่ใช้แล้ว', keywords: [], isActive: false },
        ]);
      }

      if (req.method === 'GET' && u.pathname === '/api/v1/conversations/conv_1/messages') {
        return send(200, [
          {
            _id: 'm1',
            conversationId: 'conv_1',
            senderType: 'customer',
            senderDisplayName: 'ลูกค้า A',
            messageType: 'image',
            mediaId: { _id: 'med_1', data: FAKE_BASE64, url: '/api/v1/media/med_1', mimeType: 'image/png' },
            timestamp: '2026-12-02T09:00:00.000Z',
          },
          {
            _id: 'm2',
            conversationId: 'conv_1',
            senderType: 'employee',
            senderDisplayName: 'พนักงาน B',
            messageType: 'text',
            textContent: 'แก้ไขเรียบร้อยครับ',
            timestamp: '2026-12-02T09:02:00.000Z',
          },
        ]);
      }

      if (req.method === 'POST' && u.pathname === '/api/v1/daily-report/submit') {
        const distinctConvs = new Set(
          (body.results as Array<{ conversationId: string }>).map((r) => r.conversationId)
        ).size;
        return send(200, {
          ok: true,
          date: body.date,
          issueCount: body.results.length,
          updatedConversations: distinctConvs,
          totalConversations: distinctConvs,
          ignoredConversationIds: [],
          report: {
            _id: 'rep_2',
            status: 'complete',
            jobCount: body.results.length,
            aiProvider: body.aiProvider ?? 'external-agent',
            aiModel: body.aiModel,
          },
        });
      }

      return send(404, { error: 'Not found' });
    });

    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    baseUrl = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((r) => srv.close(() => r()));
  });

  beforeEach(() => {
    calls = [];
  });

  it('supports mode, report lookup, active/all categories, noMedia messages, and submit', async () => {
    const mcp = createSmllineCrmMcpServer(new SmllineCrmClient({ baseUrl, apiKey: KEY }));
    const c = new Client({ name: 't', version: '0' });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([mcp.connect(st), c.connect(ct)]);

    try {
      const modeRes = await c.callTool({ name: 'get_daily_analysis_mode', arguments: {} });
      expect(JSON.parse((modeRes.content as Array<{ text: string }>)[0].text)).toEqual({
        mode: 'external',
        enabled: true,
      });

      const pendingRes = await c.callTool({ name: 'list_pending_daily_reports', arguments: {} });
      expect(JSON.parse((pendingRes.content as Array<{ text: string }>)[0].text)).toEqual({
        count: 1,
        items: [
          {
            date: '2026-12-01',
            requestedAt: '2026-12-02T13:40:00.000Z',
            generatedAt: null,
          },
        ],
      });

      const repRes = await c.callTool({ name: 'get_daily_report', arguments: { date: '2026-12-01' } });
      expect(JSON.parse((repRes.content as Array<{ text: string }>)[0].text)).toMatchObject({
        _id: 'rep_1',
        status: 'complete',
      });

      const activeCatsRes = await c.callTool({ name: 'list_issue_categories', arguments: {} });
      const activeCats = JSON.parse((activeCatsRes.content as Array<{ text: string }>)[0].text);
      expect(activeCats.count).toBe(1);
      expect(activeCats.categories[0].name).toBe('ปัญหาการติดตั้ง');

      const allCatsRes = await c.callTool({
        name: 'list_issue_categories',
        arguments: { activeOnly: false },
      });
      expect(JSON.parse((allCatsRes.content as Array<{ text: string }>)[0].text).count).toBe(2);

      const msgsRes = await c.callTool({
        name: 'get_conversation_messages',
        arguments: { conversationId: 'conv_1', limit: 50 },
      });
      const msgsText = (msgsRes.content as Array<{ text: string }>)[0].text;
      expect(msgsText).not.toContain(FAKE_BASE64);
      const msgsJson = JSON.parse(msgsText);
      expect(msgsJson.count).toBe(2);
      expect(msgsJson.messages[0].hasImage).toBe(true);
      expect(calls.some((x) => x.url === '/api/v1/conversations/conv_1/messages?noMedia=1&limit=50')).toBe(true);

      const submitRes = await c.callTool({
        name: 'submit_daily_report',
        arguments: {
          date: '2026-12-02',
          aiProvider: 'smllinecrm-agent',
          aiModel: 'external-llm',
          results: [
            {
              conversationId: 'conv_1',
              category: 'ปัญหาการติดตั้ง',
              summary: 'ลูกค้าส่งภาพปัญหาการติดตั้งและพนักงานแก้ไขให้เรียบร้อย',
              startedAt: '09:00',
              endedAt: '09:15',
            },
            {
              conversationId: 'conv_1',
              category: 'สอบถามการใช้งาน',
              summary: 'ลูกค้าสอบถามวิธีตั้งค่าใบเสร็จ พนักงานส่งขั้นตอนให้แล้ว',
              startedAt: '14:10',
              endedAt: '14:25',
            },
          ],
        },
      });
      const submitJson = JSON.parse((submitRes.content as Array<{ text: string }>)[0].text);
      expect(submitJson.ok).toBe(true);
      expect(submitJson.issueCount).toBe(2);
      expect(submitJson.updatedConversations).toBe(1);
      const postCall = calls.find((x) => x.url === '/api/v1/daily-report/submit');
      expect(postCall?.method).toBe('POST');
      expect(postCall?.body).toMatchObject({
        date: '2026-12-02',
        aiProvider: 'smllinecrm-agent',
        aiModel: 'external-llm',
      });
      expect((postCall?.body as { results: unknown[] }).results).toHaveLength(2);
    } finally {
      await c.close();
    }
  });

  it('hides submit_daily_report in readOnly mode while keeping read tools', async () => {
    const mcp = createSmllineCrmMcpServer(new SmllineCrmClient({ baseUrl, apiKey: KEY }), { readOnly: true });
    const c = new Client({ name: 't', version: '0' });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([mcp.connect(st), c.connect(ct)]);

    try {
      const names = (await c.listTools()).tools.map((t) => t.name);
      expect(names).toContain('get_daily_analysis_mode');
      expect(names).toContain('get_daily_report');
      expect(names).toContain('list_pending_daily_reports');
      expect(names).toContain('list_issue_categories');
      expect(names).toContain('get_conversation_messages');
      expect(names).not.toContain('submit_daily_report');
    } finally {
      await c.close();
    }
  });
});
