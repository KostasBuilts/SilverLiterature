# 01: Role

## Purpose

Set expectations for what the main developer owns on this project versus what always requires senior review, so you can move quickly on the parts that are yours and know when to stop and ask.

> **A note before you start**: this whole `Junior_Engineer/` document set assumes you're comfortable with general programming (variables, functions, loops, conditionals) but have never worked with a backend web framework (like Express) or a SQL database before. Every time a new term from those worlds shows up for the first time, it's explained inline in a callout like this one. Once a term has been explained once in a document, it's used freely afterward.

## A Few Terms Used Throughout This Document

> **New concept — Pull Request (PR):** a request to merge your finished code from your own branch into the shared `main` codebase. It's not just a mechanical merge — it's the point where another engineer reads your change and either approves it or asks for adjustments before it becomes part of the real product. See [../08_Git_Workflow.md](../08_Git_Workflow.md) for the full process.

> **New concept — migration:** a small file containing database changes (like "create this table" or "add this column") that gets applied to the database in order, once, and is never edited afterward. Think of it as a numbered, permanent instruction log for how the database's structure came to look the way it does. Covered in depth in [05_Database_Implementation.md](05_Database_Implementation.md).

> **New concept — service layer:** in this project, "business logic" (the actual rules of how literature distribution works — not just moving data around) is written in dedicated files called *services*. You'll see this term a lot; [03_Coding_Standards.md](03_Coding_Standards.md) explains exactly where it fits.

> **New concept — dependency:** an external library your code relies on, installed via `npm` (Node's package manager) and listed in a file called `package.json`. Every dependency is a small trust decision — someone else's code now runs as part of your application — which is why adding a new one needs sign-off (see below).

## What You Own

- Implementing a feature or fix according to the design already documented in `docs/00`–`11`, following the patterns in [../07_Development_Guidelines.md](../07_Development_Guidelines.md).
- Writing the tests for the code you write ([../09_Testing.md](../09_Testing.md)).
- Writing/updating migrations for schema changes that are already described in [../03_Database_Design.md](../03_Database_Design.md).
- Fixing bugs within a single layer (a wrong query, a broken validation rule, a UI glitch).
- Opening PRs following [../08_Git_Workflow.md](../08_Git_Workflow.md).

## What Requires Senior Review Before You Start

- **Any change to the database schema** that isn't already described in [../03_Database_Design.md](../03_Database_Design.md) — new tables, new columns, changed constraints, changed cascading rules.
- **Any change to the next-issue resolution algorithm or the package lifecycle state machine** ([../02_Business_Requirements.md](../02_Business_Requirements.md)) — this is the core business rule of the entire system; a subtle change here can silently cause wrong literature to be distributed.
- **Any new dependency** (see the callout above) — adding a library is an architectural decision (see the rationale table in [../01_System_Architecture.md](../01_System_Architecture.md)); it is not a unilateral call.
- **Any change to authentication, session handling, or security middleware** ([../06_Security.md](../06_Security.md)).

  > **New concept — middleware:** a small function that runs *in between* a request arriving and your actual page/route logic running — for example, checking "is this user logged in?" before letting a request continue. [03_Coding_Standards.md](03_Coding_Standards.md) shows one in action.

- **Any new external integration** (email, SMS, third-party API).

If you're unsure which category something falls into, treat it as requiring review — asking first is always cheaper than reverting a merged change.

## How to Ask

Bring: what you're trying to do, what you considered, and (if applicable) a concrete question — not just "does this look okay?" A specific question ("should the cancellation transaction be `package_cancelled` with a positive delta, or should I model it differently?") gets a faster and more useful answer than an open-ended one. If a term in someone's answer is unfamiliar, ask what it means right then — that's normal, not a setback.

## Acceptance Criteria for This Document

- You can, without asking, correctly sort a proposed change into "just do it" versus "get sign-off first" using the lists above.

## Related

- [02_Project_Setup.md](02_Project_Setup.md) — get your environment running.
- [08_Definition_of_Done.md](08_Definition_of_Done.md) — what "finished" means for any task you pick up.
