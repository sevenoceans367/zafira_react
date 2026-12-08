# TC Ops worksheet: ship-QA fix round (8-9 Dec 2026)

Clone 13377 `zafira_tcws`, stack 3121/5321, #112 head 50e9bc12 (with #107 53a1b507). Sheet: GOLDEN VIOLET (TC Ops → GV260026 → Worksheet → SHEET 01) and its TC Recap 16. Every GOLDEN VIOLET TC row (COMID 5) was backed up first and restored after; the restore matches the backup exactly. RF MARINA read only. The "before" shots are in `ship-qa-2026-12-08/`.

| File prefix | Item | What it shows |
|---|---|---|
| 01 | 1 | TC Recap 16: a stored team 7 shows "Tankers"; the list has the 9 teams; Fareast picked, saved, and still Fareast after reload. |
| 02 | 2 | The sheet's Date shows the TC's Date (20-11-2026) when the sheet row has the 1970 placeholder; a sheet with its own Date (02-12-2026) keeps it. |
| 03 | 3 | Closed sheet: before (Trip Schedule, Off Hire and Pre-TC date boxes near-white) and after (grey, like every other locked field), 1440 and 390. |
| 04 | 4 | Pre-TC Itinerary with dates typed in (not saved) at 390 / 768 / 1024 / 1440: dates read in full, no sideways scroll. |
| 05 | 5 | TC Out sheet → Add TC In Hire Recap: Business Type "Tankers", Chartering PIC and Ops PIC by name. |
| 06 | 6 | The worksheet field is labelled "Operator *"; with it empty, Save stops with "Select the Operator." |
| 07 | look pass | The empty read-only More Info box has no "Description" placeholder. |
