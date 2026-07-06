# 02 — Business Requirements

## Purpose

Define, precisely and unambiguously, the business rules that govern distribution. This document is the single source of truth for the **next-issue resolution algorithm** and the **package lifecycle state machine**. Every other document that discusses these rules (API design, backend implementation guide) references this document rather than restating the rule — if the rule ever needs to change, it changes here first.

## Scope

Covers: households and publishers, standing orders, publications and issues, the next-issue resolution algorithm, shipments, the package lifecycle, and inventory semantics. Does not cover schema (see [03_Database_Design.md](03_Database_Design.md)) or endpoint shapes (see [04_API_Design.md](04_API_Design.md)).

## Assumptions

- One congregation's literature counter is operated by a small number of literature assistants who trust each other's work (no adversarial-user requirements between assistants; adversarial concerns are about outside attackers, covered in [06_Security.md](06_Security.md)).
- Distribution happens on a monthly cadence for periodicals; non-periodical items are distributed opportunistically (whenever prepared) rather than on a monthly schedule.
- A household is visited as a unit — literature is not partially handed to one publisher in a household and withheld from another for the same standing order line.

## Households and Publishers

- A **household** is the unit that owns a standing order and a distribution history.
- A household contains one or more **publishers**. This is a record-keeping/contact detail; it does not currently affect distribution logic, which always operates at the household level.
- A household may be marked inactive (soft-deleted) — e.g., moved away — without losing its historical distribution record.

## Standing Orders

- A standing order links a household to a publication with a quantity (e.g., "2 households of copies of Greek Watchtower, quantity 1").
- A standing order does **not** reference a specific issue. The issue to distribute is always resolved dynamically at package-preparation time, from the algorithm below.
- A household may have at most one **active** standing order per publication (enforced at the database level — see [03_Database_Design.md](03_Database_Design.md)). Changing a household's quantity means updating the existing standing order, not creating a second one.
- Deactivating a standing order (`is_active = false`) stops that publication from appearing in future packages but does not alter history.

## Publications and Issues

- A **publication** is a title in a specific language (e.g., "Watchtower Study Edition — English" and "Watchtower Study Edition — Greek" are two distinct publications, not one publication with a language field consulted at distribution time — this keeps standing orders a simple publication reference).
- A publication is flagged `is_periodical`:
  - **Periodical** publications (Watchtower, Workbook) have multiple **publication issues** over time, each with a `sort_order` that reflects chronological sequence (e.g., August 2026 < September 2026 < October 2026).
  - **Non-periodical** publications (a brochure, a book, a tract) have exactly **one** synthetic issue, conventionally labeled `STANDARD`, created automatically when the publication is created. This means every part of the system — inventory transactions, shipment items, package items — always operates on a `publication_issue_id` and never needs a separate code path for "publications without issues."

## The Next-Issue Resolution Algorithm

This is the core business rule of the entire system. It answers: *for household H and publication P, which issue (if any) should be included in H's next package?*

> **The next needed issue for household H and publication P is the issue of P with the lowest `sort_order` such that:**
> 1. **the issue has been received into stock at least once** (i.e., it appears in at least one `shipment_item`), **and**
> 2. **household H has no `package_item` for that issue belonging to a package that is not `Cancelled`** (i.e., not already prepared, attempted, or delivered).
>
> If no such issue exists (either nothing has arrived yet, or the household is fully caught up through the newest issue in stock), **no issue is due** for that publication right now.

Consequences of this rule, stated explicitly because they are easy to get subtly wrong in implementation:

- **Issues are always distributed in order, per household.** If September has not yet been given to a household, the arrival of October and November in a later shipment does not change what that household receives next — it still receives September.
- **Different households can be "at" different issues simultaneously.** This is expected and correct — it reflects real visitation schedules, not a system inconsistency.
- **A `Cancelled` package's items do not count as delivered.** If a package was prepared but then cancelled before delivery (see lifecycle below), its issue becomes due again.
- **A `Delivery Failed` package's items still count as "claimed" for ordering purposes**, but the failed package itself is retried (see lifecycle) rather than a new package being generated for the same issue — this prevents the same issue being prepared twice in parallel for one household.

### Worked Example (matches the scenario in the project README)

| Event | August WT | September WT |
|---|---|---|
| Shipment arrives with August + September + October + November | in stock | in stock |
| Package prepared & delivered to John: "August WT" | **delivered** | in stock, undelivered |
| October and November arrive (already were, or arrive later) | delivered | in stock, undelivered |
| John's next package is prepared | — | **September WT is selected. Never October or November — August is already delivered, so September is the lowest-`sort_order` undelivered issue that has stock.** |

### Non-Periodical Publications

For a non-periodical publication, the algorithm degenerates naturally: there is only one issue (`STANDARD`), so "next needed" is simply "has this household ever received this publication's standard issue." This is why the synthetic-issue design (see [03_Database_Design.md](03_Database_Design.md)) is preferred over branching the algorithm on `is_periodical`.

## Shipments

