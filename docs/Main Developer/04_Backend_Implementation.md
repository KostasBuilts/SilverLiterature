# 04: Backend Implementation

## Purpose

Walk through adding a new route/controller/service/model end to end, using a concrete, representative example: adding the ability to record an inventory adjustment (a real feature described in [../02_Business_Requirements.md](../02_Business_Requirements.md) and [../04_API_Design.md](../04_API_Design.md)). Every unfamiliar SQL or Node/Express concept is explained the first time it appears.

## Worked Example: `POST /inventory/adjustments`

This is a request that says "someone found 2 damaged copies of the September Watchtower, remove them from stock." Here's everything that has to happen, from the database up to the URL a browser calls.

### Step 1 — Repository (the SQL layer)

Add the insert method to the existing ledger repository, since `inventory_transactions` already has a repository (`inventoryTransaction.repository.js`) backing the ledger.

> **New concept — repository:** just a regular JavaScript file whose only job is running SQL for one table and handing back plain JavaScript objects. Nothing about *why* we're inserting a row lives here — only *how*.

```js
// models/inventoryTransaction.repository.js
async function insert(conn, { congregationId, publicationIssueId, transactionType, quantityDelta, referenceType, referenceId, createdByUserId, notes }) {
  const [result] = await conn.query(
    `INSERT INTO inventory_transactions
       (congregation_id, publication_issue_id, transaction_type, quantity_delta, reference_type, reference_id, created_by_user_id, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [congregationId, publicationIssueId, transactionType, quantityDelta, referenceType, referenceId, createdByUserId, notes]
  );
  return result.insertId;
}

module.exports = { insert /*, ...existing exports */ };
```

Let's slow down on the SQL itself, since this may be one of the first real `INSERT` statements you've read:

```sql
INSERT INTO inventory_transactions
   (congregation_id, publication_issue_id, transaction_type, quantity_delta, reference_type, reference_id, created_by_user_id, notes)
VALUES (?, ?, ?, ?, ?, ?, ?, ?)
```

- `INSERT INTO inventory_transactions` says "add a new row to the `inventory_transactions` table."
- The first parenthesized list names *which columns* you're filling in.
- `VALUES (...)` supplies the actual data, in the same order as the column list.
- Each `?` is a **placeholder** — a stand-in for a real value that gets filled in safely by the array passed as the second argument to `conn.query(...)`. This is what prevents SQL injection (see [03_Coding_Standards.md](03_Coding_Standards.md)) — always use `?`, never paste a variable directly into the SQL string.
- `result.insertId` is MySQL telling you the auto-generated ID (the primary key — see [05_Database_Implementation.md](05_Database_Implementation.md)) of the row you just created.

Notice this function takes `conn` (a database connection tied to one transaction) as its first argument, rather than reaching for a shared global connection. That's deliberate — see Step 2.

### Step 2 — Service (the business rules + transaction layer)

> **New concept — transaction:** a group of database changes that must all succeed together, or all be undone together. Here, we're inserting an `inventory_transactions` row *and* an `audit_log` row — if the second insert fails for some reason, we don't want the first one to have silently gone through, leaving an inventory change with no audit trail. A transaction guarantees "both, or neither."

Business rule for this feature: only `inventory_adjustment`, `damaged`, and `returned` transaction types may be created directly by this endpoint (`shipment_received`/`package_prepared`/etc. are always created as a side effect of their owning operation, never directly — see [../03_Database_Design.md](../03_Database_Design.md)).

```js
// services/inventoryLedger.service.js
const ALLOWED_MANUAL_TYPES = new Set(['inventory_adjustment', 'damaged', 'returned']);

