# Design: Image Paste

## Technical Overview

Image Paste introduces an end-to-end attachment pipeline for the chat composer using **Approach C** (disk-first storage + `[Image: <abs-path>]` path-injection into the outgoing prompt). The feature spans three layers:

1. **Rust core** -- a new `paste_cache` module (trait + filesystem impl), a new `image_processing` helper (MIME sniffing, downscaling via the `image` crate), new Tauri commands, and an extension to the JSONL parser to extract `[Image: ...]` tokens from historical user messages. Lifecycle hooks call into the cache for archive/delete.
2. **IPC surface** -- typed frontend wrappers (`src/ipc/pasteCache.ts`), a generated `PasteCacheEntry` specta type, and a new `ImageRef[]` field that flows alongside the prompt string through `send`/`resume`/`fork` so the provider is responsible for stringifying into `[Image: ...]` tokens.
3. **Vue frontend** -- a `useImagePaste` composable wired into `ChatInput.vue` and `NewSessionModal.vue`; new `ImageAttachmentChip.vue`, `ImageLightbox.vue`, `MessageImageGallery.vue`, and a thumbnail context menu; integration with the existing keyboard-shortcut system (ADR-013) via a `lightbox-open` context flag.

The feature sits inside the existing trait-based DI architecture: a `PasteCacheManager` trait in `core/` with a filesystem impl in `features/`, exposed via Tauri managed state. All disk work (write, downscale, GC, lifecycle wipe) happens in Rust so the WebView never blocks on image bytes. Path-injection into the CLI prompt is deliberate and temporary -- the design records this as a web-portability trade-off (ADR-009) to be revisited by a future stream-json follow-up spec.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| ADR-011 Claudius User Data Directory | Done | `~/.claudius/paste-cache/` lives inside the Claudius user data dir |
| ADR-013 Keyboard Shortcut System | Done | Lightbox registers `lightbox-open` context flag and binds shortcuts |
| ADR-014 Session Controller Architecture | Done | Per-session attachment state is owned by the controller |
| Session Lifecycle (archive/restore/delete) | Done | Lifecycle hooks call into paste cache for per-session cleanup |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Web Portability ADR | `docs/adr/009-web-portability.md` | Path injection breaks the web story; documented as a known trade-off pending stream-json follow-up |
| Claude Code Data Integration | `docs/adr/010-claude-code-data-integration.md` | Read-only contract for `~/.claude/`; this feature writes only into `~/.claudius/` |
| Claudius User Data Directory | `docs/adr/011-claudius-user-data-directory.md` | Defines `~/.claudius/` layout and permissions inherited by `paste-cache/` |
| Persistent Process Architecture | `docs/adr/012-persistent-process-architecture.md` | Paste-during-streaming intersects the persistent-process turn model |
| Keyboard Shortcut System | `docs/adr/013-keyboard-shortcut-system.md` | `lightbox-open` context flag and command bindings |
| Session Controller Architecture | `docs/adr/014-session-controller-architecture.md` | Attachment state owned per-controller; paste actions route through it |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | `[Image: ...]` tokens live inside the existing user-message text field |
| Coding Standards | `docs/standards.md` | Module boundaries, error enums, barrel exports, tracing requirements |
| Accessibility Standards | `docs/standards/accessibility.md` | Dialog pattern, focus trap, alt text, color contrast for lightbox |
| Modal Pattern | `docs/patterns/vue-modal.vue` | Lightbox scaffolding (Teleport, focus trap, transitions) |
| Overlay Pattern | `docs/patterns/vue-overlay.vue` | Lightbox backdrop/overlay structure |
| Context Menu Pattern | `docs/patterns/vue-context-menu.vue` | Thumbnail right-click menu |
| Drag-Drop Pattern | `docs/patterns/vue-drag-drop.ts` | Composer drop-zone composable |
| Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` | Arrow-key nav across multi-image lightbox sets |
| Vue Component Pattern | `docs/patterns/vue-component.vue` | Baseline for new components |
| Rust Error Pattern | `docs/patterns/rust-error.rs` | `PasteCacheError` / `ImageProcessingError` enum shape |
| IPC Wrapper Pattern | `docs/patterns/ipc-wrapper.ts` | Typed frontend wrappers for `paste_*` commands |
| Tauri DnD Gotcha | `CLAUDE.md` (Tauri Gotchas) | `dragDropEnabled: false` required for in-page HTML5 drag-drop on Windows |
| Logger Utility | `src/utils/logger.ts` | Frontend `createLogger('composer:paste')`, `createLogger('lightbox')` |

## Technical Approach

### Section 1: Core Trait + Error (Rust)

A new `core/paste_cache/` module defines the abstraction:

- `PasteCacheManager` trait (`#[async_trait]`, `Send + Sync`) with:
  - `save(session_id: Option<&str>, bytes: &[u8], mime: &str, original_name: Option<&str>) -> Result<PasteCacheEntry>`
  - `delete_entry(path: &Path) -> Result<()>`
  - `delete_session(session_id: &str) -> Result<()>`
  - `promote_pending_to_session(session_id: &str, entries: &[PasteCacheEntry]) -> Result<Vec<PasteCacheEntry>>`
  - `gc_pending(max_age: Duration) -> Result<GcReport>`
- `PasteCacheEntry` struct (specta-exported): `path: String` (IPC-friendly, consistent with `ImageRef.path: String`; converted to `Path`/`PathBuf` internally in Rust only where needed), `mime: String`, `ext: String`, `size_bytes: u64`, `width: u32`, `height: u32`, `original_name: Option<String>`, `downscaled: bool`, `original_width: Option<u32>`, `original_height: Option<u32>`, `animated: bool`, `session_id: Option<String>`.
- `GcReport`: `files_deleted: u64`, `bytes_freed: u64`.
- `PasteCacheError` enum (`thiserror`) with variants: `UnsupportedMime`, `TooManyAttachments`, `MimeSniffFailed`, `DecodeFailed`, `EncodeFailed`, `IoError`, `SessionDirMissing`, `PathTraversal`, `NotFound`. Maps directly to `CommandError` in `src-tauri/src/commands/error.rs` (addresses R-016.1, R-016.4).

Addresses requirements: R-001.1, R-005.1--R-005.2, R-006.1--R-006.4, R-013.1--R-013.5, R-015.1--R-015.6, R-016.1--R-016.5.

### Section 2: Filesystem Implementation (Rust)

