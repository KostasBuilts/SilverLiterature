# 01 — System Architecture

## Purpose

Define the technical structure of SilverLiterature: how requests flow through the system, how responsibilities are divided between layers, and why the specific technology choices were made. This document is the reference for "where does this code go?"

## Scope

Covers the backend layering (MVC), directory layout, the request lifecycle, and the rationale for each major technology choice. Does not cover business rules (see [02_Business_Requirements.md](02_Business_Requirements.md)) or schema details (see [03_Database_Design.md](03_Database_Design.md)).

## Assumptions

- Node.js LTS (20.x or later).
- MySQL 8.0 or later (required for window functions and CHECK constraint enforcement, both used in reporting queries and schema constraints).
- Single-process deployment initially; horizontal scaling is a future consideration and does not currently drive architectural decisions beyond avoiding in-process state that couldn't be moved to MySQL-backed sessions.

## Architectural Style: Layered MVC

Requests flow strictly in one direction. Each layer may only call the layer directly below it:

```mermaid
flowchart LR
    A[Routes] --> B[Controllers]
    B --> C[Services]
    C --> D[Models / Repositories]
    D --> E[(MySQL)]
```

| Layer | Responsibility | Must NOT do |
|---|---|---|
| **Routes** | Map an HTTP verb + path to a controller function. Attach route-level middleware (auth guard, validation schema, rate limiter). | Contain any business logic or SQL. |
| **Controllers** | Parse/validate request input, call one or more services, shape the HTTP response (render a view or send JSON), map service errors to HTTP status codes. | Contain business rules, run SQL directly, talk to other controllers. |
| **Services** | Own all business logic: the next-issue resolution algorithm, package lifecycle transitions, inventory ledger arithmetic, standing order evaluation. Compose one or more repositories, and wrap multi-step operations in a database transaction. | Know about `req`/`res`, HTTP status codes, or view rendering. |
| **Models / Repositories** | One module per table (or closely related table pair). Own all parameterized SQL for that table. Return plain JS objects. | Contain business rules beyond basic data-shape mapping. |

This means, for example, that "what is the next Watchtower issue household #42 should receive" is business logic that lives in a `packageService`, not in a route handler and not hidden inside a SQL view — it is written once, in JavaScript, where it is unit-testable independent of Express and independent of the database driver (see [09_Testing.md](09_Testing.md)).

## Directory Layout

```
src/
  routes/            # thin route definitions, grouped by resource
    households.routes.js
    publications.routes.js
    shipments.routes.js
    packages.routes.js
    auth.routes.js
    reports.routes.js
  controllers/        # one file per resource, mirrors routes/
    households.controller.js
    ...
  services/           # business logic, one file per bounded concern
    packagePreparation.service.js
    inventoryLedger.service.js
    standingOrder.service.js
    auth.service.js
    audit.service.js
  models/             # one repository per table
    household.repository.js
    publicationIssue.repository.js
    ...
  middleware/
    auth.js           # session/role guards
    validate.js        # express-validator wiring
    errorHandler.js     # centralized error -> HTTP response mapping
    security.js          # helmet/csrf/rate-limit wiring
  db/
    pool.js             # mysql2 promise pool
    migrate.js            # migration runner (see 03_Database_Design.md)
    migrations/            # numbered .sql files
  views/                    # EJS templates
    layouts/
    partials/
    households/
    packages/
    reports/
  public/                     # static assets: CSS, vanilla JS, publication cover images
    css/
    js/
    images/covers/
  config/
    env.js                     # centralized, validated environment variable access
  app.js                        # Express app assembly (middleware order, route mounting)
  server.js                      # process entry point (listen, graceful shutdown)
tests/
  unit/                          # service-layer tests, no DB or HTTP
  integration/                    # route-level tests against a test database
docs/                              # this documentation set
```

## Request Lifecycle

```mermaid
sequenceDiagram
    participant Browser
    participant Express as Express App
    participant MW as Security Middleware<br/>(Helmet, CSRF, Rate Limit, Session)
    participant Route
    participant Ctrl as Controller
    participant Svc as Service
    participant Repo as Repository
    participant DB as MySQL

    Browser->>Express: HTTP request
    Express->>MW: run global middleware chain
    MW->>MW: verify session, attach req.user
    MW->>Route: matched route
    Route->>Route: run route-level validators + auth guard
    Route->>Ctrl: invoke controller
    Ctrl->>Svc: call service method(s)
    Svc->>Repo: call repository method(s)
    Repo->>DB: parameterized SQL
    DB-->>Repo: rows
    Repo-->>Svc: plain objects
    Svc->>Svc: apply business rules,<br/>wrap writes in a transaction
    Svc-->>Ctrl: result or typed error
    Ctrl-->>Browser: rendered EJS view or JSON
```

