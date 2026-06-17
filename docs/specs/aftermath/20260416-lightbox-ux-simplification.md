# Aftermath: Lightbox UX Simplification

**Date:** 2026-04-16
**Commits:** `0603cbe` refactor(ui): simplify lightbox to industry-standard click-to-close model (final), built on top of `4ea1174`, `e1f6f5c`, `a108124`, `b9a9d3a`

## Summary

Reverted an iterative mess of click-to-zoom, shift-click-zoom-out, and split
backdrop/viewport close handlers on `ImageLightbox.vue` in favor of the
universal lightbox pattern: **click anywhere closes; double-click toggles
fit/1:1; wheel and `+`/`-`/`0` handle zoom; drag pans when zoomed**. Also added
a keyboard hint strip for discoverability and tightened cursor semantics.

## Motivation

While stress-testing the image-paste feature, the lightbox's input model
accumulated contradictions:

- Click on the image zoomed in; click on the viewport background closed; click
  on the backdrop closed. Same gesture, three outcomes based on hit-target.
- Shift-click was wired as zoom-out — undiscoverable without documentation.
- The `@pointerdown.stop` on the viewport ate every click on the dark area
  surrounding the image, breaking "click outside to close" for most of the
  screen.
- A `didPan` guard had to be bolted on to stop drag-pan from also triggering
  click-zoom — a code smell caused by the overloaded click semantics.

User explicitly called out the incoherence ("we are mixing all sorts of
experiences here") and requested a UX review. A senior-designer agent
surveyed reference apps (Twitter/X, Slack, Notion, Google Photos, Figma's
image viewer, macOS Preview) and found click-to-close is dominant; only
pro creative tools like Figma's canvas use click-to-zoom, and never inside
a modal viewer.

## Changes

| File | What changed |
|------|-------------|
| `src/components/ImageLightbox.vue` | Removed `onImageClick` (click-to-zoom), removed `@click.stop` on image, removed `@click.self` on viewport, consolidated close on the backdrop's `@click` handler with an ignore-list for header/footer/broken chrome. Simplified `didPan` to only gate close-vs-pan. Added keyboard hint strip (fades after 2.5s idle, re-shows on mousemove). Tightened cursor CSS: `default` at fit, `grab` when zoomed, `grabbing` during pan. |
| `src/components/ImageLightbox.spec.ts` | Removed click-zoom and shift-click-zoom-out tests. Added click-at-fit-closes, drag-suppresses-close-via-didPan, and dblclick-doesnt-close tests. Kept Escape + backdrop-click + viewport-bg-click close tests. 24/24 passing. |

## Decisions

- **Decision:** Drop click-to-zoom and shift-click-zoom-out entirely.
  **Rationale:** Contradicts the near-universal lightbox mental model
  (Twitter, Slack, Notion, Google Photos). Wheel + `+`/`-` + footer buttons +
  double-click (fit/1:1 toggle) already cover every zoom workflow. Shift-click
  was undiscoverable and had no affordance.

- **Decision:** Collapse backdrop and viewport close handlers into a single
  `@click` on the backdrop with an ignore-list for chrome (header, footer,
  broken-state alert, nav buttons via their own `@click.stop`).
  **Rationale:** Executor agent flagged a contradiction in the spec between
  `@click.self` and "clicks bubble up and close." Resolved in favor of the
  user-facing intent — one close handler, one rule.

- **Decision:** Keep `didPan` but narrow its role to "suppress the trailing
  click of a drag-pan gesture from closing the lightbox."
  **Rationale:** Still needed to prevent the release of a pan-drag from being
  interpreted as a click. With click-to-zoom gone, the flag has one clear job
  instead of two conflicting ones.

- **Decision:** Add a visible keyboard hint strip at the bottom of the
  viewport, fading after 2.5s idle.
  **Rationale:** UX recommendation — the kept shortcuts (`← →`, `Esc`,
  `double-click`, `C`) deliver real power-user value but are invisible
  without an affordance. Single strip, no fancy composable, idle timer via
  one `setTimeout`.

- **Decision:** Update cursor to reflect actual affordance — `default` at
  fit (not `zoom-in`), `grab` when zoomed, `grabbing` during pan.
  **Rationale:** The previous `zoom-in` cursor was lying about what click
  would do. Lying cursors erode trust.

- **Decision:** No deprecation window. Flip immediately.
  **Rationale:** Feature shipped days ago, zero external consumers, no
  muscle memory to protect. Aftermath doc is the only migration artifact
  needed.

## Impact

- **R-008.3** (original requirement: "backdrop click closes") is now
  expanded to "any click on backdrop, viewport background, or image-at-fit
  closes." Not a breach — extends the literal rule, preserves the intent.
- **R-009.6** (double-click toggles fit/1:1) unchanged, still enforced.
- No downstream components consume the lightbox's mouse event contract
  directly — it's self-contained behind the `open`/`close`/`navigate`
  props/events interface, which is unchanged.
- `useFocusTrap` extraction (from a prior task) remains; still used by
  this component. No other consumers yet.
- **Not touched:** `BaseModal.vue`, `NewSessionModal.vue`, command palette,
  context menus. This aftermath is lightbox-local.
- **Future work implied but not required:** a small amendment to ADR-013
  codifying the split between "popup-local behavior belongs on the element"
  (Escape, backdrop close, focus trap) and "app-global shortcuts belong in
  the command registry" (Ctrl+K, Ctrl+W, lightbox zoom/nav). The lightbox
  now exemplifies that split cleanly.
