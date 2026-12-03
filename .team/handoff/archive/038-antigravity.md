## antigravity · task 038 · CLAIMED

- **did:** claimed task 038 - Compute and display per-employee job/case counts on DailyReport and /summaries with clickable employee filtering.
- **files touched:** none yet (claimed: docs/STATUS.md line-kpi-admin/src/app/(dashboard)/summaries/page.tsx line-kpi-admin/src/types/api.ts line-kpi-system/src/api/routes/dailyReportRoutes.ts line-kpi-system/src/jobs/DailyAnalysisJob.ts line-kpi-system/src/models/DailyReport.ts)
- **decided:** none
- **not checked:** nothing has been done yet
- **next:** start at .team/tasks/038-employee-job-count-summary.md

## antigravity · task 038 · DONE

- **did:** Added `jobCount` to `DailyReport.employeeBreakdown`, computed per-employee job counts in both `DailyAnalysisJob.runForDate` and `DailyAnalysisJob.submitExternalResults` (resolving per-issue employees by message timestamp window when split), added fallback `jobCount` aggregation in `GET /api/v1/daily-report`, and added a clickable "งานรายพนักงาน (Job/Case)" panel on `/summaries`.
- **files touched:** line-kpi-system/src/models/DailyReport.ts, line-kpi-system/src/jobs/DailyAnalysisJob.ts, line-kpi-system/src/api/routes/dailyReportRoutes.ts, line-kpi-admin/src/types/api.ts, line-kpi-admin/src/app/(dashboard)/summaries/page.tsx, docs/STATUS.md
- **decided:** Stored `jobCount` in `DailyReport.employeeBreakdown` and enriched missing values dynamically in `GET /api/v1/daily-report` from `DailyIssue`/`Conversation` so existing historical reports display job counts without migration.
- **not checked:** Live MongoDB `DailyIssue`/`Conversation` aggregation for `employeeBreakdown[].jobCount`, `resolveIssueEmployees` timestamp matching against real messages, and live `/summaries` UI chip filtering in a browser.
- **next:** Deploy updated `line-kpi-system` and `line-kpi-admin`, then verify employee job counts and click-to-filter on `/summaries`.
