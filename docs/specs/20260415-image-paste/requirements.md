# Feature: Image Paste

## Overview

Enable users to paste (Ctrl+V) or drag-and-drop images into the session composer, attach them to a message, and send them to Claude Code alongside the prompt text. Images are stored on disk under `~/.claudius/paste-cache/` and injected into the prompt as `[Image: <abs-path>]` tokens (Approach C: disk-first storage + path injection). The composer shows thumbnail chips with remove controls; sent messages render thumbnails that open a first-class lightbox with pan/zoom, keyboard navigation, and a context menu. Resume reconstructs attachments from historical messages by parsing the `[Image: ...]` tokens out of JSONL. This unlocks the most-requested missing capability from Claude Code's web/CLI surface for day-to-day coding workflows (design crits, bug screenshots, whiteboard photos).

## Glossary

| Term | Definition |
|------|------------|
| Attachment | An image bound to a composer draft or a sent user message |
| Paste cache | On-disk store at `~/.claudius/paste-cache/<session-id>/<uuid>.<ext>` for attached image bytes |
| Pending cache | Staging area `~/.claudius/paste-cache/_pending/<uuid>.<ext>` used before a session exists |
| Path injection | Rendering `[Image: <abs-path>]` into the prompt string sent to the Claude CLI |
| Thumbnail chip | Small image preview shown in the composer with a remove (×) button |
| Lightbox | Fullscreen modal viewer for attachments, supporting zoom/pan and navigation |
| Composer | The chat input area where the user drafts a message |
| Downscale | Resize large images to 4096px longest edge before cache write, preserving aspect ratio |

## User Stories

### US-001: Paste image from clipboard into composer
**As a** Claudius user,
**I want** to paste an image from my clipboard into the chat composer,
**So that** I can share screenshots with Claude without saving them to disk first.

**Acceptance Criteria:**
- [ ] R-001.1: Pressing Ctrl+V (Cmd+V on macOS) in the composer textarea while the clipboard contains an image writes the image bytes to `~/.claudius/paste-cache/<session-id>/<uuid>.<ext>` (or `_pending/` if no session exists yet)
- [ ] R-001.2: A thumbnail chip representing the attachment appears above the textarea within 500ms for a typical screenshot (≤4 MB, ≤2560×1440)
- [ ] R-001.3: If the clipboard contains both image and text, the image is attached and the text portion is ignored (no text inserted into textarea)
- [ ] R-001.4: While the image is being written to disk, the chip shows a spinner; the Send button is disabled until all in-flight writes resolve
- [ ] R-001.5: Successfully written chips show a file icon overlay or status dot indicating "ready"
- [ ] R-001.6: Pasting plain text (no image in clipboard) retains existing textarea paste behavior unchanged

### US-002: Drag-and-drop image files into composer
**As a** Claudius user,
**I want** to drag one or more image files from my OS file manager onto the composer,
**So that** I can attach existing images without opening a file picker.

**Acceptance Criteria:**
- [ ] R-002.1: Dragging supported image files over the composer shows a drop-zone highlight
- [ ] R-002.2: Dropping image files attaches them through the same pipeline as clipboard paste (same cache layout, same chip UI)
- [ ] R-002.3: Dragging non-image files shows no drop highlight and drop is rejected with a toast "Unsupported image format - try PNG or JPEG"
- [ ] R-002.4: Dropping a mix of supported and unsupported files attaches the supported ones and shows one aggregated rejection toast for the unsupported ones
- [ ] R-002.5: Tauri's window-level drag-drop handler does not intercept the event before it reaches the composer (drag-drop must be enabled at the component level)

### US-003: Multi-image message with rapid paste
**As a** Claudius user,
**I want** to attach up to 10 images in a single message and paste them rapidly,
**So that** I can share a sequence of screenshots in one prompt.

