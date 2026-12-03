# Task 037: Split Daily Summaries into 1 Issue = 1 Item

GOAL: Store and display 1 issue per item in DailyIssue (allowing multiple issues per conversationId) across backend, admin /summaries, and MCP submit_daily_report.
MODE: do
FILES: line-kpi-system/src/models/DailyIssue.ts line-kpi-system/src/jobs/prompts/dailyAnalysis.ts line-kpi-system/src/jobs/DailyAnalysisJob.ts line-kpi-system/src/api/routes/dailyReportRoutes.ts line-kpi-admin/src/types/api.ts line-kpi-admin/src/app/(dashboard)/summaries/page.tsx line-kpi-mcp/src/client.ts line-kpi-mcp/src/server.ts line-kpi-mcp/test/daily-report.test.ts docs/STATUS.md
DONE-WHEN: (cd line-kpi-system && npx tsc --noEmit) && (cd line-kpi-admin && npx tsc --noEmit && npm run lint) && (cd line-kpi-mcp && npx tsc --noEmit && npm test) all exit 0

## Notes
- `DailyIssue` stores 1 document per analyzed issue/topic while referencing `conversationId` for chat replay.
- `POST /api/v1/daily-report/submit` and internal `DailyAnalysisJob` accept multiple results sharing the same `conversationId` with optional `startedAt`/`endedAt` (`HH:MM` or ISO 8601).
- `GET /api/v1/daily-report/jobs` and `filter-options` read from `DailyIssue` when present for that date and fall back to `Conversation` when no `DailyIssue` rows exist yet.

## Shared contract
- `POST /api/v1/daily-report/submit` body `results[i]`: `{ conversationId: string, category: string, summary: string, startedAt?: string, endedAt?: string }`
- `POST /api/v1/daily-report/submit` response includes `issueCount: number` alongside `updatedConversations`, `totalConversations`, `ignoredConversationIds`, `report`
