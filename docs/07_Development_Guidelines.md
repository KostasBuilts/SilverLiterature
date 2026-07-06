# 07 — Development Guidelines

## Purpose

Define the coding standards and module boundaries that keep SilverLiterature maintainable as it grows and as engineers rotate on and off the project. These rules exist to make the codebase predictable: an engineer should be able to guess where a piece of logic lives before searching for it.

## Scope

Backend and shared conventions. Frontend-specific (EJS/vanilla JS) conventions are in [Junior_Engineer/06_Frontend_Implementation.md](Junior_Engineer/06_Frontend_Implementation.md); this document covers the conventions that apply everywhere.

## Layering Rules (restated from 01_System_Architecture.md, enforced here as a standard)

1. **Routes** contain only: path, HTTP verb, middleware (auth guard, validators), and a single call into a controller function. No `if` statements beyond middleware wiring.
2. **Controllers** parse `req`, call one or more service methods, and shape the response (`res.render` or `res.json`). A controller function should be readable top-to-bottom in under ~20 lines; if it's growing, logic belongs in a service.
3. **Services** contain all business logic and own transaction boundaries (`BEGIN`/`COMMIT`/`ROLLBACK` for any multi-step write). A service function never imports `express` types.
4. **Models/Repositories** contain all SQL for one table (or a tightly-coupled pair, e.g., `packages` + `package_items`). A repository function takes plain arguments and returns plain objects/arrays — never a framework request/response object.

## Naming Conventions

| Item | Convention | Example |
|---|---|---|
| Files | `camelCase.layer.js` | `packagePreparation.service.js`, `household.repository.js` |
| Service functions | verb-first, describes the business action | `resolveNextIssues()`, `preparePackage()`, `deactivateStandingOrder()` |
| Repository functions | CRUD-shaped, describes the query | `findById()`, `findActiveByHousehold()`, `insert()`, `updateStatus()` |
| SQL columns/tables | `snake_case`, matches [03_Database_Design.md](03_Database_Design.md) exactly | `household_id`, `publication_issues` |
| JS variables/objects | `camelCase`, matches column meaning (`householdId` for `household_id`) | — |
| Typed errors | `PascalCase`, suffixed `Error` | `NotFoundError`, `ConflictError`, `ValidationError` |

## Error Handling

- Services throw typed errors (`NotFoundError`, `ValidationError`, `ConflictError`, etc., defined once in `src/errors.js`) rather than returning `null`/`false`/ad hoc error objects — this keeps controller logic to a single `try { ... } catch (err) { next(err) }` pattern, with all HTTP-status mapping centralized in `middleware/errorHandler.js` (see [01_System_Architecture.md](01_System_Architecture.md) and [06_Security.md](06_Security.md) for why errors are never surfaced raw to clients).
- A repository never catches an error to hide it; only a service decides what an underlying failure means for the business operation.

## Database Access Rules

- Every query is parameterized (`?` placeholders via `mysql2`). No exceptions, no "this one's safe because..." — see [06_Security.md](06_Security.md).
- Multi-statement writes (e.g., creating a package + its items + its inventory transactions) always run inside an explicit transaction obtained from the connection pool, committed only after every statement succeeds, rolled back on any failure.
- No repository function accepts a raw SQL fragment from a caller — query shape is fixed inside the repository; callers pass only data values.

## Code Style

- `async`/`await` throughout; no mixing with raw `.then()` chains or callback-style APIs.
- Small functions: if a function needs a comment to explain "step 1, step 2, step 3," it should usually be three named functions instead.
- No duplicated logic: if the same query or business rule is needed in two places, it belongs in one shared repository/service function, not copy-pasted.
- Comments explain **why**, not **what** — see the project-wide rule that a well-named function doesn't need a comment restating its name. Business-rule comments should reference [02_Business_Requirements.md](02_Business_Requirements.md) rather than re-explaining the rule inline.
- Formatting is enforced by Prettier (default config) and linting by ESLint (`eslint:recommended` + `eslint-plugin-node`); both run in CI (see [10_Deployment.md](10_Deployment.md)) and must pass before merge.

## Example: Adding a New Business Operation

Adding "cancel a package" end to end touches exactly these files, in this order:

1. `src/models/package.repository.js` — add `updateStatus(packageId, status, fields)` if it doesn't already generically support this.
2. `src/services/packagePreparation.service.js` — add `cancelPackage(packageId, userId)`: validates current status is `prepared` or `delivery_failed` (else throws `ConflictError`), opens a transaction, updates package status, writes one `package_cancelled` inventory transaction per item via `inventoryLedger.service.js`, writes an `audit_log` entry, commits.
3. `src/controllers/packages.controller.js` — add `cancel(req, res, next)`, calling the service and responding `204` or the JSON envelope.
4. `src/routes/packages.routes.js` — add `POST /api/packages/:id/cancel`, with the `assistant` auth guard.
5. `tests/unit/packagePreparation.service.test.js` — unit test the new service method against a stubbed repository (see [09_Testing.md](09_Testing.md)).
6. `docs/04_API_Design.md` — already documents this route; update only if behavior changes from what's documented.

## Acceptance Criteria

- Any reviewer can locate the business rule for a given behavior by checking exactly one service file, never by searching across controllers.
- ESLint and Prettier run clean on every file touched by a PR.
- No PR introduces a second code path that duplicates an existing repository query or service rule.

## Future Considerations

- If the codebase grows enough to warrant splitting into multiple deployable services, the existing Routes→Controllers→Services→Models boundary is exactly the seam along which that split would happen — another reason the boundary is enforced strictly now.
