//! JSONL parser for Claude Code session files.
//!
//! Provides two modes of operation:
//! - **Metadata extraction**: Efficient scan extracting session summary without full parsing.
//! - **Full session load**: Complete parse for preview display with deduplication.
//!
//! # Resilience
//!
//! - Line-by-line processing: a single corrupt line never aborts the file.
//! - All fields use `Option<T>` with `#[serde(default)]` for forward compatibility.
//! - Unknown message types are silently ignored.

use std::collections::HashMap;
use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;
use serde::Deserialize;
use serde_json::Value;

use crate::core::browser::error::{BrowserError, Result};
use crate::core::browser::types::{
    ImageRef, SessionContent, SessionContentBlock, SessionMessage, SessionMessageType, SessionMeta,
    SessionPage,
};

/// Regex matching `@<path>` file-mention tokens in user text.
///
/// Accepts two path forms:
/// - Quoted: `@"C:/path with spaces/file.png"` -> capture group 1
/// - Unquoted: `@C:/path/file.png` -> capture group 2
///
/// Only matches paths ending in common image extensions (.png, .jpg, .jpeg,
/// .gif, .webp) to avoid stripping non-image `@` mentions (e.g. `@user`).
static IMAGE_MENTION_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"@"([^"]+\.(?:png|jpe?g|gif|webp))"|@(\S+\.(?:png|jpe?g|gif|webp))"#)
        .expect("image mention regex must compile")
});

/// Legacy regex matching `[Image: <path>]` tokens from older Claudius versions.
static IMAGE_TOKEN_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"\[Image:\s*(?:"([^"]+)"|([^\]]+?))\s*\]"#)
        .expect("image token regex must compile")
});

/// Extract image file references from user text, supporting both the current
/// `@<path>` mention format and the legacy `[Image: <path>]` format.
///
/// Returns `(stripped_text, attachments)`:
/// - `stripped_text` is the input with every matched token replaced by an
///   empty string, with consecutive blank-line runs collapsed to a single
///   blank line.
/// - `attachments` contains one `ImageRef` per token in source order.
fn extract_image_tokens(text: &str) -> (String, Vec<ImageRef>) {
    let mut attachments = Vec::new();
    let mention_re = &*IMAGE_MENTION_RE;
    let legacy_re = &*IMAGE_TOKEN_RE;

    // Fast path: no matches from either pattern.
    if !mention_re.is_match(text) && !legacy_re.is_match(text) {
        return (text.to_string(), attachments);
    }

    // First pass: strip @path mentions
    let after_mentions = mention_re.replace_all(text, |caps: &regex::Captures<'_>| {
        let path = caps
            .get(1)
            .or_else(|| caps.get(2))
            .map(|m| m.as_str().trim().to_string())
            .unwrap_or_default();
        if !path.is_empty() {
            attachments.push(ImageRef {
                path,
                display_name: None,
            });
        }
        String::new()
    });

    // Second pass: strip legacy [Image: ...] tokens
    let stripped = legacy_re.replace_all(&after_mentions, |caps: &regex::Captures<'_>| {
        let path = caps
            .get(1)
            .or_else(|| caps.get(2))
            .map(|m| m.as_str().trim().to_string())
            .unwrap_or_default();
        if !path.is_empty() {
            attachments.push(ImageRef {
                path,
                display_name: None,
            });
        }
        String::new()
    });

    // Collapse runs of 2+ consecutive blank lines to a single blank line.
    // A blank line is one with only whitespace. We reconstruct line-by-line.
    let mut out = String::with_capacity(stripped.len());
    let mut blank_run = 0usize;
    let mut first = true;
    for line in stripped.split('\n') {
        let is_blank = line.trim().is_empty();
        if is_blank {
            blank_run += 1;
            if blank_run <= 1 {
                if !first {
                    out.push('\n');
                }
                out.push_str(line);
                first = false;
            }
        } else {
            blank_run = 0;
            if !first {
                out.push('\n');
            }
            out.push_str(line);
            first = false;
        }
    }

    (out, attachments)
}

// ---------------------------------------------------------------------------
// Internal deserialization types (flexible, not exposed)
// ---------------------------------------------------------------------------

/// Minimal envelope for any JSONL line. We only parse the fields we need.
#[derive(Debug, Deserialize)]
struct RawLine {
    #[serde(default)]
    r#type: Option<String>,
    #[serde(default)]
    uuid: Option<String>,
    #[serde(default, rename = "parentUuid")]
    parent_uuid: Option<String>,
    #[serde(default, rename = "sessionId")]
    session_id: Option<String>,
    #[serde(default)]
    timestamp: Option<String>,
    #[serde(default, rename = "gitBranch")]
    git_branch: Option<String>,
    #[serde(default)]
    slug: Option<String>,
    #[serde(default, rename = "isSidechain")]
    is_sidechain: Option<bool>,
    #[serde(default)]
    message: Option<RawMessage>,
    // For last-prompt type
    #[serde(default, rename = "lastPrompt")]
    last_prompt: Option<String>,
    // For custom-title type (set by /rename command)
    #[serde(default, rename = "customTitle")]
    custom_title: Option<String>,
    // For type:"attachment" entries (file/image attachments from @ mentions)
    #[serde(default)]
    attachment: Option<RawAttachment>,
    // For progress type (subagent/tool events) — tool_use blocks live at
    // data.message.message.content[]
    // Never read; documents the wire shape.
    #[allow(dead_code)]
    #[serde(default)]
    data: Option<Value>,
}

/// Deserialized `type: "attachment"` entry from JSONL.
///
/// Claude Code produces these for `@file` mentions, with the image content
/// stored as base64 inline.
#[derive(Debug, Deserialize)]
struct RawAttachment {
    #[serde(default)]
    r#type: Option<String>,
    #[serde(default)]
    filename: Option<String>,
    #[serde(default)]
    content: Option<RawAttachmentContent>,
    #[serde(default, rename = "displayPath")]
    display_path: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawAttachmentContent {
    #[serde(default)]
    r#type: Option<String>,
    // Never read; documents the wire shape.
    #[allow(dead_code)]
    #[serde(default)]
    file: Option<RawAttachmentFile>,
}

#[derive(Debug, Deserialize)]
struct RawAttachmentFile {
    // Fields are never read; they document the wire shape.
    #[allow(dead_code)]
    #[serde(default)]
    base64: Option<String>,
    #[allow(dead_code)]
    #[serde(default)]
    r#type: Option<String>,
    #[allow(dead_code)]
    #[serde(default)]
    dimensions: Option<RawDimensions>,
}

#[derive(Debug, Deserialize)]
struct RawDimensions {
    // Fields are never read; they document the wire shape.
    #[allow(dead_code)]
    #[serde(default, rename = "originalWidth")]
    original_width: Option<u32>,
    #[allow(dead_code)]
    #[serde(default, rename = "originalHeight")]
    original_height: Option<u32>,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct RawMessage {
    #[serde(default)]
    role: Option<String>,
    #[serde(default)]
    model: Option<String>,
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    content: Option<Value>,
    #[serde(default)]
    usage: Option<RawUsage>,
    #[serde(default)]
    stop_reason: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawUsage {
    #[serde(default)]
    input_tokens: Option<u64>,
    #[serde(default)]
    output_tokens: Option<u64>,
}

// ---------------------------------------------------------------------------
// Metadata extraction
// ---------------------------------------------------------------------------

/// Read task files from Claude Code's `tasks/<session-id>/` directory to
/// derive todo summary counts. Returns `(done_count, total_count, current_task_subject)`
/// or `None` if the directory doesn't exist or contains no task files.
///
/// This is Claude's source of truth for task state — individual JSON files
/// per task, with deleted tasks already removed from disk.
pub fn count_tasks(config_dir: &str, session_id: &str) -> Option<(u32, u32, Option<String>)> {
    let tasks_dir = Path::new(config_dir).join("tasks").join(session_id);
    let entries = match std::fs::read_dir(&tasks_dir) {
        Ok(entries) => entries,
        Err(_) => return None,
    };

    let mut total: u32 = 0;
    let mut done: u32 = 0;
    let mut current_task: Option<String> = None;

    for entry in entries.flatten() {
        let path = entry.path();
        let ext = path.extension().and_then(|e| e.to_str());
        if ext != Some("json") {
            continue;
        }

        let content = match std::fs::read_to_string(&path) {
            Ok(c) => c,
            Err(_) => continue,
        };

        let parsed: Value = match serde_json::from_str(&content) {
            Ok(v) => v,
            Err(_) => continue,
        };

        let status = parsed
            .get("status")
            .and_then(|v| v.as_str())
            .unwrap_or("pending");

        // Deleted tasks shouldn't exist on disk, but guard anyway
        if status == "deleted" {
            continue;
        }

        total += 1;
        if status == "completed" {
            done += 1;
        }
        if status == "in_progress" && current_task.is_none() {
            current_task = parsed
                .get("subject")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
        }
    }

    if total == 0 {
        None
    } else {
        Some((done, total, current_task))
    }
}

/// Extract lightweight metadata from a JSONL session file.
///
/// Scans the file line-by-line, extracting session ID, timestamps, model,
/// branch, token totals, message counts, and the last user prompt.
/// Corrupt lines are skipped with a tracing warning.
pub fn extract_metadata(
    file_path: &str,
    project_id: &str,
    config_dir: &str,
) -> Result<SessionMeta> {
    let path = Path::new(file_path);

    // Extract session ID from filename (UUID.jsonl)
    let id = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("unknown")
        .to_string();

    // Get file metadata
    let fs_meta = std::fs::metadata(path).map_err(|e| BrowserError::FileRead {
        path: file_path.to_string(),
        source: e,
    })?;

    let file_size = fs_meta.len();
    let modified_at = fs_meta
        .modified()
        .ok()
        .and_then(|t| {
            let duration = t.duration_since(std::time::UNIX_EPOCH).ok()?;
            Some(chrono::DateTime::from_timestamp(duration.as_secs() as i64, 0)?.to_rfc3339())
        })
        .unwrap_or_default();

    // Read and process lines
    let content = std::fs::read_to_string(path).map_err(|e| BrowserError::FileRead {
        path: file_path.to_string(),
        source: e,
    })?;

    let mut first_timestamp: Option<String> = None;
    let mut last_timestamp: Option<String> = None;
    let mut last_prompt: Option<String> = None;
    let mut model: Option<String> = None;
    let mut git_branch: Option<String> = None;
    let mut slug: Option<String> = None;
    let mut custom_title: Option<String> = None;
    let mut message_count: u32 = 0;
    let mut user_message_count: u32 = 0;
    let mut assistant_message_count: u32 = 0;
    let mut total_input_tokens: u64 = 0;
    let mut total_output_tokens: u64 = 0;

    for line in content.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }

        message_count += 1;

        let parsed: RawLine = match serde_json::from_str(line) {
            Ok(v) => v,
            Err(_) => {
                tracing::warn!(file = %file_path, line_num = message_count, "skipping corrupt JSONL line");
                continue;
            }
        };

        // Track timestamps
        if let Some(ref ts) = parsed.timestamp {
            if first_timestamp.is_none() {
                first_timestamp = Some(ts.clone());
            }
            last_timestamp = Some(ts.clone());
        }

        // Extract git branch from first message that has it
        if git_branch.is_none() {
            if let Some(ref branch) = parsed.git_branch {
                git_branch = Some(branch.clone());
            }
        }

        // Extract slug
        if slug.is_none() {
            if let Some(ref s) = parsed.slug {
                slug = Some(s.clone());
            }
        }

        match parsed.r#type.as_deref() {
            Some("user") => {
                user_message_count += 1;
                // Extract last prompt text from user messages
                if let Some(ref msg) = parsed.message {
                    if let Some(Value::String(ref text)) = msg.content {
                        last_prompt = Some(text.clone());
                    }
                }
            }
            Some("assistant") => {
                assistant_message_count += 1;
                if let Some(ref msg) = parsed.message {
                    // Extract model from first assistant message
                    if model.is_none() {
                        if let Some(ref m) = msg.model {
                            model = Some(m.clone());
                        }
                    }
                    // Aggregate token usage
                    if let Some(ref usage) = msg.usage {
                        if let Some(input) = usage.input_tokens {
                            total_input_tokens += input;
                        }
                        if let Some(output) = usage.output_tokens {
                            total_output_tokens += output;
                        }
                    }
                }
            }
            Some("last-prompt") => {
                if let Some(ref lp) = parsed.last_prompt {
                    last_prompt = Some(lp.clone());
                }
            }
            Some("custom-title") => {
                if let Some(ref ct) = parsed.custom_title {
                    custom_title = Some(ct.clone());
                }
            }
            _ => {}
        }
    }

