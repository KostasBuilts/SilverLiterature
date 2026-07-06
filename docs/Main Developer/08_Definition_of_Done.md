# 08: Definition of Done

## Purpose

Define, unambiguously, what "done" means for a task on this project, so "done" doesn't quietly mean different things to different people.

## Definition of Done

A change is done when **all** of the following are true:

- [ ] **It matches the documented design.** If it implements something described in `docs/00`–`11`, it matches that document; if it required a design decision not yet documented, the relevant doc was updated in the same PR (see [../08_Git_Workflow.md](../08_Git_Workflow.md)).
- [ ] **Business logic lives in the service layer**, not in a route or controller ([03_Coding_Standards.md](03_Coding_Standards.md), [../07_Development_Guidelines.md](../07_Development_Guidelines.md)).
- [ ] **All SQL is parameterized (uses `?` placeholders).** No exceptions — see [05_Database_Implementation.md](05_Database_Implementation.md).
- [ ] **Tests exist and pass**: at minimum, a unit test for any new/changed service-layer business rule, and an integration test for any new/changed route, per [../09_Testing.md](../09_Testing.md) and the worked example in [04_Backend_Implementation.md](04_Backend_Implementation.md). Running `npm test` passes locally.
- [ ] **Audit logging is wired** for any create/update/status-change to a business entity ([../06_Security.md](../06_Security.md)).
- [ ] **The [Security Checklist](07_Security_Checklist.md) was run through** and every applicable item checked.
- [ ] **Lint and format pass** (`npm run lint`, `npm run format -- --check` — see [03_Coding_Standards.md](03_Coding_Standards.md) for what these do).
- [ ] **If the schema changed**, a migration was added and [../03_Database_Design.md](../03_Database_Design.md) was updated in the same PR (see [05_Database_Implementation.md](05_Database_Implementation.md)).
- [ ] **If a UI page changed**, the manual testing checklist in [../09_Testing.md](../09_Testing.md) was run through on a tablet-sized viewport.
- [ ] **The PR description explains why**, not just what, per [../08_Git_Workflow.md](../08_Git_Workflow.md).
- [ ] **Senior review approval was obtained** before merge.

## What "Done" Does Not Mean

- It does not mean "works on my machine" — it means the automated test suite proves it, so the next engineer doesn't have to take your word for it.
- It does not mean "I'll add tests later" — tests are part of the same PR, not a follow-up.
- It does not mean the feature is gold-plated. A bug fix that works and is tested is done; it does not need surrounding refactoring or speculative extensibility that wasn't asked for.
- It does not mean you had to already know every term in this checklist by heart — if something here is still unfamiliar, that's exactly what the linked documents are for. Looking something up is part of doing the work correctly, not a sign you're behind.

## Acceptance Criteria

- Any reviewer can go through this checklist against a PR and get an unambiguous yes/no on every line, without needing to ask the author for clarification.

## Related

- [07_Security_Checklist.md](07_Security_Checklist.md)
- [../09_Testing.md](../09_Testing.md)
- [../08_Git_Workflow.md](../08_Git_Workflow.md)