`features/paste_cache/filesystem.rs` implements `PasteCacheManager`:

- Cache root resolved from the Claudius user data dir (ADR-011): `<claudius_home>/paste-cache/`.
- `save` flow:
  1. Validate MIME against allowlist `{image/png, image/jpeg, image/gif, image/webp}`. Unknown → `UnsupportedMime` (R-014.1--R-014.2).
  2. Magic-number sniff via `infer` crate or `image::guess_format`; reject if sniffed MIME ≠ declared (R-014.4).
  3. Decode with `image` crate. If animated (multi-frame GIF/WebP detected via frame iterator count > 1), flag `animated = true` and **skip downscaling** (decision: preserve animation fidelity; static only gets shrunk).
  4. For still images: if raw bytes > 10 MB OR any axis > 8000 px, downscale via `image::imageops::resize` (Lanczos3) to 4096 px longest edge, re-encode in original format (PNG → PNG, JPEG → JPEG q≥85, WebP → WebP) (R-015.1--R-015.3, R-015.6).
  5. Generate filename `<uuid-v4>.<ext>` where `ext` is derived from sniffed MIME only (R-014.4, security hardening).
  6. Write to `<cache-root>/<session-id>/<file>` (or `<cache-root>/_pending/<file>`). Create parent dir with `create_dir_all`. POSIX `0600` via `OpenOptions::mode`; Windows inherits parent ACL.
  7. Return `PasteCacheEntry` with dimensions, animated flag, and downscale metadata.
- `promote_pending_to_session`: rename files from `_pending/<file>` → `<session-id>/<file>` atomically per file via `std::fs::rename`; if rename fails (cross-device, rare), fall back to copy+delete. Per-file failure is surfaced back; the caller rolls back prompt injection for the failed entries only (R-006.2, R-006.4).
- `delete_session`: `remove_dir_all` for `<cache-root>/<session-id>/`. Logs count/bytes freed at `info`.
- `gc_pending(24h)`:
  - Iterate direct children of `_pending/` via `read_dir` (non-recursive).
  - For each entry: `symlink_metadata` → reject if `is_symlink()`; reject if `is_dir()`; compute age from `mtime`; delete if older than cutoff (R-013.2, R-013.4).
  - Returns `GcReport`. Per-file errors logged at `warn`, not propagated (R-013.5).
- Path-traversal defense: cache paths are constructed only by joining the cache root with validated UUID filenames; no user-controlled path components ever reach the filesystem.

All operations wrap `tracing::instrument` with structured fields: `session_id`, `path`, `size_bytes`, `downscaled`, `duration_ms`.

### Section 3: Image Processing Helpers (Rust)

`features/paste_cache/image_ops.rs` (module-private helpers):

- `sniff_mime(bytes: &[u8]) -> Result<&'static str>` via `image::guess_format`, mapped to canonical MIME string.
- `is_animated(bytes: &[u8], mime: &str) -> bool` via `image::codecs::gif::GifDecoder::into_frames().take(2).count() > 1` (similar for WebP via `image::codecs::webp::WebPDecoder` once stable; fall back to "maybe" for webp and skip downscale if uncertain).
- `downscale(bytes, mime) -> Result<(Vec<u8>, u32, u32)>` returning downscaled bytes + new dims. Re-encodes via `image::ImageEncoder` for the source format.
- Pure functions with unit tests using fixture bytes in `crates/claudius-core/tests/fixtures/images/`.

### Section 4: Tauri Commands + DI Wiring (Rust)

New file `src-tauri/src/commands/paste_cache.rs` exposes three commands (snake_case):

| Command | Signature | Notes |
|---------|-----------|-------|
| `save_paste_image` | `(session_id: Option<String>, bytes: Vec<u8>, mime: String, original_name: Option<String>) -> PasteCacheEntry` | Front door for paste + drop |
| `delete_paste_image` | `(path: String) -> ()` | Chip remove (R-004.2, R-004.5) |
| `delete_session_paste_cache` | `(session_id: String) -> ()` | Lifecycle hook |
| `promote_pending_paste_cache` | `(session_id: String, paths: Vec<String>) -> Vec<PasteCacheEntry>` | New-session pending → session rename (R-006.2) |
| `gc_pending_paste_cache` | `() -> GcReport` | Called once on app startup |

Handlers are thin: extract args → call `Arc<dyn PasteCacheManager>` from managed state → map `PasteCacheError` → `CommandError` → shape response. Wiring in `src-tauri/src/lib.rs` (composition root — `main.rs` is a thin entry point) constructs the filesystem impl and registers it in `State<Arc<dyn PasteCacheManager>>`. The `From<PasteCacheError> for CommandError` impl lives adjacent to `CommandError` itself in `crates/claudius-core/src/commands/error.rs` (the Tauri-side `src-tauri/src/commands/error.rs` is a pure re-export of that type). `gc_pending_paste_cache` is invoked once from the startup sequence via the existing startup activity registry (`docs/patterns/loading-activity.md`). Project-level lifecycle cleanup cascades into the cache (see Section 13): `archive_project` and `delete_project` in `src-tauri/src/commands/browser.rs` resolve the project's session id set (via `ProjectSource::list_sessions(...).map(|s| s.id)` or a dedicated `list_session_ids_for_project` helper) and call `delete_session_paste_cache` for each before/after the lifecycle op succeeds.

### Section 5: Prompt Assembly + Attachment Flow (Rust)

Keep the string-prompt interface but flow attachments as a parallel `Vec<ImageRef>` field all the way to the provider:

- `ImageRef { path: String, display_name: Option<String> }` (specta-exported type).
- Existing `ProviderPromptOptions` (or equivalent) gains `attachments: Vec<ImageRef>`.
- `ClaudeCodeProvider::build_args` (or a new helper `build_prompt`) prepends, **before** the user text:
  - `[Image: <path-1>]\n[Image: <path-2>]\n...\n\n<user text>`
  - Paths are OS-native. On Windows: backslashes. If the path contains whitespace, wrap the whole path in double quotes: `[Image: "C:\path with spaces\file.png"]`. Non-whitespace paths stay unquoted (simpler, matches CLI habits).
  - Quoting rule: `if path.contains(char::is_whitespace) { format!("[Image: \"{}\"]", path) } else { format!("[Image: {}]", path) }`.
- Both `execute` and `resume` branches call the same assembly helper so the injection lives in one place. `send_followup` on the persistent process also goes through this helper. Addresses R-005.1--R-005.5.

