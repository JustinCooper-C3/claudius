# ADR-015: Image Attachment Pipeline

**Status:** Retired by [ADR-016: Embedded Terminal Architecture](016-embedded-terminal-architecture.md) (2026-06-10)
**Date:** 2026-04-15
**Related:** ADR-008 (LLM Execution), ADR-009 (Web Portability), ADR-011 (Claudius User Data Directory), ADR-012 (Persistent Process Architecture), ADR-014 (Session Controller Architecture)

**Retirement note (2026-06-10):** The headless provider this pipeline fed was removed (see ADR-016, tag `headless-final`). In the embedded terminal model, the Claude Code TUI handles image paste natively; Claudius only needs xterm.js to forward paste events. The `ImageRef` flow, paste cache, and `[Image: ...]` wire-format assembly are gone with the provider.

## Context

Claudius users need to share images with Claude during chat — screenshots for bug reports, design crits, whiteboard photos. This is the most-requested missing capability from Claude Code's web/CLI surface for day-to-day coding workflows. See `docs/specs/20260415-image-paste/` for the full feature spec.

The Claude Code CLI accepts images via inline `[Image: <abs-path>]` tokens in the prompt string. When it sees one of these tokens, it parses the path out and invokes its own **Read** tool on the file, which loads the bytes as a `tool_result` image. Net-effect matches native vision: the assistant sees the image. This was verified on Windows 11 with `claude.exe` v2.1.110 (see `design.md` §5 "CLI smoke finding").

Given that contract, an image-paste pipeline has three design axes that could move independently:

1. **Wire format** — how do images reach the CLI subprocess? (inline tokens vs stream-json content blocks vs base64)
2. **Flow through the stack** — do attachments travel as strings pre-baked in the UI layer, or as structured records the provider stringifies at the edge?
3. **Storage** — where do the bytes live between paste and send? (in-memory blob, disk cache, OS temp)

Axes 1 and 3 are covered by the spec's "Approach C" (inline tokens + on-disk cache at `~/.claudius/paste-cache/`). Axis 2 — the internal flow — is what this ADR records, because it has consequences for every layer of the stack (core types, commands, IPC, UI) and needs to be settled independently of the wire format (which may change when stream-json input mode ships).

### What triggered this decision

While scoping T-006 and T-012 during spec design, two shapes emerged:

- **Front-end stringification.** `SessionController.send(text)` builds the `[Image: <path>]\n\n<text>` string in TypeScript before calling the provider IPC. Clean for the backend (no schema change) but leaks the wire format into the UI layer.
- **Parallel structured field.** Attachments travel as `Vec<ImageRef>` alongside the text all the way to the provider, which assembles the final prompt string in one helper.

The second shape requires a one-time schema touch on `PromptOptions`, `SessionMessage`, `provider_send` / `_resume` / `_fork`, and the IPC wrappers — but then the wire format lives in exactly one place.

## Decision

Attachments flow as a **parallel `Vec<ImageRef>` field** alongside the text prompt through every layer. The **provider** is the single choke point that stringifies into `[Image: <path>]` tokens.

### Layer-by-layer flow

```
Frontend (Vue)
  ChatInput → SessionController.send(text, attachments: ImageRef[])
  NewSessionModal → useNewSession → SessionController.send(text, promotedAttachments)
       │
       ▼
IPC (TypeScript)
  useProviderStore.sendPrompt({ text, attachments })
  src/ipc/provider.ts → invoke('provider_send', { ..., attachments })
       │
       ▼
Commands (Rust)
  provider_send(session_id, text, attachments: Vec<ImageRef>, ...)
  provider_resume(..., attachments)
  provider_fork(..., attachments)
       │
       ▼
Core (Rust)
  PromptOptions { text, attachments: Vec<ImageRef>, ... }
  SessionMessage { attachments: Vec<ImageRef>, ... }   // top-level, not nested in SessionContent
       │
       ▼
Provider (Rust)
  ClaudeCodeProvider::build_prompt(text, &attachments) → String
  └── Single helper owns [Image: ...] assembly + Windows quote-if-whitespace rule
       │
       ▼
CLI subprocess (`claude -p "[Image: ...]\n\n<text>" --output-format stream-json --verbose`)
```

### `ImageRef` shape

```rust
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ImageRef {
    pub path: String,                    // absolute, OS-native
    pub display_name: Option<String>,    // preferred alt-text / UI label
}
```

`path` is `String` (not `PathBuf`) for IPC ergonomics and to match the specta-generated TypeScript type. Rust code converts to `Path`/`PathBuf` locally where needed.

### `SessionMessage.attachments`

Added as a **top-level** field on `SessionMessage` — NOT nested inside `SessionContent`:

```rust
pub struct SessionMessage {
    // ... existing fields ...
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub attachments: Vec<ImageRef>,
}
```

The `serde(default, skip_serializing_if)` attribute pair ensures historical JSONL lines (no attachments field) deserialize cleanly and empty-attachment messages don't bloat the wire payload. The JSONL parser (`features/browser/jsonl_parser.rs`) is the population source on resume — it extracts `[Image: ...]` tokens from the user-message text body and promotes them into `attachments`.

