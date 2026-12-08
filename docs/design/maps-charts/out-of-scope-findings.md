# Out-of-scope findings

Things noticed while working on the design doc that this branch does not fix.

| Found | What | Where | Status |
| --- | --- | --- | --- |
| 8 Dec 2026 | Today's contract tab colours fail a colour-blind check: COA purple and Period blue are too close (ΔE 5.9 under deuteranopia), and the TC teal is below the chroma floor. | Commercial Performance tabs, `vc/VcDashboardPage.jsx` | Shown in the C2 vote; no product change made. |
| 8 Dec 2026 | Vite merges the five C2 pages' identical entry scripts, and their entries drop out of `dist/.vite/manifest.json`. A manifest-based publish list misses them. | `prototypes/` build | Worked around: the publish list follows built HTML and imports. See README. |
| 8 Dec 2026 | In the recommended vessel card (M6 A), TCE and P&L lose their green and red under deuteranopia; only the minus sign carries the meaning. | `prototypes/src/map-card-kit.js` | Noted in the round's technical details; fix when it is built. |
| 8 Dec 2026 | Phone width and colour-blind checks ran only on the recommended M4 and M6 options. At 390 px the M4 B table scrolls sideways and the M6 A card covers most of the map. | M4 and M6 round 1 | Not checked for the other eight options. |
