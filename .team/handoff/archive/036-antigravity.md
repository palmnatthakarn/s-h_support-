## antigravity · task 036 · CLAIMED

- **did:** claimed task 036 - Add on-demand external daily report re-summary request endpoint, /summaries button, and MCP list_pending_daily_reports tool.
- **files touched:** none yet (claimed: docs/STATUS.md line-kpi-admin/src/app/(dashboard)/summaries/page.tsx line-kpi-admin/src/lib/api.ts line-kpi-admin/src/types/api.ts line-kpi-mcp/src/client.ts line-kpi-mcp/src/server.ts line-kpi-mcp/test/daily-report.test.ts line-kpi-mcp/test/layer2-queue.test.ts line-kpi-mcp/test/mcp-server.test.ts line-kpi-system/src/api/routes/dailyReportRoutes.ts line-kpi-system/src/jobs/DailyAnalysisJob.ts line-kpi-system/src/models/DailyReport.ts)
- **decided:** none
- **not checked:** nothing has been done yet
- **next:** start at .team/tasks/036-external-daily-report-request.md

## antigravity · task 036 · DONE

- **did:** Added `requestedAt` to `DailyReport`, unset `requestedAt` in `DailyAnalysisJob.submitExternalResults`, added `POST /api/v1/daily-report/request` and `GET /api/v1/daily-report/pending`, added the "ขอสรุปใหม่" button on `/summaries` in `external` mode, and added `list_pending_daily_reports` MCP tool + vitest coverage.
- **files touched:** line-kpi-system/src/models/DailyReport.ts, line-kpi-system/src/jobs/DailyAnalysisJob.ts, line-kpi-system/src/api/routes/dailyReportRoutes.ts, line-kpi-admin/src/types/api.ts, line-kpi-admin/src/lib/api.ts, line-kpi-admin/src/app/(dashboard)/summaries/page.tsx, line-kpi-mcp/src/client.ts, line-kpi-mcp/src/server.ts, line-kpi-mcp/test/daily-report.test.ts, line-kpi-mcp/test/mcp-server.test.ts, line-kpi-mcp/test/layer2-queue.test.ts, docs/STATUS.md
- **decided:** Reused `DailyReport` (`status: 'pending'` + `requestedAt`) as the external re-summary request queue instead of adding a new MongoDB collection; `submitExternalResults` unsets `requestedAt` on completion.
- **not checked:** Live Express routes and `DailyReport` MongoDB queries (`POST /request`, `GET /pending`, `POST /submit` `$unset`); live Next.js browser UI rendering for the "ขอสรุปใหม่" button on `/summaries`.
- **next:** Deploy updated `line-kpi-system`, `line-kpi-admin`, and `line-kpi-mcp`, and update `smllinecrm-agent` to poll `list_pending_daily_reports` (`GET /api/v1/daily-report/pending`).
