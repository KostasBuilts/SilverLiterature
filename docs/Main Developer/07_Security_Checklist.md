# 07: Security Checklist

## Purpose

A literal, run-through-it checklist derived from [../06_Security.md](../06_Security.md). Go through this before opening a PR that touches routes, input handling, auth, or data access — most items take seconds to verify and catch the mistakes that are easy to make under deadline pressure. Every term below was already explained the first time it came up in [03_Coding_Standards.md](03_Coding_Standards.md), [04_Backend_Implementation.md](04_Backend_Implementation.md), [05_Database_Implementation.md](05_Database_Implementation.md), or [06_Frontend_Implementation.md](06_Frontend_Implementation.md) — this document links back rather than re-explaining.

## Checklist

- [ ] **Every SQL query in this PR uses `?` placeholders.** No template literals or string concatenation with any variable in a query string. This is what prevents SQL injection — see [05_Database_Implementation.md](05_Database_Implementation.md).
- [ ] **Every new/changed state-changing route (`POST`/`PUT`/`DELETE`) has an `express-validator` chain** and calls `validate` before reaching the controller (see [04_Backend_Implementation.md](04_Backend_Implementation.md)).
- [ ] **Every new/changed route has an explicit role guard** (`requireRole('assistant')` or `requireRole('admin')`) — no route is reachable without an access-level annotation, per [../04_API_Design.md](../04_API_Design.md).
- [ ] **No new view uses `<%- %>` (raw output)** unless it's rendering trusted, non-user-derived markup, with a comment explaining why (see the XSS explanation in [06_Frontend_Implementation.md](06_Frontend_Implementation.md)).
- [ ] **No new inline `<script>` block or inline event-handler attribute** was added to any view (CSP would block it anyway, but check before it fails in review).
- [ ] **Every new state-changing form includes the CSRF hidden field**; every new `fetch()` call to a state-changing route sends the CSRF header (see the CSRF explanation in [06_Frontend_Implementation.md](06_Frontend_Implementation.md)).
- [ ] **No secret, credential, or `.env` value was committed.** Run `git diff` and actually read it before pushing, don't just trust `.gitignore`.
- [ ] **No error path in this PR returns a raw stack trace, SQL error text, or file path to the client.** Errors should be typed (see [03_Coding_Standards.md](03_Coding_Standards.md)) and pass through the central error handler.
- [ ] **Every business-entity create/update/status-change writes an `audit_log` row** inside the same transaction as the change (see the transaction explanation in [04_Backend_Implementation.md](04_Backend_Implementation.md)).
- [ ] **If this PR touches auth/session code**, session regeneration on login and cookie flags (`httpOnly`, `secure`, `sameSite=Lax`) are unchanged unless the change was the explicit point of the PR — and if so, it has senior review per [01_Role.md](01_Role.md).
- [ ] **If this PR adds a new dependency**, it has senior sign-off (see [01_Role.md](01_Role.md)) and `npm audit` shows no new high/critical findings.

## Why This Exists

Security requirements are easy to state once and easy to forget under the pressure of "just get the feature working." This checklist turns [../06_Security.md](../06_Security.md) into something mechanical enough to actually run every time, rather than relying on remembering the whole document — and it's fine to still be looking up what half these terms mean each time for a while. That's what the links above are for.

## Related

- [../06_Security.md](../06_Security.md) — the full rationale behind every item above.
- [08_Definition_of_Done.md](08_Definition_of_Done.md) — this checklist is one part of "done."
