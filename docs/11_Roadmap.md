# 11 — Roadmap

## Purpose

Track the future features named in the project specification and show, explicitly, why each one does not require a redesign of the system documented in `docs/00`–`10` — because the schema and architecture were built with these in mind from the start.

## Scope

This document is a forward-looking index, not a commitment to a timeline. It exists so a future engineer (or the project owner) can see at a glance what's deferred and what groundwork already supports it.

## Future Features

### Multi-Congregation Support

**Groundwork already in place**: the `congregations` table and `congregation_id` column on every tenant-scoped table ([03_Database_Design.md](03_Database_Design.md#design-decision-multi-congregation-readiness-now-not-later)).

**Remaining work**: a congregation-selection step at login for users belonging to more than one congregation; scoping `req.congregationId` through every repository call; a super-admin view spanning congregations for reporting, if ever needed.

### Barcode Scanning / QR Labels

**Groundwork already in place**: every inventory-bearing entity resolves to a `publication_issue_id` ([03_Database_Design.md](03_Database_Design.md)), which is the natural target for a scanned code.

**Remaining work**: a nullable `barcode_value` column on `publication_issues`; a `POST /api/scan` endpoint ([04_API_Design.md](04_API_Design.md)) resolving a scanned value to an issue; a scan-input affordance on the Package Preparation and Shipment Intake screens ([05_UI_UX_Guidelines.md](05_UI_UX_Guidelines.md)).

### Mobile Application

**Groundwork already in place**: the service layer is fully decoupled from Express request/response objects ([01_System_Architecture.md](01_System_Architecture.md)), so it can be fronted by a JSON API without change.

**Remaining work**: a token-based auth scheme suitable for a native client (session cookies don't fit a mobile app well); a versioned `/api/v1/...` surface (see below).

### REST API

**Groundwork already in place**: routes are already namespaced (`/api/...`) for JSON variants of existing actions ([04_API_Design.md](04_API_Design.md)); all business logic already lives in services, not controllers.

**Remaining work**: API-key or token authentication for external/mobile consumers distinct from the browser session flow; response versioning; rate limiting tuned for programmatic (rather than human) traffic patterns.

### Automatic Order Recommendation

**Groundwork already in place**: `inventory_transactions` and `package_items` already capture full distribution velocity history per household/publication ([03_Database_Design.md](03_Database_Design.md)).

**Remaining work**: purely additive reporting/analytics queries suggesting standing-order quantity changes — no schema change required, read-only feature.

### Package Printing

**Groundwork already in place**: the Package Detail page already renders everything a printed slip needs ([05_UI_UX_Guidelines.md](05_UI_UX_Guidelines.md)).

**Remaining work**: a print stylesheet (`@media print`) for that existing page; optionally a label-formatted variant for small-format printers.

### Email Notifications

**Groundwork already in place**: `application_settings` already supports per-congregation configuration ([03_Database_Design.md](03_Database_Design.md)) where notification preferences/addresses could live; the package lifecycle's status transitions ([02_Business_Requirements.md](02_Business_Requirements.md)) are exactly the trigger points a notification would hook into.

**Remaining work**: an email transport integration and template set; likely implemented as a new service (`notification.service.js`) called from the existing package lifecycle transition points, not a change to those transition points themselves.

### Backup Scheduling (In-App)

**Groundwork already in place**: none required — see [10_Deployment.md](10_Deployment.md) for the current external/manual approach.

**Remaining work**: if moved in-app, a scheduled job invoking the same `mysqldump`-based procedure, with status/history surfaced in the admin UI.

### Publisher Self-Service Accounts

**Groundwork already in place**: `publishers.user_id` (nullable FK to `users`) and the reserved `publisher` role ([03_Database_Design.md](03_Database_Design.md)) exist specifically for this.

**Remaining work**: a household-scoped, read-mostly view for a publisher to see their own status; authorization rules restricting a `publisher`-role session to their own household's data only.

## Acceptance Criteria

- No feature on this list, if implemented as described, requires altering a column type, dropping a table, or renaming an existing entity in `docs/03_Database_Design.md`.

## Maintenance Note

When a feature from this list is actually implemented, move its description out of this roadmap and into the relevant primary document (e.g., barcode fields get documented properly in `03_Database_Design.md` once real, rather than living here as a placeholder) — this document should only ever describe what's *not yet* built.
