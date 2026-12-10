# Zafira frontend

React + Vite app for Zafira v5. The browser entry is `src/main.jsx`; routes live in `src/App.jsx`.

## Layout

| Path | What lives there |
|------|------------------|
| `src/` | Entry point, router, app-level CSS overrides |
| `pages/` | One folder per area (`internal-user/sopf`, `internal-user/ops`, `internal-user/tc`, `agent`, ...). Pages, their modals, and their calculation helpers with `*.test.js` next to them |
| `components/` | App components shared across pages: internal-user layout and sidebar, auth guard, maps, reports and masters navigation |
| `packages/shared-ui/` | UI kit used everywhere: buttons, page headers, app shell, confirm dialogs, form controls, status badges, theme tokens, global CSS, fonts. Imported as `@bainbridge/shared-ui` |
| `packages/shared-routing/` | Base-path aware URL helpers (`appPath`, Legacy links). Imported as `@bainbridge/shared-routing` |
| `packages/shared-auth/` | Session and login helpers. Imported as `@bainbridge/shared-auth` |
| `services/` | API clients, one file per backend area |
| `hooks/`, `constants/`, `utils/` | Shared hooks, menu and label constants, small helpers |
| `assets/`, `public/` | Images and fonts |

The `@bainbridge/*` aliases are set in `vite.config.js`. Vite proxies `/api` to the backend.

## Commands

```bash
npm run dev      # dev server
npm run build    # production build into dist/
npm test         # unit tests (node --test)
```
