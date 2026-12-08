# TC Ops worksheet: fix round 2 screenshots (8 Dec 2026)

Clone 13377 `zafira_tcws`, stack 3121/5321, head `feat/tc-worksheet-phone-layout` 12d72b3a. Sheet: GOLDEN VIOLET (TC Ops → GV260026 → Worksheet → SHEET 01) and RF MARINA (read only, never saved).

| Folder | What it shows |
|---|---|
| `sizing-before/` | GV worksheet at 390 / 768 / 1024 / 1440 before this round (Charterers' Address cut, 32 px table inputs). |
| `sizing-after/` | GV and RF at the same widths after: no sideways page scroll, 0 cut values at 390-1024, every table control 30 px. At 1440 only the Charterer label and the Address are cut, both with a tooltip. |
| `checks/` | A1: extension Brokerage editable, +66500.00 Nett Rev after reload. A2: rate 0.00 row kept after a second save. A3: EUR-only block keeps Net Hire/Day 6175.00. A4: days-only row shows 0 days in the subtotal. Impossible date: the server's 400 shown in the Error alert (date rewritten in the request, because the date input rolls 31-02 over to 03-03, see `date-input-rolls-31-02-over-1440.png`). |
| `read-only/` | Submitted sheet, View TC In Hire Recap popup: before, 6 dropdowns could change; after, none. |
| `field-audit/` | GV after Save → reload with 62 fields changed, and with X-rate, bunker grades and a full Add Period block. Both were restored afterwards; the DB matched the before-snapshot. |
| `tc-ops-grid/` | TC Ops grid at 1440 / 1024 / 390 (and 1024 scrolled right): page fits, 10 sheet links, none clipped. |

TC Recap (`/internal-user/sopf/time-charter/16/edit`) and calculate (`/16/calculate`) pages at 1440: pixel-identical to main 471827b1 (0 differing pixels, 1440×4118 and 1440×1973). Not stored here.
