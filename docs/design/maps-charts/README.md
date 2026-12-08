# Maps and dashboards design doc

`index.html` is the team-facing design doc. It is published as a Claude artifact:
https://claude.ai/artifact/5ytGCNXixRMubVeZ4HNxxd. The local file and the artifact are the same file.
Developer details live here, not in the page.

## Folders

- `baseline/` holds screenshots of Zafira today, one set per decision.
- `designs/` holds screenshots of each design round, plus `metrics*.json`.
- `prototypes/` holds the runnable design options. It is a Vite app with its own `package.json`.

## Run the prototypes

```sh
cd docs/design/maps-charts/prototypes
npm install
npm run dev     # every *.html page in this folder is an entry; add ?style=dark to map pages
npm run build   # writes dist/; the chart pages in dist/ are published with the artifact
```

The map pages need network access to the tile providers, so they do not load inside the artifact.
The CARTO key is read from `frontend/pages/internal-user/live-vessel-map/liveVesselMap.constants.js` at build time.

## Retake screenshots

- Baselines: `node docs/design/maps-charts/capture-baselines.mjs --ui <url> --login <file>`. The first run used a local
  stack (UI 5301, API 3101) on the 13337 clone of the `zafira` schema, with Playwright from the bainbridge checkout
  (`PW_MODULE`). The route modal capture uses estimate 39, leg 2, which writes nothing to `port_master`.
- Prototype map data: `node prototypes/scripts/snapshot-data.mjs --db-port 13337` (refuses port 3306).
- Round 1 option shots and measurements: `node prototypes/scripts/capture.mjs`.

## Record map clips

Map tiles do not load inside the artifact, so each map design has short clips in `designs/video/` that the doc's
"Watch it" button plays in turn. After `npm run build`, serve `dist/` and record:

```sh
npx vite preview --port 5413 --strictPort --host 127.0.0.1
PW_MODULE=<bainbridge>/node_modules/playwright/index.js \
FFMPEG=<ms-playwright>/ffmpeg-1013/ffmpeg-win64.exe \
node scripts/record-maps.mjs http://127.0.0.1:5413 m1r2-grey=map-style-grey m2-dot-clusters=map-markers-dot-clusters:markers
```

Modes: default (light then dark), `:light` (no dark style), `:markers` (adds the selected-vessel clip), `:routes`.
Pages: `map-style-*` (map style round 2), `map-markers-*` (vessel icons), `map-routes-*` (route lines).

## Chart and dashboard mockups (C2, C3)

`c2-*.html` (colours and numbers) and `c3-*.html` (six dashboard layouts) are plain JavaScript pages on a small SVG
chart kit (`src/dash-kit.js`), with V5's light tokens and the Harbour dark palette in `src/dash.css`. All numbers come
from one seeded sample set (`src/dash-data.js`), so cards agree with each other. Number styles live in
`src/dash-format.js`; pages take `?theme=dark`, and the C2 pages also take `?colours=` and `?numbers=a|b|c|d`.

Colour sets were checked with the dataviz skill's validator against white and Harbour's `#161d28` card colour.
Screenshots and checks (overflow at 1440/1280/768/390, console errors, a deuteranopia shot, one hover or click state):

```sh
npx vite --port 5332 --strictPort --host 127.0.0.1
PW_MODULE=<bainbridge>/node_modules/playwright/index.js node scripts/capture-c2c3.mjs http://127.0.0.1:5332
```

The "Try it live" buttons open `prototypes/dist/c2-*.html` and `dist/c3-*.html` from the artifact, so run
`npm run build` and publish those pages with the doc.

## Publish the chart pages, never the map pages

Publish only `dist/c2-*.html`, `dist/c3-*.html`, `dist/charts-*.html` and the files they load. The map pages' bundles
contain the CARTO key, so they never go into the artifact. Vite merges the five C2 pages' identical entry scripts, and
their entries then drop out of `dist/.vite/manifest.json`, so list the files by following each built page's
`src`/`href` and its chunks' imports, not from the manifest. Scan every text file in the list for the key first.

## Distance calculator and vessel card mockups (M4, M6)

`map-distance-*.html` are five route popups for Sync on a port leg; `map-card-*.html` are five vessel cards for Vessels
on Water. They share `src/map-distance-kit.js` and `src/map-card-kit.js`. Routes in `data/m4-routes.json` are real
SeaMetrix results taken through the backend's port distance service on the 13337 clone (10 calls); the fleet comes from
`data/maps.json`. Anything made up (speeds, AIS values, TCE and P&L) is marked sample on the page.

```sh
PW_MODULE=<bainbridge>/node_modules/playwright/index.js BASE=http://127.0.0.1:5331 node scripts/capture-m4m6.mjs
node scripts/record-maps.mjs http://127.0.0.1:5413 m4-compare=map-distance-compare:demo m6-anchored=map-card-anchored:demo
```

The `:demo` mode plays the scripted clicks and hovers in `scripts/demo-steps-m4m6.mjs` with a visible cursor.

## Built from the doc

The team's picks for map style, vessel icons and route lines are in PR #99 (`feat/maps-chosen-look`). Its screenshots
are copied into `designs/built/` from the `pr-assets/maps-chosen-look` branch. Each decision's "Being built" block
links the PR and the Razorcrest preview; the preview passcode is never written on the page.

## Team input stored with the artifact

Each person's votes, notes, +1s and attachment ids live in one document, `people/<user id>`, in the artifact's
database. Files are artifact assets; notes store `{id, name, type, size}`. Read them with the ArtifactData tool
before each design round. Only members of the Claude workspace can write; outside and signed-out visitors read
only (platform rule).
