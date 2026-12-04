# Group Payments evidence

Evidence for the Group Payments (Combined SOA Payable) PR. It was captured on the clone DB 13357 with QA users created only for this check. All banking data shown is synthetic seed data.

| Folder | What |
|---|---|
| `screens/build` | List, Add Payment (Spot, TC) and SOA page per role, desktop 1600 px and phone 390 px |
| `screens/fix-round` | Fixes from review 1 and QA: status labels, Spot-only copy helpers, attachment ellipsis, refetch after PUT, failed PUT |
| `screens/preview` | Razorcrest preview (MySQL 8): list and Add Payment as the preview login, which has no Group Payment rights |
| `pdf` | Spot and TC PDFs (allPdf 90/91 layout) and PNG renders |
| `qa` | QA plan (34 cases) and results for batches A, B and C |
| `review` | Review 1, review 2, the fixes after review 2 with live re-check, and the raw live-check output |
| `plan` | Implementation plan and API contract changes |