Errors thrown by services are typed (e.g., `NotFoundError`, `ValidationError`, `ConflictError`) and caught by a single centralized error-handling middleware ([`middleware/errorHandler.js`](07_Development_Guidelines.md)), which maps them to HTTP status codes and renders a generic error page — never a stack trace or raw SQL error (see [06_Security.md](06_Security.md)).

## Technology Stack and Rationale

| Concern | Choice | Rationale |
|---|---|---|
| Runtime | Node.js (LTS) | Required by spec. |
| Web framework | Express.js | Required by spec; thin, unopinionated, well understood. |
| Views | EJS, server-rendered | Required by spec; no SPA framework, no build step, minimal moving parts. |
| Frontend | Vanilla HTML/CSS/JS | Required by spec; keeps the picking-screen UI fast and dependency-free. |
| Database | MySQL 8+ | Required by spec; window functions and generated columns used in reporting and schema design. |
| Data access | Raw `mysql2` promise pool + hand-written repositories | No ORM. Every query is explicit, reviewable, and trivially provable to be parameterized (SQL-injection safety must be visible in code review, not trusted to framework magic). A query builder (Knex) was considered and rejected for the same reason — it adds an abstraction layer without adding a capability the spec requires. |
| Migrations | Numbered `.sql` files + a ~100-line custom runner tracking applied versions in `schema_migrations` | Flyway-style. Every migration is plain SQL, diffable, and reviewable in a PR without needing to understand a migration DSL. |
| Sessions | `express-session` + `express-mysql-session` store | The spec requires a `Sessions` table; storing sessions in MySQL (rather than in-memory) also means the app is horizontally scalable later without a session-affinity requirement. |
| Password hashing | `bcrypt`, cost factor 12 | Required by spec. |
| Security headers | `helmet` | Required by spec. |
| CSRF protection | `csrf-csrf` (double-submit cookie) | `csurf`, the historically common choice, is deprecated and unmaintained; `csrf-csrf` implements the same double-submit-cookie pattern and is actively maintained. |
| Rate limiting | `express-rate-limit` | Required by spec; applied globally and more strictly on `/auth/login`. |
| Input validation | `express-validator` | Declarative, per-route validation chains; keeps validation visible at the route layer rather than scattered through controllers. |
| Operational logging | `winston` | Structured logs to console/file for errors and operational events. Deliberately distinct from the `audit_log` table, which is a business record of user actions, not an operational log. |
| Testing | `node:test` (built-in) + `supertest` for integration tests | No additional test-runner dependency required; `node:test` has been stable since Node 18 and covers everything this project needs (see [09_Testing.md](09_Testing.md)). |

## Configuration and Secrets

All configuration (DB credentials, session secret, cookie signing keys, port, environment name) is read from environment variables via a single [`config/env.js`](07_Development_Guidelines.md) module that validates presence/shape at startup and fails fast with a clear error if anything required is missing. No secret is ever committed to the repository; `.env` is git-ignored and `.env.example` documents every required variable (see [10_Deployment.md](10_Deployment.md)).

## Design Decisions Log

| Decision | Alternative considered | Why rejected |
|---|---|---|
| Hand-written repositories over an ORM | Sequelize, Prisma | Adds abstraction, migration DSL, and query-generation magic that works against the "every query is visibly parameterized SQL" requirement, and against keeping the stack minimal. |
| Plain SQL migrations over a schema-definition tool | Prisma Migrate, Sequelize migrations | Same rationale — a `.sql` file is reviewable by any engineer who knows SQL; a schema DSL is an extra thing to learn. |
| MySQL-backed sessions over in-memory/Redis | `connect-redis`, in-memory store | Spec explicitly calls for a `Sessions` table; avoids introducing Redis as an operational dependency for a single-process deployment. |
| Server-rendered EJS over an SPA | React/Vue + API backend | Spec explicitly excludes SPA frameworks; also a better fit for a tablet-based picking screen that must load instantly and work reliably on a stockroom network. |

## Future Considerations

- A REST API (see [11_Roadmap.md](11_Roadmap.md)) would sit alongside the existing controllers, reusing the same service layer — this is precisely why business logic must never leak into controllers or routes.
- Horizontal scaling would require moving rate-limiter state out of process memory (e.g., to a shared store) — noted here so it isn't forgotten if traffic ever justifies multiple app instances.
- Multi-congregation support (see [03_Database_Design.md](03_Database_Design.md)) is a schema-level concern already accounted for; it would additionally require a congregation-selection step in the auth flow and a `req.congregationId` scoping convention enforced in every repository call.

## Acceptance Criteria

- Every code change can be classified unambiguously into Routes, Controllers, Services, or Models using the table above.
- No SQL string concatenation exists anywhere in the codebase — all queries use `mysql2` placeholders.
- No controller directly requires a repository module — controllers only import services.
