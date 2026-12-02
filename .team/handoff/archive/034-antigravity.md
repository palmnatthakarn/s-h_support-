## antigravity · task 034 · CLAIMED

- **did:** claimed task 034 - Support configurable internal/external daily analysis mode with REST submit endpoint, admin UI controls, and MCP tools.
- **files touched:** none yet (claimed: docs/STATUS.md line-kpi-admin/src/app/(dashboard)/settings/page.tsx line-kpi-admin/src/app/(dashboard)/summaries/page.tsx line-kpi-admin/src/lib/api.ts line-kpi-admin/src/types/api.ts line-kpi-mcp/src/client.ts line-kpi-mcp/src/server.ts line-kpi-mcp/test/daily-report.test.ts line-kpi-system/src/api/routes/configRoutes.ts line-kpi-system/src/api/routes/dailyReportRoutes.ts line-kpi-system/src/jobs/DailyAnalysisJob.ts line-kpi-system/src/jobs/scheduler.ts line-kpi-system/src/models/SystemConfig.ts)
- **decided:** none
- **not checked:** nothing has been done yet
- **next:** start at .team/tasks/034-external-daily-analysis-mode.md

## antigravity · task 034 · DONE

- **did:** Added configurable `jobs.dailyAnalysis.mode` (`internal` | `external`), skipped internal cron and blocked `/trigger` (409) in external mode, added `GET /api/v1/daily-report/mode` and `POST /api/v1/daily-report/submit` with server-side `DailyReport` computation, added Settings mode switch and Summaries external badge/attribution UI, and added 5 daily-report tools + tests in `line-kpi-mcp`.
- **files touched:** line-kpi-system/src/models/SystemConfig.ts, line-kpi-system/src/api/routes/configRoutes.ts, line-kpi-system/src/jobs/scheduler.ts, line-kpi-system/src/jobs/DailyAnalysisJob.ts, line-kpi-system/src/api/routes/dailyReportRoutes.ts, line-kpi-admin/src/types/api.ts, line-kpi-admin/src/lib/api.ts, line-kpi-admin/src/app/(dashboard)/settings/page.tsx, line-kpi-admin/src/app/(dashboard)/summaries/page.tsx, line-kpi-mcp/src/client.ts, line-kpi-mcp/src/server.ts, line-kpi-mcp/test/daily-report.test.ts, line-kpi-mcp/test/mcp-server.test.ts, line-kpi-mcp/test/layer2-queue.test.ts, docs/STATUS.md
- **decided:** Stored `jobs.dailyAnalysis.mode` in `SystemConfig` (default `internal`) and exposed a separate `GET /api/v1/daily-report/mode` endpoint so `/summaries` does not require `settings` permission; external agents submit only `(conversationId, category, summary)` while backend computes all `DailyReport` counts and persists `transcript`.
- **not checked:** Live Express routes and `DailyAnalysisJob.submitExternalResults` against MongoDB; live Next.js browser UI rendering on `/settings` and `/summaries`; live `line-kpi-system` cron execution.
- **next:** Deploy updated `line-kpi-system`, `line-kpi-admin`, and `line-kpi-mcp`, wire `smllinecrm-agent` using the daily-summary handoff, then switch `/settings` daily analysis processor to `Agent ภายนอก`.
