# Tasks: Image Paste

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Setup

### T-001: Add Rust dependencies for image processing
- **Status:** [x]
- **Files:** `crates/claudius-core/Cargo.toml`, `src-tauri/Cargo.toml`, `package.json`
- **Requirements:** R-014.1, R-014.4, R-015.1, R-015.6
- **Effort:** S
- **Details:** Add to `crates/claudius-core/Cargo.toml`: `image = { version = "0.25", default-features = false, features = ["png", "jpeg", "gif", "webp"] }` and `infer = "0.16"`. Verify `uuid = { version = "1", features = ["v4"] }` exists (add if missing). Add to `src-tauri/Cargo.toml`: `tauri-plugin-clipboard-manager = "2"`. Add to `package.json`: `@tauri-apps/plugin-clipboard-manager`. Run `cargo check -p claudius-core` and `bun install` to verify.
  - **Sub-bullet (plugin inventory verification):** Before adding, grep `src-tauri/Cargo.toml` and `package.json` for the following plugins and add any that are missing: `tauri-plugin-clipboard-manager`, `tauri-plugin-dialog`, `tauri-plugin-fs`, `tauri-plugin-opener` (Rust crates) and their `@tauri-apps/plugin-*` TS counterparts. The feature needs all four; assume nothing.
- **Done when:** `cargo check -p claudius-core` passes; `bun install` succeeds; lockfiles updated; all four plugins present on both sides.
- **Depends on:** None

