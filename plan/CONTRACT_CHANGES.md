# Group Payments API — contract changes (WP-B backend, 2026-12-04)

No field in the plan's contract was renamed or removed. Everything below is either an addition or a behaviour the plan left open.

## Additions (safe to ignore)

| Route | Added |
|---|---|
| `GET /`, `/tc`, `/all` | `years` (number[], distinct YEAR(SOA_DATE) over both masters, newest first), `isMgmtUser`, row `vendorCode`. `pageSize` max 500. |
| `GET /lookups` | `defaults: { exchangeCurrency: 'USD', exchangeRate: '1', year }` (Legacy add page preselects USD and rate 1). `GET /new` is kept as an alias of `/lookups`. |
| `GET /{v}/:soaId` | `creator: { id, name }`; per line `exchangeAmount` (actual × rate, 2 dp) and `status` (request row STATUS). |
| `POST /{v}/:soaId/reopen` | Returns `{ ok: true, variant, soaId, status: 0 }`. |

## Behaviour notes the frontend should handle

1. **Currencies** come from Legacy `getCurrencyList()`, which is a fixed array in Bainbridge (EURO, USD, AUD, GBP, INR, AED, JPY, SGD, ZAR, MAD, NZD, with Legacy labels). There is no currency master table behind it. Ids are the Legacy codes (`EURO`, not `EUR`).
2. **Business types (TC)** come from `business_type_master` (STATUS 1). That table is empty on the clone and local DB, so the Legacy `getBusinessTypeList1()` list is returned: 1 Gas, 2 Tanker, 3 Dry Cargo. TC cost lines need `businessType`; without it the list is empty (Legacy reads it from the session and matches nothing when unset).
3. **Create re-checks lines on the server.** Each submitted line is matched to the server's own cost-line list by identity (Spot: comId + costType + nameId + gradeId + port + vendor; TC: comId + tcSlave + mainTcSlave + descId). Hidden fields are taken from the server copy. A line that is no longer offered (already requested by another SOA, or forged) returns **409** with "Line N (...) is no longer available for this vendor; reload the cost lines." Banking id must belong to the vendor (400 otherwise).
4. **PUT needs a payment status.** `paymentStatus` (`payment_hold` | `payment_payable`) is required like the Legacy radio; if omitted, the stored value is used; if neither exists the PUT returns 400 "Please choose Payment Hold or Payment Payable.".
5. **PUT lines are optional per row.** A request row whose `reqId` is not in `lines` keeps its stored values (payment no, actual, remarks, invoice, attachments) but still gets the new status / approvers / exchange / banking, like Legacy. A `reqId` from another SOA returns 400. Per-line `keepAttachments` lists the stored file names to keep (omit the line to keep all its files). Header `keepAttachments` works the same for the master.
6. **Approvers** must be Level 1 users (`approverOptions`); others return 400. When sending back to Level 1 (status 4) with no approvers posted, the stored approvers get the alert.
7. **Error shape** everywhere: `{ message }` with 400 / 403 / 404 / 409 / 501 / 503.
8. **PDF** `GET /{v}/:soaId/pdf` streams Sol's `generateCombinedSoaPayablePdf`; 501 only if that module is missing.

## Fix round 1 (coordinator, after REVIEW-1 and QA batches A-C)

- `selExchangeCurrency` is required on create and PUT and must be one of the Legacy currency ids (400 otherwise). Exchange rate may be blank (stored 0, Legacy) but not negative.
- Malformed `lines` / `approvers` / `keepAttachments` (objects, bad JSON, null entries) → 400. Unexpected server errors return the route's generic message; details go to the server log.
- PUT `keepAttachments` (header) omitted = keep every stored header file; `[]` = remove all. Per line: a line without `keepAttachments` keeps its files.
- PUT returns `{ ok: true, committed: true, soaId, variant }` instead of the detail when the post-commit refresh fails; the client should re-fetch.
- Create runs under a named DB lock: two submits of the same line give 201 + 409. A busy lock gives 503 "please try again".
- SOA numbers: next serial = MAX(SOA_SERIAL_NO) over numbers issued for the current year (SOA_NO LIKE 'SOA-%-YYYY'), so back-dated SOAs no longer free their number.
- Uploaded files are deleted when a request fails or a file is not bound to a stored row. Commas in file names are replaced by spaces.
- PDF requires a session (401 without a token) and is named `Combined_SOA_Payable_<SOA_NO>.pdf`. TC PDF lines use the same description / type / estimate as the open page.
- Workflow: creator Send for Approval with Level 2 users but no Level 1 users goes to 3 (Level 2 pending), not 4.
- Spot OPA description uses the row's stored PORT role.