async function recordManualAdjustment({ publicationIssueId, transactionType, quantityDelta, notes }, userId, congregationId) {
  if (!ALLOWED_MANUAL_TYPES.has(transactionType)) {
    throw new ValidationError(`transactionType must be one of: ${[...ALLOWED_MANUAL_TYPES].join(', ')}`);
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const id = await inventoryTransactionRepo.insert(conn, {
      congregationId, publicationIssueId, transactionType, quantityDelta,
      referenceType: 'manual', referenceId: null, createdByUserId: userId, notes,
    });
    await auditService.record(conn, {
      userId, action: 'inventory.adjustment', entityType: 'inventory_transactions', entityId: id,
      before: null, after: { publicationIssueId, transactionType, quantityDelta, notes },
    });
    await conn.commit();
    return { id };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
```

Walking through the parts that are new here:

- `pool.getConnection()` — the app keeps a **connection pool**: a small set of already-open connections to MySQL, ready to reuse, since opening a brand-new connection for every single request would be slow. `getConnection()` borrows one connection out of that pool just for this operation.
- `conn.beginTransaction()` — tells MySQL "everything I do on this connection from now on is provisional, don't make it permanent yet."
- `conn.commit()` — "make everything since `beginTransaction()` permanent." Only reached if nothing threw an error above it.
- `conn.rollback()` — "undo everything since `beginTransaction()`, as if none of it happened." This runs inside `catch`, so any failure anywhere in the `try` block (either insert failing, for example) cleanly undoes both.
- `conn.release()` — hands the connection back to the pool so another request can use it. The `finally` block guarantees this runs whether we committed or rolled back — a borrowed connection should never be forgotten.
- `throw err;` inside `catch` — after rolling back, we re-throw the same error so it keeps propagating up to the controller (see Step 3), which is what ultimately turns it into an HTTP error response.

This is the pattern for **every** multi-step write in the system: get a dedicated connection, begin a transaction, do all the inserts (including the audit log entry — never skip it), commit, and roll back on any failure.

### Step 3 — Controller (parses the request, shapes the response)

```js
// controllers/inventory.controller.js
async function createAdjustment(req, res, next) {
  try {
    const result = await inventoryLedgerService.recordManualAdjustment(
      req.body, req.session.user.id, req.session.user.congregationId
    );
    res.status(201).json({ data: result });
  } catch (err) {
    next(err);
  }
}
```

Nothing here decides *whether* the adjustment is valid — that's the service's job. The controller's only responsibilities are: pull the right pieces out of the request, call the service, and turn the result (or the error) into an HTTP response.

### Step 4 — Route (URL + validation + who's allowed)

> **New concept — `express-validator`:** a library that lets you declare, right next to the route, exactly what shape the incoming data must have (a number, one of a fixed set of strings, etc.) *before* your controller ever runs. If validation fails, the request is rejected automatically with a clear error.

```js
// routes/inventory.routes.js
const { body } = require('express-validator');

router.post(
  '/inventory/adjustments',
  requireRole('admin'),
  [
    body('publicationIssueId').isInt({ min: 1 }),
    body('transactionType').isIn(['inventory_adjustment', 'damaged', 'returned']),
    body('quantityDelta').isInt(),
    body('notes').optional().isString().isLength({ max: 255 }),
  ],
  validate,
  inventoryController.createAdjustment
);
```

Reading this top to bottom: a `POST` request to `/inventory/adjustments` first passes through `requireRole('admin')` (a middleware — see [01_Role.md](01_Role.md) — that rejects the request early if the logged-in user isn't an admin), then through the list of `body(...)` validation rules, then through a shared `validate` middleware that checks whether any of those rules failed, and only then reaches `inventoryController.createAdjustment`. Each step can stop the request early; only a request that passes all of them reaches your controller code.

### Step 5 — Test

> **New concept — automated test:** a small program that calls your code with known inputs and checks the output is what you expect — run in seconds, as many times as you want, so you find out immediately if a change broke something, instead of finding out later by clicking through the app (or worse, after a real user hits the bug).

```js
// tests/unit/inventoryLedger.service.test.js
test('rejects a disallowed transaction type', async () => {
  await assert.rejects(
    () => recordManualAdjustment({ transactionType: 'shipment_received', ... }, 1, 1),
    ValidationError
  );
});
```

`assert.rejects(...)` is a helper that says "call this async function, and expect it to throw (specifically, a `ValidationError`) rather than succeed." If `recordManualAdjustment` were changed later to accidentally allow `shipment_received` through, this test would fail immediately and loudly. See [../09_Testing.md](../09_Testing.md) for the full testing strategy and integration-test expectations for this same endpoint.

## The Pattern, Generalized

Every new backend feature follows this same five-step shape: repository method (SQL) → service method (business rules + transaction) → controller (thin) → route (validation + auth guard) → tests. If you find yourself wanting to skip the service layer "just this once" because the change feels small, don't — that's exactly how business logic ends up scattered across controllers.

## Related

- [05_Database_Implementation.md](05_Database_Implementation.md) — if your feature needs a schema change first, and SQL taught from first principles.
- [../01_System_Architecture.md](../01_System_Architecture.md) — the full layering rationale.