    // Read task counts from Claude's tasks/ directory (source of truth)
    let (todo_done_count, todo_total_count, todo_current_task) = match count_tasks(config_dir, &id)
    {
        Some((done, total, current)) => (Some(done), Some(total), current),
        None => (None, None, None),
    };

    Ok(SessionMeta {
        id,
        project_id: project_id.to_string(),
        config_dir: config_dir.to_string(),
        file_path: file_path.to_string(),
        file_size,
        modified_at,
        first_timestamp,
        last_timestamp,
        last_prompt,
        model,
        git_branch,
        message_count,
        user_message_count,
        assistant_message_count,
        total_input_tokens,
        total_output_tokens,
        total_cost_usd: None, // Not available from JSONL directly
        slug,
        custom_title,
        todo_done_count,
        todo_total_count,
        todo_current_task,
    })
}

// ---------------------------------------------------------------------------
// Full session load
// ---------------------------------------------------------------------------

/// Load and parse a full JSONL session for preview display.
///
/// Filters out non-displayable message types (progress, file-history-snapshot,
/// queue-operation, last-prompt) and deduplicates assistant messages that share
/// the same `message.id` (streaming materialization -- keeps the last version).
///
/// Sidechain messages (`isSidechain: true`) are excluded.
pub fn load_session(file_path: &str) -> Result<Vec<SessionMessage>> {
    let path = Path::new(file_path);

    let content = std::fs::read_to_string(path).map_err(|e| BrowserError::FileRead {
        path: file_path.to_string(),
        source: e,
    })?;

    // Track assistant messages by message.id for deduplication
    let mut assistant_dedup: HashMap<String, usize> = HashMap::new();
    let mut messages: Vec<SessionMessage> = Vec::new();

    for (line_num, line) in content.lines().enumerate() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }

        let parsed: RawLine = match serde_json::from_str(line) {
            Ok(v) => v,
            Err(_) => {
                tracing::warn!(
                    file = %file_path,
                    line_num = line_num + 1,
                    "skipping corrupt JSONL line during full load"
                );
                continue;
            }
        };

        // Skip sidechain messages
        if parsed.is_sidechain.unwrap_or(false) {
            continue;
        }

        // Handle type:"attachment" entries — merge image data into parent message
        if parsed.r#type.as_deref() == Some("attachment") {
            if let Some(ref att) = parsed.attachment {
                if att.r#type.as_deref() == Some("file") {
                    if let Some(ref content) = att.content {
                        if content.r#type.as_deref() == Some("image") {
                            // Find the parent message by UUID and add the image ref
                            let parent_uuid = parsed.parent_uuid.as_deref().unwrap_or("");
                            let filename = att.filename.clone().unwrap_or_default();
                            let display_name =
                                att.display_path.clone().or_else(|| att.filename.clone());

                            if !filename.is_empty() {
                                let img_ref = ImageRef {
                                    path: filename,
                                    display_name,
                                };

                                // Walk backwards to find the nearest ancestor user message
                                for msg in messages.iter_mut().rev() {
                                    if msg.uuid == parent_uuid
                                        || msg.message_type == SessionMessageType::User
                                    {
                                        // Merge with existing ref (update display_name)
                                        // or add new
                                        if let Some(existing) = msg
                                            .attachments
                                            .iter_mut()
                                            .find(|a| a.path == img_ref.path)
                                        {
                                            if existing.display_name.is_none() {
                                                existing.display_name = img_ref.display_name;
                                            }
                                        } else {
                                            msg.attachments.push(img_ref);
                                        }
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }
            }
            continue;
        }

        let msg_type = match parsed.r#type.as_deref() {
            Some("user") => SessionMessageType::User,
            Some("assistant") => SessionMessageType::Assistant,
            Some("system") => SessionMessageType::System,
            // Filter out non-displayable types
            _ => continue,
        };

        let session_id = parsed.session_id.clone().unwrap_or_default();
        let uuid = parsed
            .uuid
            .clone()
            .unwrap_or_else(|| format!("line-{}", line_num));

        let (content, model, attachments) = match msg_type {
            SessionMessageType::User => {
                // Filter system-injected messages (task notifications, local
                // command output, slash command metadata) — not displayable.
                if is_system_injected_user_message(&parsed) {
                    continue;
                }

                // User messages may carry tool_result blocks (Claude's tool result
                // delivery). Check if this is a tool-result-only message and emit
                // as Blocks so the frontend can match results to their tool_use.
                let (tool_result_blocks, has_only_tool_results) =
                    extract_user_tool_results(&parsed);
                if has_only_tool_results && !tool_result_blocks.is_empty() {
                    (SessionContent::Blocks(tool_result_blocks), None, Vec::new())
                } else {
                    let raw_text = extract_user_content(&parsed);
                    let (stripped, refs) = extract_image_tokens(&raw_text);
                    (SessionContent::Text(stripped), None, refs)
                }
            }
            SessionMessageType::Assistant => {
                let (blocks, mdl) = extract_assistant_content(&parsed);
                (SessionContent::Blocks(blocks), mdl, Vec::new())
            }
            SessionMessageType::System => {
                let text = extract_system_content(&parsed);
                (SessionContent::Text(text), None, Vec::new())
            }
        };

        let msg = SessionMessage {
            uuid: uuid.clone(),
            parent_uuid: parsed.parent_uuid,
            message_type: msg_type.clone(),
            timestamp: parsed.timestamp,
            session_id,
            content,
            model,
            git_branch: parsed.git_branch,
            is_sidechain: false,
            attachments,
        };

        // Merge assistant messages sharing the same message.id.
        // Claude Code's JSONL streaming format writes each content block as
        // a separate line with the same message.id. Each line contains only
        // the latest block, NOT all accumulated blocks. We must merge blocks
        // across lines to reconstruct the complete assistant turn.
        if msg_type == SessionMessageType::Assistant {
            if let Some(ref raw_msg) = parsed.message {
                if let Some(ref msg_id) = raw_msg.id {
                    if let Some(&existing_idx) = assistant_dedup.get(msg_id) {
                        // Merge new blocks into the existing message
                        if let SessionContent::Blocks(ref new_blocks) = msg.content {
                            if let SessionContent::Blocks(ref mut existing_blocks) =
                                messages[existing_idx].content
                            {
                                for new_block in new_blocks {
                                    merge_block(existing_blocks, new_block.clone());
                                }
                            }
                        }
                        // Update metadata from the latest line (model, timestamp, etc.)
                        if msg.model.is_some() {
                            messages[existing_idx].model = msg.model;
                        }
                        if msg.timestamp.is_some() {
                            messages[existing_idx].timestamp = msg.timestamp;
                        }
                        continue;
                    } else {
                        assistant_dedup.insert(msg_id.clone(), messages.len());
                    }
                }
            }
        }

        messages.push(msg);
    }

    Ok(messages)
}

