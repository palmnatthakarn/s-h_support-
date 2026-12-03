## antigravity · task 037 · CLAIMED

- **did:** claimed task 037 - Store and display 1 issue per item in DailyIssue (allowing multiple issues per conversationId) across backend, admin /summaries, and MCP submit_daily_report.
- **files touched:** none yet (claimed: docs/STATUS.md line-kpi-admin/src/app/(dashboard)/summaries/page.tsx line-kpi-admin/src/types/api.ts line-kpi-mcp/src/client.ts line-kpi-mcp/src/server.ts line-kpi-mcp/test/daily-report.test.ts line-kpi-system/src/api/routes/dailyReportRoutes.ts line-kpi-system/src/jobs/DailyAnalysisJob.ts line-kpi-system/src/jobs/prompts/dailyAnalysis.ts line-kpi-system/src/models/DailyIssue.ts)
- **decided:** none
- **not checked:** nothing has been done yet
- **next:** start at .team/tasks/037-daily-issues-per-topic.md

## antigravity · task 037 · DONE

- **did:** Added `DailyIssue` model (`1 issue = 1 document`), updated internal `buildDailyAnalysisPrompt` and `DailyAnalysisJob` (both internal and `submitExternalResults`) to store multiple issues per `conversationId` with `startedAt`/`endedAt`, updated `/daily-report/jobs` and `/daily-report/filter-options` to read `DailyIssue` with `Conversation` fallback, updated `/summaries` `JobRow` to fetch messages via `conversationId ?? _id`, and added optional `startedAt`/`endedAt` + `issueCount` to `line-kpi-mcp` `submit_daily_report` and tests.
- **files touched:** line-kpi-system/src/models/DailyIssue.ts, line-kpi-system/src/jobs/prompts/dailyAnalysis.ts, line-kpi-system/src/jobs/DailyAnalysisJob.ts, line-kpi-system/src/api/routes/dailyReportRoutes.ts, line-kpi-admin/src/types/api.ts, line-kpi-admin/src/app/(dashboard)/summaries/page.tsx, line-kpi-mcp/src/client.ts, line-kpi-mcp/src/server.ts, line-kpi-mcp/test/daily-report.test.ts, docs/STATUS.md
- **decided:** Stored per-topic analysis rows in a new `DailyIssue` collection (keeping `Conversation.issueCategory`/`issueSummary` updated with the first issue for compatibility) so `/daily-report/jobs` keeps the exact same row shape plus `conversationId` for expanding chat transcripts.
- **not checked:** Live MongoDB `DailyIssue` writes/queries (`deleteMany`/`insertMany`, `DailyIssue.find`, `DailyIssue.distinct`) and live `/summaries` UI expansion across multi-issue rows in a browser.
- **next:** Deploy updated `line-kpi-system`, `line-kpi-admin`, and `line-kpi-mcp`, and update `smllinecrm-agent` prompt to split multi-topic conversations into 1 issue per entry in `submit_daily_report`.
