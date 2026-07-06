# 04 — API Design

## Purpose

Define the server-rendered route surface: what endpoints exist, what they expect, what they return, and the conventions that make the API surface predictable across resources. Although SilverLiterature is server-rendered (not a JSON API product), it is documented with the same rigor an API would be, because (a) most routes have a JSON variant used by the picking screen's vanilla JS for partial updates, and (b) a future REST API ([11_Roadmap.md](11_Roadmap.md)) will reuse this exact route/service structure.

## Scope

Route inventory grouped by resource, request/response conventions, authentication/authorization requirements per route, and the package-preparation flow in detail (the system's most important interaction). Business rules referenced here are defined once in [02_Business_Requirements.md](02_Business_Requirements.md).

## Conventions

- **Response format**: full page routes return rendered EJS HTML. Routes suffixed with `/api/...` or called via `fetch` from picking-screen JS return `application/json`.
- **Success envelope** (JSON routes): `{ "data": ... }`.
- **Error envelope** (JSON routes): `{ "error": { "code": "STANDING_ORDER_NOT_FOUND", "message": "..." } }`. HTML routes render a themed error page with the same message, never a raw stack trace or SQL error (see [06_Security.md](06_Security.md)).
- **Status codes**: `200` success, `201` created, `204` no content (state-change with no body), `400` validation error, `401` not authenticated, `403` not authorized, `404` not found, `409` conflict (e.g., attempting to prepare a package for an issue already covered by an open package), `500` unexpected server error.
- **Authorization**: every route below is annotated `[assistant]` or `[admin]`. `[assistant]` routes are accessible to both the `assistant` and `admin` roles; `[admin]`-only routes are restricted further (user management, settings).
- **Pagination**: list endpoints accept `?page=&pageSize=` (default `pageSize=50`, max `200`) and return `{ "data": [...], "meta": { "page": 1, "pageSize": 50, "total": 123 } }`.

## Route Inventory

### Auth

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/login` | public | Login page |
| POST | `/login` | public, rate-limited | Authenticate, establish session |
| POST | `/logout` | assistant | Destroy session |

### Households

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/households` | assistant | List/search households |
| GET | `/households/:id` | assistant | Household detail: publishers, standing orders, distribution history, computed "needed" state |
| GET | `/households/new` | assistant | New household form |
| POST | `/households` | assistant | Create household |
| GET | `/households/:id/edit` | assistant | Edit form |
| POST | `/households/:id` | assistant | Update household |
| POST | `/households/:id/deactivate` | assistant | Soft-delete (sets `is_active=false`, `deleted_at`) |
| POST | `/households/:id/publishers` | assistant | Add a publisher to the household |
| POST | `/households/:id/publishers/:publisherId` | assistant | Update a publisher |

### Standing Orders

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/households/:id/standing-orders` | assistant | List standing orders for a household |
| POST | `/households/:id/standing-orders` | assistant | Create a standing order |
| POST | `/standing-orders/:id` | assistant | Update quantity/status |
| POST | `/standing-orders/:id/deactivate` | assistant | Deactivate |

### Publications & Issues

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/publications` | assistant | List publications |
| POST | `/publications` | admin | Create a publication (auto-creates the `STANDARD` issue if non-periodical) |
| GET | `/publications/:id` | assistant | Detail, including all known issues and current stock per issue |
| POST | `/publications/:id/issues` | admin | Manually register a new issue ahead of a shipment, if needed |

### Shipments

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/shipments` | assistant | Shipment history |
| GET | `/shipments/new` | assistant | New shipment form (add line items dynamically) |
| POST | `/shipments` | assistant | Record a shipment; creates `shipment_items` + one `shipment_received` inventory transaction per item |
| GET | `/shipments/:id` | assistant | Shipment detail |

### Packages (the core workflow)

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/dashboard` | assistant | Households with a computed "Needed" state — the daily worklist |
| GET | `/households/:id/package/prepare` | assistant | Package Preparation screen (see below) |
| POST | `/api/households/:id/package/prepare` | assistant | Create a `Prepared` package from the selected items |
| POST | `/api/packages/:id/attempt` | assistant | Transition `Prepared`/`Delivery Failed` → `Delivery Attempted` |
| POST | `/api/packages/:id/deliver` | assistant | Transition `Delivery Attempted` → `Delivered` |
| POST | `/api/packages/:id/fail` | assistant | Transition `Delivery Attempted` → `Delivery Failed` (requires `failure_reason`) |
| POST | `/api/packages/:id/cancel` | assistant | Transition `Prepared`/`Delivery Failed` → `Cancelled`, returns stock |
| GET | `/packages/:id` | assistant | Package detail/receipt view |

### Inventory

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/inventory` | assistant | On-hand and available-to-promise stock per issue |
| POST | `/inventory/adjustments` | admin | Record an `inventory_adjustment`, `damaged`, or `returned` transaction |

### Reports

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/reports/inventory` | assistant | Current stock report |
| GET | `/reports/shipments` | assistant | Shipment history report |
| GET | `/reports/distribution` | assistant | Per-household distribution history |
| GET | `/reports/missing-packages` | assistant | Households currently in "Needed" state |
| GET | `/reports/statistics/monthly` | assistant | Packages delivered by month |
| GET | `/reports/statistics/annual` | assistant | Packages delivered by year |
| GET | `/reports/popularity` | assistant | Total quantity distributed per publication |
| GET | `/reports/audit` | admin | Filterable `audit_log` view |

### Users & Settings (admin)

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/admin/users` | admin | List users |
| POST | `/admin/users` | admin | Create a user |
| POST | `/admin/users/:id` | admin | Update role/active status |
| GET | `/admin/settings` | admin | Application settings |
| POST | `/admin/settings` | admin | Update settings |

## The Package Preparation Flow

This is the system's most important interaction, matching the "warehouse picking screen" requirement in [05_UI_UX_Guidelines.md](05_UI_UX_Guidelines.md). The screen never asks the assistant to figure out what belongs in the package — it is computed and presented as a ready-to-confirm list.

```mermaid
sequenceDiagram
    participant UI as Package Prep Screen
    participant Ctrl as packages.controller
    participant PkgSvc as packagePreparation.service
    participant StdSvc as standingOrder.service
    participant InvSvc as inventoryLedger.service
    participant DB as MySQL

    UI->>Ctrl: GET /households/:id/package/prepare
    Ctrl->>StdSvc: getActiveStandingOrders(householdId)
    StdSvc->>DB: SELECT ...
    Ctrl->>PkgSvc: resolveNextIssues(householdId, standingOrders)
    PkgSvc->>DB: per-publication next-issue query (02_Business_Requirements.md)
    PkgSvc->>InvSvc: getAvailableToPromise(issueIds)
    InvSvc->>DB: SUM(quantity_delta) minus open reservations
    PkgSvc-->>Ctrl: [{ publication, issue, quantity, availability: "available"|"insufficient_stock" }]
    Ctrl-->>UI: render picking list

    UI->>Ctrl: POST /api/households/:id/package/prepare<br/>{ items: [{issueId, quantity}] }
    Ctrl->>PkgSvc: preparePackage(householdId, items, userId)
    PkgSvc->>DB: BEGIN
    PkgSvc->>DB: INSERT packages (status='prepared')
    PkgSvc->>DB: INSERT package_items (one per item)
    PkgSvc->>InvSvc: recordTransaction('package_prepared', -qty) per item
    PkgSvc->>DB: COMMIT
    PkgSvc-->>Ctrl: package
    Ctrl-->>UI: 201 { data: package }
```

Key implementation rule (from [02_Business_Requirements.md](02_Business_Requirements.md)): if, between the GET and the POST, another assistant already prepared a package covering the same household+issue, the POST must fail with `409 CONFLICT` (`code: "ALREADY_PREPARED"`) rather than silently creating a duplicate — the service re-validates against the current database state inside the same transaction that creates the package, it does not trust the issue list the client submitted.

## Request Validation

Every state-changing route validates its body with an `express-validator` chain declared at the route layer (see [01_System_Architecture.md](01_System_Architecture.md)). Validation failures return `400` with a field-level error list:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "fields": { "quantity": "must be a positive integer" }
  }
}
```

## Error Codes (non-exhaustive, representative)

| HTTP | `code` | Meaning |
|---|---|---|
| 401 | `NOT_AUTHENTICATED` | No valid session |
| 403 | `FORBIDDEN` | Authenticated but role does not permit this action |
| 404 | `HOUSEHOLD_NOT_FOUND` / `PACKAGE_NOT_FOUND` / ... | Referenced entity does not exist or is soft-deleted |
| 409 | `ALREADY_PREPARED` | Package-preparation race — see above |
| 409 | `INSUFFICIENT_STOCK` | Requested quantity exceeds available-to-promise |
| 409 | `INVALID_STATE_TRANSITION` | e.g., attempting to `deliver` a package that is not `delivery_attempted` |
| 400 | `VALIDATION_ERROR` | Field-level input validation failure |
| 500 | `INTERNAL_ERROR` | Unexpected failure; logged via `winston`, never detailed to the client |

## Acceptance Criteria

- Every state-changing route re-validates business invariants against the database inside its transaction, never trusting client-submitted state as authoritative.
- Every route is reachable by exactly one documented role tier; there is no route without an access annotation.
- JSON and HTML variants of the same underlying action (e.g., package preparation) call the same service method — no duplicated business logic between an HTML controller and a JSON controller.

## Future Considerations

- A versioned `/api/v1/...` REST surface for mobile/third-party use ([11_Roadmap.md](11_Roadmap.md)) would front the exact same service layer; the `/api/...` routes listed above are already namespaced in anticipation of this.
- Barcode scanning would add a `POST /api/scan` endpoint resolving a scanned code to a `publication_issue_id`, feeding into the existing package-preparation flow unchanged.
