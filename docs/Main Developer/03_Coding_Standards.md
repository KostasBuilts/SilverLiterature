# 03: Coding Standards

## Purpose

A condensed, example-driven version of [../07_Development_Guidelines.md](../07_Development_Guidelines.md) — read that document for the full rationale; read this one when you just need the quick answer while coding. Because you're new to Node.js/Express and SQL, this version explains the unfamiliar pieces the first time they show up.

## The Four Layers, in One Glance

```
route            ->  controller          ->  service                     ->  repository
"which URL?"         "parse & respond"       "business rules & tx"           "SQL for one table"
```

Think of this like a restaurant: the **route** is the sign on the door telling you which entrance to use for which purpose. The **controller** is the waiter — takes your order, brings back your food, doesn't cook anything. The **service** is the kitchen — this is where the actual recipe (business rules) happens. The **repository** is the pantry — it only knows how to fetch and store raw ingredients (rows in one database table), nothing about how they're combined into a dish.

If you're writing an `if` statement that decides *whether the business is allowed to do something*, it belongs in a **service**, never in a route or controller.

## Background: What Is Express, Actually?

> **New concept — Express:** a library that lets a Node.js program listen for incoming web requests (someone's browser asking for a page, or your own frontend JavaScript asking for data) and send back a response. You register a function for a specific URL pattern and HTTP verb (`GET`, `POST`, etc.), and Express calls your function whenever a matching request arrives.

```js
// This is about as simple as Express gets:
app.get('/hello', (req, res) => {
  res.send('Hello!');
});
```

`req` (request) holds everything about the incoming request — URL parameters, form data, the logged-in user's session. `res` (response) is how you send something back — a rendered page, a redirect, or JSON data. Every route in this project follows this same `(req, res)` shape, just calling into a controller instead of handling everything inline.

## Background: What Does `async`/`await` Mean?

> **New concept — asynchronous code:** talking to a database (or anything outside the running program, like a file or a network request) takes time — sometimes a few milliseconds, sometimes longer. JavaScript doesn't freeze and wait; it lets other things happen while it waits for the answer. `async`/`await` is the syntax for writing code that waits for those slow operations *without* actually freezing the whole program.

```js
async function getHousehold(id) {
  const household = await householdRepository.findById(id); // pauses HERE until the database answers
  return household; // only runs once the database has responded
}
```

Any function that uses `await` inside it must itself be declared `async`. You'll see `async function ...` or `async (req, res) => { ... }` throughout this codebase — it's the normal shape for anything that talks to the database.

## Quick Examples

**Bad** (business logic in a controller):
```js
// controllers/packages.controller.js
async function prepare(req, res, next) {
  const [rows] = await pool.query('SELECT ... FROM standing_orders WHERE ...');
  if (rows.length === 0) { /* ... */ }
  // business logic leaking into the controller — don't do this
}
```

**Good**:
```js
// controllers/packages.controller.js
async function prepare(req, res, next) {
  try {
    const pkg = await packagePreparationService.preparePackage(
      req.params.householdId, req.body.items, req.session.user.id
    );
    res.status(201).json({ data: pkg });
  } catch (err) {
    next(err);
  }
}
```

A few things worth spelling out in that "good" example:
- `req.params.householdId` reads a value out of the URL itself (e.g., the `42` in `/households/42/package/prepare`).
- `req.body.items` reads data the browser sent along with the request (e.g., what was typed into a form, or JSON sent by our own frontend JavaScript).
- `req.session.user.id` reads who's currently logged in — Express Session (see [../06_Security.md](../06_Security.md)) keeps track of this between requests so we don't have to ask "who are you?" on every single click.
- `res.status(201).json({ data: pkg })` sends back an HTTP status code (`201` conventionally means "something new was created") and a JSON body.
- `try { ... } catch (err) { next(err) }` is how this project always handles errors in a controller: if anything inside `try` throws, `catch` catches it and hands it to Express's centralized error handler via `next(err)`, instead of the controller trying to figure out what went wrong itself. See [04_Backend_Implementation.md](04_Backend_Implementation.md) for where those errors come from.

```js
// services/packagePreparation.service.js
async function preparePackage(householdId, items, userId) {
  // business rules live here, referencing 02_Business_Requirements.md
}
```

## Naming Cheat Sheet

| You're writing... | Name it like... |
|---|---|
| A repository file | `<entity>.repository.js` (singular), e.g. `household.repository.js` |
| A service file | `<concern>.service.js`, e.g. `packagePreparation.service.js` |
| A repository function | `findById`, `findActiveByHousehold`, `insert`, `updateStatus` |
| A service function | a verb phrase describing the business action: `resolveNextIssues`, `preparePackage` |
| A typed error | `NotFoundError`, `ValidationError`, `ConflictError` — thrown, not returned |

> **New concept — "thrown, not returned":** in JavaScript, instead of a function returning something like `{ error: "not found" }` that the caller has to remember to check, you can `throw new NotFoundError('...')`. This immediately stops the current function and jumps to the nearest `catch` block that's listening for it. It's the standard way this codebase reports "something went wrong" so error handling isn't scattered as a manual check after every single function call.

## Background: What Is SQL, Briefly?

> **New concept — SQL (Structured Query Language):** the language used to ask a database questions ("give me all households in this city") and to make changes ("add this new household"). A SQL database organizes data into **tables** (like spreadsheets — rows and columns), and SQL statements are how you read from or write to them. [05_Database_Implementation.md](05_Database_Implementation.md) teaches SQL syntax properly; this section only covers the one rule that's non-negotiable everywhere in this codebase.

## SQL Rules (non-negotiable)

- Always use `?` placeholders. Never build a query string with template literals containing user input.
- Every multi-step write is wrapped in a transaction (`connection.beginTransaction()` / `commit()` / `rollback()` on error) — see [04_Backend_Implementation.md](04_Backend_Implementation.md) for what a transaction is and why it matters.

```js
// Good
const [rows] = await pool.query('SELECT * FROM households WHERE id = ?', [householdId]);

// Never do this
const [rows] = await pool.query(`SELECT * FROM households WHERE id = ${householdId}`);
```

Why this matters: if `householdId` ever comes from user input and you paste it directly into the query string (the "never do this" version), a malicious user could type something into a form field that changes the *meaning* of your SQL query entirely — this is called **SQL injection**, and it's one of the most common ways real applications get broken into. The `?` placeholder version hands the value to the MySQL driver *separately* from the query text, so it's always treated as plain data, never as part of the command. See [../06_Security.md](../06_Security.md) for more on why this is treated as a hard rule, not a suggestion.

## Comments

Write a comment only when it explains **why**, not what. If you're tempted to write `// increment the counter`, delete the comment and rename the variable instead.

## Formatting

Run `npm run lint` and `npm run format` before opening a PR — CI will fail otherwise (see [../10_Deployment.md](../10_Deployment.md)). `lint` checks your code for likely mistakes and style violations; `format` automatically rewrites spacing/indentation to match the project's agreed style, so you never have to argue about it.

## Related

- [../07_Development_Guidelines.md](../07_Development_Guidelines.md) — full rationale.
- [04_Backend_Implementation.md](04_Backend_Implementation.md) — a full worked example of adding a feature, with transactions and testing explained.
- [05_Database_Implementation.md](05_Database_Implementation.md) — SQL taught from the ground up.