- A shipment is a single receiving event: a date, an optional reference/invoice number, and one or more shipment items (a publication issue + a quantity).
- Recording a shipment creates one `Shipment Received` inventory transaction per shipment item, increasing on-hand stock for that issue. Recording a shipment never mutates a stored "current quantity" field directly — see [Inventory Semantics](#inventory-semantics) below.
- Recording a shipment for an issue that doesn't exist yet in the database (e.g., the December Watchtower has never been seen before) creates that `publication_issue` row as part of the same operation.

## Package Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Needed: computed, not a stored row
    Needed --> Prepared: assistant picks items
    Prepared --> DeliveryAttempted: assistant attempts delivery
    DeliveryAttempted --> Delivered: household received it
    DeliveryAttempted --> DeliveryFailed: household absent / refused / unreachable
    DeliveryFailed --> DeliveryAttempted: retry attempt
    Prepared --> Cancelled: preparation error / no longer needed
    DeliveryFailed --> Cancelled: no longer pursuing this attempt
    Delivered --> [*]
    Cancelled --> [*]
```

| State | Persisted row? | Meaning |
|---|---|---|
| **Needed** | No — computed | The household has at least one publication where the next-issue algorithm returns a due issue, and no open (`Prepared`/`Delivery Attempted`/`Delivery Failed`) package currently covers it. This is a dashboard/derived view, not a database row — see [Design Decision: "Needed" is computed](#design-decision-needed-is-computed-not-stored). |
| **Prepared** | Yes | An assistant has picked specific issues/quantities for this household. Preparing a package creates one `Package Prepared` inventory transaction (decrementing available stock) per package item. |
| **Delivery Attempted** | Yes (status update) | An assistant has taken the package to attempt delivery. This is a transient status recorded so "packages currently out for delivery" is visible; it is set immediately before the attempt and resolved to `Delivered` or `Delivery Failed` after. |
| **Delivered** | Yes (status update) | The household received the package. Creates one `Package Delivered` inventory transaction per item (this transaction does not change on-hand stock further — `Package Prepared` already removed it from available stock — but it records the terminal outcome for reporting and for the next-issue algorithm). |
| **Delivery Failed** | Yes (status update) | The household did not receive the package (absent, could not contact, requested later delivery, etc.), with a required `failure_reason`. The package's items remain reserved (not returned to available stock) so a retry can be attempted without re-picking. |
| **Cancelled** | Yes (status update) | The package is abandoned. Creates one `Package Cancelled` inventory transaction per item, returning stock to available and freeing the issue to be picked again (for this household or another). |

### Design Decision: "Needed" is computed, not stored

Creating a `packages` row for every household, for every publication, every month — before any assistant has done anything — would mean the table holds mostly-empty placeholder rows and would need constant bulk maintenance as new issues arrive. Instead, "what does household H need right now" is always computed on demand by running the next-issue algorithm across the household's active standing orders. A `packages` row is only created at the moment an assistant begins preparation, which matches the spec's instruction to derive state rather than store it redundantly.

### Retry Semantics

A `Delivery Failed` package is not a dead end — it is retried by transitioning it back to `Delivery Attempted` (same package, same items, updated attempt metadata) rather than by creating a new package for the same issues. This guarantees a single household can never have two open packages competing for the same issue.

## Inventory Semantics

- Current on-hand stock for a publication issue is **always** `SUM(quantity_delta)` over its `inventory_transactions`, computed at query time (optionally cached in a reporting view, never treated as authoritative on its own). See [03_Database_Design.md](03_Database_Design.md) for the transaction type list and sign conventions.
- "Available to promise" (what a picking screen should treat as pickable) is on-hand stock minus quantity already reserved by open (`Prepared`/`Delivery Attempted`/`Delivery Failed`) packages for that issue.
- Every transaction is attributed to the user who caused it and, where applicable, to the shipment or package that caused it — this is what makes the ledger auditable rather than just a running total.

## Reporting Requirements

See [04_API_Design.md](04_API_Design.md) for endpoint shapes. Business-level report requirements:

- **Inventory report**: on-hand and available-to-promise stock per publication issue.
- **Shipment history**: what arrived, when, and in what quantity.
- **Distribution history**: per household, what was delivered and when.
- **Missing/pending packages**: households with a computed "Needed" state not yet covered by an open package — this is the assistant's daily worklist.
- **Monthly/annual statistics**: packages delivered, by publication, over a period.
- **Publication popularity**: total quantity distributed per publication over a period.
- **Audit history**: a filterable view over the `audit_log` table.

## Acceptance Criteria

- Given a household with a delivered August issue and an undelivered September issue in stock, and October/November also in stock, the system's package-preparation screen must show September and only September for that publication.
- Preparing a package must be impossible to do twice for the same household+issue combination while an open package already covers it (enforced in the service layer, not just the UI).
- Cancelling a `Prepared` package must return its reserved stock to "available to promise" immediately.
- Every inventory change must be traceable to exactly one `inventory_transactions` row explaining it.

## Future Considerations

- Automatic order recommendation (suggesting standing-order quantity changes based on distribution velocity) would be a read-only analytics feature layered on top of `inventory_transactions` and `package_items` — it requires no schema change, only new report queries.
- Publisher self-service (a publisher viewing their own household's status) reuses the exact same next-issue algorithm and package lifecycle; it only adds a new, more restricted role and a household-scoped view.