// ---------------------------------------------------------------------------
// Paginated session load
// ---------------------------------------------------------------------------

/// Load a paginated slice of a JSONL session for preview display.
///
/// Uses the session cache to avoid re-parsing on each page request.
/// Tail-based pagination: `offset=0` returns the newest messages.
///
/// When both `offset` and `limit` are `None`, returns all messages
/// (backward-compatible behavior).
///
/// # Offset semantics (tail-based)
///
/// - `offset=0, limit=50` on 200 messages -> returns `[150..200]`, `has_more=true`
/// - `offset=50, limit=50` -> returns `[100..150]`, `has_more=true`
/// - `offset=150, limit=50` -> returns `[0..50]`, `has_more=false`
/// - `offset >= total` -> returns empty, `has_more=false`
pub fn load_session_page(
    file_path: &str,
    offset: Option<u32>,
    limit: Option<u32>,
) -> Result<SessionPage> {
    let all_messages = super::session_cache::get_or_parse(file_path)?;
    let total = all_messages.len() as u32;

    // When both are None, return everything (backward-compatible)
    let (offset_val, limit_val) = match (offset, limit) {
        (None, None) | (Some(0), None) | (None, Some(0)) => {
            return Ok(SessionPage {
                messages: (*all_messages).clone(),
                total_count: total,
                offset: 0,
                has_more: false,
            });
        }
        (o, l) => (o.unwrap_or(0), l.unwrap_or(total)),
    };

    // Edge case: offset past end
    if offset_val >= total {
        return Ok(SessionPage {
            messages: Vec::new(),
            total_count: total,
            offset: offset_val,
            has_more: false,
        });
    }

    // Tail-based slicing
    let total_usize = total as usize;
    let offset_usize = offset_val as usize;
    let limit_usize = limit_val as usize;

    let end_idx = total_usize.saturating_sub(offset_usize);
    let start_idx = end_idx.saturating_sub(limit_usize);

    let slice = all_messages[start_idx..end_idx].to_vec();
    let has_more = start_idx > 0;

    Ok(SessionPage {
        messages: slice,
        total_count: total,
        offset: offset_val,
        has_more,
    })
}

// ---------------------------------------------------------------------------
// Block merging for assistant streaming dedup
// ---------------------------------------------------------------------------

/// Merge a new block into an existing block list. Handles two cases:
/// 1. Text streaming: if the last block is Text and the new block is also Text,
///    replace (later text is more complete).
/// 2. New block type: append to the list (thinking → text → tool_use sequence).
fn merge_block(existing: &mut Vec<SessionContentBlock>, new_block: SessionContentBlock) {
    match &new_block {
        // Text blocks from streaming: the last text block with the same evolving
        // content should be replaced (later version is more complete).
        SessionContentBlock::Text { .. } => {
            // Find the last Text block and replace it, or append if none exists
            if let Some(pos) = existing
                .iter()
                .rposition(|b| matches!(b, SessionContentBlock::Text { .. }))
            {
                existing[pos] = new_block;
            } else {
                existing.push(new_block);
            }
        }
        // Thinking blocks: replace existing thinking (later is more complete)
        SessionContentBlock::Thinking { .. } => {
            if let Some(pos) = existing
                .iter()
                .rposition(|b| matches!(b, SessionContentBlock::Thinking { .. }))
            {
                existing[pos] = new_block;
            } else {
                existing.push(new_block);
            }
        }
        // ToolUse: always append (each tool_use has a unique id)
        SessionContentBlock::ToolUse { .. } => {
            existing.push(new_block);
        }
        // ToolResult: always append (correlates with a ToolUse by tool_use_id)
        SessionContentBlock::ToolResult { .. } => {
            existing.push(new_block);
        }
    }
}

// ---------------------------------------------------------------------------
// System-injected message filtering
// ---------------------------------------------------------------------------

/// Prefixes that identify system-injected user messages which should not
/// render in the chat UI. These are Claude Code internal messages like
/// task notifications, local command output, and slash command metadata.
const SYSTEM_MESSAGE_PREFIXES: &[&str] = &[
    "<task-notification>",
    "<local-command-",
    "<command-name>",
    "<local-command-stdout>",
    "<local-command-caveat>",
];

/// Returns true if a user message's text content is a system-injected
/// message that should be filtered from display.
fn is_system_injected_user_message(line: &RawLine) -> bool {
    if let Some(ref msg) = line.message {
        if let Some(Value::String(ref s)) = msg.content {
            let trimmed = s.trim_start();
            for prefix in SYSTEM_MESSAGE_PREFIXES {
                if trimmed.starts_with(prefix) {
                    return true;
                }
            }
        }
    }
    false
}

// ---------------------------------------------------------------------------
// Content extraction helpers
// ---------------------------------------------------------------------------

/// Check if a user message contains only tool_result blocks. If so, extract
/// them as SessionContentBlock::ToolResult entries. This allows the frontend
/// to match tool results to their corresponding tool_use blocks rather than
/// displaying raw JSON as user text.
fn extract_user_tool_results(line: &RawLine) -> (Vec<SessionContentBlock>, bool) {
    let mut blocks = Vec::new();
    let mut all_tool_results = true;

    if let Some(ref msg) = line.message {
        if let Some(Value::Array(ref arr)) = msg.content {
            if arr.is_empty() {
                return (blocks, false);
            }
            for block in arr {
                if block.get("type").and_then(|v| v.as_str()) == Some("tool_result") {
                    let tool_use_id = block
                        .get("tool_use_id")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    // Content can be a string or an array of content blocks.
                    // For arrays (e.g., Agent results), extract text parts.
                    let content = match block.get("content") {
                        Some(Value::String(s)) => s.clone(),
                        Some(Value::Array(arr)) => {
                            // Extract text from content block arrays:
                            // [{"type":"text","text":"..."},...]
                            let mut parts = Vec::new();
                            for item in arr {
                                if let Some(text) = item.get("text").and_then(|v| v.as_str()) {
                                    parts.push(text.to_string());
                                }
                            }
                            if parts.is_empty() {
                                // Fallback: stringify the array
                                serde_json::to_string(arr).unwrap_or_default()
                            } else {
                                parts.join("\n")
                            }
                        }
                        Some(other) => other.to_string(),
                        None => String::new(),
                    };
                    let is_error = block
                        .get("is_error")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    blocks.push(SessionContentBlock::ToolResult {
                        tool_use_id,
                        content,
                        is_error,
                    });
                } else {
                    all_tool_results = false;
                }
            }
        } else {
            return (blocks, false);
        }
    } else {
        return (blocks, false);
    }

    (blocks, all_tool_results)
}

fn extract_user_content(line: &RawLine) -> String {
    if let Some(ref msg) = line.message {
        match &msg.content {
            Some(Value::String(s)) => return s.clone(),
            Some(Value::Array(arr)) => {
                // Tool results come as arrays of content blocks
                let mut parts = Vec::new();
                for block in arr {
                    if let Some(content) = block.get("content") {
                        match content {
                            Value::String(s) => parts.push(s.clone()),
                            _ => parts.push(content.to_string()),
                        }
                    }
                }
                if !parts.is_empty() {
                    return parts.join("\n");
                }
            }
            _ => {}
        }
    }
    String::new()
}

