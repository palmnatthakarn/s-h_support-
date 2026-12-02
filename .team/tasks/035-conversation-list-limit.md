# Task 035: Optional limit on the conversation list

GOAL: `GET /api/v1/conversations` accepts an optional `limit` query (integer 1-2000, default 200 as before) so the external daily summary agent can fetch every conversation of a day.
MODE: do
FILES: line-kpi-system/src/api/routes/conversationRoutes.ts
DONE-WHEN: `cd line-kpi-system && npx tsc --noEmit` exits 0; against a scratch MongoDB database holding 250 conversations on one date, `GET /api/v1/conversations?date=<d>` returns 200 items, `&limit=2000` returns 250, `&limit=0` and `&limit=abc` return 200.

## Notes
Consumer: `smllinecrm-agent` `office/daily-summary/run.mjs` (task 044 there). Without `limit` the response is unchanged.
