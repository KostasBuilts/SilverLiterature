# 09 — Testing

## Purpose

Define what must be tested, at what level, and with what tooling — so that the system's most critical logic (inventory arithmetic, next-issue resolution, package lifecycle transitions) is provably correct independent of whether anyone is clicking through the UI.

## Scope

Unit and integration testing strategy, tooling, and the manual testing checklist for UI-affecting changes. Does not cover CI wiring (see [10_Deployment.md](10_Deployment.md)).

## Testing Philosophy

Business logic lives in the service layer (see [01_System_Architecture.md](01_System_Architecture.md)) specifically so it can be tested without Express, without a browser, and without a live database in the common case. If a business rule can only be verified by clicking through the UI, that is treated as a design smell — the rule should be extracted into a testable service function.

## Tooling

| Concern | Tool | Rationale |
|---|---|---|
| Test runner | `node:test` (Node's built-in runner) | Zero additional dependency; stable since Node 18; sufficient for this project's needs. |
| Assertions | `node:assert/strict` | Built-in, no dependency. |
| HTTP integration testing | `supertest` | Drives the real Express app end-to-end over HTTP without a real network socket. |
| Test database | A dedicated MySQL schema (`silverliterature_test`), migrated fresh per test run | Integration tests exercise real SQL, including constraints — a mocked DB layer would not catch a broken foreign key or a wrong `CHECK` constraint. |

## Test Levels

### Unit Tests (`tests/unit/`)

Target: service-layer functions, in isolation, with repositories stubbed/faked. No database, no HTTP.

Required coverage, at minimum:

- **Next-issue resolution algorithm** ([02_Business_Requirements.md](02_Business_Requirements.md)): given a set of shipment history and package history fixtures, verify the exact issue selected, including the "never skip ahead" case (August delivered, September/October/November in stock → September is selected) and the "nothing due" case.
- **Inventory ledger arithmetic**: verify `SUM(quantity_delta)` semantics and the sign convention table in [03_Database_Design.md](03_Database_Design.md) for every transaction type.
- **Package lifecycle transitions**: every valid transition succeeds; every invalid transition (e.g., `Delivered` → `Prepared`) throws `ConflictError` / `InvalidStateTransition`.
- **Standing order uniqueness**: attempting to create a second active standing order for the same household+publication is rejected at the service layer (in addition to the database-level generated-column constraint — both layers are tested, since the DB constraint is the source of truth but the service should fail cleanly with a typed error, not a raw DB error).

### Integration Tests (`tests/integration/`)

Target: full request lifecycle through `supertest`, against the real test database, covering auth/authorization and the interaction between layers.

Required coverage, at minimum:

- Auth: login success/failure, lockout after repeated failures, session cookie attributes.
- Authorization: an `assistant` account is rejected (`403`) from admin-only routes.
- The package preparation flow end-to-end: GET the prep screen data, POST to prepare, verify the resulting `packages`/`package_items`/`inventory_transactions` rows.
- The `409 ALREADY_PREPARED` race condition: two concurrent prepare requests for the same household+issue, verifying exactly one succeeds.
- Input validation: malformed input on a representative route from each resource returns `400` with field-level errors, never a `500`.
- SQL injection probe: a representative text field (e.g., household notes) accepts a string containing SQL metacharacters and stores/returns it literally, proving parameterization (see [06_Security.md](06_Security.md)).

## What Does Not Need Automated Test Coverage (Initially)

- Pure view-rendering/CSS/layout — verified manually (see checklist below) and, if it becomes an issue, could later be covered by a lightweight visual/DOM smoke test, not a priority for this release.
- Admin settings CRUD — low business risk, straightforward CRUD, covered by manual testing initially.

## Manual Testing Checklist (UI-Affecting Changes)

Before requesting review on a PR that changes any page:

- [ ] Verified on a tablet-sized viewport (or resized desktop browser to ~1024×768) as well as full desktop width.
- [ ] All interactive controls reachable via keyboard.
- [ ] Status indicators use text/icon, not color alone (see [05_UI_UX_Guidelines.md](05_UI_UX_Guidelines.md)).
- [ ] No console errors in the browser dev tools.
- [ ] The golden path for the changed page works end-to-end against a real (test) database, not just against a mocked state.
- [ ] At least one edge case exercised (empty list, insufficient stock, a failed delivery retry, etc., as relevant to the change).

## CI Gate

All unit and integration tests, plus lint, must pass before a PR can be merged (see [10_Deployment.md](10_Deployment.md) for the CI pipeline definition).

## Acceptance Criteria

- The next-issue resolution algorithm has unit tests covering: no shipments yet, partially delivered, fully caught up, and the "arrival of newer issues doesn't skip ahead" case explicitly.
- Every service-layer typed error has at least one test asserting it's thrown under the right condition.
- `npm test` runs the full unit + integration suite in one command and exits non-zero on any failure.

## Future Considerations

- If a REST API is added ([11_Roadmap.md](11_Roadmap.md)), its integration tests reuse the same `supertest` approach against the new route layer, exercising the same underlying services already covered by unit tests.
