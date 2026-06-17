//! Simple frontmatter parser for SKILL.md files.
//!
//! Parses `---`-delimited YAML-like frontmatter using plain string splitting.
//! No YAML crate dependency — the frontmatter format is flat key-value pairs.

/// Parsed frontmatter fields from a SKILL.md file.
#[derive(Debug, Clone, Default)]
pub struct SkillFrontmatter {
    /// Skill name (used as the slash command name).
    pub name: Option<String>,
    /// Human-readable description.
    pub description: Option<String>,
    /// Argument description string.
    pub arguments: Option<String>,
    /// Short argument hint shown in the autocomplete (e.g., `<feature>`).
    pub argument_hint: Option<String>,
    /// Whether the skill can be invoked by the user. Defaults to `true` if missing.
    pub user_invocable: Option<bool>,
}

/// Parse frontmatter from a SKILL.md file's content.
///
/// Expects content starting with `---\n`, followed by key-value pairs (one per line,
/// split on `: `), and closed by `---\n` or `---` at EOF.
///
/// Returns `None` if no opening `---` delimiter is found or if the closing
/// delimiter is missing.
pub fn parse_frontmatter(content: &str) -> Option<SkillFrontmatter> {
    // Must start with "---" followed by a newline
    let content = content.trim_start_matches('\u{feff}'); // strip BOM if present
    if !content.starts_with("---") {
        return None;
    }

    // Find the end of the opening delimiter line
    let after_open = content.get(3..)?;
    if !after_open.starts_with('\n') && !after_open.starts_with("\r\n") {
        return None;
    }

    // Skip the opening "---\n" (or "---\r\n")
    let body_start = if after_open.starts_with("\r\n") {
        3 + 2
    } else {
        3 + 1
    };
    let body = content.get(body_start..)?;

    // Find the closing "---"
    let close_pos = body.find("\n---").map(|p| p + 1); // +1 to skip the \n
    let close_pos = close_pos.or_else(|| {
        // Handle \r\n before closing ---
        body.find("\r\n---").map(|p| p + 2)
    });

    let frontmatter_body = match close_pos {
        Some(pos) => &body[..pos],
        None => return None, // No closing delimiter
    };

    let mut fm = SkillFrontmatter::default();

    for line in frontmatter_body.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }

        // Split on first ": " to get key-value
        let Some((key, value)) = line.split_once(": ") else {
            continue;
        };

        let key = key.trim();
        let value = value.trim().to_string();

        match key {
            "name" => fm.name = Some(value),
            "description" => fm.description = Some(value),
            "arguments" => fm.arguments = Some(value),
            "argument-hint" => fm.argument_hint = Some(value),
            "user_invocable" => {
                fm.user_invocable = match value.as_str() {
                    "true" => Some(true),
                    "false" => Some(false),
                    _ => None,
                };
            }
            _ => {} // Ignore unknown keys
        }
    }

    Some(fm)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn valid_frontmatter_all_fields() {
        let content = "---\nname: spec-new\ndescription: Create a new spec\narguments: feature - the feature name\nargument-hint: <feature>\nuser_invocable: true\n---\n\n# Body";
        let fm = parse_frontmatter(content).unwrap();
        assert_eq!(fm.name.as_deref(), Some("spec-new"));
        assert_eq!(fm.description.as_deref(), Some("Create a new spec"));
        assert_eq!(fm.arguments.as_deref(), Some("feature - the feature name"));
        assert_eq!(fm.argument_hint.as_deref(), Some("<feature>"));
        assert_eq!(fm.user_invocable, Some(true));
    }

    #[test]
    fn frontmatter_with_only_name_and_description() {
        let content = "---\nname: my-skill\ndescription: Does a thing\n---\n";
        let fm = parse_frontmatter(content).unwrap();
        assert_eq!(fm.name.as_deref(), Some("my-skill"));
        assert_eq!(fm.description.as_deref(), Some("Does a thing"));
        assert!(fm.arguments.is_none());
        assert!(fm.argument_hint.is_none());
        assert!(fm.user_invocable.is_none());
    }

    #[test]
    fn missing_opening_delimiter_returns_none() {
        let content = "name: my-skill\ndescription: Does a thing\n---\n";
        assert!(parse_frontmatter(content).is_none());
    }

    #[test]
    fn empty_content_returns_none() {
        assert!(parse_frontmatter("").is_none());
    }

    #[test]
    fn user_invocable_false() {
        let content = "---\nname: internal\nuser_invocable: false\n---\n";
        let fm = parse_frontmatter(content).unwrap();
        assert_eq!(fm.user_invocable, Some(false));
    }

    #[test]
    fn user_invocable_missing_defaults_none() {
        let content = "---\nname: my-skill\n---\n";
        let fm = parse_frontmatter(content).unwrap();
        assert!(fm.user_invocable.is_none());
    }

    #[test]
    fn argument_hint_hyphenated_key() {
        let content = "---\nargument-hint: <feature> [--app <pkg>]\n---\n";
        let fm = parse_frontmatter(content).unwrap();
        assert_eq!(fm.argument_hint.as_deref(), Some("<feature> [--app <pkg>]"));
    }

    #[test]
    fn both_arguments_and_argument_hint() {
        let content = "---\narguments: feature - the name\nargument-hint: <feature>\n---\n";
        let fm = parse_frontmatter(content).unwrap();
        assert_eq!(fm.arguments.as_deref(), Some("feature - the name"));
        assert_eq!(fm.argument_hint.as_deref(), Some("<feature>"));
    }

    #[test]
    fn unknown_keys_ignored() {
        let content = "---\nname: my-skill\nunknown_key: some value\nversion: 2\n---\n";
        let fm = parse_frontmatter(content).unwrap();
        assert_eq!(fm.name.as_deref(), Some("my-skill"));
    }

    #[test]
    fn no_closing_delimiter_returns_none() {
        let content = "---\nname: my-skill\ndescription: no close\n";
        assert!(parse_frontmatter(content).is_none());
    }

    #[test]
    fn multiline_description_captures_first_line_only() {
        let content = "---\ndescription: First line\n  continued line\nname: test\n---\n";
        let fm = parse_frontmatter(content).unwrap();
        // "  continued line" doesn't contain ": " so it's skipped
        assert_eq!(fm.description.as_deref(), Some("First line"));
        assert_eq!(fm.name.as_deref(), Some("test"));
    }

    #[test]
    fn handles_windows_line_endings() {
        let content = "---\r\nname: win-skill\r\ndescription: Windows style\r\n---\r\n";
        let fm = parse_frontmatter(content).unwrap();
        assert_eq!(fm.name.as_deref(), Some("win-skill"));
        assert_eq!(fm.description.as_deref(), Some("Windows style"));
    }

    #[test]
    fn value_with_colons_preserved() {
        let content = "---\ndescription: Run this: do the thing: yes\n---\n";
        let fm = parse_frontmatter(content).unwrap();
        assert_eq!(
            fm.description.as_deref(),
            Some("Run this: do the thing: yes")
        );
    }
}
