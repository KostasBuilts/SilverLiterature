# 00 — Project Overview

## Purpose

SilverLiterature is a **Literature Distribution Management System**. It exists to answer one operational question, correctly, every time it is asked:

> **"What literature should this household receive today?"**

Everything in this system — the database schema, the service layer, the UI — is organized around answering that question quickly and unambiguously for a literature assistant standing at the literature counter.

## Scope

### In scope

- Managing households and the publishers within them.
- Recording standing (recurring) literature orders per household.
- Tracking publications, including periodicals that arrive as sequential monthly issues (Watchtower Study Edition, Meeting Workbook) and non-periodical items (books, brochures, tracts).
- Recording shipments as they arrive and increasing inventory accordingly.
- Determining, per household, exactly which issue of each publication is due next — never skipping ahead, never repeating.
- Preparing and tracking delivery of packages through a defined lifecycle.
- Maintaining inventory as an immutable, derived ledger rather than a mutable counter.
- Producing reports on inventory, distribution history, and operational statistics.
- Enforcing authentication, role-based authorization, and a full audit trail.

### Out of scope (for the initial release)

- Publisher self-service accounts (schema is prepared for this; the feature is not built — see [11_Roadmap.md](11_Roadmap.md)).
- Multi-congregation switching UI (the schema is tenant-aware from day one; only one congregation row is seeded initially).
- Barcode/QR scanning hardware integration.
- A public REST API for third-party/mobile consumption.
- Automatic order recommendation (forecasting).

## Non-Goals

SilverLiterature is **not** a general-purpose inventory or warehouse management system. It borrows the *operational discipline* of a WMS — deterministic picking, immutable transaction ledgers, defined lifecycle states — because that discipline happens to solve the congregation's problem well. It does not attempt to be a generic solution for arbitrary inventory domains, and features that would only make sense in that broader context (multi-warehouse logistics, supplier purchase orders, SKU-level barcoding as a first-class requirement) are deliberately excluded unless they serve the household/publication distribution problem.

## Problem Statement

Congregations receive monthly publications (Watchtower Study Edition, Meeting Workbook) several months in advance, in bulk. A single shipment might contain August, September, October, and November issues at once. Households, however, must receive issues **in strict chronological order, one at a time**, at the pace they're actually visited — never skipping to the newest issue just because it exists in the stockroom.

Today this is tracked with spreadsheets or handwritten notes, which do not scale past a handful of households and are error-prone: it is easy to lose track of which household has received which issue, to hand out an issue twice, or to run out of copies mid-month without warning.

SilverLiterature replaces that tracking with a system that:

1. Derives "next needed issue" automatically from distribution history — no assistant has to remember or calculate it.
2. Never allows the same issue to be distributed twice to the same household.
3. Tracks inventory through an auditable transaction ledger, so stock levels are always explainable, not just a number that might drift.
4. Distinguishes between *preparing* a package and *successfully delivering* it, since a household may be absent or unreachable.

## Glossary

| Term | Definition |
|---|---|
| **Household** | The unit that owns a standing literature order and a distribution history. May contain one or more publishers. Modeled this way so families sharing literature are handled the same as single-person households. |
| **Publisher** | An individual belonging to a household. Distribution is tracked at the household level; publishers are a record-keeping detail today, and the seam for future self-service login. |
| **Publication** | A distinct title in a specific language (e.g., "Watchtower Study Edition — English"). May be *periodical* (issued monthly) or *non-periodical* (a standalone book/brochure/tract). |
| **Publication Issue** | One dated instance of a periodical publication (e.g., "Watchtower Study Edition — August 2026"). Non-periodical publications have exactly one synthetic issue representing the item itself, so every part of the system can treat "issue" as the universal unit of inventory and distribution. |
| **Standing Order** | A household's recurring monthly request for a given publication at a given quantity (e.g., "1 Greek Watchtower every month"). Rarely changes. Does not reference a specific issue — the next applicable issue is resolved dynamically. |
| **Shipment** | A recorded delivery of publications into the congregation's stock, containing one or more shipment items (issue + quantity). |
| **Package** | One preparation-and-delivery cycle for a household, containing the specific issues selected for that household on that occasion. Progresses through a defined lifecycle (see [02_Business_Requirements.md](02_Business_Requirements.md)). |
| **Inventory Transaction** | A single immutable ledger entry recording a change in on-hand quantity for one publication issue (received, prepared, delivered, cancelled, adjusted, damaged, returned). Current stock is always the sum of these entries — never a value stored and mutated directly. |
| **Literature Assistant** | The primary user role: prepares shipments, manages standing orders, prepares and delivers packages. |
| **Administrator** | A user role with the same capabilities as an assistant plus user management, settings, and reporting oversight. |

## Intended Audience

This document set is written for engineers who will build, maintain, or extend SilverLiterature — including engineers joining the project years after this initial design. Business/domain context is included deliberately so that implementation decisions can be judged against the actual problem being solved, not just against the letter of a requirement.

## Related Documents

- [01_System_Architecture.md](01_System_Architecture.md) — how the system is structured technically.
- [02_Business_Requirements.md](02_Business_Requirements.md) — the distribution workflow and package lifecycle in detail.
- [03_Database_Design.md](03_Database_Design.md) — the schema that encodes the concepts above.
