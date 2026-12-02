# Task 034: External Daily Analysis Mode

GOAL: Support configurable internal/external daily analysis mode with REST submit endpoint, admin UI controls, and MCP tools.
MODE: do
FILES: line-kpi-system/src/models/SystemConfig.ts line-kpi-system/src/api/routes/configRoutes.ts line-kpi-system/src/jobs/scheduler.ts line-kpi-system/src/jobs/DailyAnalysisJob.ts line-kpi-system/src/api/routes/dailyReportRoutes.ts line-kpi-admin/src/types/api.ts line-kpi-admin/src/lib/api.ts line-kpi-admin/src/app/(dashboard)/settings/page.tsx line-kpi-admin/src/app/(dashboard)/summaries/page.tsx line-kpi-mcp/src/client.ts line-kpi-mcp/src/server.ts line-kpi-mcp/test/daily-report.test.ts line-kpi-mcp/test/mcp-server.test.ts line-kpi-mcp/test/layer2-queue.test.ts docs/STATUS.md
DONE-WHEN: (cd line-kpi-system && npx tsc --noEmit) && (cd line-kpi-admin && npx tsc --noEmit && npm run lint) && (cd line-kpi-mcp && npx tsc --noEmit && npm test) all exit 0

## Notes
- Add `jobs.dailyAnalysis.mode` (`'internal' | 'external'`, default `'internal'`) to `SystemConfig`.
- Skip `DailyAnalysisJob` cron and block `POST /api/v1/daily-report/trigger` (409) when mode is `'external'`.
- Add `GET /api/v1/daily-report/mode` (so `/summaries` does not require `settings` permission) and `POST /api/v1/daily-report/submit` for external agent submissions.
- Expose read/submit daily analysis tools in `line-kpi-mcp` with vitest coverage.

## Shared contract
- `GET /api/v1/daily-report/mode` -> `{ mode: 'internal' | 'external', enabled: boolean }`
- `POST /api/v1/daily-report/submit` body: `{ date: 'YYYY-MM-DD', aiProvider?: string, aiModel?: string, results: [{ conversationId: string, category: string, summary: string }] }`
- `POST /api/v1/daily-report/submit` response: `{ ok: true, date: string, updatedConversations: number, totalConversations: number, ignoredConversationIds: string[], report: DailyReport }`