### T-002: Configure Tauri plugins and capabilities
- **Status:** [x]
- **Files:** `src-tauri/src/lib.rs`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`
- **Requirements:** R-002.5, R-010.2, R-010.3, R-010.4, R-010.5
- **Effort:** S
- **Details:** Register `tauri_plugin_clipboard_manager::init()` in the `tauri::Builder` chain in `src-tauri/src/lib.rs`. Confirm `app.windows[].dragDropEnabled: false` in `tauri.conf.json` (CLAUDE.md gotcha). Add capability permissions to `src-tauri/capabilities/default.json`: `clipboard-manager:allow-read-image`, `clipboard-manager:allow-write-image`, `clipboard-manager:allow-write-text`, `dialog:allow-save`, `fs:allow-copy-file`, `opener:allow-reveal-item-in-dir`. Additionally add an asset-protocol / `fs:scope` entry allowing read access to `$APPDATA/.claudius/paste-cache/**` (or the OS-equivalent resolved claudius-home path) so `@tauri-apps/api/core.convertFileSrc(path)` URLs actually load in thumbnails and the lightbox. Without this scope `<img>` requests 403 silently. Ensure opener + dialog + fs plugins are already registered; add their `init()` calls to the builder chain if not.
- **Done when:** App builds; clipboard/dialog/fs/opener plugin APIs callable from frontend without permission errors.
- **Depends on:** T-001

## Core Implementation

### T-003: Core paste_cache types, error, and trait
- **Status:** [x]
- **Files:** `crates/claudius-core/src/core/paste_cache/mod.rs`, `crates/claudius-core/src/core/paste_cache/traits.rs`, `crates/claudius-core/src/core/paste_cache/types.rs`, `crates/claudius-core/src/core/paste_cache/error.rs`, `crates/claudius-core/src/core/mod.rs`
- **Requirements:** R-001.1, R-005.1, R-005.2, R-006.1, R-006.2, R-013.1, R-013.2, R-015.5, R-016.1, R-016.4
- **Effort:** M
- **Details:** Create `PasteCacheEntry` struct (specta-exported via `#[derive(Type)]`) with fields per design Section 1: `path: String` (IPC-friendly; matches `ImageRef.path: String`; convert to `Path`/`PathBuf` internally where needed), `mime: String`, `ext: String`, `size_bytes: u64`, `width: u32`, `height: u32`, `original_name: Option<String>`, `downscaled: bool`, `original_width: Option<u32>`, `original_height: Option<u32>`, `animated: bool`, `session_id: Option<String>`. Create `ImageRef { path: String, display_name: Option<String> }` (specta-exported). Create `GcReport { files_deleted: u64, bytes_freed: u64 }` (specta-exported). Create `PasteCacheError` enum with thiserror variants: `UnsupportedMime { mime: String }`, `TooManyAttachments`, `MimeSniffFailed`, `DecodeFailed(String)`, `EncodeFailed(String)`, `IoError(#[from] std::io::Error)`, `SessionDirMissing`, `PathTraversal`, `NotFound(PathBuf)`. Define `pub type Result<T> = std::result::Result<T, PasteCacheError>`. Create `PasteCacheManager` trait with `#[async_trait]` and `Send + Sync`, methods per design Section 1. Barrel export in `mod.rs`; wire `pub mod paste_cache;` into `core/mod.rs`. Reference: `docs/patterns/rust-error.rs`, `docs/standards.md`.
- **Done when:** `cargo check -p claudius-core` passes; trait, types, and error compile with specta derives.
- **Depends on:** T-001

### T-004: Image processing helpers (sniff, animated detection, downscale)
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/paste_cache/image_ops.rs`
- **Requirements:** R-014.1, R-014.2, R-014.4, R-014.5, R-015.1, R-015.2, R-015.3, R-015.6
- **Effort:** L
- **Details:** Implement module-private helpers per design Section 3: `sniff_mime(bytes) -> Result<&'static str>` using `image::guess_format` + `infer` cross-check, returning canonical MIME string (`image/png|jpeg|gif|webp`) or `UnsupportedMime`/`MimeSniffFailed`. `is_animated(bytes, mime) -> bool` using `image::codecs::gif::GifDecoder::into_frames().take(2).count() > 1`; for WebP, best-effort using `image::codecs::webp::WebPDecoder` with false default if detection uncertain (log at debug). `downscale(bytes, mime) -> Result<(Vec<u8>, u32, u32)>` -- only invoked on still images (caller checks `is_animated` first); triggers if `bytes.len() > 10 MB` OR any axis > 8000px; resizes via `image::imageops::resize` (Lanczos3) to 4096px longest edge preserving aspect; re-encodes in source format (PNG stays PNG via `PngEncoder`, JPEG stays JPEG at quality 85 via `JpegEncoder`, WebP stays WebP). Add 50 MB raw-bytes hard reject returning `DecodeFailed` (risk table mitigation). All helpers pure -- no filesystem.
- **Done when:** `cargo check -p claudius-core` passes; helpers are pub(crate); tracing debug on each entry.
- **Depends on:** T-003

### T-005: Filesystem paste cache implementation
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/paste_cache/filesystem.rs`, `crates/claudius-core/src/features/paste_cache/mod.rs`, `crates/claudius-core/src/features/mod.rs`
- **Requirements:** R-001.1, R-001.4, R-004.2, R-004.5, R-006.1, R-006.2, R-006.4, R-013.1--R-013.5, R-014.3, R-015.1--R-015.6, R-016.1--R-016.5
- **Effort:** L
- **Details:** Implement `FilesystemPasteCacheManager` with constructor `new(cache_root: PathBuf)` where root resolves to `<claudius_home>/paste-cache/`. Implement trait methods per design Section 2: `save()` pipeline (validate MIME allowlist -> sniff -> cross-check -> decode -> animated detection -> downscale still images only -> generate `<uuid-v4>.<ext>` from sniffed MIME only -> `create_dir_all` on session-or-pending subdir -> write with `0600` POSIX permissions via `OpenOptions::mode` (cfg-gated for unix, Windows inherits parent ACL) -> cleanup partial writes on failure). `delete_entry()` removes a single file; `delete_session()` does `remove_dir_all` with tracing summary. `promote_pending_to_session()` uses `fs::rename` per-file atomically, falling back to copy+delete on cross-device error; returns updated entries with new `session_id` and `path`; per-file failures surface back. `gc_pending(max_age)` iterates direct children of `_pending/` via `read_dir` (non-recursive); uses `symlink_metadata` to reject symlinks and directories; compares `mtime` against cutoff; deletes older files and accumulates `GcReport`; per-file errors logged `warn` not propagated. All methods `#[tracing::instrument(fields(session_id, path, size_bytes, downscaled, duration_ms))]`. Barrel export in `features/paste_cache/mod.rs`; wire `pub mod paste_cache;` into `features/mod.rs`. Path-traversal defense: UUID-only filename joining.
- **Done when:** `cargo check -p claudius-core` passes; impl satisfies `PasteCacheManager` trait bound.
- **Depends on:** T-004

### T-006: Extend core types with ImageRef on SessionMessage and PromptOptions
- **Status:** [x]
- **Files:** `crates/claudius-core/src/core/browser/types.rs`, `crates/claudius-core/src/core/provider/types.rs`
- **Requirements:** R-005.1, R-005.3, R-011.2, R-011.3
- **Effort:** S
- **Details:** Add `attachments: Vec<ImageRef>` as a **top-level** field on `SessionMessage` (NOT nested inside `SessionContent`), with `#[serde(default, skip_serializing_if = "Vec::is_empty")]` so historical JSONL lines continue to deserialize and empty-attachment messages don't bloat the wire payload. Add `attachments: Vec<ImageRef>` to `PromptOptions` (or equivalent provider prompt struct used by `execute`/`resume`/`send_followup`). Update specta derives so the new field flows to TS. Grep for existing `SessionMessage` constructors/fixtures and update to pass empty vec where needed.
- **Done when:** `cargo check -p claudius-core` passes workspace-wide; downstream call sites compile.
- **Depends on:** T-003

### T-006a: Smoke-test Claude CLI `[Image: ...]` token format on Windows
- **Status:** [x]
- **Files:** (none — investigation only; record findings in design.md §5 and §7)
- **Requirements:** R-005.1, R-005.2
- **Effort:** S
- **Details:** BEFORE any `build_prompt` code is written (T-007), run manual Claude CLI smokes on Windows with `claude -p "..."`. Exercise all four path variants against a known-readable test image:
  1. `[Image: C:\path\no-spaces\file.png]` (unquoted backslash)
  2. `[Image: "C:\path with spaces\file.png"]` (quoted backslash)
  3. `[Image: C:/path/no-spaces/file.png]` (unquoted forward slash)
  4. `[Image: "C:/path with spaces/file.png"]` (quoted forward slash)
  Record which form(s) Claude actually accepts (model acknowledges the image in the response). Lock the chosen format into design §5 Section 5 (Prompt Assembly) and update the quoting rule there if needed. This avoids thrashing the provider implementation during T-007.
- **Done when:** Findings committed to design §5 and §7; chosen format explicit (e.g., "forward slash + always-quote" or "OS-native + quote-if-whitespace"); T-007 can proceed without ambiguity.
- **Depends on:** None (can run in parallel with T-001..T-006)

### T-007: Provider prompt assembly with [Image: ...] tokens
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/provider/claude_code.rs`, `crates/claudius-core/src/features/provider/persistent.rs`
- **Requirements:** R-005.1, R-005.2, R-005.5
- **Effort:** M
- **Details:** Introduce a helper `build_prompt(text: &str, attachments: &[ImageRef]) -> String` (module-private in `claude_code.rs` or a shared submodule). Logic: for each attachment, emit `[Image: <path>]` on its own line in order; if `path.chars().any(char::is_whitespace)` wrap as `[Image: "<path>"]`; on Windows keep backslashes (OS-native); join tokens with `\n`; append `\n\n<text>` if text is non-empty (else just tokens). Apply to all call sites: initial `execute`, `resume`, any `fork`, and `send_followup` on the persistent process (Section 11 of design). Ensure `PromptOptions.attachments` flows through the provider execution path.
- **Done when:** `cargo check -p claudius-core` passes; helper is the single choke point for `[Image: ...]` formatting.
- **Depends on:** T-006, T-006a

### T-008: JSONL parser [Image: ...] token extraction
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/jsonl_parser.rs`
- **Requirements:** R-007.5, R-011.1, R-011.2, R-011.3, R-011.4, R-011.5
- **Effort:** M
- **Details:** Add compiled regex (via `once_cell::sync::Lazy` or `std::sync::LazyLock`) `\[Image:\s*(?:"([^"]+)"|([^\]]+?))\s*\]`. In the user-message text transform path: find all matches; for each, take capture group 1 (quoted) or group 2 (unquoted), trim whitespace, push `ImageRef { path, display_name: None }` into the message's `attachments` vec; replace match range with empty string in the output text body; collapse resulting double-blank-line runs to single blank lines. Malformed `[Image:]` (no path) is NOT a match (regex requires content). Do NOT filter by directory -- outside-cache paths pass through (R-011.5). Preserve original `[Image: ...]` tokens inside code fences? Risk table accepts false-positive for v1; no special code-fence handling.
- **Done when:** `cargo check -p claudius-core` passes; extraction produces populated `attachments` on parsed `ChatMessage` and stripped text body.
- **Depends on:** T-006

### T-009: Tauri commands for paste cache
- **Status:** [x]
- **Files:** `src-tauri/src/commands/paste_cache.rs`, `src-tauri/src/commands/mod.rs`, `crates/claudius-core/src/commands/error.rs`
- **Requirements:** R-001.1, R-004.2, R-013.1, R-013.2, R-016.1, R-016.4
- **Effort:** M
- **Details:** Create `src-tauri/src/commands/paste_cache.rs` with four `#[tauri::command]` async handlers per design Section 4: `save_paste_image(session_id: Option<String>, bytes: Vec<u8>, mime: String, original_name: Option<String>) -> Result<PasteCacheEntry, CommandError>`; `delete_paste_image(path: String) -> Result<(), CommandError>`; `delete_session_paste_cache(session_id: String) -> Result<(), CommandError>`; `gc_pending_paste_cache() -> Result<GcReport, CommandError>`. Each handler extracts `State<Arc<dyn PasteCacheManager>>`, calls trait method, maps error via `From<PasteCacheError> for CommandError`. **Add the `From<PasteCacheError> for CommandError` impl in `crates/claudius-core/src/commands/error.rs` (where `CommandError` actually lives — the Tauri-side `src-tauri/src/commands/error.rs` is a pure re-export). Verified by reading both files.** Register handlers in `commands/mod.rs` `generate_handler!` list. Register in specta builder so TS types emit. Reference: `docs/patterns/ipc-wrapper.ts` counterpart.
- **Done when:** `cargo build` passes; commands appear in the Tauri invoke handler registry; specta emits types on next build.
- **Depends on:** T-005

### T-010: DI wiring and startup GC
- **Status:** [x]
- **Files:** `src-tauri/src/lib.rs`
- **Requirements:** R-013.2, R-013.3, R-013.4, R-013.5
- **Effort:** S
- **Details:** In `src-tauri/src/lib.rs` (composition root — `main.rs` is a thin entry point and does not own wiring): construct `Arc::new(FilesystemPasteCacheManager::new(claudius_home.join("paste-cache")))`, cast to `Arc<dyn PasteCacheManager>`, register via `app.manage(...)`. In the same `lib.rs` startup sequence, register a new loading activity per `docs/patterns/loading-activity.md` that calls `gc_pending_paste_cache` with 24h cutoff (`Duration::from_secs(86400)`) via `tauri::async_runtime::spawn` (NOT `tokio::spawn` -- CLAUDE.md gotcha). Log sweep summary at `info`. Tolerate errors (warn + continue).
- **Done when:** App launches; log shows `paste_cache gc sweep` entry at startup with `files_deleted` + `bytes_freed`.
- **Depends on:** T-009

### T-011: Project-lifecycle cache cascade (archive/delete)
- **Status:** [x]
- **Files:** `src-tauri/src/commands/browser.rs`, `crates/claudius-core/src/core/browser/traits.rs` (only if adding `list_session_ids_for_project` helper), `crates/claudius-core/src/features/browser/scanner.rs` (or wherever `ProjectSource` impl lives)
- **Requirements:** R-013.1, R-013.5
- **Effort:** M
- **Details:** Claudius today has **project**-level lifecycle commands (`archive_project`, `delete_project`) in `src-tauri/src/commands/browser.rs`, not session-level. Image-paste cache cleanup therefore cascades from the project teardown:
  1. **Helper sub-task:** Check `ProjectSource` (in `crates/claudius-core/src/core/browser/traits.rs`) for an existing way to list session IDs for a project. If none exists (current state — only `list_sessions` returning full `SessionMeta`), add `async fn list_session_ids_for_project(&self, canonical_path: &str, slugs: &[String], config_dirs: &[ConfigDirRecord]) -> Result<Vec<String>, BrowserError>` — a lightweight variant that just scans JSONL filenames under each config dir's `projects/<slug>/` and returns the filename stems (session UUIDs). Implement in the scanner.
  2. In `archive_project`: BEFORE registry mutation, load the project record, call `list_session_ids_for_project` (or fall back to `list_sessions(...).map(|s| s.id)`), then for each session id call `PasteCacheManager::delete_session(&session_id)` via managed state. Swallow per-session errors at `warn` (R-013.5).
  3. In `delete_project`: same cascade as archive.
  4. Restore does NOT recreate cache (no-op; frontend broken-image chips handle missing files per US-012).
  5. If session-granular lifecycle commands are added later, hook `delete_session_paste_cache` directly on those.
- **Done when:** Archiving or deleting a project removes the `paste-cache/<session-id>/` directory for every session under that project; failures do not block the lifecycle op; `list_session_ids_for_project` helper exists (either newly added or confirmed pre-existing).
- **Depends on:** T-010

### T-012: Provider IPC extension for attachments
- **Status:** [x]
- **Files:** `src-tauri/src/commands/provider.rs`, `src/ipc/provider.ts`, `src/stores/useProviderStore.ts`
- **Requirements:** R-005.1, R-005.3, R-005.4
- **Effort:** M
- **Details:** Extend existing `provider_send`, `provider_resume`, `provider_fork` (or current equivalents -- grep) to accept `attachments: Vec<ImageRef>` (default empty). Forward into `PromptOptions`. Update frontend `src/ipc/provider.ts` typed wrappers to accept `attachments: ImageRef[]` (defaults `[]`). Update `useProviderStore` actions to forward. Regenerate specta types (`src/types/generated/ImageRef.ts`).
- **Done when:** `cargo build` passes; `bun run type-check` passes; wrappers typed end-to-end with `ImageRef[]`.
- **Depends on:** T-007, T-009

## Integration

### T-013: Frontend IPC wrappers for paste cache
- **Status:** [x]
- **Files:** `src/ipc/pasteCache.ts`, `src/ipc/index.ts`, `src/types/generated/*` (auto)
- **Requirements:** R-001.1, R-004.2, R-013.1
- **Effort:** S
- **Details:** Create `src/ipc/pasteCache.ts` with typed wrappers per design Section 7: `savePasteImage(sessionId, bytes, mime, originalName)`, `deletePasteImage(path)`, `deleteSessionPasteCache(sessionId)`, `gcPendingPasteCache()`. Follow `docs/patterns/ipc-wrapper.ts`. Import `PasteCacheEntry`, `GcReport`, `ImageRef` from `src/types/generated/`. Barrel export from `src/ipc/index.ts`.
- **Done when:** `bun run type-check` passes; wrappers callable with correct generated types.
- **Depends on:** T-012

### T-013a: Clipboard pipeline spike — DOM ClipboardEvent vs plugin readImage on Windows WebView2
- **Status:** [x]
- **Files:** (none — investigation only; finding recorded in design.md §8)
- **Requirements:** R-001.1, R-001.3, R-001.6
- **Effort:** S
- **Details:** Before implementing `useImagePaste` (T-014), smoke-test two clipboard ingestion paths on Windows WebView2 with a real screenshot:
  1. **DOM path:** `ClipboardEvent.clipboardData.items` in a paste handler bound to the composer textarea. Iterate items, filter `kind === 'file'`, call `getAsFile().arrayBuffer()`.
  2. **Plugin path:** `@tauri-apps/plugin-clipboard-manager.readImage()` invoked from the same paste handler.
  For each, record: (a) does it return bytes for a Snipping Tool screenshot? (b) for a Chrome "Copy image" action? (c) for a VS Code "Copy image" action? (d) does it race with `event.clipboardData.setData` text contents? Summarize one paragraph into design.md §8 under the "Clipboard spike" placeholder. Based on the finding, lock the composable to **plugin-first** OR **DOM-first** (primary path) with the other as fallback.
- **Done when:** Design §8 finding paragraph filled in; primary/fallback order chosen; T-014 can proceed without further clipboard guesswork.
- **Depends on:** T-001, T-002 (plugin must be registered to test plugin path)

### T-014: useImagePaste composable
- **Status:** [x]
- **Files:** `src/composables/useImagePaste.ts`
- **Requirements:** R-001.1--R-001.6, R-002.1--R-002.5, R-003.1--R-003.5, R-004.1--R-004.5, R-005.4, R-005.5, R-006.1--R-006.4, R-014.2, R-014.4, R-016.1--R-016.5, R-017.7
- **Effort:** L
- **Details:** Implement per design Section 8. Shape: `useImagePaste({ sessionId, maxAttachments = 10 })`. State: `attachments: Ref<Attachment[]>` where `Attachment = { id: string, status: 'writing' | 'ready' | 'broken', entry: PasteCacheEntry | null, error?: string, abortController: AbortController, originalName?: string }`. `isBusy` computed -> any 'writing'. `onPaste(event)`: iterate `event.clipboardData.items`; filter supported MIME (`image/png|jpeg|gif|webp`); if any match, `event.preventDefault()` (image wins over text R-001.3); otherwise no-op (R-001.6). For each image: `arrayBuffer()` -> `Uint8Array` -> push chip in 'writing' state -> call `savePasteImage` -> on success patch to 'ready' -> on error toast + remove chip + preserve text. Cap at 10 with toast (R-003.2). `onDragOver/Leave/Drop`: use existing `useDragDrop` pattern from `docs/patterns/vue-drag-drop.ts`; partition by MIME; save supported, aggregate rejection toast (R-002.3, R-002.4). `removeAttachment(id)`: if 'writing', call `abort()` on controller -> attempt `deletePasteImage` (R-004.5); if 'ready', call `deletePasteImage` then splice. `clear()`: after-send success, splice all. `promoteToSession(newSessionId)`: call a new IPC or rely on next-send payload update -- implement by re-issuing `savePasteImage` with new sessionId? NO -- use backend `promote_pending_to_session` by exposing a command (add to T-009 scope if missing; otherwise add `promote_pending_paste_cache` command here). Simpler path: pass pending `ImageRef[]` alongside the create-session request and let backend rename in-place during session creation. RECOMMENDED: add a fifth command `promote_pending_paste_cache(session_id, paths: Vec<String>) -> Vec<PasteCacheEntry>` in T-009 extension; this task adds the `promoteToSession` composable call. `onSendFailed()`: no-op (keep attachments R-005.4). Logger: `createLogger('composer:paste')` logs paste received, drop received, chip add/remove, send with N, disk failure. Screen-reader live-region count via exported ref consumed by parent.
- **Done when:** `bun run type-check` passes; composable exports typed API; all acceptance criteria covered in code paths; clipboard ingestion order matches the T-013a spike finding.
- **Depends on:** T-013, T-013a

### T-014a: Expose promote_pending_paste_cache command + TS wrapper
- **Status:** [x]
- **Files:** `src-tauri/src/commands/paste_cache.rs`, `src/ipc/pasteCache.ts`
- **Requirements:** R-006.2, R-006.4
- **Effort:** S
- **Details:** `promote_pending_paste_cache` is now part of the design §4 command table and API Changes section. Implement the Tauri command `promote_pending_paste_cache(session_id: String, paths: Vec<String>) -> Vec<PasteCacheEntry>` in `src-tauri/src/commands/paste_cache.rs` alongside the other four commands from T-009, calling `PasteCacheManager::promote_pending_to_session`. Register in `generate_handler!`. Add matching frontend wrapper `promotePendingPasteCache(sessionId, paths): Promise<PasteCacheEntry[]>` in `src/ipc/pasteCache.ts` and barrel-export from `src/ipc/index.ts`. Partial-failure semantics: per-file errors surface inside the Rust impl (already in T-005); the command returns only the successfully promoted entries, caller handles the diff.
- **Done when:** Command invokable; TS wrapper typed; partial-failure behavior tested in T-026.
- **Depends on:** T-009, T-013

### T-015: ImageAttachmentChip component
- **Status:** [x]
- **Files:** `src/components/ImageAttachmentChip.vue`
- **Requirements:** R-001.2, R-001.4, R-001.5, R-004.1, R-004.4, R-012.1, R-012.2, R-015.4, R-017.1, R-017.2, R-017.5
- **Effort:** M
- **Details:** Per design Section 9. Props: `attachment: Attachment`, `index: number`, `total: number`. States: writing (spinner overlay), ready (file-icon / compressed-badge), broken (broken-image icon + title tooltip with attempted path R-012.2), compressed (badge showing original vs new dims on hover R-015.5). `<img :src="convertFileSrc(absPath)" loading="lazy" decoding="async">` sized via CSS (import `convertFileSrc` from `@tauri-apps/api/core`; NOT raw `file:///`). `alt` = `originalName` or `Pasted image {index+1} of {total}` (R-017.1). Remove `<button>` with `aria-label="Remove attachment: {name}"` (R-017.2); hover/focus visible; emits `remove`. Keyboard: on focus, Delete/Backspace emits `remove` (R-004.4). Right-click emits `contextMenu` with position. Click (non-button) emits `open`. Follow `docs/patterns/vue-component.vue`.
- **Done when:** Component renders all four states; `bun run type-check` passes.
- **Depends on:** T-014

### T-016: ImageThumbnailContextMenu component
- **Status:** [x]
- **Files:** `src/components/ImageThumbnailContextMenu.vue`
- **Requirements:** R-010.1--R-010.6, R-012.4
- **Effort:** M
- **Details:** Per design Section 9. Built on `docs/patterns/vue-context-menu.vue` (keyboard nav, Esc dismiss, focus management). Props: `attachment: Attachment`, `position: { x, y }`, `broken: boolean`. Items: Copy image (disabled if broken), Copy path, Reveal in folder, Save as... (disabled if broken). Actions: Copy image -> `@tauri-apps/plugin-clipboard-manager.writeImage(path)`; Copy path -> `navigator.clipboard.writeText(path)`; Reveal -> `@tauri-apps/plugin-opener.revealItemInDir(path)` (if broken and dir exists, reveal parent; else toast path-not-found); Save as -> `@tauri-apps/plugin-dialog.save()` + `@tauri-apps/plugin-fs.copyFile(src, dst)` default filename = `originalName || 'pasted-image.<ext>'`.
- **Done when:** Menu renders; broken-state filter works; actions invoke plugins.
- **Depends on:** T-015

### T-017: ImageLightbox component
- **Status:** [x]
- **Files:** `src/components/ImageLightbox.vue`, `src/composables/useFocusTrap.ts` (conditional — see sub-task)
- **Requirements:** R-008.1--R-008.6, R-009.1--R-009.9, R-012.3, R-017.4, R-017.6
- **Effort:** L
- **Details:** Per design Section 9.
  - **Focus-trap discovery sub-task (first):** Grep `src/composables/` for any existing shared focus-trap composable and inspect `docs/patterns/vue-modal.vue` to confirm whether its focus-trap logic is inline (likely) or already extracted. If no shared composable exists, extract `src/composables/useFocusTrap.ts` as part of this task: export `useFocusTrap(elRef, { active, returnFocusTo })` managing Tab/Shift+Tab cycling over focusable descendants + focus restoration on deactivate. Then consume it from BOTH the lightbox AND `vue-modal.vue` (or a follow-up task migrates the modal — at minimum leave a TODO referencing this task). If a shared composable already exists, use it and note it in the PR body.
  - Implementation: Fullscreen Teleport overlay (`docs/patterns/vue-modal.vue` + `docs/patterns/vue-overlay.vue`) with backdrop `rgba(0,0,0,0.85)`. Props: `attachments: Attachment[]`, `startIndex: number`. State: `currentIndex`, `zoom`, `panX`, `panY`. `role="dialog"`, `aria-modal="true"`, `aria-label` = filename or `Pasted image {n} of {m}`. Focus trap (via `useFocusTrap`) + focus return on close (R-008.6). Keyboard via ADR-013: register `lightbox-open` context flag via `useContextFlag` on mount; consume `lightbox.close|next|prev|zoomIn|zoomOut|zoomReset|copyImage` commands. Arrow nav wraps (R-009.2). Wheel zoom 0.25x-8x anchored to cursor (R-009.3). `+`/`-` stepped zoom; `0` fit-viewport reset; double-click toggles fit vs 1:1 (R-009.6). Click-drag pan when zoomed beyond fit (R-009.7). Backdrop click closes (R-008.3). Animated GIF/WebP animate in view (R-008.4) -- use `<img>` not canvas. Image src uses `convertFileSrc(path)` from `@tauri-apps/api/core` (NOT raw `file:///`). Broken state: show "File not found" + path (R-012.3). `prefers-reduced-motion` disables fade/scale transitions. Logger: `createLogger('lightbox:main')`.
- **Done when:** Lightbox opens/closes; keyboard + mouse interactions work; focus trap intact.
- **Depends on:** T-016

### T-018: Keyboard shortcut registrations for lightbox
- **Status:** [x]
- **Files:** `src/composables/useCommandRegistry.ts`, `src/composables/useContextFlag.ts`
- **Requirements:** R-009.1, R-009.2, R-009.4, R-009.5, R-009.8, R-009.9
- **Effort:** S
- **Details:** Per ADR-013. Register context flag type `lightbox-open` in `useContextFlag.ts`. Register commands in `useCommandRegistry.ts` with default bindings, all gated by `lightbox-open` flag: `lightbox.close` -> `Escape`, `lightbox.next` -> `ArrowRight`, `lightbox.prev` -> `ArrowLeft`, `lightbox.zoomIn` -> `=` (and `+`), `lightbox.zoomOut` -> `-`, `lightbox.zoomReset` -> `0`, `lightbox.copyImage` -> `c`. Provide no-op handlers at registry level; `ImageLightbox.vue` attaches actual handlers via the command-registration API.
- **Done when:** Commands appear in registry; shortcut cheat-sheet shows them under `lightbox-open` context.
- **Depends on:** T-017

### T-019: MessageImageGallery component
- **Status:** [x]
- **Files:** `src/components/MessageImageGallery.vue`
- **Requirements:** R-007.1--R-007.4, R-012.1, R-012.3, R-017.1, R-017.3
- **Effort:** M
- **Details:** Per design Section 9. Props: `attachments: ImageRef[]`. Renders a flex-wrap row of 120x120 thumbnails with `object-fit: cover` + rounded corners (R-007.2, R-007.3). Each thumbnail `<img>` uses `convertFileSrc(ref.path)` from `@tauri-apps/api/core`. Each thumbnail has `alt` per R-017.1. `role="list"` on container, `role="listitem"` on each (R-017.3). Click opens `ImageLightbox` at index (R-007.4). File-existence check: `<img onerror>` swaps to broken-placeholder component state (R-012.1). Broken thumbnails still open lightbox in "not found" state (R-012.3).
- **Done when:** Renders N thumbnails + wrap + broken state + lightbox open integration.
- **Depends on:** T-017

### T-020: ChatMessageUser integration
- **Status:** [x]
- **Files:** `src/components/ChatMessageUser.vue`
- **Requirements:** R-007.1, R-007.5, R-011.3
- **Effort:** S
- **Details:** When the user message's parsed `attachments.length > 0`, render `<MessageImageGallery :attachments="message.attachments">` above the text body. Text body is already token-stripped upstream (T-008) so no additional scrubbing here.
- **Done when:** Historical messages with `[Image: ...]` tokens render thumbnails + stripped text.
- **Depends on:** T-019, T-008

### T-021: ChatInput integration
- **Status:** [x]
- **Files:** `src/components/ChatInput.vue`, `src/composables/SessionController.ts`
- **Requirements:** R-001.1--R-001.6, R-002.1--R-002.5, R-003.1--R-003.5, R-004.1--R-004.5, R-005.3, R-005.4, R-005.5, R-017.3, R-017.7
- **Effort:** M
- **Details:** Per design Section 10/11. In `ChatInput.vue`: instantiate `useImagePaste({ sessionId })`; bind `@paste` on textarea, `@dragover/@dragleave/@drop` on composer root with `isDragActive` ref driving a visible drop-zone highlight (R-002.1). Render attachment row above textarea using `<div role="list">` of `<ImageAttachmentChip role="listitem">` bound to `removeAttachment`. Right-click on chip opens `ImageThumbnailContextMenu`. Click on chip opens `ImageLightbox` with draft set. Send button `disabled` when `isBusy` OR SessionController mid-turn (R-003.4, R-005.5). On send success: forward `attachments.value.map(a => a.entry).filter(Boolean)` as `ImageRef[]` to `SessionController.send(text, attachments)`; on resolve `clear()`; on reject `onSendFailed()` (R-005.4). Add `<div aria-live="polite" class="sr-only">` announcing count changes (R-017.7). Extend `SessionController.send()` and `.resume()` signatures to accept `attachments: ImageRef[]` and forward via `useProviderStore`.
- **Done when:** Paste/drop attaches, chip states render, send forwards ImageRef[], send-failure preserves chips, a11y live region emits count.
- **Acceptance test (first-send render):** After a successful send, the just-sent user bubble in the live chat log renders the user's raw typed text WITHOUT visible `[Image: ...]` tokens, and renders the gallery thumbnails above the text. This mirrors the post-resume render guaranteed by T-020 but applies to the FIRST-SEND code path (before any JSONL round-trip). Covered by a new Vitest case in T-036.
- **Depends on:** T-014, T-015, T-016, T-017, T-019, T-012

### T-022: NewSessionModal integration with pending flow
- **Status:** [x]
- **Files:** `src/components/sidebar/NewSessionModal.vue`, `src/composables/useNewSession.ts`
- **Requirements:** R-006.1--R-006.4
- **Effort:** M
- **Details:** Instantiate `useImagePaste({ sessionId: null })` so writes go to `_pending/`. Render attachment row + chip UI identical to ChatInput. On submit: call existing create-session path -> obtain new session id -> call `promoteToSession(newSessionId)` which invokes `promotePendingPasteCache(newSessionId, paths)` (T-014a) -> pass promoted `ImageRef[]` alongside the initial prompt to the session controller. On cancel: leave files in `_pending/` (R-006.3) for GC. Partial promotion failure: only the successfully promoted files are injected; failed entries surface a toast and are dropped from the prompt (R-006.4).
- **Done when:** Paste in modal + create session + files moved + prompt receives new paths; cancel leaves files.
- **Depends on:** T-021, T-014a

### T-023: CLAUDE.md documentation reference update
- **Status:** [x]
- **Files:** `CLAUDE.md`
- **Requirements:** (supports the Documentation Reference workflow rule)
- **Effort:** S
- **Details:** Add a row to the Documentation Reference table pointing to `docs/specs/20260415-image-paste/` (category: UX / Architecture) with a one-line description. If an ADR is spawned during implementation (ADR-015 Image Attachment Pipeline), add it too. Otherwise just the spec reference.
- **Done when:** Table row present; markdown lints clean.
- **Depends on:** T-022

## Testing

### T-024: Rust test fixtures and helpers
- **Status:** [x]
- **Files:** `crates/claudius-core/tests/fixtures/images/small.png`, `.../huge.jpg`, `.../animated.gif`, `.../bogus.svg`, `crates/claudius-core/src/test_helpers/paste_cache.rs`, `crates/claudius-core/src/test_helpers/mod.rs`
- **Requirements:** R-014.1, R-014.2, R-015.1
- **Effort:** S
- **Details:** Add 4 small deterministic fixture files (keep each well under 1 MB except `huge.jpg` which must exceed 10 MB OR have an axis > 8000px to exercise downscale; prefer 8001x100 to keep bytes small). Add helpers: `temp_cache_root()` wrapping `tempfile::TempDir` and returning a `FilesystemPasteCacheManager`; `make_paste_cache_entry()` factory with sane defaults.
  - **Sub-bullet:** Create `crates/claudius-core/src/test_helpers/mod.rs` if it doesn't already exist; wire it into `crates/claudius-core/src/lib.rs` via `#[cfg(any(test, feature = "test-helpers"))] pub mod test_helpers;` so tests can import it across the crate without leaking to release builds. Barrel-export `paste_cache` helpers from the module file.
- **Done when:** `cargo test -p claudius-core` can import helpers; fixtures resolvable via `env!("CARGO_MANIFEST_DIR")`.
- **Depends on:** T-005

### T-025: image_ops unit tests
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/paste_cache/image_ops.rs` (inline `mod tests`)
- **Requirements:** R-014.1, R-014.2, R-014.4, R-014.5, R-015.1, R-015.2, R-015.3
- **Effort:** M
- **Details:** Tests: `sniff_mime` happy path per MIME (PNG, JPEG, GIF, WebP); mismatch detection (PNG bytes declared as JPEG -> error); unsupported (SVG fixture -> `UnsupportedMime`); `is_animated` true for multi-frame GIF fixture, false for single-frame PNG; `downscale` triggers at 8000px axis (use `huge.jpg` fixture), preserves aspect, re-encodes in source format, JPEG quality >= 85 (verify by re-decoding size heuristic); downscale NOT invoked on animated GIF (test calls the full save flow indirectly or asserts `downscale` not reached via `is_animated` gate). 10-15 test cases.
- **Done when:** `cargo test -p claudius-core image_ops` passes.
- **Depends on:** T-024

### T-026: FilesystemPasteCacheManager unit tests
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/paste_cache/filesystem.rs` (inline `mod tests`)
- **Requirements:** R-001.1, R-004.2, R-004.5, R-006.2, R-006.4, R-013.1, R-013.2, R-013.4, R-013.5, R-016.5
- **Effort:** M
- **Details:** Tests using `temp_cache_root()`: `save` to pending (no session_id) writes under `_pending/<uuid>.<ext>` with sniffed ext; `save` to session writes under `<session-id>/`; `delete_entry` removes file; `delete_session` removes dir recursively; `promote_pending_to_session` renames files and returns updated entries; `promote` partial failure (simulate by creating a file with same target name) surfaces per-file error; `gc_pending` 24h cutoff (use `filetime` crate to backdate mtime, or create file + sleep? prefer `filetime`) deletes old keeps new; `gc_pending` skips directories; `gc_pending` rejects symlinks (create symlink pointing outside tmpdir, assert skipped); path-traversal: attempt to construct entry with `..` in name -> not possible through API (assert via interface contract); partial-write cleanup on encoder failure. 12-15 cases.
- **Done when:** `cargo test -p claudius-core filesystem` passes.
- **Depends on:** T-024

### T-027: JSONL parser token extraction tests
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/jsonl_parser.rs` (extend inline tests)
- **Requirements:** R-007.5, R-011.1, R-011.2, R-011.4, R-011.5
- **Effort:** M
- **Details:** Tests: single leading token; multiple tokens; interleaved token (token mid-paragraph); quoted path containing spaces; malformed `[Image:]` (no content) preserved as literal text; Windows backslash path extracted; forward-slash path extracted; ignored-outside-cache path (e.g., `C:\Users\x\Desktop\foo.png`) still extracted (R-011.5); token stripped from rendered text body; code-fenced `[Image: ...]` currently extracted (document as known false-positive per risk table). 10 cases.
- **Done when:** `cargo test -p claudius-core jsonl_parser` passes.
- **Depends on:** T-008

### T-028: Provider prompt assembly tests
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/provider/claude_code.rs` (extend inline tests)
- **Requirements:** R-005.1, R-005.2
- **Effort:** S
- **Details:** Tests for `build_prompt`: empty attachments returns text unchanged; single attachment prepends `[Image: <path>]\n\n<text>`; multi preserves order; whitespace path wrapped in double quotes; non-whitespace path unquoted; empty text with attachments returns only tokens (no trailing blank). 6-8 cases.
- **Done when:** `cargo test -p claudius-core build_prompt` passes.
- **Depends on:** T-007

### T-029: Tauri command error-mapping tests
- **Status:** [x]
- **Files:** `src-tauri/src/commands/paste_cache.rs` (inline `mod tests`) OR `src-tauri/src/commands/error.rs` tests
- **Requirements:** R-016.1, R-016.4
- **Effort:** S
- **Details:** Unit tests for `From<PasteCacheError> for CommandError` covering each variant -> expected `CommandError` shape (code, message). Note: `cargo test -p claudius` crashes (CLAUDE.md memory) -- if unavoidable, run tests via `cargo test -p claudius-core` by moving the From impl or mirror testing it there.
- **Done when:** Tests run clean (where runnable); each `PasteCacheError` variant has a mapping assertion.
- **Depends on:** T-009

### T-030: Frontend test factories
- **Status:** [x]
- **Files:** `src/test/factories.ts`
- **Requirements:** (supports all frontend tests)
- **Effort:** S
- **Details:** Add factories: `makeAttachment(overrides?)` producing `Attachment` objects in ready/writing/broken/compressed states; `makeImageRef(overrides?)`; `makePasteCacheEntry(overrides?)` matching generated type; `mockSavePasteImage()` returning a `vi.fn()` that resolves to a ready entry; `mockClipboardImage(bytes, mime)` helper to stub a `ClipboardEvent`.
- **Done when:** Factories typed and importable; existing factories file unchanged structure-wise.
- **Depends on:** T-013

### T-031: useImagePaste composable tests
- **Status:** [x]
- **Files:** `src/composables/useImagePaste.spec.ts`
- **Requirements:** R-001.1, R-001.3, R-001.6, R-002.2, R-002.3, R-002.4, R-003.1, R-003.2, R-003.3, R-003.4, R-004.2, R-004.5, R-005.4, R-014.2, R-016.1--R-016.3
- **Effort:** M
- **Details:** Tests: paste with image-only extracts + calls `savePasteImage`; paste with image+text keeps image, suppresses text; paste with text-only is no-op (doesn't call preventDefault); drop partitions supported/unsupported with aggregated rejection toast; cap at 10 rejects 11th with toast; rapid paste queues independent writes; remove during write calls abort + cleanup; disk failure toasts + preserves text; `promoteToSession` rewrites refs; `onSendFailed` preserves attachments. Mock IPC wrappers + toast system. 12-15 cases.
- **Done when:** `bun run test useImagePaste` passes.
- **Depends on:** T-014, T-030

### T-032: ImageAttachmentChip component tests
- **Status:** [x]
- **Files:** `src/components/ImageAttachmentChip.spec.ts`
- **Requirements:** R-001.5, R-004.1, R-004.4, R-012.1, R-012.2, R-015.4, R-017.1, R-017.2
- **Effort:** S
- **Details:** Tests: renders writing spinner; renders ready + file-icon; renders compressed badge when `downscaled=true`; renders broken-image icon + tooltip with path; click × emits `remove`; focused chip + Delete key emits `remove`; right-click emits `contextMenu`; alt text uses filename or "Pasted image N of M"; remove button has correct `aria-label`. 8-10 cases.
- **Done when:** `bun run test ImageAttachmentChip` passes.
- **Depends on:** T-015, T-030

### T-033: MessageImageGallery component tests
- **Status:** [x]
- **Files:** `src/components/MessageImageGallery.spec.ts`
- **Requirements:** R-007.1, R-007.3, R-007.4, R-012.1, R-017.3
- **Effort:** S
- **Details:** Tests: renders N thumbnails for N attachments; wrap container has flex-wrap; click thumbnail opens lightbox at correct index; broken `onerror` shows placeholder; `role="list"` + items `role="listitem"`. 5-6 cases.
- **Done when:** `bun run test MessageImageGallery` passes.
- **Depends on:** T-019, T-030

### T-034: ImageLightbox component tests
- **Status:** [x]
- **Files:** `src/components/ImageLightbox.spec.ts`
- **Requirements:** R-008.3, R-008.5, R-008.6, R-009.1--R-009.9, R-017.4, R-017.6
- **Effort:** M
- **Details:** Tests: Esc closes; `ArrowRight`/`ArrowLeft` navigate with wrap; `+`/`-` stepped zoom; `0` resets to fit; double-click toggles fit vs 1:1; wheel zoom anchored (verify transform math); click-drag pans when zoomed; backdrop click closes, image click does not; focus trap cycles Tab; focus returns to originator on close; aria attrs (`role="dialog"`, `aria-modal`, `aria-label`); `prefers-reduced-motion` disables transitions; `c` copies image (mock clipboard plugin); `lightbox-open` context flag toggled. 14-16 cases.
- **Done when:** `bun run test ImageLightbox` passes.
- **Depends on:** T-017, T-030

### T-035: ImageThumbnailContextMenu tests
- **Status:** [x]
- **Files:** `src/components/ImageThumbnailContextMenu.spec.ts`
- **Requirements:** R-010.1--R-010.5, R-012.4
- **Effort:** S
- **Details:** Tests: all 4 items rendered normally; broken state disables Copy image + Save as..., enables Copy path + Reveal; Copy image invokes clipboard plugin `writeImage`; Copy path invokes text clipboard; Reveal invokes opener `revealItemInDir`; Save as opens dialog + fs.copyFile; Esc dismisses; keyboard nav via arrow keys per context-menu pattern. 8 cases.
- **Done when:** `bun run test ImageThumbnailContextMenu` passes.
- **Depends on:** T-016, T-030

### T-036: ChatInput integration tests
- **Status:** [x]
- **Files:** `src/components/ChatInput.spec.ts` (extend)
- **Requirements:** R-001.2, R-002.1, R-003.4, R-005.3, R-005.4, R-017.7
- **Effort:** M
- **Details:** Extend existing tests: paste event attaches chip and within 500ms shows ready state (fake timers); drop highlight toggles `isDragActive`; Send disabled while `isBusy`; Send payload includes `ImageRef[]` from ready attachments; send-failure preserves attachments; live region text updates on count change. **First-send render case (new):** after a successful send, the just-added user message in the chat log renders the raw user text without any `[Image: ...]` tokens AND renders `MessageImageGallery` thumbnails above the text — this must pass on the first-send code path, not only after a JSONL resume. 7-9 new cases.
- **Done when:** `bun run test ChatInput` passes.
- **Depends on:** T-021, T-030

### T-037: NewSessionModal pending-flow tests
- **Status:** [x]
- **Files:** `src/components/sidebar/NewSessionModal.spec.ts` (create or extend)
- **Requirements:** R-006.1, R-006.2, R-006.3, R-006.4
- **Effort:** S
- **Details:** Tests: paste in modal calls `savePasteImage` with `sessionId = null` -> `_pending/`; on submit, `promotePendingPasteCache` is called with new session id and pending paths; prompt passed to session controller uses promoted paths; cancel does NOT call promote or delete; partial promote failure drops failed entries from prompt + surfaces toast. 5 cases.
- **Done when:** `bun run test NewSessionModal` passes.
- **Depends on:** T-022, T-030

### T-038: IPC wrapper tests
- **Status:** [x]
- **Files:** `src/ipc/pasteCache.spec.ts`
- **Requirements:** R-001.1, R-004.2, R-013.1, R-006.2
- **Effort:** S
- **Details:** Each of `savePasteImage`, `deletePasteImage`, `deleteSessionPasteCache`, `gcPendingPasteCache`, `promotePendingPasteCache` calls `invoke` with correct command name + payload shape; return value typed. 5 cases.
- **Done when:** `bun run test pasteCache` passes.
- **Depends on:** T-013, T-014a

### T-039: SessionController attachment-forwarding tests
- **Status:** [x]
- **Files:** `src/composables/SessionController.spec.ts` (extend)
- **Requirements:** R-005.3, R-005.4
- **Effort:** S
- **Details:** Extend tests: `send(text, attachments)` forwards `attachments` through provider store action; `resume(..., attachments)` same; on send-failure, controller does not clear attachments. 3 cases.
- **Done when:** `bun run test SessionController` passes.
- **Depends on:** T-012

### T-040: Lifecycle cleanup integration test
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/paste_cache/filesystem.rs` (inline tests) or a new integration test file
- **Requirements:** R-013.1, R-013.5
- **Effort:** S
- **Details:** Integration test that creates a session cache dir with N files, calls `delete_session`, asserts dir gone + tracing info emitted with `bytes_freed`. Permission-denied simulation (POSIX: chmod dir; Windows: skip or use a sentinel) asserts warn + no panic. 2-3 cases.
- **Done when:** `cargo test -p claudius-core` passes with new cases.
- **Depends on:** T-011, T-026

### T-041: Final verification pass
- **Status:** [x]
- **Files:** (none -- verification only)
- **Requirements:** (all)
- **Effort:** M
- **Details:** Run full test suites: `cargo test -p claudius-core` (must pass); `bun run test` (all Vitest specs green); `bun run type-check`; `bun run build`; `cargo build` (Tauri). Manual smoke: paste screenshot into composer -> chip appears -> send -> verify Claude CLI receives the injected `[Image: ...]` path (observe CLI stderr or test via mocked provider). Manual smoke: paste in new-session modal, create session, verify file moved from `_pending/` to `<session-id>/`. Manual smoke: archive a session with attachments, verify cache dir removed. Manual smoke: force-kill app mid-paste, restart, verify `_pending/` older-than-24h files swept (backdate mtime to test). Manual a11y: screen-reader pass on chip/lightbox with NVDA. Manual: Windows path with spaces round-trip.
- **Done when:** All automated suites green; manual smokes pass; no tracing errors on happy paths.
- **Depends on:** T-025, T-026, T-027, T-028, T-029, T-031, T-032, T-033, T-034, T-035, T-036, T-037, T-038, T-039, T-040, T-023

### T-042: ADR-015 — Image attachment pipeline
- **Status:** [x]
- **Files:** `docs/adr/015-image-attachment-pipeline.md` (create), `CLAUDE.md` (add reference row)
- **Requirements:** (architectural record; supports R-005.1, R-005.3, R-007.1, R-011.1)
- **Effort:** S
- **Details:** Capture the parallel `ImageRef[]` flow chosen for this feature as ADR-015. Contents:
  - **Context:** Claude CLI accepts `[Image: <path>]` tokens inline in the prompt string. We chose to flow attachments as a parallel `Vec<ImageRef>` alongside the text through every layer rather than stringifying into the prompt early.
  - **Decision:** attachments travel core (`PromptOptions.attachments` + `SessionMessage.attachments`) → commands (`provider_send` / `_resume` / `_fork` accept `Vec<ImageRef>`) → IPC (`ImageRef[]`) → frontend (`SessionController.send(text, attachments)`). The **provider** owns `[Image: ...]` token assembly in a single `build_prompt` helper. The UI never sees the wire format.
  - **Consequences:** single choke point for Windows quoting rules, easy to swap path-injection for stream-json later, UI stays portable. Records the web-portability trade-off (ADR-009) as a known regression to be revisited by the future stream-json follow-up spec.
  - **Alternatives considered:** front-end stringification (rejected — leaks wire format), base64 inline (rejected — too big, Approach B), stream-json content blocks (deferred — Approach A follow-up).
  Add a row to `CLAUDE.md`'s Documentation Reference table pointing to the new ADR.
- **Done when:** ADR-015 committed; CLAUDE.md row added; cross-referenced from `design.md` §4/§5/§7.
- **Depends on:** T-007, T-012

---

## Summary

**Total:** 45/45 complete | **In Progress:** 0 | **Skipped:** 0

Using S=1, M=2, L=4 (counts verified task-by-task post-insertion of T-006a, T-013a, T-042, and T-011 bump from S→M):

- **S tasks (23):** T-001, T-002, T-006, T-006a, T-010, T-013, T-013a, T-014a, T-018, T-020, T-023, T-024, T-028, T-029, T-030, T-032, T-033, T-035, T-037, T-038, T-039, T-040, T-042 = 23 × 1 = **23**
- **M tasks (18):** T-003, T-007, T-008, T-009, T-011, T-012, T-015, T-016, T-019, T-021, T-022, T-025, T-026, T-027, T-031, T-034, T-036, T-041 = 18 × 2 = **36**
- **L tasks (4):** T-004, T-005, T-014, T-017 = 4 × 4 = **16**

**Total sprint points: 75**

## Parallelization Notes

**Critical path (longest dependency chain, ~13 tasks):**
T-001 -> T-003 -> T-004 -> T-005 -> T-009 -> T-012 -> T-013 -> T-014 -> T-015 -> T-017 -> T-021 -> T-022 -> T-041

**Parallel opportunities:**
- **T-006a (CLI smoke) and T-013a (clipboard spike) run up-front alongside T-001..T-005** — they gate T-007 and T-014 respectively but touch no code, so an agent can tackle them while Rust dep setup happens.
- After T-005 completes: T-006, T-008, T-009 can run in parallel (T-006 needs T-003 only; T-008 needs T-006; T-009 needs T-005).
- After T-006 + T-006a: T-007 unblocks; T-008 can run in parallel.
- After T-014: T-015, T-016, T-017 can be started in parallel; T-018 runs alongside T-017.
- After T-017: T-019 and the shortcut registration (T-018) in parallel.
- Test tasks T-025 through T-040 can all run in parallel once their implementation dependencies are done -- ideal batch for multi-agent execution.
- T-023 (CLAUDE.md update) and T-042 (ADR-015) are leaf-level docs; can run any time after their deps clear.
- T-002 (Tauri config) can run in parallel with T-003..T-008 (core Rust) since it only touches shell config.

## Review

_Not yet reviewed. Run `/spec-review image-paste` to analyze this document against the codebase._