**Acceptance Criteria:**
- [ ] R-003.1: The composer accepts up to 10 attachments per message
- [ ] R-003.2: Attempting to add an 11th attachment shows a toast "Maximum 10 images per message" and rejects the paste/drop
- [ ] R-003.3: Rapid-fire paste (multiple pastes within 1 second) queues each write; each chip shows its own spinner until that write resolves
- [ ] R-003.4: Send is disabled whenever any chip is still in the "writing" state
- [ ] R-003.5: Thumbnails render in paste order left-to-right, wrapping to a second row if needed

### US-004: Remove attached image before sending
**As a** Claudius user,
**I want** to click the × on a thumbnail chip to remove an attachment,
**So that** I can correct mispastes without clearing the whole draft.

**Acceptance Criteria:**
- [ ] R-004.1: Each chip shows a × button on hover/focus
- [ ] R-004.2: Clicking × removes the chip from the composer and deletes the on-disk cache file
- [ ] R-004.3: If removal leaves zero attachments, Send button state returns to normal (enabled iff text is non-empty or -- per project convention -- whatever the current send rule requires)
- [ ] R-004.4: Keyboard: focusing a chip and pressing Delete or Backspace also removes it
- [ ] R-004.5: Removing a chip while its write is in-flight aborts/cleans up without leaving an orphan file

### US-005: Send images with prompt via path injection
**As a** Claudius user,
**I want** my attached images to actually reach Claude when I send the message,
**So that** Claude can read them during its response.

**Acceptance Criteria:**
- [ ] R-005.1: On send, the prompt string sent to the CLI is formatted as `[Image: <abs-path-1>]\n[Image: <abs-path-2>]\n...\n\n<user text>`
- [ ] R-005.2: Absolute paths use the OS-native form (forward slashes on Unix/mac, platform-appropriate on Windows -- must be readable by the Claude CLI subprocess)
- [ ] R-005.3: When the user message is persisted/displayed in history, the attachment chips are associated with that message (not lost on next turn)
- [ ] R-005.4: If the send itself fails (CLI error, process died), the attachments stay attached in the composer and are not deleted from cache
- [ ] R-005.5: Pasting during an in-flight streaming response stages the attachment in the composer; the message is not sent until the current turn completes and the user clicks Send

### US-006: Pre-session paste (new-session modal)
**As a** Claudius user,
**I want** to paste an image into the new-session modal's prompt field,
**So that** I can start a session with an image attached.

**Acceptance Criteria:**
- [ ] R-006.1: Paste/drop in the new-session modal writes to `~/.claudius/paste-cache/_pending/<uuid>.<ext>`
- [ ] R-006.2: On session creation, pending attachments are moved (not copied) into `~/.claudius/paste-cache/<new-session-id>/` and the prompt is injected with the updated paths
- [ ] R-006.3: If the user cancels the new-session modal, pending attachments remain in `_pending/` for later garbage collection (US-013)
- [ ] R-006.4: The move operation is atomic per-file; a partial failure rolls back the prompt injection for affected images only

### US-007: Thumbnails render in sent user messages
**As a** Claudius user,
**I want** to see my attached images as thumbnails in the chat history bubble,
**So that** I have visual context for what I sent.

