# 06: Frontend Implementation

## Purpose

Explain the conventions for EJS templates and vanilla JavaScript, since there is no framework or build step to lean on — consistency here is entirely a matter of following these conventions.

> **New concept — EJS:** a "templating engine." Normally the backend sends plain HTML to the browser. EJS lets you write mostly-normal HTML files with small embedded snippets of JavaScript (like `<%= household.name %>`) that get filled in with real data on the server, right before the page is sent to the browser. The browser itself never sees EJS syntax — only the final, plain HTML that comes out of it.

## View Structure

```
views/
  layouts/
    main.ejs           # <html>, <head> (CSP-safe: no inline scripts/styles), shared nav
  partials/
    statusBadge.ejs      # small, reusable fragments
    publicationCover.ejs
  households/
    list.ejs
    detail.ejs
  packages/
    prepare.ejs           # the Package Preparation screen — see 05_UI_UX_Guidelines.md
    detail.ejs
  reports/
    ...
```

- Every page extends `layouts/main.ejs`. Don't duplicate the `<head>`/nav markup in individual views.
- Repeated markup (a status badge, a publication cover thumbnail) becomes a `partials/` include, not copy-pasted across views. `include(...)` is EJS's way of inserting one template file inside another.

## Output Encoding (this is a security rule, not a style rule)

Always use `<%= value %>` (escaped) for anything derived from user or database input. Only use `<%- value %>` (raw) for markup you generated yourself and trust completely, and leave a comment explaining why it's safe. See [../06_Security.md](../06_Security.md).

> **New concept — escaping / XSS:** if a household's `notes` field contained the text `<script>stealCookies()</script>` and the page printed it directly as HTML, that script would actually run in whoever's browser views the page — this is called **Cross-Site Scripting (XSS)**, and it's a real attack, not a hypothetical one. "Escaping" means converting special characters like `<` into their safe text equivalents (`&lt;`) so the browser displays them as plain text instead of running them as code. `<%= %>` does this automatically; `<%- %>` does not — which is exactly why raw output is restricted to markup you wrote yourself, never anything that came from a form field or the database.

```ejs
<!-- Correct -->
<p><%= household.notes %></p>

<!-- Only ever for genuinely trusted, non-user-controlled markup -->
<%- include('../partials/statusBadge', { status: package.status }) %>
```

## No Inline Scripts or Styles

The Content Security Policy ([../06_Security.md](../06_Security.md)) disallows inline `<script>` blocks and inline event handlers (`onclick="..."`). All JS lives in `public/js/`, loaded via `<script src="...">`, and attaches event listeners in JS, not in markup:

```html
<!-- Bad: inline handler, blocked by CSP -->
<button onclick="prepareItem()">Prepare</button>

<!-- Good -->
<button id="prepare-btn" data-item-id="<%= item.id %>">Prepare</button>
<script src="/js/packagePrepare.js"></script>
```

```js
// public/js/packagePrepare.js
document.getElementById('prepare-btn').addEventListener('click', (e) => {
  const itemId = e.target.dataset.itemId;
  // fetch(...) to the JSON route, per 04_API_Design.md
});
```

A few pieces worth naming explicitly here, since this is plain browser JavaScript rather than anything backend-specific:

- `document.getElementById('prepare-btn')` finds the HTML element with that `id` attribute.
- `.addEventListener('click', callback)` registers a function to run whenever that element is clicked — this replaces the `onclick="..."` attribute the CSP disallows.
- `data-item-id="<%= item.id %>"` is a **data attribute** — a way to attach a piece of data to an HTML element so JavaScript can read it later. `e.target.dataset.itemId` reads it back (note `data-item-id` in HTML becomes `dataset.itemId`, camelCased, in JS).
- `fetch(...)` is the browser's built-in way to make an HTTP request from JavaScript without reloading the page — this is how the picking screen talks to the JSON routes described in [../04_API_Design.md](../04_API_Design.md) (e.g., "prepare this package") without navigating to a new page.

## CSRF Tokens in Forms

> **New concept — CSRF (Cross-Site Request Forgery):** imagine you're logged into SilverLiterature, and you visit some unrelated malicious website in another tab. Without a CSRF token, that malicious page could secretly submit a form to `silverliterature.example/households/42/deactivate` — and because your browser automatically attaches your login cookie to any request to that domain, the request would look legitimate and succeed. A CSRF token is a secret value the real page embeds in its own forms; a request without the correct token is rejected, so a form on some other website can't forge a valid one. See [../06_Security.md](../06_Security.md) for the full mechanism.

Every server-rendered form that performs a state change includes the CSRF token as a hidden field (available in the view as a local passed by the controller, e.g. `csrfToken`):

```ejs
<form method="POST" action="/households/<%= household.id %>/standing-orders">
  <input type="hidden" name="_csrf" value="<%= csrfToken %>">
  <!-- ... -->
</form>
```

For JS-driven `fetch()` calls, the token is read from a `<meta>` tag in the layout and sent as a request header — see [../06_Security.md](../06_Security.md).

## CSS

- One global stylesheet (`public/css/main.css`) plus, if a page's styling grows large, a page-specific file imported only on that page. No CSS-in-JS, no preprocessor build step (keeps the "no build step" requirement intact) — the CSS you write is exactly the CSS the browser reads, nothing compiles it first.
- Follow the visual language tokens in [../05_UI_UX_Guidelines.md](../05_UI_UX_Guidelines.md) (colors, type scale, spacing) rather than inventing new values per page.

## Vanilla JS Conventions

> **New concept — "vanilla JS":** plain JavaScript running directly in the browser, with no framework (React, Vue, etc.) managing the page for you. You read and change the page directly via the DOM (`document.getElementById`, `element.textContent = '...'`, and so on) rather than describing the page declaratively and letting a framework figure out what changed.

- No bundler, no transpilation — code runs as-authored in the browser, so stick to broadly-supported modern JS (ES2020+ is safe for current evergreen browsers).
- Each page's JS file is scoped to that page's DOM; shared logic (e.g., a fetch-with-CSRF-header helper) lives in `public/js/shared/`.
- Prefer `fetch` + small DOM updates over any temptation to build a larger client-side framework by hand — if a page's interactivity needs grow that large, that's a signal to bring the question back to the senior engineer (see [01_Role.md](01_Role.md)), not to unilaterally introduce a frontend framework (which the project spec explicitly excludes).

## Acceptance Criteria

- No view contains an inline `<script>` block or inline event-handler attribute.
- Every state-changing form includes the CSRF hidden field; every state-changing `fetch()` call sends the CSRF header.
- New pages reuse `layouts/main.ejs` and existing `partials/` rather than duplicating markup.

## Related

- [../05_UI_UX_Guidelines.md](../05_UI_UX_Guidelines.md) — the visual/interaction requirements these conventions serve.
- [../06_Security.md](../06_Security.md) — why these rules exist.