#### CLI smoke finding (T-006a)

Verified on Windows 11 with `claude.exe` v2.1.110, `claude -p "..." --output-format stream-json --verbose`, using a 64x64 red PNG with a "TEST" label. Ran all four required path-format variants plus one bonus:

| # | Token form | Example | Result |
|---|------------|---------|--------|
| 1 | Unquoted backslash, no spaces | `[Image: C:\temp\smoke\no-spaces\test.png]` | ✅ Claude described the image ("TEST in white bold text on a red square") |
| 2 | Quoted backslash, with spaces | `[Image: "C:\temp\smoke\path with spaces\test.png"]` | ✅ Described correctly |
| 3 | Unquoted forward slash, no spaces | `[Image: C:/temp/smoke/no-spaces/test.png]` | ✅ Described correctly |
| 4 | Quoted forward slash, with spaces | `[Image: "C:/temp/smoke/path with spaces/test.png"]` | ✅ Described correctly |
| 5 (bonus) | Unquoted backslash, with spaces | `[Image: C:\temp\smoke\path with spaces\test.png]` | ✅ Described correctly (closing `]` bounds path) |

**Critical observation:** Claude Code does NOT treat `[Image: ...]` as a native vision content block. Instead, it parses the path out of the token and invokes its own **Read** tool on the file, which loads the bytes as a `tool_result` image. Net-effect is identical (the assistant sees the image), but this has important consequences:

1. **The path must be Read-tool-resolvable.** Absolute paths on the local filesystem work on Windows regardless of separator style. UNC paths, symlinks pointing outside the workspace, and paths outside Claude's approved roots could fail in restricted policy modes.
2. **This is a Claude Code CLI convention, not a stream-json input-mode feature.** When we eventually ship stream-json input-mode (out-of-scope follow-up), attachments will flow as proper `content[].type=image` blocks and bypass the Read-tool round-trip.
3. **No escape-sequence gotchas observed.** Backslashes, forward slashes, quoted, unquoted — all five tested forms succeeded.

**Locked decision:** **OS-native path + quote-if-whitespace** (as originally designed in this section). Rationale:
- All tested variants work, so we pick the most conservative form.
- Matches the intuitive `"path with spaces"` convention users already know from shells and CLI flags.
- The quoting rule (`path.contains(char::is_whitespace) → wrap in quotes`) is a single-line invariant with trivial round-trip semantics for the JSONL parser's regex (already handles both quoted and unquoted capture groups per Section 6).
- OS-native means: on Windows we keep `\`; on Unix/macOS we keep `/`. No normalization step required.

**No changes to the existing rule.** T-007 proceeds with `build_prompt` as specified above.

Fixture location used for the smoke: `C:\temp\claudius-smoke\` (ephemeral; safe to delete). Session IDs of the five runs are available in `~/.claude/projects/C--temp/` JSONL if re-verification is needed.

### Section 6: JSONL Reconstitution (Rust)

Extend `crates/claudius-core/src/features/browser/jsonl_parser.rs`:

- New regex: `\[Image:\s*(?:"([^"]+)"|([^\]]+?))\s*\]` -- handles both quoted and unquoted tokens. Capture group 1 = quoted, group 2 = unquoted.
- For each parsed user message: run token extraction before markdown rendering. Each match:
  1. Trim whitespace; normalize path separator.
  2. Push into `attachments: Vec<ImageRef>` — a top-level field on `SessionMessage` (NOT nested inside `SessionContent`), declared as `#[serde(default, skip_serializing_if = "Vec::is_empty")]` so historical JSONL lines and empty-attachment messages serialize cleanly.
  3. Remove the token from the text body of `SessionContent::Text(...)` (collapse adjacent whitespace).
- Tokens outside `~/.claudius/paste-cache/` are still extracted (R-011.5): the parser does not discriminate based on location. Missing-file detection is a frontend concern (filesystem check via a lightweight command or `<img>` `onerror`).
- Unit tests cover: single leading token, multiple tokens, interleaved token, quoted path with spaces, malformed `[Image:]` (no path → treat as literal text, do not extract), escaped bracket edge cases, Windows vs Unix separators.

Addresses R-007.5, R-011.1--R-011.5.

### Section 7: IPC + Type Generation (Frontend)

- New file `src/ipc/pasteCache.ts` wraps the three commands:
  - `savePasteImage(sessionId: string | null, bytes: Uint8Array, mime: string, originalName: string | null): Promise<PasteCacheEntry>`
  - `deletePasteImage(path: string): Promise<void>`
  - `deleteSessionPasteCache(sessionId: string): Promise<void>`
  - `gcPendingPasteCache(): Promise<GcReport>`
- Generated types land in `src/types/generated/` via specta: `PasteCacheEntry`, `GcReport`, `ImageRef`.
- Add barrel export in `src/ipc/index.ts`.

### Section 8: Composable -- `useImagePaste` (Frontend)

New `src/composables/useImagePaste.ts` owns all paste/drop/remove logic so `ChatInput.vue` and `NewSessionModal.vue` share one implementation. Shape:

```
useImagePaste({ sessionId, maxAttachments = 10 }) -> {
  attachments: Ref<Attachment[]>,        // state: writing | ready | broken
  isBusy: ComputedRef<boolean>,          // any chip writing
  onPaste(event: ClipboardEvent): void,  // wire to textarea
  onDragOver(event: DragEvent): void,    // highlight
  onDragLeave(event: DragEvent): void,
  onDrop(event: DragEvent): void,
  removeAttachment(id: string): Promise<void>,
  clear(): Promise<void>,                 // after send success
  promoteToSession(newSessionId: string): Promise<Attachment[]>, // new-session flow
  onSendFailed(): void,                    // keep attachments (R-005.4)
}
```

