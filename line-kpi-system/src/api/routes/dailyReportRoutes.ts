import { Router, Request, Response } from 'express';
import { DailyReport } from '../../models/DailyReport';
import { DailyIssue } from '../../models/DailyIssue';
import { Conversation } from '../../models/Conversation';
import { CustomerGroup } from '../../models/CustomerGroup';
import { Employee } from '../../models/Employee';
import { DailyAnalysisJob, ExternalDailyAnalysisItem, getRunState } from '../../jobs/DailyAnalysisJob';
import { configService } from '../../services/ConfigService';
import { groupScope, withGroup } from '../../services/GroupScope';

const router = Router();
const job = new DailyAnalysisJob();
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// GET /api/v1/daily-report?date=YYYY-MM-DD
// Returns DailyReport summary for the given date (enriches employeeBreakdown[].jobCount if missing)
router.get('/', async (req: Request, res: Response) => {
  try {
    const dateStr = (req.query['date'] as string) ?? new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
    const dateStart = new Date(`${dateStr}T00:00:00.000+07:00`);
    const dateEnd   = new Date(`${dateStr}T23:59:59.999+07:00`);
    const dateFilter = { date: { $gte: dateStart, $lte: dateEnd } };

    const report = await DailyReport.findOne(dateFilter).lean();
    if (!report) {
      res.json(null);
      return;
    }

    if (
      Array.isArray(report.employeeBreakdown) &&
      report.employeeBreakdown.length > 0 &&
      report.employeeBreakdown.some((e) => e.jobCount == null)
    ) {
      const hasIssues = Boolean(await DailyIssue.exists(dateFilter));
      const aggPipe = [
        { $match: dateFilter },
        { $unwind: '$participantEmployeeIds' },
        { $group: { _id: '$participantEmployeeIds', jobCount: { $sum: 1 } } },
      ];
      const jobRows = hasIssues
        ? await DailyIssue.aggregate<{ _id: unknown; jobCount: number }>(aggPipe)
        : await Conversation.aggregate<{ _id: unknown; jobCount: number }>(aggPipe);

      const jobMap = new Map(jobRows.map((r) => [String(r._id), r.jobCount]));
      report.employeeBreakdown = report.employeeBreakdown
        .map((e) => ({
          ...e,
          jobCount: e.jobCount ?? jobMap.get(String(e.employeeId)) ?? 0,
        }))
        .sort((a, b) => (b.jobCount ?? 0) - (a.jobCount ?? 0) || b.messageCount - a.messageCount);
    }

    res.json(report);
  } catch (err) {
    console.error('[DailyReportRoutes] GET / error:', err);
    res.status(500).json({ error: 'Failed to load daily report' });
  }
});

// GET /api/v1/daily-report/jobs?date=&groupId=&category=&employeeId=&sort=&page=&limit=
// Paginated list of Conversations with filters
router.get('/jobs', async (req: Request, res: Response) => {
  const {
    date,
    groupId,
    category,
    employeeId,
    sort = 'startedAt',
    page = '1',
    limit = '50',
  } = req.query as Record<string, string>;

  const dateStr = date ?? new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
  const dateStart = new Date(`${dateStr}T00:00:00.000+07:00`);
  const dateEnd   = new Date(`${dateStr}T23:59:59.999+07:00`);

  const filter: Record<string, unknown> = {
    date: { $gte: dateStart, $lte: dateEnd },
  };

  withGroup(filter, await groupScope(req), groupId);
  if (category) filter['issueCategory'] = category;
  if (employeeId) filter['participantEmployeeIds'] = employeeId;

  const pageNum = Math.max(1, parseInt(page, 10));
  const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10)));
  const skip = (pageNum - 1) * limitNum;

  const sortField = sort === 'groupName' ? 'customerGroupId' : 'startedAt';
  const hasIssues = Boolean(await DailyIssue.exists({ date: { $gte: dateStart, $lte: dateEnd } }));

  const [data, total] = hasIssues
    ? await Promise.all([
        DailyIssue.find(filter)
          .populate('customerGroupId', 'name')
          .populate('participantEmployeeIds', 'name employeeCode')
          .sort({ [sortField]: 1 })
          .skip(skip)
          .limit(limitNum)
          .lean(),
        DailyIssue.countDocuments(filter),
      ])
    : await Promise.all([
        Conversation.find(filter)
          .populate('customerGroupId', 'name')
          .populate('participantEmployeeIds', 'name employeeCode')
          .sort({ [sortField]: 1 })
          .skip(skip)
          .limit(limitNum)
          .lean(),
        Conversation.countDocuments(filter),
      ]);

  res.json({
    data,
    total,
    page: pageNum,
    limit: limitNum,
    totalPages: Math.ceil(total / limitNum),
  });
});