fn extract_assistant_content(line: &RawLine) -> (Vec<SessionContentBlock>, Option<String>) {
    let mut blocks = Vec::new();
    let mut model = None;

    if let Some(ref msg) = line.message {
        model = msg.model.clone();

        if let Some(Value::Array(ref content_blocks)) = msg.content {
            for block in content_blocks {
                let block_type = block.get("type").and_then(|t| t.as_str());
                match block_type {
                    Some("text") => {
                        if let Some(text) = block.get("text").and_then(|t| t.as_str()) {
                            blocks.push(SessionContentBlock::Text {
                                text: text.to_string(),
                            });
                        }
                    }
                    Some("thinking") => {
                        if let Some(thinking) = block.get("thinking").and_then(|t| t.as_str()) {
                            blocks.push(SessionContentBlock::Thinking {
                                thinking: thinking.to_string(),
                            });
                        }
                    }
                    Some("tool_use") => {
                        let id = block
                            .get("id")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string();
                        let name = block
                            .get("name")
                            .and_then(|v| v.as_str())
                            .unwrap_or("unknown")
                            .to_string();
                        let input = block.get("input").cloned().unwrap_or(Value::Null);
                        blocks.push(SessionContentBlock::ToolUse { id, name, input });
                    }
                    Some("tool_result") => {
                        let tool_use_id = block
                            .get("tool_use_id")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string();
                        let content = match block.get("content") {
                            Some(Value::String(s)) => s.clone(),
                            Some(other) => other.to_string(),
                            None => String::new(),
                        };
                        let is_error = block
                            .get("is_error")
                            .and_then(|v| v.as_bool())
                            .unwrap_or(false);
                        blocks.push(SessionContentBlock::ToolResult {
                            tool_use_id,
                            content,
                            is_error,
                        });
                    }
                    _ => {
                        // Unknown block type -- skip silently (forward-compatible)
                    }
                }
            }
        }
    }

    (blocks, model)
}