- Per-attachment record has a client-side UUID, `PasteCacheEntry` (once ready), status, abort signal for in-flight writes (R-004.5).
- `onPaste`: inspect `event.clipboardData.items`; if any `kind === 'file'` with supported image MIME → call `event.preventDefault()`, stage attachment, call `savePasteImage`. If both image + text present, image wins; textarea paste is suppressed (R-001.3, R-001.6).
- `onDrop`: use the existing `useDragDrop` composable (or extend it) to filter files; partition supported vs unsupported; save the supported batch; aggregate rejection toast (R-002.2--R-002.4).
- Cap enforcement: reject at 11th with toast "Maximum 10 images per message" (R-003.2).
- Rapid-paste queueing: each save runs through its own async task; `isBusy` is `attachments.some(a => a.status === 'writing')` (R-003.3--R-003.4).
- Disk failure path: toast with user-friendly reason, do not add chip, preserve textarea text (R-016.1--R-016.3). Log via `createLogger('composer:paste')`.
- Bytes-to-IPC: read `File` / `ClipboardItem` via `arrayBuffer()` → `Uint8Array` → pass to `savePasteImage`. On Windows WebView2, the composable calls `tauri-plugin-clipboard-manager.readImage()` **first** in the paste handler; only if that throws or returns empty does it fall back to scanning DOM `ClipboardEvent.clipboardData.items` for `kind === 'file'` image entries.

**Clipboard spike finding (T-013a) — locked: plugin-first, DOM-fallback.**

On Windows WebView2, DOM `ClipboardEvent.clipboardData.items` is unreliable for image ingestion: the WebView strips arbitrary binary payloads from the web-facing clipboard API as a security measure, and the `kind === 'file'` surfacing for a screenshot-producer blob is inconsistent across source apps (Windows Snipping Tool, Chrome "Copy image", VS Code "Copy image", Office apps each populate the clipboard differently, and several of them never materialise a `File` object at all inside the WebView). `@tauri-apps/plugin-clipboard-manager.readImage()` sidesteps this entirely by reading the OS clipboard from native Rust via the windows-rs clipboard APIs, which sees the raw `CF_DIB` / `CF_BITMAP` payloads that every Windows image producer actually writes. Because the plugin path is the only one that works universally, the composable calls it first in the paste handler (awaited before any DOM inspection); if it throws or returns empty (e.g. text-only clipboard, or a future non-Windows target where the plugin API semantics differ), the handler falls back to iterating `event.clipboardData.items` for `kind === 'file'` image MIME matches. This ordering also simplifies the "image wins over text" rule (R-001.3) because we know the image answer before we ever look at the DOM text stream.

**Linux clipboard gap (documented):** X11 image clipboard behavior is inconsistent across desktops; v1 targets Windows + macOS. Linux gets best-effort support (drop-zone works; paste may not always pick up image bytes depending on the source app). Logged as a known limitation; tracked by OQ-005 resolution.

### Section 9: Components (Frontend)

| Component | Responsibility |
|-----------|---------------|
| `ImageAttachmentChip.vue` | Single chip: thumbnail (`<img src="file:///...">`), spinner (writing), file-icon / compressed badge (ready), broken-image icon (missing), × button, context menu trigger. Emits `remove`, `open`, `contextMenu`. |
| `MessageImageGallery.vue` | Row/grid of 120×120 thumbnails above a user-message bubble. Click → open lightbox at index. Renders broken-image placeholder per entry if file missing (R-012.1--R-012.3). |
| `ImageLightbox.vue` | Fullscreen Teleport modal; image pan/zoom with wheel/drag; keyboard shortcuts registered with context `lightbox-open`; focus trap; arrow nav across the set with wrap; reduced-motion honoured on transitions. |
| `ImageThumbnailContextMenu.vue` | Right-click menu built on `docs/patterns/vue-context-menu.vue`. Items: Copy image, Copy path, Reveal in folder, Save as... Broken state disables Copy image + Save as... (R-012.4). |

