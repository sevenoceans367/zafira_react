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

## Team input stored with the artifact

Each person's votes, notes, +1s and attachment ids live in one document, `people/<user id>`, in the artifact's
database. Files are artifact assets; notes store `{id, name, type, size}`. Read them with the ArtifactData tool
before each design round. Only members of the Claude workspace can write; outside and signed-out visitors read
only (platform rule).