fn extract_system_content(line: &RawLine) -> String {
    // System messages have varied structures; extract what we can
    if let Some(ref msg) = line.message {
        if let Some(Value::String(ref s)) = msg.content {
            return s.clone();
        }
    }
    // Fallback: serialize the line's type as description
    "System message".to_string()
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn write_temp_jsonl(lines: &[&str]) -> tempfile::NamedTempFile {
        let mut f = tempfile::NamedTempFile::with_suffix(".jsonl").unwrap();
        for line in lines {
            writeln!(f, "{}", line).unwrap();
        }
        f.flush().unwrap();
        f
    }

    #[test]
    fn test_extract_metadata_empty_file() {
        let f = write_temp_jsonl(&[]);
        let meta = extract_metadata(f.path().to_str().unwrap(), "proj-1", "/home/.claude").unwrap();
        assert_eq!(meta.message_count, 0);
        assert_eq!(meta.user_message_count, 0);
        assert_eq!(meta.assistant_message_count, 0);
        assert!(meta.model.is_none());
    }

    #[test]
    fn test_extract_metadata_single_user_message() {
        let line = r#"{"type":"user","uuid":"u1","sessionId":"s1","timestamp":"2026-03-08T10:00:00Z","gitBranch":"main","message":{"role":"user","content":"hello world"}}"#;
        let f = write_temp_jsonl(&[line]);
        let meta = extract_metadata(f.path().to_str().unwrap(), "proj-1", "/home/.claude").unwrap();
        assert_eq!(meta.message_count, 1);
        assert_eq!(meta.user_message_count, 1);
        assert_eq!(meta.last_prompt.as_deref(), Some("hello world"));
        assert_eq!(meta.git_branch.as_deref(), Some("main"));
        assert_eq!(
            meta.first_timestamp.as_deref(),
            Some("2026-03-08T10:00:00Z")
        );
    }

    #[test]
    fn test_extract_metadata_assistant_with_usage() {
        let user_line = r#"{"type":"user","uuid":"u1","sessionId":"s1","timestamp":"2026-03-08T10:00:00Z","message":{"role":"user","content":"test"}}"#;
        let asst_line = r#"{"type":"assistant","uuid":"a1","sessionId":"s1","timestamp":"2026-03-08T10:00:01Z","message":{"role":"assistant","model":"claude-sonnet-4","content":[{"type":"text","text":"hi"}],"usage":{"input_tokens":100,"output_tokens":50}}}"#;
        let f = write_temp_jsonl(&[user_line, asst_line]);
        let meta = extract_metadata(f.path().to_str().unwrap(), "proj-1", "/home/.claude").unwrap();
        assert_eq!(meta.user_message_count, 1);
        assert_eq!(meta.assistant_message_count, 1);
        assert_eq!(meta.model.as_deref(), Some("claude-sonnet-4"));
        assert_eq!(meta.total_input_tokens, 100);
        assert_eq!(meta.total_output_tokens, 50);
    }

    #[test]
    fn test_extract_metadata_skips_corrupt_lines() {
        let good_line = r#"{"type":"user","uuid":"u1","sessionId":"s1","timestamp":"2026-03-08T10:00:00Z","message":{"role":"user","content":"test"}}"#;
        let corrupt_line = "this is not json {{{";
        let f = write_temp_jsonl(&[good_line, corrupt_line]);
        let meta = extract_metadata(f.path().to_str().unwrap(), "proj-1", "/home/.claude").unwrap();
        assert_eq!(meta.message_count, 2); // counts all lines including corrupt
        assert_eq!(meta.user_message_count, 1); // only the good line
    }

    #[test]
    fn test_extract_metadata_last_prompt_type() {
        let user_line = r#"{"type":"user","uuid":"u1","sessionId":"s1","message":{"role":"user","content":"first prompt"}}"#;
        let last_prompt_line =
            r#"{"type":"last-prompt","lastPrompt":"the real last prompt","sessionId":"s1"}"#;
        let f = write_temp_jsonl(&[user_line, last_prompt_line]);
        let meta = extract_metadata(f.path().to_str().unwrap(), "proj-1", "/home/.claude").unwrap();
        assert_eq!(meta.last_prompt.as_deref(), Some("the real last prompt"));
    }

    #[test]
    fn test_load_session_filters_progress() {
        let user_line = r#"{"type":"user","uuid":"u1","sessionId":"s1","message":{"role":"user","content":"hello"}}"#;
        let progress_line =
            r#"{"type":"progress","uuid":"p1","sessionId":"s1","data":{"type":"hook_progress"}}"#;
        let f = write_temp_jsonl(&[user_line, progress_line]);
        let messages = load_session(f.path().to_str().unwrap()).unwrap();
        assert_eq!(messages.len(), 1);
        assert_eq!(messages[0].message_type, SessionMessageType::User);
    }

    #[test]
    fn test_load_session_merges_text_streaming() {
        // Two text lines with the same message.id -- second replaces first (more complete)
        let asst1 = r#"{"type":"assistant","uuid":"a1","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"text","text":"partial"}],"stop_reason":null}}"#;
        let asst2 = r#"{"type":"assistant","uuid":"a2","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"text","text":"partial response complete"}],"stop_reason":"end_turn","usage":{"input_tokens":100,"output_tokens":50}}}"#;
        let f = write_temp_jsonl(&[asst1, asst2]);
        let messages = load_session(f.path().to_str().unwrap()).unwrap();
        assert_eq!(messages.len(), 1);
        // Should have the complete content from the second line (text replaced)
        if let SessionContent::Blocks(ref blocks) = messages[0].content {
            assert_eq!(blocks.len(), 1);
            if let SessionContentBlock::Text { ref text } = blocks[0] {
                assert_eq!(text, "partial response complete");
            } else {
                panic!("expected text block");
            }
        } else {
            panic!("expected blocks content");
        }
    }

    #[test]
    fn test_load_session_merges_multi_block_types() {
        // Real-world pattern: thinking → text → tool_use, each on a separate JSONL line
        let asst1 = r#"{"type":"assistant","uuid":"a1","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"thinking","thinking":"let me think..."}],"stop_reason":null}}"#;
        let asst2 = r#"{"type":"assistant","uuid":"a2","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"text","text":"I'll read the file."}],"stop_reason":null}}"#;
        let asst3 = r#"{"type":"assistant","uuid":"a3","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"tool_use","id":"tool-1","name":"Read","input":{"file_path":"src/main.rs"}}],"stop_reason":"tool_use"}}"#;
        let f = write_temp_jsonl(&[asst1, asst2, asst3]);
        let messages = load_session(f.path().to_str().unwrap()).unwrap();
        assert_eq!(messages.len(), 1, "all 3 lines should merge into 1 message");
        if let SessionContent::Blocks(ref blocks) = messages[0].content {
            assert_eq!(
                blocks.len(),
                3,
                "should have thinking + text + tool_use blocks"
            );
            assert!(matches!(blocks[0], SessionContentBlock::Thinking { .. }));
            assert!(matches!(blocks[1], SessionContentBlock::Text { .. }));
            assert!(matches!(blocks[2], SessionContentBlock::ToolUse { .. }));
        } else {
            panic!("expected blocks content");
        }
    }

    #[test]
    fn test_load_session_merges_multiple_tool_uses() {
        // Multiple tool_use blocks in sequence — each should be preserved
        let asst1 = r#"{"type":"assistant","uuid":"a1","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"text","text":"Let me check."}],"stop_reason":null}}"#;
        let asst2 = r#"{"type":"assistant","uuid":"a2","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"tool_use","id":"tool-1","name":"Read","input":{"file_path":"a.rs"}}],"stop_reason":null}}"#;
        let asst3 = r#"{"type":"assistant","uuid":"a3","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"tool_result","tool_use_id":"tool-1","content":"file contents","is_error":false}],"stop_reason":null}}"#;
        let asst4 = r#"{"type":"assistant","uuid":"a4","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"tool_use","id":"tool-2","name":"Read","input":{"file_path":"b.rs"}}],"stop_reason":"tool_use"}}"#;
        let f = write_temp_jsonl(&[asst1, asst2, asst3, asst4]);
        let messages = load_session(f.path().to_str().unwrap()).unwrap();
        assert_eq!(messages.len(), 1);
        if let SessionContent::Blocks(ref blocks) = messages[0].content {
            assert_eq!(blocks.len(), 4, "text + tool_use + tool_result + tool_use");
            assert!(matches!(blocks[0], SessionContentBlock::Text { .. }));
            assert!(matches!(blocks[1], SessionContentBlock::ToolUse { .. }));
            assert!(matches!(blocks[2], SessionContentBlock::ToolResult { .. }));
            assert!(matches!(blocks[3], SessionContentBlock::ToolUse { .. }));
        } else {
            panic!("expected blocks content");
        }
    }

    #[test]
    fn test_load_session_merge_thinking_replaces() {
        // Thinking block streams progressively — later version replaces earlier
        let asst1 = r#"{"type":"assistant","uuid":"a1","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"thinking","thinking":"partial thought"}],"stop_reason":null}}"#;
        let asst2 = r#"{"type":"assistant","uuid":"a2","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"thinking","thinking":"complete thought process"}],"stop_reason":null}}"#;
        let asst3 = r#"{"type":"assistant","uuid":"a3","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"text","text":"Here is my answer."}],"stop_reason":"end_turn"}}"#;
        let f = write_temp_jsonl(&[asst1, asst2, asst3]);
        let messages = load_session(f.path().to_str().unwrap()).unwrap();
        assert_eq!(messages.len(), 1);
        if let SessionContent::Blocks(ref blocks) = messages[0].content {
            assert_eq!(blocks.len(), 2, "thinking (replaced) + text");
            if let SessionContentBlock::Thinking { ref thinking } = blocks[0] {
                assert_eq!(thinking, "complete thought process");
            } else {
                panic!("expected thinking block");
            }
            assert!(matches!(blocks[1], SessionContentBlock::Text { .. }));
        } else {
            panic!("expected blocks content");
        }
    }

    #[test]
    fn test_load_session_skips_sidechain() {
        let main_line = r#"{"type":"user","uuid":"u1","sessionId":"s1","isSidechain":false,"message":{"role":"user","content":"main"}}"#;
        let side_line = r#"{"type":"user","uuid":"u2","sessionId":"s1","isSidechain":true,"message":{"role":"user","content":"sidechain"}}"#;
        let f = write_temp_jsonl(&[main_line, side_line]);
        let messages = load_session(f.path().to_str().unwrap()).unwrap();
        assert_eq!(messages.len(), 1);
    }

    #[test]
    fn test_load_session_tool_use_and_result() {
        let asst_line = r#"{"type":"assistant","uuid":"a1","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"tool_use","id":"tool-1","name":"Read","input":{"file_path":"test.rs"}}],"stop_reason":"tool_use"}}"#;
        let user_result = r#"{"type":"user","uuid":"u2","sessionId":"s1","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"tool-1","content":"file content here"}]}}"#;
        let f = write_temp_jsonl(&[asst_line, user_result]);
        let messages = load_session(f.path().to_str().unwrap()).unwrap();
        assert_eq!(messages.len(), 2);

        // First: assistant with tool_use
        if let SessionContent::Blocks(ref blocks) = messages[0].content {
            assert!(matches!(blocks[0], SessionContentBlock::ToolUse { .. }));
        }

        // Second: user with tool_result text
        if let SessionContent::Text(ref text) = messages[1].content {
            assert!(text.contains("file content here"));
        }
    }

    #[test]
    fn test_load_session_empty_file() {
        let f = write_temp_jsonl(&[]);
        let messages = load_session(f.path().to_str().unwrap()).unwrap();
        assert!(messages.is_empty());
    }

    #[test]
    fn test_load_session_all_corrupt() {
        let f = write_temp_jsonl(&["not json", "{{{bad", "also bad"]);
        let messages = load_session(f.path().to_str().unwrap()).unwrap();
        assert!(messages.is_empty());
    }

    // -----------------------------------------------------------------------
    // load_session_page — paginated session loading
    // -----------------------------------------------------------------------

    /// Helper: generate N user JSONL lines with sequential UUIDs.
    fn make_user_lines(count: usize) -> Vec<String> {
        (0..count)
            .map(|i| {
                format!(
                    r#"{{"type":"user","uuid":"u-{}","sessionId":"s1","message":{{"role":"user","content":"msg {}"}}}}"#,
                    i, i
                )
            })
            .collect()
    }

    /// Helper: write lines and return path string. Also clears the session cache.
    fn make_page_test_file(lines: &[String]) -> tempfile::NamedTempFile {
        super::super::session_cache::clear();
        let refs: Vec<&str> = lines.iter().map(|s| s.as_str()).collect();
        write_temp_jsonl(&refs)
    }

    #[test]
    fn test_load_session_page_tail_pagination() {
        let lines = make_user_lines(200);
        let f = make_page_test_file(&lines);
        let path = f.path().to_str().unwrap();

        let page = load_session_page(path, Some(0), Some(50)).unwrap();
        assert_eq!(page.messages.len(), 50);
        assert_eq!(page.total_count, 200);
        assert_eq!(page.offset, 0);
        assert!(page.has_more);
        // Should be messages [150..200] (the newest 50)
        assert_eq!(page.messages[0].uuid, "u-150");
        assert_eq!(page.messages[49].uuid, "u-199");
    }

    #[test]
    fn test_load_session_page_second_page() {
        let lines = make_user_lines(200);
        let f = make_page_test_file(&lines);
        let path = f.path().to_str().unwrap();

        let page = load_session_page(path, Some(50), Some(50)).unwrap();
        assert_eq!(page.messages.len(), 50);
        assert_eq!(page.total_count, 200);
        assert!(page.has_more);
        // Should be messages [100..150]
        assert_eq!(page.messages[0].uuid, "u-100");
        assert_eq!(page.messages[49].uuid, "u-149");
    }

    #[test]
    fn test_load_session_page_last_page() {
        let lines = make_user_lines(200);
        let f = make_page_test_file(&lines);
        let path = f.path().to_str().unwrap();

        let page = load_session_page(path, Some(150), Some(50)).unwrap();
        assert_eq!(page.messages.len(), 50);
        assert_eq!(page.total_count, 200);
        assert!(!page.has_more);
        // Should be messages [0..50]
        assert_eq!(page.messages[0].uuid, "u-0");
        assert_eq!(page.messages[49].uuid, "u-49");
    }

    #[test]
    fn test_load_session_page_past_end() {
        let lines = make_user_lines(200);
        let f = make_page_test_file(&lines);
        let path = f.path().to_str().unwrap();

        let page = load_session_page(path, Some(200), Some(50)).unwrap();
        assert!(page.messages.is_empty());
        assert_eq!(page.total_count, 200);
        assert!(!page.has_more);
    }

    #[test]
    fn test_load_session_page_full_load_none_none() {
        let lines = make_user_lines(200);
        let f = make_page_test_file(&lines);
        let path = f.path().to_str().unwrap();

        let page = load_session_page(path, None, None).unwrap();
        assert_eq!(page.messages.len(), 200);
        assert_eq!(page.total_count, 200);
        assert!(!page.has_more);
    }

    #[test]
    fn test_load_session_page_small_file() {
        let lines = make_user_lines(10);
        let f = make_page_test_file(&lines);
        let path = f.path().to_str().unwrap();

        let page = load_session_page(path, Some(0), Some(50)).unwrap();
        assert_eq!(page.messages.len(), 10);
        assert_eq!(page.total_count, 10);
        assert!(!page.has_more);
    }

    #[test]
    fn test_load_session_page_empty_file() {
        let f = make_page_test_file(&[]);
        let path = f.path().to_str().unwrap();

        let page = load_session_page(path, Some(0), Some(50)).unwrap();
        assert!(page.messages.is_empty());
        assert_eq!(page.total_count, 0);
        assert!(!page.has_more);
    }

    #[test]
    fn test_load_session_page_boundary_exact() {
        let lines = make_user_lines(200);
        let f = make_page_test_file(&lines);
        let path = f.path().to_str().unwrap();

        // Request exactly all 200 messages
        let page = load_session_page(path, Some(0), Some(200)).unwrap();
        assert_eq!(page.messages.len(), 200);
        assert_eq!(page.total_count, 200);
        assert!(!page.has_more);
    }

    #[test]
    fn test_load_session_page_merge_before_slice() {
        super::super::session_cache::clear();
        // Create a file with streaming lines (same message.id, different block types)
        let user1 = r#"{"type":"user","uuid":"u1","sessionId":"s1","message":{"role":"user","content":"hello"}}"#;
        let asst1 = r#"{"type":"assistant","uuid":"a1","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"text","text":"I'll check."}],"stop_reason":null}}"#;
        let asst2 = r#"{"type":"assistant","uuid":"a2","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"tool_use","id":"t1","name":"Read","input":{"file_path":"a.rs"}}],"stop_reason":"tool_use"}}"#;
        let f = write_temp_jsonl(&[user1, asst1, asst2]);
        let path = f.path().to_str().unwrap();

        // After merge: 2 messages (user + 1 merged assistant with text + tool_use)
        let page = load_session_page(path, Some(0), Some(50)).unwrap();
        assert_eq!(
            page.total_count, 2,
            "total_count should reflect post-merge count"
        );
        assert_eq!(page.messages.len(), 2);
        if let SessionContent::Blocks(ref blocks) = page.messages[1].content {
            assert_eq!(blocks.len(), 2, "merged: text + tool_use");
        } else {
            panic!("expected blocks");
        }
        assert!(!page.has_more);
    }

    // -----------------------------------------------------------------------
    // Integration: real-world JSONL conversation patterns
    // -----------------------------------------------------------------------

    #[test]
    fn test_real_world_multi_tool_turn_with_interleaved_results() {
        // Mimics the actual JSONL pattern from a real Claude Code session:
        //   L1: user text
        //   L2: assistant thinking        (msg-1)
        //   L3: assistant text            (msg-1)
        //   L4: assistant tool_use #1     (msg-1)
        //   L5: user tool_result #1
        //   L6: assistant tool_use #2     (msg-1, same message.id!)
        //   L7: assistant tool_use #3     (msg-1)
        //   L8: user tool_result #2
        //   L9: user tool_result #3
        //   L10: assistant text           (msg-2, new API call)
        let lines = &[
            // L1: user prompt
            r#"{"type":"user","uuid":"u1","sessionId":"s1","message":{"role":"user","content":"refactor the auth module"}}"#,
            // L2: assistant thinking (msg-1)
            r#"{"type":"assistant","uuid":"a1","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"thinking","thinking":"I need to read the auth files first."}],"stop_reason":null}}"#,
            // L3: assistant text (msg-1)
            r#"{"type":"assistant","uuid":"a2","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"text","text":"Let me read the auth module files."}],"stop_reason":null}}"#,
            // L4: assistant tool_use #1 (msg-1)
            r#"{"type":"assistant","uuid":"a3","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"tool_use","id":"t1","name":"Read","input":{"file_path":"src/auth/mod.rs"}}],"stop_reason":null}}"#,
            // L5: user tool_result for #1
            r#"{"type":"user","uuid":"u2","sessionId":"s1","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":"pub mod login;\npub mod session;","is_error":false}]}}"#,
            // L6: assistant tool_use #2 (msg-1 — same message.id!)
            r#"{"type":"assistant","uuid":"a4","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"tool_use","id":"t2","name":"Read","input":{"file_path":"src/auth/login.rs"}}],"stop_reason":null}}"#,
            // L7: assistant tool_use #3 (msg-1)
            r#"{"type":"assistant","uuid":"a5","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"tool_use","id":"t3","name":"Read","input":{"file_path":"src/auth/session.rs"}}],"stop_reason":"tool_use"}}"#,
            // L8: user tool_result for #2
            r#"{"type":"user","uuid":"u3","sessionId":"s1","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t2","content":"pub fn login() {}","is_error":false}]}}"#,
            // L9: user tool_result for #3
            r#"{"type":"user","uuid":"u4","sessionId":"s1","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t3","content":"pub fn validate_session() {}","is_error":false}]}}"#,
            // L10: assistant text response (msg-2 — new API call)
            r#"{"type":"assistant","uuid":"a6","sessionId":"s1","message":{"role":"assistant","id":"msg-2","content":[{"type":"text","text":"I've read all three files. Here's my refactoring plan."}],"stop_reason":"end_turn"}}"#,
        ];
        let f = write_temp_jsonl(lines);
        let messages = load_session(f.path().to_str().unwrap()).unwrap();

        // Expected: 4 messages after merge+dedup:
        //   1. user text ("refactor the auth module")
        //   2. assistant msg-1: [thinking, text, tool_use#1, tool_use#2, tool_use#3]
        //   3. user tool_results (Blocks with 3 ToolResult entries — tool_result-only)
        //      BUT: user messages with ONLY tool_results become Blocks content
        //      The 3 tool_result user messages should be 3 separate user Blocks messages
        //      (they have different UUIDs so they don't merge)
        //   4. assistant msg-2: [text]

        // Verify assistant msg-1 has all 5 blocks merged
        let asst_msgs: Vec<_> = messages
            .iter()
            .filter(|m| m.message_type == SessionMessageType::Assistant)
            .collect();
        assert_eq!(
            asst_msgs.len(),
            2,
            "should have 2 assistant messages (msg-1 + msg-2)"
        );

        if let SessionContent::Blocks(ref blocks) = asst_msgs[0].content {
            // Should contain: thinking + text + tool_use + tool_use + tool_use
            assert_eq!(
                blocks.len(),
                5,
                "msg-1 should have 5 blocks: thinking + text + 3 tool_use. Got: {:?}",
                blocks
                    .iter()
                    .map(|b| match b {
                        SessionContentBlock::Text { .. } => "Text",
                        SessionContentBlock::Thinking { .. } => "Thinking",
                        SessionContentBlock::ToolUse { .. } => "ToolUse",
                        SessionContentBlock::ToolResult { .. } => "ToolResult",
                    })
                    .collect::<Vec<_>>()
            );
            assert!(matches!(blocks[0], SessionContentBlock::Thinking { .. }));
            assert!(matches!(blocks[1], SessionContentBlock::Text { .. }));
            assert!(matches!(blocks[2], SessionContentBlock::ToolUse { .. }));
            assert!(matches!(blocks[3], SessionContentBlock::ToolUse { .. }));
            assert!(matches!(blocks[4], SessionContentBlock::ToolUse { .. }));
        } else {
            panic!("expected assistant msg-1 to have Blocks content");
        }

        // Verify user tool_result messages are emitted as Blocks (not Text)
        let user_block_msgs: Vec<_> = messages
            .iter()
            .filter(|m| {
                m.message_type == SessionMessageType::User
                    && matches!(m.content, SessionContent::Blocks(_))
            })
            .collect();
        assert!(
            !user_block_msgs.is_empty(),
            "tool_result user messages should be Blocks, not Text"
        );

        // Verify tool_result blocks carry the correct tool_use_ids
        for msg in &user_block_msgs {
            if let SessionContent::Blocks(ref blocks) = msg.content {
                for block in blocks {
                    if let SessionContentBlock::ToolResult {
                        ref tool_use_id, ..
                    } = block
                    {
                        assert!(
                            ["t1", "t2", "t3"].contains(&tool_use_id.as_str()),
                            "unexpected tool_use_id: {}",
                            tool_use_id
                        );
                    }
                }
            }
        }

        // Verify assistant msg-2 is separate (different message.id)
        if let SessionContent::Blocks(ref blocks) = asst_msgs[1].content {
            assert_eq!(blocks.len(), 1);
            assert!(matches!(blocks[0], SessionContentBlock::Text { .. }));
        } else {
            panic!("expected assistant msg-2 to have Blocks content");
        }
    }

    #[test]
    fn test_real_world_agent_tool_result_array_content() {
        // Agent/subagent tool results have array content: [{"type":"text","text":"..."}]
        let lines = &[
            r#"{"type":"user","uuid":"u1","sessionId":"s1","message":{"role":"user","content":"use an agent to research this"}}"#,
            r#"{"type":"assistant","uuid":"a1","sessionId":"s1","message":{"role":"assistant","id":"msg-1","content":[{"type":"tool_use","id":"t1","name":"Agent","input":{"prompt":"research X","description":"research"}}],"stop_reason":"tool_use"}}"#,
            r#"{"type":"user","uuid":"u2","sessionId":"s1","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":[{"type":"text","text":"Research complete. Found 3 key insights."},{"type":"text","text":"1. First insight\n2. Second insight\n3. Third insight"}],"is_error":false}]}}"#,
            r#"{"type":"assistant","uuid":"a2","sessionId":"s1","message":{"role":"assistant","id":"msg-2","content":[{"type":"text","text":"Here are the findings from the research agent."}],"stop_reason":"end_turn"}}"#,
        ];
        let f = write_temp_jsonl(lines);
        let messages = load_session(f.path().to_str().unwrap()).unwrap();

        // The user tool_result message should be Blocks with a ToolResult entry
        let user_block_msgs: Vec<_> = messages
            .iter()
            .filter(|m| {
                m.message_type == SessionMessageType::User
                    && matches!(m.content, SessionContent::Blocks(_))
            })
            .collect();
        assert_eq!(
            user_block_msgs.len(),
            1,
            "should have 1 user Blocks message"
        );

        if let SessionContent::Blocks(ref blocks) = user_block_msgs[0].content {
            assert_eq!(blocks.len(), 1);
            if let SessionContentBlock::ToolResult {
                ref tool_use_id,
                ref content,
                is_error,
            } = blocks[0]
            {
                assert_eq!(tool_use_id, "t1");
                assert!(!is_error);
                // Content should be the extracted text, NOT raw JSON
                assert!(
                    content.contains("Research complete"),
                    "content should contain extracted text, got: {}",
                    &content[..content.len().min(100)]
                );
                assert!(
                    !content.starts_with('['),
                    "content should NOT be raw JSON array"
                );
            } else {
                panic!("expected ToolResult block");
            }
        } else {
            panic!("expected Blocks content");
        }
    }

    // -----------------------------------------------------------------------
    // count_tasks — reads task files from tasks/<session-id>/ directory
    // -----------------------------------------------------------------------

    /// Helper: creates a temp tasks directory with task JSON files
    fn write_task_files(tasks: &[(&str, &str, &str)]) -> (tempfile::TempDir, String) {
        let config_dir = tempfile::TempDir::new().unwrap();
        let session_id = "test-session";
        let tasks_dir = config_dir.path().join("tasks").join(session_id);
        std::fs::create_dir_all(&tasks_dir).unwrap();

        for (id, subject, status) in tasks {
            let task_json = format!(
                r#"{{"id":"{}","subject":"{}","description":"","status":"{}","blocks":[],"blockedBy":[]}}"#,
                id, subject, status
            );
            std::fs::write(tasks_dir.join(format!("{}.json", id)), task_json).unwrap();
        }

        (config_dir, session_id.to_string())
    }

    #[test]
    fn test_count_tasks_basic() {
        let (dir, sid) =
            write_task_files(&[("1", "Task A", "pending"), ("2", "Task B", "completed")]);
        let result = count_tasks(dir.path().to_str().unwrap(), &sid);
        assert_eq!(result, Some((1, 2, None)));
    }

    #[test]
    fn test_count_tasks_with_in_progress() {
        let (dir, sid) = write_task_files(&[
            ("1", "Done", "completed"),
            ("2", "Working", "in_progress"),
            ("3", "Waiting", "pending"),
        ]);
        let result = count_tasks(dir.path().to_str().unwrap(), &sid);
        let (done, total, current) = result.unwrap();
        assert_eq!(done, 1);
        assert_eq!(total, 3);
        assert_eq!(current.as_deref(), Some("Working"));
    }

    #[test]
    fn test_count_tasks_no_directory() {
        let result = count_tasks("/nonexistent/path", "no-session");
        assert!(result.is_none());
    }

    #[test]
    fn test_count_tasks_empty_directory() {
        let config_dir = tempfile::TempDir::new().unwrap();
        let tasks_dir = config_dir.path().join("tasks").join("empty-session");
        std::fs::create_dir_all(&tasks_dir).unwrap();

        let result = count_tasks(config_dir.path().to_str().unwrap(), "empty-session");
        assert!(result.is_none());
    }

    #[test]
    fn test_count_tasks_skips_non_json_files() {
        let (dir, sid) = write_task_files(&[("1", "Task", "pending")]);
        let tasks_dir = dir.path().join("tasks").join(&sid);
        std::fs::write(tasks_dir.join(".lock"), "").unwrap();
        std::fs::write(tasks_dir.join(".highwatermark"), "2").unwrap();

        let result = count_tasks(dir.path().to_str().unwrap(), &sid);
        assert_eq!(result, Some((0, 1, None)));
    }

    #[test]
    fn test_count_tasks_all_completed() {
        let (dir, sid) = write_task_files(&[("1", "A", "completed"), ("2", "B", "completed")]);
        let result = count_tasks(dir.path().to_str().unwrap(), &sid);
        assert_eq!(result, Some((2, 2, None)));
    }

    // -----------------------------------------------------------------------
    // extract_image_tokens — [Image: <path>] token extraction (T-027)
    // -----------------------------------------------------------------------

    #[test]
    fn test_extract_image_tokens_single_leading_token() {
        let input = "[Image: C:/cache/a.png]\n\nhere is my prompt";
        let (stripped, refs) = extract_image_tokens(input);
        assert_eq!(refs.len(), 1);
        assert_eq!(refs[0].path, "C:/cache/a.png");
        assert!(refs[0].display_name.is_none());
        // Token replaced with empty; leading blank-line run collapsed.
        assert!(!stripped.contains("[Image:"));
        assert!(stripped.contains("here is my prompt"));
    }

    #[test]
    fn test_extract_image_tokens_multiple_tokens_preserve_order() {
        let input = "[Image: /tmp/a.png]\n[Image: /tmp/b.jpg]\n[Image: /tmp/c.gif]\n\ndo the thing";
        let (stripped, refs) = extract_image_tokens(input);
        assert_eq!(refs.len(), 3);
        assert_eq!(refs[0].path, "/tmp/a.png");
        assert_eq!(refs[1].path, "/tmp/b.jpg");
        assert_eq!(refs[2].path, "/tmp/c.gif");
        assert!(!stripped.contains("[Image:"));
        assert!(stripped.contains("do the thing"));
    }

    #[test]
    fn test_extract_image_tokens_interleaved_mid_paragraph() {
        let input = "look at this [Image: /tmp/mid.png] and tell me what you think";
        let (stripped, refs) = extract_image_tokens(input);
        assert_eq!(refs.len(), 1);
        assert_eq!(refs[0].path, "/tmp/mid.png");
        assert!(!stripped.contains("[Image:"));
        assert!(stripped.contains("look at this"));
        assert!(stripped.contains("and tell me what you think"));
    }

    #[test]
    fn test_extract_image_tokens_quoted_path_with_spaces() {
        let input = r#"[Image: "C:/path with spaces/file.png"]

caption"#;
        let (stripped, refs) = extract_image_tokens(input);
        assert_eq!(refs.len(), 1);
        assert_eq!(refs[0].path, "C:/path with spaces/file.png");
        assert!(!stripped.contains("[Image:"));
    }

    #[test]
    fn test_extract_image_tokens_malformed_empty_preserved_as_literal() {
        // [Image:] has no path content -> regex does NOT match -> literal stays.
        let input = "before [Image:] after";
        let (stripped, refs) = extract_image_tokens(input);
        assert!(refs.is_empty());
        assert_eq!(stripped, "before [Image:] after");
    }

    #[test]
    fn test_extract_image_tokens_windows_backslash_path() {
        let input = r"[Image: C:\Users\example\cache\pic.png]

check this";
        let (stripped, refs) = extract_image_tokens(input);
        assert_eq!(refs.len(), 1);
        assert_eq!(refs[0].path, r"C:\Users\example\cache\pic.png");
        assert!(!stripped.contains("[Image:"));
        assert!(stripped.contains("check this"));
    }

    #[test]
    fn test_extract_image_tokens_forward_slash_path() {
        let input = "[Image: /home/example/cache/pic.png]\n\nbody";
        let (stripped, refs) = extract_image_tokens(input);
        assert_eq!(refs.len(), 1);
        assert_eq!(refs[0].path, "/home/example/cache/pic.png");
        assert!(stripped.contains("body"));
    }

    #[test]
    fn test_extract_image_tokens_outside_cache_path_still_extracted() {
        // R-011.5: do NOT filter by directory — any path extracts.
        let input = r"[Image: C:\Users\example\Desktop\foo.png]

please review";
        let (_stripped, refs) = extract_image_tokens(input);
        assert_eq!(refs.len(), 1);
        assert_eq!(refs[0].path, r"C:\Users\example\Desktop\foo.png");
    }

    #[test]
    fn test_extract_image_tokens_stripped_from_body() {
        // Token is replaced with empty; double-blank-line runs collapse.
        let input = "line one\n\n[Image: /tmp/a.png]\n\nline two";
        let (stripped, refs) = extract_image_tokens(input);
        assert_eq!(refs.len(), 1);
        assert!(!stripped.contains("[Image:"));
        assert!(stripped.contains("line one"));
        assert!(stripped.contains("line two"));
        // No triple-blank-line runs should remain.
        assert!(!stripped.contains("\n\n\n"));
    }

    #[test]
    fn test_extract_image_tokens_code_fence_false_positive() {
        // Documented false-positive per risk table: tokens inside code fences
        // ARE extracted (no special code-fence handling in v1).
        let input = "example usage:\n\n```\n[Image: /tmp/docs.png]\n```\n\nthat's how it works";
        let (stripped, refs) = extract_image_tokens(input);
        assert_eq!(
            refs.len(),
            1,
            "code-fence token is currently extracted (known)"
        );
        assert_eq!(refs[0].path, "/tmp/docs.png");
        assert!(!stripped.contains("[Image:"));
    }

    // -----------------------------------------------------------------------
    // extract_image_tokens — @path mention extraction (current format)
    // -----------------------------------------------------------------------

    #[test]
    fn test_extract_at_mention_single() {
        let input = "@C:\\cache\\a.png describe this";
        let (stripped, refs) = extract_image_tokens(input);
        assert_eq!(refs.len(), 1);
        assert_eq!(refs[0].path, "C:\\cache\\a.png");
        assert_eq!(stripped.trim(), "describe this");
    }

    #[test]
    fn test_extract_at_mention_quoted_with_spaces() {
        let input = r#"@"C:\path with spaces\file.png" what is this"#;
        let (stripped, refs) = extract_image_tokens(input);
        assert_eq!(refs.len(), 1);
        assert_eq!(refs[0].path, r"C:\path with spaces\file.png");
        assert_eq!(stripped.trim(), "what is this");
    }

    #[test]
    fn test_extract_at_mention_multiple() {
        let input = "@/tmp/a.png @/tmp/b.jpg compare these";
        let (stripped, refs) = extract_image_tokens(input);
        assert_eq!(refs.len(), 2);
        assert_eq!(refs[0].path, "/tmp/a.png");
        assert_eq!(refs[1].path, "/tmp/b.jpg");
        assert!(stripped.contains("compare these"));
    }

    #[test]
    fn test_extract_at_mention_forward_slash() {
        let input = "@/home/user/.claudius/paste-cache/abc/img.png look";
        let (stripped, refs) = extract_image_tokens(input);
        assert_eq!(refs.len(), 1);
        assert_eq!(refs[0].path, "/home/user/.claudius/paste-cache/abc/img.png");
        assert_eq!(stripped.trim(), "look");
    }

    #[test]
    fn test_extract_at_mention_ignores_non_image_at() {
        // @user or @team should NOT be stripped
        let input = "@user hey look at this";
        let (stripped, refs) = extract_image_tokens(input);
        assert!(refs.is_empty());
        assert_eq!(stripped, input);
    }

    #[test]
    fn test_extract_at_mention_webp_and_gif() {
        let input = "@/cache/anim.gif @/cache/photo.webp describe";
        let (stripped, refs) = extract_image_tokens(input);
        assert_eq!(refs.len(), 2);
        assert_eq!(refs[0].path, "/cache/anim.gif");
        assert_eq!(refs[1].path, "/cache/photo.webp");
    }

    #[test]
    fn test_extract_at_mention_jpeg_variant() {
        let input = "@/cache/photo.jpeg look";
        let (stripped, refs) = extract_image_tokens(input);
        assert_eq!(refs.len(), 1);
        assert_eq!(refs[0].path, "/cache/photo.jpeg");
    }

    #[test]
    fn test_extract_mixed_at_mention_and_legacy() {
        // Both formats in the same text (shouldn't happen in practice, but tests robustness)
        let input = "@/tmp/new.png [Image: /tmp/old.png] compare";
        let (stripped, refs) = extract_image_tokens(input);
        assert_eq!(refs.len(), 2);
        assert_eq!(refs[0].path, "/tmp/new.png");
        assert_eq!(refs[1].path, "/tmp/old.png");
        assert!(stripped.contains("compare"));
    }

    #[test]
    fn test_extract_at_mention_empty_text_only_mentions() {
        let input = "@/tmp/a.png @/tmp/b.png";
        let (stripped, refs) = extract_image_tokens(input);
        assert_eq!(refs.len(), 2);
        assert!(stripped.trim().is_empty());
    }

    // -----------------------------------------------------------------------
    // load_session — type:"attachment" image entry parsing
    // -----------------------------------------------------------------------

    #[test]
    fn test_load_session_attachment_image_populates_user_message() {
        let dir = tempfile::TempDir::new().unwrap();
        let file = dir.path().join("session.jsonl");
        let jsonl = r#"{"type":"user","message":{"role":"user","content":"@C:\\test\\img.png describe this"},"uuid":"u1","timestamp":"2026-04-16T13:00:00Z","sessionId":"s1"}
{"type":"attachment","parentUuid":"u1","attachment":{"type":"file","filename":"C:\\test\\img.png","content":{"type":"image","file":{"base64":"abc123","type":"image/png","dimensions":{"originalWidth":100,"originalHeight":50}}},"displayPath":"test\\img.png"},"uuid":"a1","timestamp":"2026-04-16T13:00:00Z","sessionId":"s1"}"#;
        std::fs::write(&file, jsonl).unwrap();

        let messages = load_session(file.to_str().unwrap()).unwrap();
        assert_eq!(
            messages.len(),
            1,
            "attachment entry should not create a separate message"
        );

        let user_msg = &messages[0];
        assert_eq!(user_msg.attachments.len(), 1);
        assert_eq!(user_msg.attachments[0].path, "C:\\test\\img.png");
        assert_eq!(
            user_msg.attachments[0].display_name.as_deref(),
            Some("test\\img.png")
        );

        // The @path mention should be stripped from displayed text
        if let SessionContent::Text(ref text) = user_msg.content {
            assert!(
                !text.contains("@C:\\test\\img.png"),
                "@ mention should be stripped"
            );
            assert!(text.contains("describe this"));
        } else {
            panic!("expected Text content");
        }
    }

    #[test]
    fn test_load_session_attachment_no_duplicate_if_already_extracted() {
        let dir = tempfile::TempDir::new().unwrap();
        let file = dir.path().join("session.jsonl");
        // The @mention extraction AND the attachment entry both reference the same path.
        // Should not end up with 2 refs.
        let jsonl = r#"{"type":"user","message":{"role":"user","content":"@C:\\test\\img.png look"},"uuid":"u1","timestamp":"2026-04-16T13:00:00Z","sessionId":"s1"}
{"type":"attachment","parentUuid":"u1","attachment":{"type":"file","filename":"C:\\test\\img.png","content":{"type":"image","file":{"base64":"abc","type":"image/png"}},"displayPath":"img.png"},"uuid":"a1","timestamp":"2026-04-16T13:00:00Z","sessionId":"s1"}"#;
        std::fs::write(&file, jsonl).unwrap();

        let messages = load_session(file.to_str().unwrap()).unwrap();
        let user_msg = &messages[0];
        // Should have exactly 1 attachment, not 2 (dedup by path)
        assert_eq!(
            user_msg.attachments.len(),
            1,
            "duplicate path should be deduped: {:?}",
            user_msg.attachments
        );
    }

    #[test]
    fn test_load_session_attachment_non_image_type_ignored() {
        let dir = tempfile::TempDir::new().unwrap();
        let file = dir.path().join("session.jsonl");
        // deferred_tools_delta and skill_listing attachments should be ignored
        let jsonl = r#"{"type":"user","message":{"role":"user","content":"hello"},"uuid":"u1","timestamp":"2026-04-16T13:00:00Z","sessionId":"s1"}
{"type":"attachment","parentUuid":"u1","attachment":{"type":"deferred_tools_delta","addedNames":["Foo"],"removedNames":[]},"uuid":"a1","timestamp":"2026-04-16T13:00:00Z","sessionId":"s1"}
{"type":"attachment","parentUuid":"u1","attachment":{"type":"skill_listing","content":"stuff","skillCount":5},"uuid":"a2","timestamp":"2026-04-16T13:00:00Z","sessionId":"s1"}"#;
        std::fs::write(&file, jsonl).unwrap();

        let messages = load_session(file.to_str().unwrap()).unwrap();
        assert_eq!(messages.len(), 1);
        assert!(messages[0].attachments.is_empty());
    }

    #[test]
    fn test_load_session_attachment_walks_to_nearest_user_message() {
        let dir = tempfile::TempDir::new().unwrap();
        let file = dir.path().join("session.jsonl");
        // Attachment parentUuid points to an intermediate attachment, not directly to the user msg.
        // The parser should walk backwards to find the user message.
        let jsonl = r#"{"type":"user","message":{"role":"user","content":"@C:\\test\\img.png describe"},"uuid":"u1","timestamp":"2026-04-16T13:00:00Z","sessionId":"s1"}
{"type":"attachment","parentUuid":"u1","attachment":{"type":"deferred_tools_delta","addedNames":["Foo"],"removedNames":[]},"uuid":"a1","timestamp":"2026-04-16T13:00:00Z","sessionId":"s1"}
{"type":"attachment","parentUuid":"a1","attachment":{"type":"file","filename":"C:\\test\\img.png","content":{"type":"image","file":{"base64":"abc","type":"image/png"}},"displayPath":"img.png"},"uuid":"a2","timestamp":"2026-04-16T13:00:00Z","sessionId":"s1"}"#;
        std::fs::write(&file, jsonl).unwrap();

        let messages = load_session(file.to_str().unwrap()).unwrap();
        assert_eq!(messages.len(), 1);
        // The image attachment should land on the user message even though parentUuid points to a1
        assert_eq!(messages[0].attachments.len(), 1);
        assert_eq!(messages[0].attachments[0].path, "C:\\test\\img.png");
    }

    #[test]
    fn test_count_tasks_realistic_quill_session() {
        let (dir, sid) = write_task_files(&[
            ("12", "B0: Schema & Plumbing", "completed"),
            ("13", "B1: The Drop", "completed"),
            ("14", "B2: The Discovery", "pending"),
            ("15", "B3: The Polish", "pending"),
            ("16", "B4: The Review", "pending"),
            ("17", "Build beta readiness roadmap", "pending"),
        ]);
        let result = count_tasks(dir.path().to_str().unwrap(), &sid);
        let (done, total, current) = result.unwrap();
        assert_eq!(done, 2);
        assert_eq!(total, 6);
        assert!(current.is_none()); // no in_progress
    }
}
