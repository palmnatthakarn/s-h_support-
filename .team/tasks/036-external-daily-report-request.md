# Task 036: External Daily Report Re-Summary Request Queue

GOAL: Add on-demand external daily report re-summary request endpoint, /summaries button, and MCP list_pending_daily_reports tool.
MODE: do
FILES: line-kpi-system/src/models/DailyReport.ts line-kpi-system/src/jobs/DailyAnalysisJob.ts line-kpi-system/src/api/routes/dailyReportRoutes.ts line-kpi-admin/src/types/api.ts line-kpi-admin/src/lib/api.ts line-kpi-admin/src/app/(dashboard)/summaries/page.tsx line-kpi-mcp/src/client.ts line-kpi-mcp/src/server.ts line-kpi-mcp/test/daily-report.test.ts line-kpi-mcp/test/mcp-server.test.ts line-kpi-mcp/test/layer2-queue.test.ts docs/STATUS.md
DONE-WHEN: (cd line-kpi-system && npx tsc --noEmit) && (cd line-kpi-admin && npx tsc --noEmit && npm run lint) && (cd line-kpi-mcp && npx tsc --noEmit && npm test) all exit 0

## Notes
- In `external` daily analysis mode, `/summaries` allows queuing a date via `POST /api/v1/daily-report/request` (`status: 'pending'`, `requestedAt`).
- `GET /api/v1/daily-report/pending` and MCP tool `list_pending_daily_reports` expose queued dates ordered by `requestedAt` ascending.
- `DailyAnalysisJob.submitExternalResults` unsets `requestedAt` when marking the report `complete`.

## Shared contract
- `POST /api/v1/daily-report/request` body: `{ date?: 'YYYY-MM-DD' }` -> `{ ok: true, date: string, status: 'pending', requestedAt: string }` (409 if not in external mode)
- `GET /api/v1/daily-report/pending` -> `{ count: number, items: [{ date: 'YYYY-MM-DD', requestedAt: string, generatedAt: string | null }] }`
