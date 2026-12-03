# Task 038: Employee Job/Case Count on Daily Summary

GOAL: Compute and display per-employee job/case counts on DailyReport and /summaries with clickable employee filtering.
MODE: do
FILES: line-kpi-system/src/models/DailyReport.ts line-kpi-system/src/jobs/DailyAnalysisJob.ts line-kpi-system/src/api/routes/dailyReportRoutes.ts line-kpi-admin/src/types/api.ts line-kpi-admin/src/app/(dashboard)/summaries/page.tsx docs/STATUS.md
DONE-WHEN: (cd line-kpi-system && npx tsc --noEmit) && (cd line-kpi-admin && npx tsc --noEmit && npm run lint) all exit 0

## Notes
- Add `jobCount` to `DailyReport.employeeBreakdown` computed by both `DailyAnalysisJob.runForDate` and `DailyAnalysisJob.submitExternalResults` (counting unique employees per `DailyIssue` / time window).
- `GET /api/v1/daily-report` dynamically enriches `employeeBreakdown[].jobCount` from `DailyIssue` (or `Conversation`) when reading older `DailyReport` docs without stored `jobCount`.
- `/summaries` displays a dedicated "งานรายพนักงาน (Job/Case)" section with clickable employee chips that toggle the `employeeId` filter.
