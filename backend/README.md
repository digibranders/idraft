# checknext.io backend

FastAPI API and Taskiq worker. Architecture: `docs/adr/ADR-022-python-backend-simplified-platform.md`.

## Requirements

Python 3.13, [uv](https://docs.astral.sh/uv/), and Docker. The tests start PostgreSQL 18 and Redis 8 containers, so the `docker` command must be on the PATH.

## Run locally

Start PostgreSQL and Redis (loopback ports 54329 and 63799, so they do not collide with a local install):

```bash
docker compose -f ../infra/compose/docker-compose.dev.yml up -d --wait
```

The first start runs `infra/compose/postgres/initdb/10-roles.sh`, which creates the four database roles. It is the same script production uses.

Create the local settings files (the API connects as `app_api`, migrations run as `migrator`):

```bash
cp .env.example .env && cp .env.migrator.example .env.migrator
```

Apply the migrations:

```bash
uv run --env-file .env.migrator python -m idraft.db.migrate
```

Start the API with reload:

```bash
uv run --env-file .env uvicorn idraft.api.main:create_app --factory --reload --no-access-log --port 8000
```

`http://127.0.0.1:8000/api/readyz` returns `200` when PostgreSQL, Redis and the schema are in place.

### Collecting real data locally

The dev stack also starts `objects`, an S3 API that stands in for R2 (port 17070, development keys). With it and your DataForSEO credentials the worker collects real keyword metrics and rankings:

1. Make the bucket once (`seo-raw`, any S3 client; the keys are in `docker-compose.dev.yml`).
2. Put these in the worker's and the API's env files, next to `DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD` (the worker needs them; the API needs the `R2_RAW_*` ones to read raw answers):

   ```
   R2_RAW_ENDPOINT=http://127.0.0.1:17070
   R2_RAW_BUCKET=seo-raw
   R2_RAW_ACCESS_KEY_ID=dev-access-key
   R2_RAW_SECRET_ACCESS_KEY=dev-secret-key-for-raw-storage
   ```

3. Load DataForSEO's location list once (free): `uv run --env-file .env.worker python -m idraft.worker.sync_locations`.
4. Start the worker: `uv run --env-file .env.worker python -m idraft.worker`.

A new tracked keyword is then checked within a minute or two: its metrics (about $0.0005 a keyword) and its first rank check (about $0.0018 a keyword at depth 20). `APP_ORIGIN` must be the origin the web app is served from, or every `POST` is `403 origin_not_allowed`.

### Signing in locally

Registration is by invitation (`REGISTRATION=invited`, the default), so the first account is made by hand. The command connects as `migrator` and asks for a password of at least 12 characters:

```bash
uv run --env-file .env.migrator python -m idraft.cli create-operator --email you@example.com --name "Your Name"
```

That account is a verified platform operator and can sign in at `POST /api/v1/auth/sign-in`. The command checks the password's length but not the breached-password list (it makes no network calls), and it never changes an account that already exists. To let anyone register instead, start the API with `REGISTRATION=open`.

The operator then signs in, creates the first workspace, invites people and adds projects. The first command fills the cookie jar:

```bash
curl -c jar -H 'Origin: http://localhost:3000' -H 'Content-Type: application/json' \
  -d '{"email": "you@example.com", "password": "<your password>"}' http://localhost:8000/api/v1/auth/sign-in
curl -b jar -H 'Origin: http://localhost:3000' -H 'Content-Type: application/json' \
  -d '{"name": "Acme", "slug": "acme", "timezone": "Asia/Kolkata"}' http://localhost:8000/api/v1/workspaces
curl -b jar -H 'Origin: http://localhost:3000' -H 'Content-Type: application/json' \
  -d '{"email": "colleague@example.com", "role": "editor"}' http://localhost:8000/api/v1/workspaces/<workspace_id>/invitations
curl -b jar -H 'Origin: http://localhost:3000' -H 'Content-Type: application/json' \
  -d '{"name": "example.com", "slug": "example-com"}' http://localhost:8000/api/v1/workspaces/<workspace_id>/projects
```

While registration is by invitation only an operator can create a workspace. The invited person opens the emailed link, registers with its token, signs in and accepts (`POST /api/v1/invitations/accept`).

Emails are not sent in local development. The console sender prints each message, link included, to the API's stderr. It is refused unless `APP_ORIGIN` is a local address, so it cannot be left on by accident on a server.

Two things to know when calling the API by hand:

- Every `POST`, `PUT`, `PATCH` and `DELETE` needs the header `Origin: http://localhost:3000` (the value of `APP_ORIGIN`). Without it the answer is `403 origin_not_allowed`.
- The session cookie is `Secure`. Chrome and Firefox accept it over `http://localhost`; Safari does not, so use one of those two or put HTTPS in front.

## Checks

One script runs every gate CI runs (ruff, format, mypy, import contracts, tests with coverage) and stops at the first failure:

```bash
./check.sh
```

The tests start PostgreSQL 18, Redis 8 and an S3 server (versitygw, which checks request signatures as R2 does) in containers, so Docker must be running.

## Providers and raw storage

The worker calls DataForSEO only when `DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD` are set, and then raw storage must be set too (`R2_RAW_ENDPOINT`, `R2_RAW_ACCESS_KEY_ID`, `R2_RAW_SECRET_ACCESS_KEY`, `R2_RAW_BUCKET`): the worker refuses to start with credentials and no bucket. Without credentials it registers no provider and sends nothing. The API sends no tasks, so it starts from an env file that has the credentials and no bucket. Each installation sharing a DataForSEO account needs its own `INSTALLATION_ID` (`prod` in production): it is part of every task's tag, so one installation never takes another's results.

`RESOLVE_UNKNOWN_SUBMISSIONS` stays off until spike S-01 confirms that DataForSEO's `id_list` returns our tags. With it off, a submission whose answer was lost ends after 72 hours and is charged its estimate; with it on, it is looked for once it is 15 minutes old, within one reconciler pass (5 minutes) of that.

`CRAWLS_ENABLED` (default `false`) switches on site crawls for the internal link tracker: the `crawl` tick, which posts queued crawls (DataForSEO charges On-Page when a task is posted, by the page ceiling), starts the weekly crawls of projects with a website and reads finished ones, and the `crawl_ingest` job. With it off the worker registers neither, so no crawl is queued, posted or read, whatever the credentials. Turn it on only once the adapter's payloads are checked against the real API and the cost estimate against the invoice. Ingest itself never posts and never spends.

No test calls the real API: the adapter's tests answer from synthetic fixtures in `tests/fixtures/dataforseo/`, which the spikes replace with captured answers.

### Locations

The locations a project and its keywords can target come from DataForSEO's free list, synced by the worker on the 2nd of each month at 03:00 UTC. A location the list no longer has is deactivated, not deleted, and a list less than half as long as what is active deactivates nothing. Without credentials there is nothing to sync and the list stays empty. The command runs with the worker's settings (`cp .env.worker.example .env.worker`; it connects as `app_worker`). To sync once now from DataForSEO, which needs the credentials and the bucket in `.env.worker`:

```bash
uv run --env-file .env.worker python -m idraft.worker.sync_locations
```

That calls the DataForSEO account. A local database can be filled without credentials or network from the synthetic sample (nine countries, regions and cities):

```bash
uv run --env-file .env.worker python -m idraft.worker.sync_locations --from-file tests/fixtures/dataforseo/locations.json
```

## The image

`smoke.sh` runs a built image the way production does: it migrates a fresh PostgreSQL 18 with only `DATABASE_URL` set, starts the API and requires `/api/readyz` to answer 200 as uid 10001, then starts the worker as `app_worker`, requires its heartbeat to be fresh by the container's own healthcheck, and requires SIGTERM to stop it with exit code 0. CI runs it on every change.

```bash
docker build --target api -t idraft-api:dev . && ./smoke.sh idraft-api:dev
```

## Layout

| Package | Holds | Rule (enforced by import-linter) |
|---|---|---|
| `idraft.api` | FastAPI app, routers, error responses | entrypoint |
| `idraft.worker` | Taskiq tasks and scheduler ticks | entrypoint |
| `idraft.domain` | metrics, rank derivation, statistics | pure: no internal imports, no I/O |
| `idraft.extraction` | canonicalizer, matchers, parsers | pure: no internal imports, no I/O |
| `idraft.providers` | provider adapters | never imports the database layer |
| `idraft.collectors` | planners, submitters, fetchers, ingesters | owns persistence |
| `idraft.db` | engine, sessions, migrations | never imports the entrypoints |
| `idraft.storage` | object storage, raw payloads | never imports the entrypoints |
| `idraft.config` | settings, logging, Sentry | never imports the entrypoints |

## Migrations

Revisions live in `src/idraft/db/migrations/versions/` and are written as SQL in `op.execute(...)`. Create one with:

```bash
uv run --env-file .env.migrator alembic revision --rev-id 0005 -m "describe the change"
```

Revision ids are sequential (`0001`, `0002`, ...) so the history reads in order. The migrator takes a PostgreSQL advisory lock, so two running at once queue instead of colliding.

The version table is `ops.alembic_version`. `/api/readyz` reports `migrations: false` until the database is at the revision the running build expects.

### Backward-compatible migrations and rollback

Production rollback is one command: `infra/deploy.sh --rollback`. Rollback reverts the application containers (`api`, `worker`, `web`) to the previous release while leaving the database intact. Because migrations are forward-only, every migration must remain backward compatible with the previous application release (expand then contract pattern):

1. **Expand first:** add new columns as nullable or with defaults, create new tables, add new indexes concurrently.
2. **Deploy code:** ship application code that reads and writes both the old and new structures.
3. **Contract later:** in a subsequent release, migrate existing data, drop old columns, or add not-null constraints after the old code is no longer running.

Never drop a column, rename a column, or add a non-default NOT NULL constraint in the same release where code stops using it.

## Database roles and tenant isolation

| Role | Used by | Notes |
|---|---|---|
| `migrator` | migrations | Owns every schema and table. Not a superuser |
| `app_api` | the API | Subject to row-level security: it sees only the workspace set on the transaction |
| `app_worker` | the worker | Reads across workspaces; never reachable from a request |
| `backup` | `pg_dump` | Read-only |

Code that touches tenant data opens its transaction with `workspace_transaction(sessions, workspace_id)` from `idraft.db.engine`. A transaction that does not is shown no tenant rows. `user_transaction(sessions, user_id)` is for the few requests that run before a workspace is chosen: it shows a user their own memberships and workspaces, nothing else.

A new table with a `workspace_id` column needs `tenant_isolation(...)` and `grants(...)` from `idraft.db.ddl` in its revision. Two tests fail until it has them: the catalog check in `tests/db/test_rls.py` and the grant matrix in `tests/db/test_grants.py`.

Grants are least privilege. Give a role `UPDATE` on a whole table only when it may change every column; otherwise use `column_grant(...)` for the columns it changes. The worker bypasses row-level security, so it never gets `UPDATE` on `workspace_id`, `project_id` or an identity column. When a route or job needs a new privilege, add it in the same revision as the code, update the matrix in `tests/db/test_grants.py` and the table in `docs/04-data-model.md` section 13.1. Row-level security does not stop SQL injection (the workspace setting can be set by any SQL the API runs), so application code never builds SQL from strings; ruff rule `S608` fails the build on it.

## API contract

`openapi/v1.json` is generated from the code and committed; a test fails when it drifts. Regenerate it with:

```bash
uv run python -m idraft.api.openapi > openapi/v1.json
```

Request bodies under `/api/` are limited to 1 MB (`413 payload_too_large`), checked before they are parsed (`idraft.api.body_limit`). Put a reverse proxy's limit at least as high.

## Logs

Every line on stdout is one JSON object (`ts`, `level`, `msg`, `service`, `version`, plus context such as `request_id`), including the lines of uvicorn, SQLAlchemy and Alembic. Keys that name a credential (`password`, `session_token`, `authorization`, `DATAFORSEO_*`, ...) are redacted at any depth, in dicts, header lists, models and dataclasses. Request lines carry the route template, never the raw URL. Database errors name the statement and never its bound values. Sentry receives no request bodies, cookies, query strings or frame locals.
