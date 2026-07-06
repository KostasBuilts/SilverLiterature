# 10 — Deployment

## Purpose

Define how SilverLiterature is configured, migrated, run, and backed up in each environment, so operating it doesn't depend on undocumented knowledge held by whoever last deployed it.

## Scope

Environment configuration, migration execution, process management, CI pipeline, and backup considerations. Does not cover application architecture (see [01_System_Architecture.md](01_System_Architecture.md)) or schema (see [03_Database_Design.md](03_Database_Design.md)).

## Environments

| Environment | Purpose |
|---|---|
| `development` | Local engineer machines |
| `test` | CI pipeline, ephemeral |
| `production` | The congregation's live system |

## Environment Variables

All configuration is read via [`config/env.js`](01_System_Architecture.md) at startup; the process refuses to start if a required variable is missing. `.env.example` in the repository root documents every variable with a placeholder value; `.env` itself is git-ignored and never committed.

| Variable | Required | Description |
|---|---|---|
| `NODE_ENV` | yes | `development` \| `test` \| `production` |
| `PORT` | yes | HTTP listen port |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | yes | MySQL connection |
| `SESSION_SECRET` | yes | Signs the session cookie; a long, random value, unique per environment |
| `COOKIE_SECURE` | yes in production | Forces `Secure` cookie attribute; may be `false` only for local HTTP development |
| `BCRYPT_COST_FACTOR` | no (default `12`) | Never set below `12` (see [06_Security.md](06_Security.md)) |
| `LOG_LEVEL` | no (default `info`) | `winston` log verbosity |

## Migrations

Migrations are plain `.sql` files under `src/db/migrations/`, applied via:

```bash
node src/db/migrate.js
```

The runner connects using the same `DB_*` environment variables as the app, checks `schema_migrations` for already-applied versions, and applies any new ones in ascending order, each inside its own transaction. Migrations are run:

- Manually by an engineer in `development`.
- Automatically as a pre-start step in `test` (CI) and `production` deploys — the app process does not start until migrations succeed.

There is no automated rollback; a bad migration is corrected by a new forward migration (consistent with the "never rewrite history" principle applied to the transactional tables themselves — see [03_Database_Design.md](03_Database_Design.md)).

## Process Management

- `production` runs the Node process under a supervisor (e.g., `systemd` or a process manager such as `pm2`) configured to restart on crash and on boot.
- Graceful shutdown: `server.js` listens for `SIGTERM`, stops accepting new connections, allows in-flight requests to complete, closes the MySQL pool, then exits — so a deploy never abruptly cuts off an in-progress package preparation.
- The application is single-process for this release (see [01_System_Architecture.md](01_System_Architecture.md) on session-store scaling implications if this changes).

## CI Pipeline

On every PR and on merge to `main`:

1. Install dependencies (`npm ci`).
2. Lint (`eslint`) and format-check (`prettier --check`).
3. `npm audit` (dependency vulnerability check) — findings are triaged, not silently ignored.
4. Provision a throwaway MySQL instance, run migrations against it.
5. Run the full test suite (`npm test` — unit + integration, see [09_Testing.md](09_Testing.md)).
6. On merge to `main` only: build/tag a deployable artifact.

A PR cannot merge unless all of the above pass (see [08_Git_Workflow.md](08_Git_Workflow.md)).

## Backup Strategy

- **Database**: scheduled `mysqldump` (or MySQL-native backup tooling) on a daily cadence at minimum, retained for a rolling window (e.g., 30 days), stored off the application host.
- **Restore drill**: a restore procedure should be exercised periodically (not just written down and never run) — tracked as an operational task, not a one-time setup step.
- **Application code**: recoverable from version control at any commit; no separate code backup needed.
- Backup credentials/destinations are themselves treated as secrets per [06_Security.md](06_Security.md).

## Acceptance Criteria

- A fresh `production`-like environment can go from an empty MySQL database to a running application via: set environment variables → run migrations → start the process, with no manual SQL required.
- CI blocks merge on any lint, audit, or test failure.
- A documented, periodically-tested restore procedure exists before real congregation data is stored in the system.

## Future Considerations

- Automatic backup scheduling as an in-app feature (rather than an external cron/ops job) is listed in [11_Roadmap.md](11_Roadmap.md) as a future feature — the manual/external approach above is sufficient for the initial release.
- If the app is ever split across multiple instances, session storage (already MySQL-backed, see [06_Security.md](06_Security.md)) requires no change, but the rate limiter's in-memory state would need to move to a shared store.
