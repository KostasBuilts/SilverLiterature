# 08 — Git Workflow

## Purpose

Define how code moves from an engineer's machine into `main`, so history stays readable and every change has been reviewed by the project's senior engineer before merge.

## Scope

Branching model, commit conventions, and the PR/review process. Does not cover CI/CD mechanics (see [10_Deployment.md](10_Deployment.md)).

## Branching Model

- `main` is always deployable. No one commits directly to `main`.
- Every change starts as a feature branch off `main`: `git checkout -b <type>/<short-description>`.

| Branch prefix | Used for |
|---|---|
| `feature/` | New functionality (e.g., `feature/package-preparation-screen`) |
| `fix/` | Bug fixes (e.g., `fix/standing-order-duplicate-check`) |
| `docs/` | Documentation-only changes (e.g., `docs/design-set`) |
| `chore/` | Tooling, dependency bumps, non-functional maintenance |

## Workflow

```mermaid
flowchart LR
    A[Feature Branch] --> B[Commit(s)]
    B --> C[Push + Open Pull Request]
    C --> D[Senior Review]
    D -->|changes requested| B
    D -->|approved| E[Merge to main]
```

1. Branch off latest `main`.
2. Commit in small, logically-scoped units (see below).
3. Push and open a PR against `main` as soon as the branch is ready for review — draft PRs are fine for early feedback.
4. The senior engineer (project owner) reviews. Every architectural decision requires this approval before merge, per the project's ownership model.
5. Address review feedback with new commits on the same branch (avoid force-push rewriting reviewed history mid-review, so the reviewer can see what changed since their last pass).
6. Once approved, merge to `main` (squash or merge commit, per repository convention — a single clear merge commit per feature is preferred so `main`'s history reads as one line per feature).

## Commit Message Conventions

Format: `<type>: <imperative summary>`, optionally followed by a body explaining **why**.

| Type | Meaning |
|---|---|
| `feat` | New user-facing or API-facing functionality |
| `fix` | Bug fix |
| `docs` | Documentation only |
| `refactor` | Code change with no behavior change |
| `test` | Adding or correcting tests only |
| `chore` | Tooling, dependencies, config |

Example:

```
feat: add package cancellation endpoint

Assistants need to abandon a Prepared package without losing the
audit trail. Cancelling now returns reserved stock via a
package_cancelled inventory transaction rather than deleting rows.
```

## Pull Request Checklist

Every PR description should answer:

- **What** changed and **why** (link to the relevant section of `docs/` if it implements a documented design).
- Which parts of [Main Developer/07_Security_Checklist.md](Main%20Developer/07_Security_Checklist.md) apply and were checked.
- Which parts of [Main Developer/08_Definition_of_Done.md](Main%20Developer/08_Definition_of_Done.md) are satisfied (tests, docs updated, migration included if schema changed).
- Manual testing performed (see [09_Testing.md](09_Testing.md) manual checklist), for UI-affecting changes.

## Review Standards

- No PR is merged without at least one approval from the senior engineer/project owner.
- A PR that changes the database schema must include the migration file *and* the corresponding update to [03_Database_Design.md](03_Database_Design.md) in the same PR — the schema doc and the migrations must never drift apart.
- A PR that changes a business rule must update [02_Business_Requirements.md](02_Business_Requirements.md) in the same PR.

## Acceptance Criteria

- `main`'s commit history contains no direct commits — every commit on `main` arrived via a merged, reviewed PR.
- Every merged PR is traceable to an approval.

## Future Considerations

- As the team grows beyond a single reviewer, this document should define a review rotation and required-reviewer rules (e.g., via `CODEOWNERS`) rather than a single named approver.
