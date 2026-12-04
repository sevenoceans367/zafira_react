# AGENTS.md — Zafira v5 (zafira_react)

Rules for AI coding agents (Codex, Cursor, Claude, Gemini, ...) working in this repo. They come from a review of a week of agent work. Each rule below is here because an agent broke it.

Zafira v5 is a React port of a Legacy PHP shipping-operations app:
- `frontend/`: React + Vite, with shared packages in `frontend/packages/` (`shared-ui`, `shared-auth`, `shared-routing`).
- `backend/`: Express. Vite proxies `/api` to it.

## Source of truth

- Business logic, calculations, labels, ordering, defaults and permissions come from **Bainbridge Legacy PHP**: `internal-user/sopf/`, `dryout/`, `dryin/`, `risk/`, `relet/`, and shared `js/`. Zafira Legacy PHP is a secondary reference. Say which one you followed.
- Port from the screen Legacy actually renders. Open it in a browser; the PHP file you read first may belong to a different screen.
- **Legacy checkouts are read-only.** Never edit Legacy to make it match the port. When Legacy and the port disagree, fix the port. If Legacy itself is wrong, report it and ask.
- Recorded owner decisions, such as the Laytime Tanker rules, are in `docs/OWNER_DECISIONS.md`. The parity bug log is in `docs/bug-tracker/`.

## Scope

- When a mockup or reference HTML exists, it drives the UI. Don't add tabs, cards, rows, fields or buttons that aren't in it or in Legacy.
- Cover every sibling of what you change: Add **and** Edit, every entry point to the screen, Dry / Tanker / Gas.
- An audit means report only. Fixes start when the owner asks for them.
- Reuse `shared-ui` components and the rules in `.cursor/rules/`.

## Data and runtime

- The shared MariaDB on port **3306 is read-only** unless the owner says otherwise for the current task. Agent writes and tests run against a clone DB.
- `backend/.env` is tracked. Don't overwrite it. Pass `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` and `PORT` as environment variables instead; dotenv will not override them.
- `isDbConfigured()` treats host + database + user as configured. An inherited `DB_NAME` can point backend tests at a real database, so check the environment before `npm test`.
- On the owner's laptop, start stacks with `zdev up --db-port <clone> [--lan]` from `D:\Codeit\naki-tools`.

## Checks

```bash
cd frontend && npm test && npm run build
cd backend && npm test        # with DB env pointing at a clone, or unset
```

## Evidence: say which level you reached

Unit tests → build → browser on a clone DB (screenshot of the settled state) → save and reload → preview → production read-only.

- "Done" means the user-visible journey works at the level you name.
- "Shipped" means merged **and** deployed. A draft PR is not shipped.
- Mark each check PASS / FAIL / NOT RUN, and list what you did not check.
- Every UI claim gives the menu path and a URL on the running stack.
- Calculations: show the inputs and the steps with real numbers substituted, as the frontend displays them.

## Pull requests

- Never merge, deploy or force-push without the owner's explicit go-ahead for that PR.
- One logical commit per concern. No AI attribution in commits or PR bodies.
- The diff holds production code and needed docs. Screenshots go on an orphan `pr-assets/<topic>` branch.
- Never rewrite an existing PR body; add a comment.
- Review: one review pass and one fix round. Findings outside the change become follow-ups.
- Don't write to Trello, Linear or Slack unless the owner asks.

The owner's machine also has a `zafira-dev` skill (Claude, Codex, Cursor) with the detailed workflow: worktrees, clone ports, previews, deploy.
