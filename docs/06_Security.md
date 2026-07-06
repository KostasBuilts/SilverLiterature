# 06 — Security

## Purpose

Map every security requirement in the project specification to a concrete library, pattern, or code convention. Security is mandatory, not aspirational — this document is the checklist against which every PR touching authentication, input handling, or data access is reviewed (see also [Junior_Engineer/07_Security_Checklist.md](Junior_Engineer/07_Security_Checklist.md)).

## Scope

Covers application-layer security controls. Infrastructure/network security (TLS termination, firewall rules, host hardening) is addressed in [10_Deployment.md](10_Deployment.md) where it depends on the hosting environment.

## Threat Model Summary

Primary threats considered: external attackers probing a publicly reachable web application (credential stuffing, SQLi, XSS, CSRF), and accidental data exposure (stack traces, verbose errors) rather than a sophisticated adversary with privileged network access. Assistants and admins are trusted operators; the audit log exists to provide accountability among trusted users, not to defend against a malicious internal actor.

## Requirement → Mechanism Mapping

| Requirement | Mechanism |
|---|---|
| **SQL Injection** | Every query goes through `mysql2`'s parameterized placeholders (`?`), written and reviewed at the repository layer only (see [01_System_Architecture.md](01_System_Architecture.md)). No string concatenation into SQL, anywhere, ever — this is a hard PR-blocking rule, not a guideline. |
| **Cross-Site Scripting (XSS)** | EJS auto-escapes all `<%= %>` output by default; `<%- %>` (raw/unescaped output) is banned outside of a short, explicitly-reviewed allowlist (e.g., rendering a known-safe internal partial) and must carry a comment justifying its use. User-supplied text (household notes, failure reasons) is always rendered via `<%= %>`. |
| **Cross-Site Request Forgery (CSRF)** | `csrf-csrf` double-submit-cookie middleware on every state-changing route (`POST`/`PUT`/`DELETE`). The token is embedded in every server-rendered form and read from a request header for JSON/fetch calls from the picking-screen JS. |
| **Clickjacking** | `helmet`'s `frameguard` (`X-Frame-Options: DENY`), reinforced by a CSP `frame-ancestors 'none'` directive. |
| **Content Security Policy** | `helmet.contentSecurityPolicy` with a strict default: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'`. No inline `<script>` blocks in any view — all JS ships as external files under `public/js/`, so no `'unsafe-inline'` is ever needed. |
| **Secure HTTP Headers** | `helmet()` applied globally in `app.js` before any route is mounted — covers `X-Content-Type-Options`, `Strict-Transport-Security`, `Referrer-Policy`, and the above. |
| **Rate Limiting** | `express-rate-limit` applied globally (generous limit, abuse-prevention only) and a strict, separate limiter on `POST /login` (e.g., 5 attempts per 15 minutes per IP) to blunt credential-stuffing attempts. |
| **Brute-Force Protection** | Login rate limiting (above) plus per-account lockout: `users.failed_login_attempts` and `users.locked_until` (see [03_Database_Design.md](03_Database_Design.md)) — an account locks for a cooldown period after repeated failures, independent of source IP, so a distributed attempt against one account is also blunted. |
| **Session Fixation** | `express-session`'s session ID is regenerated (`req.session.regenerate`) immediately upon successful login — a pre-authentication session ID is never reused post-authentication. |
| **Session Hijacking Mitigation** | Sessions are stored server-side in MySQL (never a client-trusted JWT); cookies are `HttpOnly` + `Secure` + `SameSite=Lax`; session TTL is short and sliding (renewed on activity, expiring after a fixed period of inactivity — see [Session Configuration](#session-configuration)). |
| **Secure Cookie Configuration** | `HttpOnly` (no JS access), `Secure` (HTTPS-only, enforced in all non-local environments), `SameSite=Lax` (blocks most cross-site sending while still allowing normal top-level navigation), scoped `Path`, no `Domain` attribute wider than necessary. |
| **Password Hashing** | `bcrypt`, cost factor **12 minimum**. Never a custom hash. Never reversible encryption. |
| **Environment Variables for Secrets** | All secrets (DB credentials, session secret, cookie signing key) are read exclusively through [`config/env.js`](01_System_Architecture.md), which validates presence at startup. `.env` is git-ignored; `.env.example` documents required keys with placeholder (non-real) values. See [10_Deployment.md](10_Deployment.md). |
| **Secure Error Handling** | A single centralized error-handling middleware ([`middleware/errorHandler.js`](01_System_Architecture.md)) catches every error. In production, the client sees a generic message and an internal error reference ID; the full error (including stack trace and, if relevant, the failing query — with parameter values redacted) is logged server-side via `winston` only. Stack traces and raw SQL/database errors are never sent to the client, in any environment reachable by real users. |
| **Audit Logging** | Every create/update/status-change/delete-equivalent (soft-delete) operation on a business entity writes one `audit_log` row (actor, action, entity, before/after JSON) inside the same service-layer transaction that performs the change — audit writes are never a separate, skippable step. See [03_Database_Design.md](03_Database_Design.md#audit_log). |
| **Input Validation** | `express-validator` chains declared at the route layer for every state-changing endpoint (see [04_API_Design.md](04_API_Design.md)); reject-and-report on failure, never silently coerce invalid input. |
| **Output Encoding** | Covered by EJS auto-escaping (XSS, above); additionally, all JSON responses use `res.json()` (never manual string building of JSON), which correctly encodes special characters. |
| **File Upload Validation** | Not implemented in the initial release (no file upload feature exists yet). If publication cover images are ever uploaded by users rather than shipped as static assets, this document must be updated first with: MIME-type allowlisting by content sniffing (not just file extension), file size limits, storage outside the web root or behind a controlled serving route, and re-encoding of images to strip embedded metadata/scripts. |

## Authentication & Authorization

- **Roles**: `admin`, `assistant` are active; `publisher` is reserved (see [03_Database_Design.md](03_Database_Design.md)).
- **Authorization check placement**: a route-level middleware (`middleware/auth.js`) checks `req.session.user.roleId` against the route's required role(s) before the controller runs — authorization is never implemented ad hoc inside a controller body, so every route's access level is visible in one place (the route file) rather than buried in logic.
- **Least privilege**: `assistant` accounts cannot manage other users or global settings; only `admin` accounts can.

## Session Configuration

| Setting | Value | Rationale |
|---|---|---|
| Store | `express-mysql-session` | Server-side, survives app restarts, supports the spec's `Sessions` table requirement |
| Cookie name | non-default (e.g., `sl.sid`) | Avoids advertising the framework via the default `connect.sid` name |
| `httpOnly` | `true` | No client-script access to the session cookie |
| `secure` | `true` (all non-local environments) | Cookie never sent over plain HTTP |
| `sameSite` | `Lax` | Blocks cross-site `POST` delivery of the cookie while preserving normal link navigation |
| Idle timeout | 30 minutes (configurable via `application_settings`) | Balances a shared-tablet-at-a-counter usage pattern against exposure if a device is left unattended |
| Regeneration | On login and on privilege change | Session-fixation mitigation |

## Secure Development Practices

- Dependencies are kept current; `npm audit` is run as part of CI (see [10_Deployment.md](10_Deployment.md)) and flagged findings are triaged before merge.
- Secrets are never logged — `winston` log formatting explicitly redacts known secret-shaped fields (password, token, session ID) if they ever appear in a logged object.
- Every PR touching auth, input handling, or a new route runs through [Junior_Engineer/07_Security_Checklist.md](Junior_Engineer/07_Security_Checklist.md) before review.

## Acceptance Criteria

- A fresh clone of the repository contains no real secret values anywhere in version control.
- Attempting SQL injection via any form field is inert (parameterized queries) and is covered by at least one integration test per input-bearing route category (see [09_Testing.md](09_Testing.md)).
- Triggering a server error as an unauthenticated user never returns a stack trace, file path, or SQL text in the response body.
- Five consecutive failed logins against one account lock that account for the configured cooldown, regardless of source IP.

## Future Considerations

- If publisher self-service accounts are activated ([11_Roadmap.md](11_Roadmap.md)), the same auth/session/CSRF machinery applies unchanged — only the `publisher` role's authorization scope (household-restricted reads) is new work.
- A future REST API consumed by a mobile app would need a token-based auth scheme (e.g., short-lived JWTs) alongside session auth for the web UI — this is called out explicitly so it isn't retrofitted onto the session system by mistake.
