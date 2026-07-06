# 05 — UI/UX Guidelines

## Purpose

Define the visual and interaction language for SilverLiterature so that every page feels consistent, and so the highest-stakes page — Package Preparation — is built to the standard the business requires: fast, unambiguous, and usable on a tablet at a literature counter.

## Scope

Covers design philosophy, page inventory, the Package Preparation screen in detail, and responsive/device requirements. Does not cover backend behavior (see [04_API_Design.md](04_API_Design.md)) or the business rules driving what's displayed (see [02_Business_Requirements.md](02_Business_Requirements.md)).

## Assumptions

- Primary devices: tablets (10"+) in landscape or portrait, and desktop browsers. Phone-sized screens are usable but not the primary design target for this release.
- Users may be standing, wearing gloves in cold storage areas, or handling literature with one hand — controls must tolerate imprecise taps.
- Network conditions at the literature counter may be poor; pages must be lightweight and functional without relying on a fast connection.

## Design Philosophy

This is professional operational software, not a consumer app. Every choice favors speed and clarity over visual flourish:

- **Large, touch-friendly controls.** Minimum tap target 44×44px; primary action buttons are large and full-width or near-full-width on tablet layouts.
- **Minimal clicks.** The most common action (prepare → confirm a package) must be reachable in as few taps as the business logic allows — ideally household search → prepare → confirm.
- **Minimal scrolling.** Picking screens fit the picking list on one screen where possible; long lists paginate or group rather than requiring extensive scroll-and-lose-place.
- **Clear status indicators.** Every status-bearing entity (package, standing order, stock level) uses consistent color + text + icon — never color alone (accessibility; see below).
- **No unnecessary animation.** Transitions are instant or near-instant (sub-150ms if any transition exists at all). No decorative motion.
- **No visual clutter.** Generous whitespace, a restricted color and type palette, no marketing-style imagery beyond publication cover thumbnails (which are functional — they help an assistant visually confirm the right item).

## Visual Language

| Token | Value | Usage |
|---|---|---|
| Primary action color | High-contrast blue | Primary buttons ("Prepare Package", "Confirm Delivery") |
| Success | Green | Delivered, in-stock indicators |
| Warning | Amber | Low stock, delivery attempted / pending |
| Danger | Red | Delivery failed, insufficient stock, destructive actions |
| Neutral surface | Light gray / white | Page backgrounds, cards |
| Font | System font stack (`-apple-system, Segoe UI, Roboto, sans-serif`) | No custom web font loading — one less network dependency, instant text render |
| Base type size | 16px minimum, 18–20px on picking screens | Legible at arm's length on a tablet |

Status is always communicated with **text + icon + color together**, never color alone, so the UI remains usable for color-blind users and legible on low-quality screens.

## Page Inventory

| Page | Primary user goal |
|---|---|
| Login | Authenticate quickly |
| Dashboard | See today's worklist: households in "Needed" state, low-stock warnings |
| Household List / Search | Find a household fast (search by name, filter by status) |
| Household Detail | See standing orders, distribution history, computed next-needed items |
| **Package Preparation** | The core workflow — see below |
| Package Detail / Receipt | Confirm what was included in a past package |
| Shipment Intake | Record a new shipment quickly, line item by line item |
| Inventory Report | See stock levels at a glance |
| Reports (various) | Answer a specific operational or statistical question |
| Admin: Users / Settings | Infrequent, lower design priority — functional forms are sufficient |

## Package Preparation Screen (Primary Page)

This page must resemble a warehouse picking screen: the assistant scans the list, confirms it's correct, and taps once to commit.

**Required elements per line item:**

- Publication cover thumbnail (small, consistent aspect ratio, fallback placeholder if no image is set)
- Publication title
- Issue label (e.g., "August 2026", or blank/"—" for non-periodical publications' `STANDARD` issue)
- Quantity (large, clearly editable via +/− steppers, not a bare text input, to avoid accidental typos on a touch device)
- Status/availability: **Available**, **Insufficient Stock** (line item disabled for confirmation until resolved), or **Already Prepared Elsewhere** (should not normally appear — see [04_API_Design.md](04_API_Design.md) conflict handling — but the UI must be able to display it if a race is caught)
- Delivery state indicator, once a package exists: Prepared / Delivery Attempted / Delivered / Delivery Failed

**Layout:**

```
┌─────────────────────────────────────────────┐
│ ← Back      Household: Smith Family     [≡] │
├─────────────────────────────────────────────┤
│ [cover] Watchtower Study Ed. — August 2026   │
│         Qty: [ − ] 1 [ + ]      ✔ Available   │
├─────────────────────────────────────────────┤
│ [cover] Meeting Workbook — August 2026        │
│         Qty: [ − ] 1 [ + ]      ✔ Available   │
├─────────────────────────────────────────────┤
│                                                │
│           [   Prepare Package (large)   ]     │
└─────────────────────────────────────────────┘
```

- No item the assistant needs to add manually appears here under normal operation — the list is entirely computed by the next-issue resolution algorithm. Manual add/remove is a secondary, clearly de-emphasized control for exceptions, not the primary path.
- The confirm button is disabled (not hidden — hidden controls create confusion about what's possible) while any line item is in an unresolved/insufficient-stock state, with inline text explaining why.
- After confirmation, the page transitions directly to the package's delivery-attempt controls (Attempt Delivery → Delivered/Failed), since preparing and then immediately attempting delivery is the common same-visit flow.

## Responsive Behavior

- **Tablet (primary target)**: single-column picking list, large touch targets, sticky "Prepare Package" action at the bottom of the viewport so it never requires scrolling to reach.
- **Desktop**: same layout, optionally wider cards in a single column (not multi-column — multi-column picking lists increase the chance of confirming the wrong row).
- **Phone**: functional but not optimized in this release; same single-column layout, acceptable if it requires more scrolling.

## Accessibility

- Minimum contrast ratio 4.5:1 for text.
- All interactive controls reachable and operable via keyboard (desktop use case) in addition to touch.
- Status never conveyed by color alone (see Visual Language above).
- Form inputs always have visible, associated `<label>` elements — no placeholder-only labeling.

## Acceptance Criteria

- On a 10" tablet, the Package Preparation screen for a typical household (2–4 line items) requires no vertical scrolling to see all items and the confirm action.
- Every status indicator on every page pairs color with text and/or an icon.
- The primary action button on every page is reachable with the thumb in a natural one-handed tablet grip (bottom-anchored on mobile/tablet layouts).

## Future Considerations

- Barcode/QR scanning ([11_Roadmap.md](11_Roadmap.md)) would add a scan-input affordance to the Package Preparation and Shipment Intake screens without changing their layout.
- A dedicated print stylesheet for package receipts/labels is a natural extension of the existing Package Detail page.
