# SilverLiterature

> A literature distribution management system designed for publication assistants.

SilverLiterature is **not** a general inventory system. It is designed around the actual workflow of a congregation's literature counter.

The primary goal is to answer two questions quickly:

1. **What literature should each publisher receive today?**
2. **Do we still have enough copies to prepare everyone's packages?**

---

# The Problem

Monthly publications such as:

- Watchtower Study Edition
- Meeting Workbook

are often delivered in bulk.

Instead of receiving only the next month's issue, congregations may receive **3–4 months worth of publications** in a single shipment.

Example:

Delivery contains:

- August Watchtower
- September Watchtower
- October Watchtower
- November Watchtower

and

- August Workbook
- September Workbook
- October Workbook
- November Workbook

The challenge is remembering:

- Who has already received August?
- Who still needs August?
- Can we start giving September?
- Do we still have enough August copies?
- Which publications belong in each publisher's package?

Most congregations currently solve this using paper notes or spreadsheets.

SilverLiterature replaces this process with a dedicated workflow.

---

# Philosophy

SilverLiterature is **distribution-first**, inventory-second.

Unlike a Warehouse Management System, inventory exists only to support the distribution process.

The application's main responsibility is ensuring every publisher receives the correct publications exactly once.

---

# Core Concepts

## Publications

Each publication has:

- Title
- Type
- Language
- Issue date (if applicable)
- Quantity in stock
- Active / archived status

Examples:

- Watchtower Study Edition – August 2026
- Meeting Workbook – September 2026
- Enjoy Life Forever!
- Bible

---

## Publishers

Each publisher has:

- Name
- Family / household
- Monthly order profile
- Distribution history

Example:

John Smith

Monthly order:

- 1 Greek Watchtower
- 1 Greek Workbook

History:

✓ August WT received

✓ August Workbook received

✗ September WT pending

✓ September Workbook received

---

## Monthly Order Profiles

This is the heart of the application.

Every publisher has a standing monthly order.

Example:

Publisher A

Every month:

- Greek WT x1
- Greek Workbook x1

Publisher B

Every month:

- English WT x1
- English Workbook x1

Publisher C

Every month:

- Greek WT x2
- Workbook x2

This profile rarely changes.

Every monthly issue automatically references this profile.

---

## Distribution

Preparing literature should resemble a warehouse picking operation.

Assistant selects:

"Prepare package"

SilverLiterature generates:

Package for John

✓ August WT

✓ August Workbook

Nothing else.

After confirmation:

Inventory decreases.

Distribution history is updated.

The same issue can never be accidentally distributed twice.

---

## Inventory

Inventory should always know:

Current stock

Reserved stock

Distributed

Remaining

No manual calculations.

---

## Issue Tracking

Every monthly publication is treated as an independent issue.

Example:

Watchtower

- August
- September
- October
- November

Each issue maintains its own distribution status.

---

## Smart Package Generation

The assistant should never need to remember what belongs in a package.

SilverLiterature decides automatically.

Example:

Current month:

September

John already has:

✓ August WT

✓ August Workbook

System displays:

Package

- September WT
- September Workbook

If October has already arrived but September has not yet been distributed:

Package remains:

- September WT
- September Workbook

Never October.

---

## Dashboard

Dashboard should answer:

- Which publications are running low?
- Which publishers still need this month's package?
- How many packages remain?
- Which issues have been completely distributed?

---

## Distribution Workflow

Receive shipment

↓

Add inventory

↓

Inventory increases

↓

Prepare packages

↓

System tells assistant what belongs in each package

↓

Confirm package

↓

Inventory decreases

↓

History updates automatically

---

# Running it

In a container: see [README-DOCKER.md](README-DOCKER.md).

Without one, with Node 24 or newer:

```bash
npm install
npm run create-admin
npm start
```

The database is the file `data/silverliterature.db`, created on first start. It
is separate from the one a container uses.

Administrators can download a backup, and load one, on the **Backup** page. To
bring data over from SQL Server, run `npm run export:sqlserver` on the Windows
machine that can reach it, then load the file it writes there. See
[README-DOCKER.md](README-DOCKER.md).

---

# Technology

Backend

- Node.js
- Express

Frontend

- HTML
- CSS
- Vanilla JavaScript

Database

- SQLite (built into Node, no database server)

Authentication

- Express Session

---

# Future Features

- Barcode support
- QR labels
- Reports
- Automatic order suggestions
- Multi-congregation support
- PDF package lists
- Mobile-friendly interface
- Backup & Restore
