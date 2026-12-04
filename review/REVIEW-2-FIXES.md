# Review 2: fixes and live re-check

Commits on `feat/group-payments`: `05a3a97`, `daded00`, `8595c9a` (on top of `e42d96c`, which review 2 covered).
Live checks: `scripts/verify-fix2.mjs` against the running API on 3103 and clone MariaDB 13357. Output is in `scripts/verify-fix2.json`. The checks ran twice, and the second run followed the replay-cleanup fix. Everything they created was deleted afterwards: 20 TC SOAs, their request rows, alerts, recent work and 21 files.

| Finding | Fix | Live result (second run) |
|---|---|---|
| N1 agent role check skipped with different path casing (High) | `api.js` matches `/internal-user` case-insensitively | Not run live: there is no agent user on the clone. Fix checked by reading the code. |
| N2 a successful save deleted a file it references (High) | Cleanup uses the exact stored file names; stored files are marked and skipped by every later cleanup | Create with `attach_file_1[]`: stored and on disk. PUT with `attach_file_77[]`: 2 files, all on disk |
| N3 creates could stall the pool; unclean connection returned (High) | In-process create queue (max 20), check uses the locked connection, destroy on unconfirmed release/rollback | 15 concurrent creates: 15 × 201, slowest 811 ms; list call during the burst 200 in 40 ms; lock free afterwards |
| N4 stored `EUR` blocked edits (High) | Stored code allowed unchanged and shown as an option; new values must be in the Legacy list | Option shown, PUT with `EUR` 200, `XXX` 400 |
| H1 identical retry created two SOAs (High) | `requestKey` per Add form; repeat returns first result (and deletes its own uploads); same key + different input 409 | Two concurrent same-key POSTs: 201/201, same SOA. Changed input with that key: 409. Without a key: two SOAs, as in Legacy |
| N5 null / blank keepAttachments cleared links (Medium) | `parseKeepList`: only arrays of file names; null, blank and bad entries are a 400 | Line keep `null`: 400, both files kept. Blank header keep: 400 |
| N6 duplicate reqId left an unbound file (Medium) | Duplicate reqIds are a 400 | 400 "Line 2 repeats cost line …", 0 new files |
| N7 stale actions after both reloads fail (Medium) | Page clears sent files and actions, shows Reload | Not run live (needs two injected failures). Code change only. |
| N8 TC rows resolved by child id only (Medium) | Expense and OSB lookups also match `TC_SLAVE1ID = TC_SLAVE`; PDF uses only the shared resolver | Existing rows still resolve: 3 of 3 on the clone and 2 of 2 on 3306 (read-only SELECT) |
| N9 storage error leaked the server path (Medium) | Stored name capped at 100 characters; multer errors 400, other storage errors are a generic 500 | 300-character name: 201, stored name 121 characters, display name kept, no path in the response |

Partial items from review 2 that stay open:
- **GP-03:** there is no unique index on SOA_NO. Adding one is a schema change, so it needs owner approval.
- **GP-14:** there are no API- or UI-level lifecycle tests in the repo suites. The live scripts cover those paths.
- **Replay key:** the key is held in memory for 24 hours. It protects a single API process, not several.

Suites after the fixes: backend 269/269, frontend 233/233, frontend build exit 0.