// GET /api/v1/daily-report/filter-options?date=YYYY-MM-DD
// Returns distinct groups, categories, employees for filter dropdowns
router.get('/filter-options', async (req: Request, res: Response) => {
  const dateStr = (req.query['date'] as string) ?? new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
  const dateStart = new Date(`${dateStr}T00:00:00.000+07:00`);
  const dateEnd   = new Date(`${dateStr}T23:59:59.999+07:00`);

  const dayOnly = { date: { $gte: dateStart, $lte: dateEnd } };
  const hasIssues = Boolean(await DailyIssue.exists(dayOnly));
  const dateFilter = withGroup({ ...dayOnly } as Record<string, unknown>, await groupScope(req));

  const [groupIds, categories, employeeIds] = hasIssues
    ? await Promise.all([
        DailyIssue.distinct('customerGroupId', dateFilter),
        DailyIssue.distinct('issueCategory', dateFilter),
        DailyIssue.distinct('participantEmployeeIds', dateFilter),
      ])
    : await Promise.all([
        Conversation.distinct('customerGroupId', dateFilter),
        Conversation.distinct('issueCategory', dateFilter),
        Conversation.distinct('participantEmployeeIds', dateFilter),
      ]);

  const [groups, employees] = await Promise.all([
    CustomerGroup.find({ _id: { $in: groupIds } }, 'name').lean(),
    Employee.find({ _id: { $in: employeeIds } }, 'name employeeCode').lean(),
  ]);

  res.json({
    groups: groups.map((g) => ({ _id: g._id, name: g.name })),
    categories: (categories as (string | null)[]).filter(Boolean),
    employees: employees.map((e) => ({ _id: e._id, name: e.name, employeeCode: e.employeeCode })),
  });
});

// GET /api/v1/daily-report/mode
// Returns current daily analysis mode & enabled flag (accessible with summaries permission)
router.get('/mode', async (_req: Request, res: Response) => {
  try {
    const cfg = await configService.getConfig();
    res.json({
      mode: cfg.jobs?.dailyAnalysis?.mode ?? 'internal',
      enabled: cfg.jobs?.dailyAnalysis?.enabled ?? true,
    });
  } catch (err) {
    console.error('[DailyReportRoutes] GET /mode error:', err);
    res.status(500).json({ error: 'Failed to load daily analysis mode' });
  }
});

// GET /api/v1/daily-report/job-status
// Returns current in-memory run state
router.get('/job-status', (_req: Request, res: Response) => {
  res.json(getRunState());
});

// POST /api/v1/daily-report/trigger
// Body: { date?: string; force?: boolean }
router.post('/trigger', async (req: Request, res: Response) => {
  try {
    const cfg = await configService.getConfig();
    const mode = cfg.jobs?.dailyAnalysis?.mode ?? 'internal';
    if (mode === 'external') {
      res.status(409).json({ error: 'Daily analysis is configured for external agent mode' });
      return;
    }

    const { date, force = false } = req.body as { date?: string; force?: boolean };

    // Fire and forget
    job.runForDate(date, force).catch((err) =>
      console.error('[DailyReportRoutes] runForDate error:', err)
    );

    res.json({ ok: true, message: 'DailyAnalysisJob started', date: date ?? 'yesterday' });
  } catch (err) {
    console.error('[DailyReportRoutes] POST /trigger error:', err);
    res.status(500).json({ error: 'Failed to trigger daily analysis' });
  }
});

// POST /api/v1/daily-report/request
// Body: { date?: string } — queues a date as pending for external agent re-summary
router.post('/request', async (req: Request, res: Response) => {
  try {
    const cfg = await configService.getConfig();
    const mode = cfg.jobs?.dailyAnalysis?.mode ?? 'internal';
    if (mode !== 'external') {
      res.status(409).json({ error: 'Daily analysis is not in external agent mode' });
      return;
    }

    const rawDate = (req.body as { date?: unknown })?.date;
    let dateStr: string;
    if (rawDate === undefined) {
      dateStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
    } else if (typeof rawDate === 'string' && DATE_RE.test(rawDate)) {
      dateStr = rawDate;
    } else {
      res.status(400).json({ error: 'date must be YYYY-MM-DD' });
      return;
    }

    const dateStart = new Date(`${dateStr}T00:00:00.000+07:00`);
    const requestedAt = new Date();
    const doc = await DailyReport.findOneAndUpdate(
      { date: dateStart },
      { $set: { date: dateStart, status: 'pending', requestedAt } },
      { upsert: true, new: true }
    ).lean();

    res.json({
      ok: true,
      date: dateStr,
      status: 'pending' as const,
      requestedAt: doc?.requestedAt ?? requestedAt,
    });
  } catch (err) {
    console.error('[DailyReportRoutes] POST /request error:', err);
    res.status(500).json({ error: 'Failed to request external daily summary' });
  }
});