### Single choke point for wire format

`build_prompt(text, &attachments)` in `features/provider/claude_code.rs` is the **only** place in the codebase that knows the `[Image: <path>]` wire format, the Windows quote-if-whitespace rule, and the token ordering. Every execution path — `execute`, `resume`, `fork`, `send_followup` on the persistent process — calls this helper. The UI and IPC layers never construct these strings.

```rust
fn build_prompt(text: &str, attachments: &[ImageRef]) -> String {
    let tokens: Vec<String> = attachments
        .iter()
        .map(|a| {
            if a.path.chars().any(char::is_whitespace) {
                format!("[Image: \"{}\"]", a.path)
            } else {
                format!("[Image: {}]", a.path)
            }
        })
        .collect();

    match (tokens.is_empty(), text.is_empty()) {
        (true, _)      => text.to_string(),
        (false, true)  => tokens.join("\n"),
        (false, false) => format!("{}\n\n{}", tokens.join("\n"), text),
    }
}
```

## Consequences

### Positive

- **One place to change the wire format.** When stream-json input mode lands, only `build_prompt` (and its callers' branching for the new mode) changes. UI, IPC, commands, core types, JSONL parser — all untouched.
- **Windows quoting rule is a single-line invariant.** `path.contains(char::is_whitespace) → wrap in quotes` lives next to the assembly logic, not scattered across send paths.
- **UI stays portable (ADR-009 recovery path).** Because the UI sends structured `ImageRef[]`, a future web-deployed Claudius can swap the path-injection provider for a content-blocks provider without any frontend change. Path-injection is the temporary wire format; the internal flow is the durable contract.
- **JSONL parser symmetry.** The parser produces the same `Vec<ImageRef>` shape on resume that the composer produces on send. `ChatMessageUser.vue` renders `MessageImageGallery` from `message.attachments` regardless of origin (live send or replay from JSONL).
- **Testable in isolation.** `build_prompt` is a pure function with trivial unit tests (T-028). UI tests don't need to assert on prompt strings; they assert on `ImageRef[]` forwarding (T-036, T-039).

### Negative

- **Schema touch across layers.** `PromptOptions`, `SessionMessage`, three provider commands, IPC wrappers, SessionController signatures — all change once. Mitigated by `serde(default)` for backwards compatibility on the JSONL side and by the fact that every call site is in-tree (no external consumers).
- **Two representations in flight during a turn.** Live turn: structured `attachments`. Persisted JSONL: inline `[Image: ...]` tokens inside the user-message text. Parser bridges the gap on resume. Acceptable because Claude Code owns the on-disk format and we can't change it.

### Neutral

- **Backend JSONL format unchanged.** Claudius continues to honor ADR-010 (read-only contract for `~/.claude/` data). The `[Image: ...]` tokens are what Claude Code writes; we merely read them back.
- **No database schema changes.** Attachments are not persisted in SQLite. Cache bytes live on disk under `~/.claudius/paste-cache/` (ADR-011); JSONL references live in Claude's data dir.
- **Per-session ownership maps cleanly onto ADR-014.** Each `SessionController` owns its own composer attachment state; the controller registry already routes by session id, so attachment-carrying events route correctly without additional plumbing.

## Alternatives Considered

### 1. Front-end stringification

`SessionController.send(text)` assembles `[Image: <path>]\n\n<text>` in TypeScript before IPC. Backend stays untouched.

**Rejected:** leaks the CLI wire format into the UI layer. When stream-json input mode ships, every call site on the frontend would need to change. Windows quoting rules would live in TypeScript, duplicated in the Rust JSONL parser's reverse-regex — two sources of truth for the same syntax. Testing the assembly becomes a frontend concern instead of a provider unit test.

### 2. Base64 inline in the prompt (Approach B from the spec)

Encode image bytes as base64 and inline directly into the prompt string.

**Rejected:** prompt size balloons (a 4 MB PNG becomes a 5.4 MB base64 string), blows out CLI argv limits on some platforms, and destroys the JSONL resume story (historical messages would contain multi-MB base64 blobs). Path-injection is smaller, human-readable, and resume-safe.

### 3. Stream-json content blocks (Approach A from the spec)

Send images as proper `content[].type=image` blocks via stdin JSON to the CLI in stream-json input mode.

**Deferred, not rejected.** This is the correct long-term shape and would restore ADR-009 web portability. It requires CLI support for stream-json input mode (currently output-only is in use) and carries its own complexity (stdin framing, error recovery, subagent interactions — see ADR-012). Captured as a follow-up spec. Choosing the parallel-structured-field internal flow **today** means the future switch is a provider-local change.

### 4. Multiplex attachments into the prompt string early (e.g., at the command layer)

Rust commands accept only `text: String`; the frontend sends `text` with tokens already baked in; the provider does nothing special.

**Rejected:** same failure mode as Alternative 1, but with the stringification boundary moved to the IPC layer instead of the UI layer. Still duplicates wire-format knowledge (frontend assembles, JSONL parser reverses) and still requires a frontend change to swap formats.