**Acceptance Criteria:**
- [ ] R-007.1: A sent user message with N attachments renders N thumbnails above the text body
- [ ] R-007.2: Thumbnails are 120×120, `object-fit: cover`, with rounded corners matching the design system
- [ ] R-007.3: Thumbnails wrap to multiple rows if they exceed the bubble width
- [ ] R-007.4: Clicking a thumbnail opens the lightbox on that image (US-008)
- [ ] R-007.5: The raw `[Image: ...]` tokens are stripped from the rendered text body (only the user's typed text remains visible)

### US-008: Lightbox viewing
**As a** Claudius user,
**I want** to open a fullscreen lightbox by clicking a thumbnail,
**So that** I can see the image at full size.

**Acceptance Criteria:**
- [ ] R-008.1: Clicking any thumbnail (in composer or in history) opens a fullscreen Teleport overlay with backdrop `rgba(0, 0, 0, 0.85)`
- [ ] R-008.2: The image renders centered, scaled to fit the viewport while preserving aspect ratio
- [ ] R-008.3: Clicking the backdrop (not the image) closes the lightbox
- [ ] R-008.4: Animated GIFs and WebP animate during lightbox view (no first-frame freeze in lightbox)
- [ ] R-008.5: The lightbox uses `role="dialog"`, `aria-modal="true"`, and an `aria-label` describing the image (filename or "Pasted image N of M")
- [ ] R-008.6: Focus is trapped inside the lightbox while open; on close, focus returns to the originating thumbnail

### US-009: Lightbox keyboard navigation and zoom
**As a** keyboard-only user,
**I want** to navigate and zoom the lightbox with shortcuts,
**So that** I can inspect images without a mouse.

**Acceptance Criteria:**
- [ ] R-009.1: `Esc` closes the lightbox
- [ ] R-009.2: `←` / `→` navigate between images in the current set (composer draft set, or sent-message set); wraps at ends
- [ ] R-009.3: Mouse wheel zooms between 0.25× and 8×; anchored to cursor position
- [ ] R-009.4: `+` / `-` zoom in/out by a fixed step
- [ ] R-009.5: `0` resets zoom to fit-viewport
- [ ] R-009.6: Double-click toggles between fit-viewport and 100% (1:1) zoom
- [ ] R-009.7: When zoomed beyond fit, click-and-drag pans the image
- [ ] R-009.8: `c` copies the currently viewed image to the clipboard
- [ ] R-009.9: Keyboard shortcuts integrate with the keyboard-shortcut system (ADR-013) using a `lightbox-open` context flag

### US-010: Thumbnail context menu
**As a** Claudius user,
**I want** a right-click context menu on any thumbnail,
**So that** I can copy, reveal, or save the image.

**Acceptance Criteria:**
- [ ] R-010.1: Right-click on a thumbnail (composer or history) opens a context menu with items: Copy image, Copy path, Reveal in folder, Save as...
- [ ] R-010.2: "Copy image" writes the image bytes to the OS clipboard
- [ ] R-010.3: "Copy path" writes the absolute cache path to the OS clipboard as plain text
- [ ] R-010.4: "Reveal in folder" opens the OS file manager with the image selected
- [ ] R-010.5: "Save as..." opens an OS save-file dialog, defaulting to the original filename (or `pasted-image.<ext>` if none), and writes a copy to the chosen path
- [ ] R-010.6: Context menu follows `docs/patterns/vue-context-menu.vue` (keyboard nav, Esc dismiss, focus management)

### US-011: Resume session with cached images
**As a** Claudius user,
**I want** reopening a session to reconstitute my previously attached images as thumbnails,
**So that** the history looks the same as when I sent the messages.

**Acceptance Criteria:**
- [ ] R-011.1: JSONL parser detects `[Image: <path>]` tokens in historical user messages (one or more per message)
- [ ] R-011.2: Each detected token becomes an attachment record with the absolute path and a derived display name
- [ ] R-011.3: The rendered user-message bubble shows thumbnails for each detected image and strips the raw tokens from the displayed text
- [ ] R-011.4: Token detection tolerates both leading and interleaved placement within the message body
- [ ] R-011.5: Detected tokens outside the `~/.claudius/paste-cache/` tree (e.g., user manually referenced an arbitrary image path) are still rendered as attachments, not stripped

### US-012: Resume with missing image file
**As a** Claudius user,
**I want** clear feedback when a cached image has been deleted between sessions,
**So that** I know what's missing without a silent failure.

**Acceptance Criteria:**
- [ ] R-012.1: If the file referenced by `[Image: <path>]` no longer exists, the thumbnail renders a "broken image" placeholder chip
- [ ] R-012.2: Hovering the broken chip shows a tooltip with the attempted path
- [ ] R-012.3: Clicking a broken chip opens the lightbox in a "File not found" state showing the path
- [ ] R-012.4: The broken chip's context menu still exposes "Reveal in folder" (opens the parent directory if it exists; otherwise toasts a path-not-found error) -- Copy image and Save as... are disabled

### US-013: Session cleanup and orphan GC
**As a** Claudius user,
**I want** cached images to be cleaned up when their session is archived/deleted and when pending pastes go stale,
**So that** my disk doesn't fill with old screenshots.

**Acceptance Criteria:**
- [ ] R-013.1: When a session is archived or deleted via existing lifecycle commands, `~/.claudius/paste-cache/<session-id>/` is recursively removed
- [ ] R-013.2: On app startup, a sweep deletes files in `~/.claudius/paste-cache/_pending/` older than 24 hours (by file mtime)
- [ ] R-013.3: The GC sweep logs count and total bytes freed via `tracing::info`
- [ ] R-013.4: The GC sweep is safe against path traversal (only files directly under `_pending/` are touched; symlinks escaping the directory are skipped)
- [ ] R-013.5: Cleanup failures (permission denied, file in use) are logged as warnings and do not block app startup or the lifecycle command

### US-014: Unsupported format rejection
**As a** Claudius user,
**I want** unsupported image formats to be rejected with clear feedback,
**So that** I know to convert or choose a different image.

**Acceptance Criteria:**
- [ ] R-014.1: Supported MIME types: `image/png`, `image/jpeg`, `image/gif`, `image/webp`
- [ ] R-014.2: Unsupported types (SVG, TIFF, HEIC, BMP, anything else) are rejected with toast "Unsupported image format - try PNG or JPEG"
- [ ] R-014.3: Rejection happens before any disk write (no cache entry created)
- [ ] R-014.4: MIME is determined from clipboard/drop metadata; if absent, sniffed from the first bytes (magic number) -- extension alone is not trusted
- [ ] R-014.5: GIFs render first-frame as thumbnail; animate in lightbox

### US-015: Huge image downscaling
**As a** Claudius user,
**I want** very large images to be automatically shrunk before caching,
**So that** I don't waste disk or blow out Claude's vision context.

**Acceptance Criteria:**
- [ ] R-015.1: Images larger than 10 MB (raw bytes) OR exceeding 8000px on any axis are downscaled to 4096px longest edge before cache write
- [ ] R-015.1a: Raw image bytes exceeding 50 MB are rejected with a toast "Image too large — max 50MB" BEFORE any disk write or decode attempt (hard safety cap; precedes downscale evaluation)
- [ ] R-015.2: Aspect ratio is preserved during downscale
- [ ] R-015.3: Downscaled images are re-encoded in their original format where lossy is acceptable (PNG stays PNG, JPEG stays JPEG at quality ≥ 85, WebP stays WebP; animated GIFs are downscaled but remain animated)
- [ ] R-015.4: A visual indicator on the chip (badge or icon) shows the attachment was compressed
- [ ] R-015.5: The lightbox/tooltip on a downscaled image shows original dimensions and downscaled dimensions
- [ ] R-015.6: Downscale happens in Rust (not the WebView) to avoid blocking the UI

### US-016: Disk write failure handling
**As a** Claudius user,
**I want** disk failures during paste to surface clearly,
**So that** I don't think an image attached when it didn't.

**Acceptance Criteria:**
- [ ] R-016.1: If the cache write fails (disk full, permission denied, path invalid), a toast error appears with the underlying reason (truncated to a user-friendly message)
- [ ] R-016.2: The attachment is not added to the composer; no chip is rendered
- [ ] R-016.3: Composer text state is preserved (user's typed text is untouched)
- [ ] R-016.4: The failure is logged at `error` level with structured fields (session id, attempted path, error kind)
- [ ] R-016.5: Partial writes (file created but truncated) are cleaned up before the toast fires

### US-017: Accessibility
**As a** screen reader or keyboard-only user,
**I want** attachments, thumbnails, and the lightbox to meet WCAG requirements,
**So that** I can use image paste without a mouse.

**Acceptance Criteria:**
- [ ] R-017.1: Every thumbnail img has `alt` text set to the original filename or `Pasted image N of M` when no filename exists
- [ ] R-017.2: Chip remove buttons have `aria-label="Remove attachment: <name>"`
- [ ] R-017.3: The composer's attachment row has `role="list"` and each chip has `role="listitem"`
- [ ] R-017.4: Lightbox traps focus; focus returns to the originating thumbnail on close
- [ ] R-017.5: All interactive controls (chip, remove button, lightbox buttons, context menu items) are reachable by Tab and operable by Enter/Space
- [ ] R-017.6: Color contrast for chip borders, broken-image icon, and lightbox controls meets WCAG AA per `docs/standards/accessibility.md`
- [ ] R-017.7: Screen reader announces attachment count change when adding/removing (live region)

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| Paste cache service (Rust) | Unit | Write, delete, move (_pending -> session), path sanitization, overwrite behavior |
| MIME detection | Unit (Rust) | Magic-number sniffing, metadata-vs-extension precedence, unsupported rejection |
| Downscale | Unit (Rust) | 10MB/8000px triggers, aspect preservation, format preservation, animated GIF handling |
| Orphan GC | Unit (Rust) | 24h cutoff, symlink escape rejection, directory-only vs file-only handling |
| JSONL `[Image: ...]` parsing | Unit (Rust) | Token extraction, multiple tokens, interleaved tokens, ignored outside-cache paths |
| Lifecycle cleanup hook | Integration (Rust) | Archive/delete a session wipes its cache dir |
| Composer paste handler | Unit (Vue) | Clipboard image extraction, image+text -> image wins, max-10 cap, rapid-paste queueing |
| Composer drop handler | Unit (Vue) | Drop accepts/rejects correct MIME, aggregated rejection toasts, drop-zone highlight |
| Attachment chip | Unit (Vue) | Render states (writing/ready/broken/compressed), remove interaction, keyboard delete |
| Lightbox component | Unit (Vue) | Keyboard shortcuts, zoom/pan math, focus trap, arrow navigation with wrap |
| Lightbox context menu | Unit (Vue) | Menu items present, Copy image/path, Save as... dialog, broken-state menu filtering |
| New-session modal pending flow | Integration (Vue) | Paste into modal -> session create -> files moved and paths rewritten |
| End-to-end send | Integration | Paste -> chip ready -> send -> CLI receives injected path -> message rendered with thumbnail |
| Resume with missing file | Integration | JSONL with dangling path -> broken chip -> lightbox "not found" state |
| ARIA + keyboard | Unit (Vue) | role/aria-label attributes, Tab order, focus return on lightbox close |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention (Vue) and `mod tests` in-file (Rust), co-located with source
- Shared test factories go in `src/test/factories.ts` and `crates/claudius-core/src/test_helpers/`
- Mock external dependencies (IPC, Tauri APIs, clipboard, filesystem where feasible), not internal modules
- Use temp directories (`tempfile` crate) for Rust filesystem tests

## Non-Functional Requirements

### Performance
- Thumbnail generation and disk write for a typical screenshot (≤4 MB, ≤2560×1440) completes in under 500ms on a mid-range dev machine
- Downscale of a 20 MB / 10000px image completes in under 2s
- Lightbox initial render after thumbnail click is under 100ms perceived (actual decode may lag for huge images with a loading indicator)
- Orphan GC sweep completes in under 250ms for a `_pending/` dir containing ≤1000 files

### Accessibility
- Conforms to WCAG 2.1 AA per `docs/standards/accessibility.md`
- All functionality available via keyboard alone
- Screen reader tested with NVDA (Windows) minimum
- Focus always visible; focus-trap in lightbox; focus return on close

### Security
- Reject any MIME type outside the supported list; sniff magic numbers, never trust extension alone
- Generated cache filenames use UUID v4 + validated extension from the sniffed MIME type (no user-controlled filename components in the on-disk name)
- Orphan GC never follows symlinks that escape `~/.claudius/paste-cache/_pending/`; only files directly inside the directory are candidates
- No path traversal: cache paths are constructed by joining the cache root with validated UUID filenames only
- Image bytes written with `0600` permissions where POSIX applies; on Windows, ACL inherits from the parent `.claudius/` directory
- Do not log image content or raw bytes; log only paths, sizes, and error kinds

### Observability
- `tracing` logs at paste entry, disk write start/complete/fail, downscale trigger, GC sweep summary, lifecycle cleanup
- Frontend logger (`createLogger('composer:paste')`, `createLogger('lightbox')`) covers user interactions: paste received, drop received, chip removed, lightbox open/close, context-menu action

## Out of Scope

- **Stream-json input mode** -- sending images as proper content blocks via stdin JSON; deferred to a follow-up spec once the path-injection approach has real-world usage data (documented trade-off vs ADR-009 web portability)
- Web/browser deployment support for this feature; image paste is desktop-only for v1 and documented as a known web-portability gap
- Editing/annotating images before sending (crop, redact, draw)
- OCR or text extraction from images in Claudius (Claude handles vision natively)
- Video or audio attachments
- Image upload to a remote host or CDN
- Arbitrary file attachments (PDF, docs) -- images only for v1
- Server/cloud-side image storage or sync across devices
- Image galleries or a dedicated "attachments" browser panel
- Inline image preview in the assistant's response markdown (unless Claude emits an `[Image: ...]` token itself, which is out of scope here)

## Dependencies

- **Tauri plugin:** `tauri-plugin-clipboard-manager` (new dependency) -- for reading image bytes from the OS clipboard reliably across platforms
- **Rust crate:** an image-processing crate (e.g., `image`) for MIME sniffing, decoding, and downscaling -- exact choice decided in design phase
- `src/components/ChatInput.vue` (or its successor composer component) -- the textarea host for paste/drop handlers
- `src/components/NewSessionModal.vue` -- pending-cache flow for pre-session pastes
- `crates/claudius-core/src/features/browser/jsonl_parser.rs` -- extend to extract `[Image: ...]` tokens from historical messages
- `crates/claudius-core/src/features/session/` -- archive/delete lifecycle hook insertion point
- `~/.claudius/` user data directory (ADR-011) -- paste cache lives here
- Keyboard shortcut system (ADR-013) -- register `lightbox-open` context and bind shortcuts
- Existing toast/notification system -- surface rejection, disk-failure, and downscale-compressed messages
- Existing context menu pattern (`docs/patterns/vue-context-menu.vue`) -- thumbnail right-click
- Existing modal/overlay patterns (`docs/patterns/vue-modal.vue`, `docs/patterns/vue-overlay.vue`) -- lightbox scaffolding

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Web Portability ADR | `docs/adr/009-web-portability.md` | Path injection breaks the web story; document as known trade-off, resolved by future stream-json follow-up |
| Claude Code Data Integration | `docs/adr/010-claude-code-data-integration.md` | Read-only contract for `~/.claude/` JSONL; this feature only writes into `~/.claudius/`, never Claude's dir |
| Claudius User Data Directory | `docs/adr/011-claudius-user-data-directory.md` | `~/.claudius/paste-cache/` subdirectory sits inside the user data dir; follows its layout and permissions rules |
| Keyboard Shortcut System | `docs/adr/013-keyboard-shortcut-system.md` | Lightbox registers a `lightbox-open` context flag and binds Esc/arrows/+/-/0/c through the command system |
| Session Controller Architecture | `docs/adr/014-session-controller-architecture.md` | Per-session attachment state owned by the session controller; paste actions route through it |
| Persistent Process Architecture | `docs/adr/012-persistent-process-architecture.md` | Paste-during-streaming behavior intersects with the persistent-process turn model |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | Prompt/message shape; `[Image: ...]` tokens will live inside the existing user-message text field |
| Coding Standards | `docs/standards.md` | Module boundaries, error handling (`PasteCacheError`), IPC wrapping, tracing requirements |
| Accessibility Standards | `docs/standards/accessibility.md` | Lightbox dialog pattern, focus trap, alt text, keyboard operability, color contrast |
| Modal Pattern | `docs/patterns/vue-modal.vue` | Lightbox modal scaffolding (Teleport, focus trap, transitions) |
| Overlay Pattern | `docs/patterns/vue-overlay.vue` | Backdrop/overlay structure for lightbox |
| Context Menu Pattern | `docs/patterns/vue-context-menu.vue` | Thumbnail right-click menu |
| Drag-Drop Pattern | `docs/patterns/vue-drag-drop.ts` | HTML5 drag-and-drop composable for composer drop zone |
| Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` | Arrow-key navigation inside lightbox across multi-image sets |
| Vue Component Pattern | `docs/patterns/vue-component.vue` | Baseline structure for new components (AttachmentChip, Lightbox, LightboxContextMenu) |
| Rust Error Pattern | `docs/patterns/rust-error.rs` | `PasteCacheError` / `ImageProcessingError` enum shape |
| IPC Wrapper Pattern | `docs/patterns/ipc-wrapper.ts` | Typed frontend wrapper for new `paste_*` commands |
| Tauri DnD Gotcha | `CLAUDE.md` (Tauri Gotchas) | `dragDropEnabled: false` in `tauri.conf.json` required for in-page HTML5 drag-drop on Windows |

## Open Questions

- [ ] OQ-001: **Image processing crate choice.** `image` crate is the obvious default (pure Rust, handles PNG/JPEG/GIF/WebP decode + resize). Does the team want to evaluate `fast_image_resize` for speed, or commit to `image` end-to-end? Recommend: `image` for v1, revisit if downscale perf is a problem.
- [ ] OQ-002: **Animated GIF downscaling.** `image` crate's animated GIF support is weaker than still-image pipelines; do we accept first-frame-only downscale for oversized animated GIFs (with an explicit toast), or pull in `gif` + `gif-dispose` for full frame-by-frame resize? Recommend: first-frame-only for v1 + toast, flag as known limitation.
- [ ] OQ-003: **Cache directory granularity.** Per-session subdir (`paste-cache/<session-id>/`) is clean but leaves empty dirs after send if we move files. Confirm: we keep the dir around as long as the session is active (matches the lifecycle hook design).
- [ ] OQ-004: **Path format in `[Image: ...]` token on Windows.** Claude CLI may or may not accept backslash paths directly. Do we normalize to forward slashes, wrap in quotes, or pass OS-native? Recommend: test against CLI during design phase; default to OS-native with a fallback to forward-slash if CLI rejects.
- [ ] OQ-005: **Clipboard "Copy image" format on Linux.** X11 vs Wayland clipboard image semantics differ; `tauri-plugin-clipboard-manager` coverage varies. Is Linux a day-1 target for the Copy-image context action, or acceptable to defer to best-effort? Recommend: best-effort on Linux for v1, document gap.
- [ ] OQ-006: **Thumbnail generation location.** Generate a separate small thumbnail file (fast chip render) or decode-on-the-fly from the full-res cache file (simpler, no second artifact to GC)? Recommend: decode-on-the-fly using a CSS-constrained `<img>` with `loading="lazy"` and rely on the browser cache; revisit if perf is a problem.
- [ ] OQ-007: **Max attachment count (10).** Is 10 the right cap? Claude's vision API limits and context budget may suggest lower (3-5) or higher. Recommend: 10 is the UX cap; add a soft warning at 5 if user research later justifies.

## Review

_Not yet reviewed. Run `/spec-review image-paste` to analyze this document against the codebase._