// GET /api/v1/daily-report/pending
// Lists dates queued for external agent summary, oldest request first
router.get('/pending', async (_req: Request, res: Response) => {
  try {
    const rows = await DailyReport.find({
      status: 'pending',
      requestedAt: { $ne: null },
    })
      .sort({ requestedAt: 1 })
      .lean();

    const items = rows.map((r) => ({
      date: new Date(r.date).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' }),
      requestedAt: r.requestedAt,
      generatedAt: r.generatedAt ?? null,
    }));

    res.json({ count: items.length, items });
  } catch (err) {
    console.error('[DailyReportRoutes] GET /pending error:', err);
    res.status(500).json({ error: 'Failed to list pending daily reports' });
  }
});

// POST /api/v1/daily-report/submit
// Body: { date: string; aiProvider?: string; aiModel?: string; results: Array<{ conversationId, category, summary }> }
router.post('/submit', async (req: Request, res: Response) => {
  const body = req.body as {
    date?: unknown;
    aiProvider?: unknown;
    aiModel?: unknown;
    results?: unknown;
  };

  if (typeof body.date !== 'string' || !DATE_RE.test(body.date)) {
    res.status(400).json({ error: 'date must be YYYY-MM-DD' });
    return;
  }

  if (body.aiProvider !== undefined && (typeof body.aiProvider !== 'string' || body.aiProvider.length > 100)) {
    res.status(400).json({ error: 'aiProvider must be a string (max 100 chars)' });
    return;
  }

  if (body.aiModel !== undefined && (typeof body.aiModel !== 'string' || body.aiModel.length > 120)) {
    res.status(400).json({ error: 'aiModel must be a string (max 120 chars)' });
    return;
  }

  if (!Array.isArray(body.results) || body.results.length > 2000) {
    res.status(400).json({ error: 'results must be an array (max 2000 items)' });
    return;
  }

  const parsedResults: ExternalDailyAnalysisItem[] = [];
  for (let i = 0; i < body.results.length; i++) {
    const raw = body.results[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      res.status(400).json({ error: `results[${i}] must be an object` });
      return;
    }
    const item = raw as Record<string, unknown>;
    if (
      typeof item['conversationId'] !== 'string' ||
      !item['conversationId'].trim() ||
      typeof item['category'] !== 'string' ||
      typeof item['summary'] !== 'string'
    ) {
      res.status(400).json({
        error: `results[${i}] must include non-empty conversationId, category, and summary strings`,
      });
      return;
    }
    if (
      (item['startedAt'] !== undefined && (typeof item['startedAt'] !== 'string' || item['startedAt'].length > 40)) ||
      (item['endedAt'] !== undefined && (typeof item['endedAt'] !== 'string' || item['endedAt'].length > 40))
    ) {
      res.status(400).json({
        error: `results[${i}].startedAt and endedAt must be strings (max 40 chars)`,
      });
      return;
    }
    parsedResults.push({
      conversationId: item['conversationId'].trim(),
      category: item['category'],
      summary: item['summary'],
      ...(typeof item['startedAt'] === 'string' && item['startedAt'].trim()
        ? { startedAt: item['startedAt'].trim() }
        : {}),
      ...(typeof item['endedAt'] === 'string' && item['endedAt'].trim()
        ? { endedAt: item['endedAt'].trim() }
        : {}),
    });
  }

  try {
    const out = await job.submitExternalResults({
      date: body.date,
      aiProvider: body.aiProvider,
      aiModel: body.aiModel,
      results: parsedResults,
    });
    res.json(out);
  } catch (err) {
    console.error('[DailyReportRoutes] POST /submit error:', err);
    res.status(500).json({ error: 'Failed to submit daily report' });
  }
});

export { router as dailyReportRoutes };