Rendering strategy: no separate thumbnail files. Thumbnails use `<img :src="convertFileSrc(absPath)" loading="lazy" decoding="async">` where `convertFileSrc` is imported from `@tauri-apps/api/core` (renders via Tauri's `asset://` custom protocol on Windows, `tauri://localhost/` on other platforms). Raw `file:///` URLs are NOT used — modern Tauri blocks them by default, and `convertFileSrc` is the supported path. Both thumbnail and lightbox consume the same converted URL so the WebView caches a single decode. CSS constrains dimensions. Since the largest cached image is already capped at 4096 px (R-015.1), decode is cheap (R-007.2, OQ-006 resolution).

**Asset-scope permission:** `src-tauri/capabilities/default.json` must add an `fs:scope` / `fs:allow-read-file` entry (or equivalent asset-protocol scope) covering `$APPDATA/.claudius/paste-cache/**` so `convertFileSrc` URLs are actually loadable. Without this scope the `<img>` requests 403 silently.

Context-menu actions call into Tauri APIs:

- Copy image → `tauri-plugin-clipboard-manager.writeImage(path)` (R-010.2).
- Copy path → `navigator.clipboard.writeText(path)` or plugin fallback (R-010.3).
- Reveal in folder → `@tauri-apps/plugin-opener.revealItemInDir(path)` (R-010.4).
- Save as... → `@tauri-apps/plugin-dialog.save()` → `@tauri-apps/plugin-fs.copyFile` (R-010.5).

### Section 10: ChatInput + NewSessionModal Wiring

- `src/components/ChatInput.vue` -- modify:
  - Instantiate `useImagePaste({ sessionId })`.
  - Bind `@paste` on textarea, `@dragover`/`@dragleave`/`@drop` on the composer root (with a visible drop-zone highlight backed by a `isDragActive` ref).
  - Render an attachment row above the textarea: `<div role="list">` of `ImageAttachmentChip` with `role="listitem"` (R-017.3).
  - Disable Send while `isBusy` or when the SessionController is mid-turn.
  - On send: pass `attachments.value.map(a => a.entry)` as the `attachments` arg to the session controller's send API. On success: `clear()`. On failure: `onSendFailed()` -- keep chips (R-005.4).
  - Live region (`aria-live="polite"`) announces attachment count changes (R-017.7).
- `src/components/sidebar/NewSessionModal.vue` (or equivalent new-session entry point) -- modify:
  - Instantiate `useImagePaste({ sessionId: null })` -- writes to `_pending/`.
  - On submit: call `sessionController.create(...)` → receive new session id → `promoteToSession(newSessionId)` → pass promoted `ImageRef[]` with the prompt.
  - On cancel: leave files in `_pending/` for GC (R-006.3).

### Section 11: SessionController + Send Path

`src/composables/SessionController.ts` -- extend `send()` and `resume()` signatures to accept an optional `attachments: ImageRef[]` parameter that is forwarded through `useProviderStore` → `src/ipc/provider.ts` → Rust `PromptOptions.attachments`. No string-stringification on the frontend; the provider owns `[Image: ...]` assembly (clean separation, avoids leaking token format into the UI layer).

### Section 12: Keyboard Shortcut Integration

Per ADR-013, register:

- Context flag: `lightbox-open`.
- Commands (in the command registry):
  - `lightbox.close` → `Esc`
  - `lightbox.next` → `ArrowRight`
  - `lightbox.prev` → `ArrowLeft`
  - `lightbox.zoomIn` → `=` / `+`
  - `lightbox.zoomOut` → `-`
  - `lightbox.zoomReset` → `0`
  - `lightbox.copyImage` → `c`
- All commands gated by the `lightbox-open` context flag, which the `ImageLightbox` component toggles via `useContextFlag`.

### Section 13: Lifecycle Hooks

Cleanup cascades from project-level lifecycle in `src-tauri/src/commands/browser.rs` (today's home of `archive_project` and `delete_project`). Sessions are owned by projects, so cache cleanup mirrors that hierarchy:

1. Resolve the project's session id set. Either reuse `ProjectSource::list_sessions(canonical_path, slugs, config_dirs)` and map to `session.id`, or introduce a narrow `list_session_ids_for_project` helper on `ProjectSource` (preferred — avoids building full `SessionMeta` payloads for a teardown). T-011 adds this helper if it doesn't already exist.
2. For each session id, call `delete_session_paste_cache(session_id)`. Per-session failures logged at `warn` and swallowed (R-013.5) — cleanup is best-effort.
3. After step 2 completes, proceed with the existing `archive_project` / `delete_project` registry mutation.

Restore does **not** recreate cache (files are already gone; the UI handles broken-image chips per US-012). Session-granular lifecycle (if added later) would hook the same `delete_session_paste_cache` directly.

Failures inside the cleanup logged at `warn`, do not block the lifecycle op (R-013.5).

### Section 14: Accessibility

- Every thumbnail `<img>`: `alt` = `original_name` or `Pasted image {n} of {m}` (R-017.1).
- Chip remove button: `aria-label="Remove attachment: {name}"` (R-017.2).
- Attachment row: `role="list"`, chips: `role="listitem"` (R-017.3).
- Live region: `aria-live="polite"` inside the composer announces "1 image attached" / "2 images attached" on count change (R-017.7).
- Lightbox: `role="dialog"`, `aria-modal="true"`, `aria-label="Pasted image {n} of {m}"` or filename (R-008.5). Focus trap via a shared `src/composables/useFocusTrap.ts` composable. `docs/patterns/vue-modal.vue` currently embeds the trap logic inline and no shared composable exists today; T-017 includes a discovery sub-task to confirm this, and if confirmed, extracts `useFocusTrap.ts` so modal + lightbox + future consumers share one implementation. Focus returns to originating thumbnail on close (R-008.6, R-017.4).
- All controls reachable by Tab; Enter/Space activate (R-017.5).
- `prefers-reduced-motion` media query disables fade/scale transitions on lightbox entry/exit.
- Color contrast: chip borders + broken-image icon + lightbox controls tested against WCAG AA per `docs/standards/accessibility.md` (R-017.6).

### Section 15: Logging

Rust (`tracing`):
- `info`: GC sweep summary (`files_deleted`, `bytes_freed`, `duration_ms`), session cleanup (`session_id`, `bytes_freed`), downscale trigger (`original_px`, `new_px`, `format`).
- `debug`: save entry (`session_id`, `mime`, `size_bytes`), promote pending (`count`), individual file delete.
- `warn`: GC per-file failure, lifecycle cleanup failure, symlink escape rejected.
- `error`: cache write failure (with `PasteCacheError` variant), decode failure, mime mismatch.

Frontend (`createLogger`) — all names follow the `module:name` convention:
- `composer:paste` -- paste received, drop received, attachment added, remove, send with N attachments, disk failure with reason.
- `lightbox:main` -- open (index, set size), close, navigate, zoom level changes, copy-image action.
- `lightbox:contextmenu` -- right-click menu open, action invocations (copy image, copy path, reveal, save as).

### Section 16: Dependencies to Add

Rust (`crates/claudius-core/Cargo.toml`):
- `image = { version = "0.25", default-features = false, features = ["png", "jpeg", "gif", "webp"] }`
- `infer = "0.16"` (magic-number sniffing, cheap secondary validation)
- `uuid = { version = "1", features = ["v4"] }` (likely already present; verify)

Tauri (`src-tauri/Cargo.toml`):
- `tauri-plugin-clipboard-manager = "2"`

Frontend (`package.json`):
- `@tauri-apps/plugin-clipboard-manager`

Tauri config (`src-tauri/tauri.conf.json`):
- Confirm `app.windows[].dragDropEnabled: false` (already set per CLAUDE.md gotcha).
- Register the clipboard-manager plugin in `src-tauri/src/lib.rs` builder chain.
- Add capability permissions for `clipboard-manager:allow-read-image`, `clipboard-manager:allow-write-image`, `dialog:allow-save`, `fs:allow-copy-file`, `opener:allow-reveal-item-in-dir`.

## File Inventory

### New Files

| File | Action | Description |
|------|--------|-------------|
| `crates/claudius-core/src/core/paste_cache/mod.rs` | Create | Barrel export |
| `crates/claudius-core/src/core/paste_cache/traits.rs` | Create | `PasteCacheManager` trait |
| `crates/claudius-core/src/core/paste_cache/types.rs` | Create | `PasteCacheEntry` (`path: String`), `ImageRef` (`path: String`), `GcReport` structs (specta-exported) |
| `crates/claudius-core/src/core/paste_cache/error.rs` | Create | `PasteCacheError` enum + `Result` alias |
| `crates/claudius-core/src/features/paste_cache/mod.rs` | Create | Barrel export |
| `crates/claudius-core/src/features/paste_cache/filesystem.rs` | Create | `FilesystemPasteCacheManager` impl |
| `crates/claudius-core/src/features/paste_cache/image_ops.rs` | Create | MIME sniffing, downscale, animated detection helpers |
| `crates/claudius-core/src/features/paste_cache/filesystem.spec.rs` (inline `mod tests`) | Create | Save/delete/promote/gc/symlink-escape tests |
| `crates/claudius-core/src/features/paste_cache/image_ops.spec.rs` (inline `mod tests`) | Create | Sniffing + downscale + animated tests |
| `crates/claudius-core/tests/fixtures/images/small.png` | Create | Test fixture (baseline) |
| `crates/claudius-core/tests/fixtures/images/huge.jpg` | Create | Test fixture (triggers downscale) |
| `crates/claudius-core/tests/fixtures/images/animated.gif` | Create | Test fixture (animation detection) |
| `crates/claudius-core/tests/fixtures/images/bogus.svg` | Create | Test fixture (unsupported MIME) |
| `src-tauri/src/commands/paste_cache.rs` | Create | Four Tauri commands + error mapping |
| `src/ipc/pasteCache.ts` | Create | Typed IPC wrappers |
| `src/ipc/pasteCache.spec.ts` | Create | Wrapper unit tests with mocked `invoke` |
| `src/composables/useImagePaste.ts` | Create | Paste/drop/remove composable |
| `src/composables/useFocusTrap.ts` | Create (conditional) | Shared focus-trap composable extracted during T-017 lightbox work if no pre-existing shared implementation is found (discovery sub-task); consumed by modal + lightbox + future modals |
| `src/composables/useImagePaste.spec.ts` | Create | Paste/drop/queueing/cap unit tests |
| `src/components/ImageAttachmentChip.vue` | Create | Chip with states + × + context menu |
| `src/components/ImageAttachmentChip.spec.ts` | Create | State render + remove + keyboard delete |
| `src/components/MessageImageGallery.vue` | Create | Thumbnail row on user messages |
| `src/components/MessageImageGallery.spec.ts` | Create | Render N thumbs, wrap, open lightbox, broken state |
| `src/components/ImageLightbox.vue` | Create | Fullscreen viewer with zoom/pan/nav |
| `src/components/ImageLightbox.spec.ts` | Create | Keyboard shortcuts, focus trap, wrap nav, zoom math |
| `src/components/ImageThumbnailContextMenu.vue` | Create | Right-click menu |
| `src/components/ImageThumbnailContextMenu.spec.ts` | Create | Menu items + broken-state filter + actions |
| `src/types/generated/PasteCacheEntry.ts` | Create (auto) | specta-generated |
| `src/types/generated/ImageRef.ts` | Create (auto) | specta-generated |
| `src/types/generated/GcReport.ts` | Create (auto) | specta-generated |

### Modified Files

| File | Action | Description |
|------|--------|-------------|
| `crates/claudius-core/src/core/mod.rs` | Modify | Add `pub mod paste_cache;` |
| `crates/claudius-core/src/features/mod.rs` | Modify | Add `pub mod paste_cache;` |
| `crates/claudius-core/Cargo.toml` | Modify | Add `image`, `infer` dependencies |
| `crates/claudius-core/src/features/browser/jsonl_parser.rs` | Modify | Extract `[Image: ...]` tokens; populate `attachments` on parsed user messages; strip tokens from text body |
| `crates/claudius-core/src/features/browser/jsonl_parser.spec.rs` (inline tests) | Modify | Token extraction cases (quoted, unquoted, multiple, interleaved, malformed, Windows separators) |
| `crates/claudius-core/src/core/browser/types.rs` | Modify | Add `attachments: Vec<ImageRef>` as a **top-level** field on `SessionMessage` with `#[serde(default, skip_serializing_if = "Vec::is_empty")]`. NOT nested inside `SessionContent`. |
| `crates/claudius-core/src/core/provider/types.rs` | Modify | Add `attachments: Vec<ImageRef>` to `PromptOptions` |
| `crates/claudius-core/src/features/provider/claude_code.rs` | Modify | `build_args` / `build_prompt` prepends `[Image: ...]` tokens; quote-if-whitespace rule; applies to execute/resume/fork |
| `crates/claudius-core/src/features/provider/claude_code.rs` (tests) | Modify | Prompt assembly tests (empty, single, multi, whitespace-path) |
| `crates/claudius-core/src/features/provider/persistent.rs` | Modify | Route followup sends through same prompt assembly helper |
| `src-tauri/src/commands/mod.rs` | Modify | Register `paste_cache` module; add to `generate_handler!` list |
| `crates/claudius-core/src/commands/error.rs` | Modify | Add `From<PasteCacheError> for CommandError` (where `CommandError` is actually defined; the Tauri-side `src-tauri/src/commands/error.rs` merely re-exports it, so no edit there) |
| `src-tauri/src/commands/provider.rs` | Modify | Accept `attachments` parameter on send/resume/fork; forward to `PromptOptions` |
| `src-tauri/src/commands/browser.rs` | Modify | In `archive_project` + `delete_project`: resolve project's session ids (via `ProjectSource::list_sessions` or new `list_session_ids_for_project` helper) and call `delete_session_paste_cache(session_id)` for each before mutating the registry |
| `src-tauri/src/lib.rs` | Modify | Composition root: construct `FilesystemPasteCacheManager`, register in managed state, register `tauri-plugin-clipboard-manager`, invoke `gc_pending_paste_cache` from startup activity |
| `src-tauri/Cargo.toml` | Modify | Add `tauri-plugin-clipboard-manager` |
| `src-tauri/tauri.conf.json` | Modify | Confirm `dragDropEnabled: false`; ensure plugin registered |
| `src-tauri/capabilities/default.json` | Modify | Permissions: clipboard read/write image, dialog save, fs copy-file, opener reveal; asset-protocol / `fs:scope` allowing read access to `$APPDATA/.claudius/paste-cache/**` (or OS equivalent) so `convertFileSrc` URLs resolve for thumbnails/lightbox |
| `src/ipc/index.ts` | Modify | Barrel export `pasteCache.ts` |
| `src/ipc/provider.ts` | Modify | `send`/`resume`/`fork` accept `attachments: ImageRef[]` |
| `src/stores/useProviderStore.ts` | Modify | Forward `attachments` through store actions |
| `src/composables/SessionController.ts` | Modify | `send`/`resume` accept `attachments`; forward to provider store |
| `src/composables/SessionController.spec.ts` | Modify | Add attachment-forwarding case |
| `src/components/ChatInput.vue` | Modify | Paste/drop handlers, attachment row render, Send gating, a11y live region |
| `src/components/ChatInput.spec.ts` | Modify | Paste happy-path, drop partition, cap, send-failure preservation |
| `src/components/ChatMessageUser.vue` | Modify | Render `MessageImageGallery` above text body when `attachments.length > 0`; strip tokens already handled upstream |
| `src/components/sidebar/NewSessionModal.vue` | Modify | Instantiate `useImagePaste(null)`; promote on submit |
| `src/composables/useNewSession.ts` | Modify | Route promote-to-session step in create flow |
| `src/composables/useCommandRegistry.ts` | Modify | Register `lightbox.*` commands + default bindings |
| `src/composables/useContextFlag.ts` | Modify | Register `lightbox-open` context flag type |
| `src/utils/logger.ts` | Modify | (Only if needed) expose new loggers |
| `package.json` | Modify | Add `@tauri-apps/plugin-clipboard-manager` |
| `CLAUDE.md` | Modify | Add new docs to Documentation Reference table (paste-cache design + ADR reference if spawned) |

## Data Model Changes

No database schema changes (no SQLite tables).

**In-memory / on-disk additions:**

- Rust type `PasteCacheEntry` (specta-exported) described in Section 1.
- Rust type `ImageRef` added to `PromptOptions` and to `ChatMessage` user variant.
- On-disk: `~/.claudius/paste-cache/` directory tree; owned by this feature; no migration needed (fresh directory).

## API Changes

**New Tauri commands** (all in `src-tauri/src/commands/paste_cache.rs`):

| Command | Args | Returns | Errors |
|---------|------|---------|--------|
| `save_paste_image` | `session_id: Option<String>, bytes: Vec<u8>, mime: String, original_name: Option<String>` | `PasteCacheEntry` | `CommandError` (wraps `PasteCacheError`) |
| `delete_paste_image` | `path: String` | `()` | `CommandError` |
| `delete_session_paste_cache` | `session_id: String` | `()` | `CommandError` |
| `promote_pending_paste_cache` | `session_id: String, paths: Vec<String>` | `Vec<PasteCacheEntry>` | `CommandError` |
| `gc_pending_paste_cache` | -- | `GcReport` | `CommandError` |

**Modified commands:**

- `provider_send`, `provider_resume`, `provider_fork` (current names) gain optional `attachments: Vec<ImageRef>`.

**Events:** No new events. Existing stream events flow unchanged.

## Test Strategy

### Unit Tests

| File to Test | Test File | What to Test |
|--------------|-----------|--------------|
| `features/paste_cache/filesystem.rs` | `mod tests` in-file | save (pending + session), delete_entry, delete_session, promote_pending_to_session (happy + partial failure), gc_pending (24h cutoff, symlink skip, dir skip), path-traversal defense, 0600 perms on POSIX |
| `features/paste_cache/image_ops.rs` | `mod tests` in-file | MIME sniffing (each allowed type, mismatch, unsupported), is_animated (GIF 1-frame vs multi), downscale (10 MB trigger, 8000 px trigger, aspect preservation, JPEG quality ≥ 85, PNG stays PNG), animated GIF NOT downscaled |
| `features/browser/jsonl_parser.rs` | `mod tests` in-file | Token extraction: single leading, multiple, interleaved, quoted-with-spaces, malformed (`[Image:]`), Windows backslash path, forward-slash path, ignored-outside-cache path preserved, token stripped from rendered text |
| `features/provider/claude_code.rs` | `mod tests` in-file | build_prompt: no attachments (unchanged), single attachment, multi, whitespace path wrapped in quotes, ordering preserved |
| `commands/paste_cache.rs` | `mod tests` in-file | Each command maps `PasteCacheError` → `CommandError` correctly |
| `src/ipc/pasteCache.ts` | `pasteCache.spec.ts` | Each wrapper calls `invoke` with correct command name + payload shape |
| `src/composables/useImagePaste.ts` | `useImagePaste.spec.ts` | Paste extracts image (image-wins over text), drop partitions supported/unsupported, cap at 10, rapid paste queues independently, remove-during-write aborts, disk failure toasts + preserves text, promoteToSession updates refs |
| `src/components/ImageAttachmentChip.vue` | `ImageAttachmentChip.spec.ts` | Render states (writing/ready/broken/compressed), click remove, keyboard Delete/Backspace remove, right-click emits contextMenu, a11y attrs |
| `src/components/MessageImageGallery.vue` | `MessageImageGallery.spec.ts` | Render N thumbnails, wrap behavior, click opens lightbox at index, broken-file placeholder |
| `src/components/ImageLightbox.vue` | `ImageLightbox.spec.ts` | Esc closes, arrow nav wraps, +/- zoom steps, 0 resets, double-click toggles fit/100, wheel zoom anchor, focus trap, focus return, aria attrs, prefers-reduced-motion honored |
| `src/components/ImageThumbnailContextMenu.vue` | `ImageThumbnailContextMenu.spec.ts` | All 4 menu items rendered, broken state disables Copy image + Save as..., each action invokes correct IPC/plugin with mocked calls |
| `src/components/ChatInput.vue` | `ChatInput.spec.ts` (extend) | Paste event integration, drop integration, Send disabled while busy, attachment row a11y, live-region announces count |
| `src/components/sidebar/NewSessionModal.vue` | new `NewSessionModal.spec.ts` or extend existing | Paste into modal writes pending; on submit, promote happens; cancel leaves files |
| `src/composables/SessionController.ts` | `SessionController.spec.ts` (extend) | `send` forwards attachments to provider store; `onSendFailed` preserves attachments |

### Integration Tests

| Scenario | Type | Description |
|----------|------|-------------|
| End-to-end send | Rust + Vue (Vitest + mocked provider) | Paste → chip ready → send → provider receives `[Image: ...]` tokens in prompt |
| Resume with cached images | Rust (JSONL parser + filesystem) | JSONL fixture with token → parser emits attachments → gallery renders |
| Resume with missing file | Vue + IPC stub | JSONL has dangling path → gallery shows broken placeholder → lightbox shows "not found" |
| New-session pending flow | Vue | Paste in modal → create session → files moved, prompt rewritten with new paths |
| Lifecycle cleanup | Rust | Archive a session → paste-cache dir removed; delete same |
| Startup GC | Rust | Seed `_pending/` with old + new files → sweep deletes old only, symlinks skipped |

### Test Helpers

| Helper | Location | Purpose |
|--------|----------|---------|
| `make_paste_cache_entry()` | `crates/claudius-core/src/test_helpers/paste_cache.rs` | Factory for `PasteCacheEntry` with sane defaults |
| `temp_cache_root()` | `crates/claudius-core/src/test_helpers/paste_cache.rs` | Wraps `tempfile::TempDir` for isolated cache root per test |
| `makeAttachment()` | `src/test/factories.ts` | Factory for frontend `Attachment` object (ready/writing/broken states) |
| `makeImageRef()` | `src/test/factories.ts` | Factory for `ImageRef` |
| `mockSavePasteImage()` | `src/test/factories.ts` | Vi-mocked IPC helper returning a ready entry |
| Image fixture bytes | `crates/claudius-core/tests/fixtures/images/` | Small deterministic samples per MIME |

### What NOT to Test

- Pure template portions of `ImageLightbox.vue` (visual chrome, transitions) -- covered by manual QA.
- The `image` crate's own decode/resize correctness -- upstream responsibility.
- Tauri plugin internals for clipboard/dialog/opener/fs -- mocked at the IPC boundary.
- Direct HTML5 DataTransfer/ClipboardEvent browser behavior -- test via Vue event simulation, not real browser.
- specta-generated type files (auto-generated).
- Barrel `mod.rs` / `index.ts` files (pure re-exports).

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Storage approach | Disk-first + `[Image: <path>]` injection (Approach C) | Approach A: stream-json content blocks; Approach B: base64 inline | Matches Claude CLI's observed accepted form; simplest v1; defers web portability gap to a follow-up spec |
| 2 | Image processing crate | `image` crate (PNG/JPEG/GIF/WebP features only) | `fast_image_resize`, `libwebp-sys`, plug-in-multiple | Pure Rust, single dep, handles all 4 supported MIMEs + Lanczos3; revisit if perf becomes an issue |
| 3 | Animated GIF handling | Do NOT downscale animated images | First-frame-only downscale; full frame-by-frame resize via `gif-dispose` | Preserves animation fidelity at cost of disk size; users who paste animated GIFs clearly want animation; detection via frame count > 1 |
| 4 | Cache granularity | Per-session subdir + `_pending/` | Flat single dir; per-message dir | Per-session makes lifecycle cleanup a `remove_dir_all`; `_pending/` isolates new-session flow cleanly |
| 5 | Windows path format | OS-native, quote the whole token if path contains whitespace | Normalize to forward slashes; always quote; escape backslashes | Matches Claude CLI expectations on Windows; quoting rule keeps unquoted form for the common case; parser handles both |
| 6 | Thumbnail rendering | `<img src="file:///...">` with CSS sizing, no separate thumbnail files | Pre-generated 256×256 PNG siblings | Downscale cap at 4096 px already keeps decode cheap; one less artifact to GC; WebView caches the decode |
| 7 | Attachment flow through the stack | Parallel `ImageRef[]` field alongside prompt string, stringified at provider | Stringify in the frontend; multiplex into the prompt string early | Keeps the UI layer free of a wire format; single source of truth for `[Image: ...]` formatting lives in the provider |
| 8 | Trait DI shape | `PasteCacheManager` trait in `core/`, `FilesystemPasteCacheManager` in `features/`, `Arc<dyn>` in managed state | Direct struct dep; global singleton | Matches project convention (standards.md); enables test doubles |
| 9 | Max attachments | Hard cap 10, enforced on the client, documented toast | 3, 5, unlimited | UX compromise; Claude vision API costs + context budget; soft warning at 5 deferred |
| 10 | Linux clipboard support | v1 = Windows + macOS only; Linux best-effort paste, drop works fully | Full Linux X11+Wayland support day 1 | Plugin coverage gap + environment variance; documented known limitation |
| 11 | Broken-image detection | Frontend `<img onerror>` + optional `exists` check via command | Upfront bulk check in Rust on JSONL parse | Cheaper; avoids N stat calls on session open; UX degrades gracefully |
| 12 | JSONL token regex | `\[Image:\s*(?:"([^"]+)"|([^\]]+?))\s*\]` (quoted OR unquoted) | Unquoted only; JSON-escaped form | Handles whitespace paths while staying greedy-safe; parser-symmetric with generator |
| 13 | Startup GC trigger | Loading-activity pattern on app startup | On-demand; cron; on session close | Covers the "app was force-killed" case; sub-250ms for 1000 files is well within the startup budget |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Claude CLI rejects `[Image: ...]` token format (escape / quoting edge case on Windows) | High | Medium | Prompt-assembly helper is the single choke point; manual CLI smoke test during Task 1 of implementation; fallback to forward-slash paths if rejected |
| `image` crate decode fails on exotic PNG/WebP variants | Medium | Low | Sniff first; on decode failure, surface clear toast and do not cache; tests cover common formats |
| Animated WebP detection unreliable (crate limitations) | Medium | Medium | If unsure, skip downscaling and keep original bytes; log the uncertainty at `debug` |
| Clipboard plugin API surface differs across platforms | Medium | Medium | DOM ClipboardEvent primary path; plugin fallback secondary; Linux documented as best-effort |
| Web portability regression (ADR-009) | Medium | High (by design) | Explicitly documented trade-off; follow-up spec for stream-json mode will restore portability |
| Rapid-paste race: user sends before all writes resolve | High | Medium | Send button gated by `isBusy`; writes carry AbortSignal to cancel on remove-before-ready |
| Orphaned pending cache after crash | Low | High | Startup GC sweep with 24h cutoff; logged |
| Huge animated GIF blows up disk | Medium | Low | Raw-bytes cap remains; reject at paste with toast if > e.g. 50 MB raw (new safety threshold to add in image_ops) |
| JSONL parser misfires on literal `[Image: ...]` inside code fences | Medium | Low | Regex runs on the raw user-message text field as stored; code-fenced prose in the rendered view is unaffected. Edge-case test added. Acceptable false-positive rate for v1 |
| Windows ACL inheritance from `.claudius/` leaves images world-readable | Low | Low | Documented; not a regression vs existing Claudius files in that dir; revisit if threat model tightens |
| Focus trap breaks with nested modals (lightbox over new-session modal) | Medium | Low | Lightbox uses topmost-teleport layering; test covers open-from-modal case |

## Documentation Reference Updates

The following sources were used but are either new or worth promoting in `CLAUDE.md`'s Documentation Reference table:

- **`docs/patterns/loading-activity.md`** -- already in CLAUDE.md; referenced here for startup GC integration.
- **No new docs introduced** beyond the spec itself. If a dedicated ADR (e.g., "ADR-015 Image Attachment Pipeline") is spawned during implementation, add it to the table.

## Review

_Not yet reviewed. Run `/spec-review image-paste` to analyze this document against the codebase._
