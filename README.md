# Zafira React

Monorepo with a React frontend (Zafira UI kit) and a Node.js backend API.

## Structure

```
frontend/   React + Vite app (Zafira UI components)
backend/    Node.js Express API (PHP integration later)
```

## Setup

```bash
npm run install:all
```

Or install each folder separately:

```bash
cd frontend && npm install
cd ../backend && npm install
```

## Run

From the project root, start both servers with one command:

```bash
npm run dev
```

- Backend: **http://localhost:3000**
- Frontend: **http://localhost:5173**

The frontend proxies `/api/*` requests to the backend.

To run them separately:

```bash
npm run dev:backend
npm run dev:frontend
```

## Build frontend

```bash
npm run build
```

## Legacy parity bug tracker

The [parity tracker](docs/bug-tracker/index.html) lists every confirmed difference from Bainbridge Legacy, grouped by page and by calculation, wiring, route or bug, with open, fix-in-PR and owner-decision status. Open the HTML file in a browser. The data lives in `docs/bug-tracker/issues.json`; edit it and run `node docs/bug-tracker/build.mjs` to regenerate the page. Keep IDs stable. `validate-open-bugs.mjs` and `validate-tc-recap.mjs` re-run the filed reproductions.
