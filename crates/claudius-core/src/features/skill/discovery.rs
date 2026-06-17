//! Skill discovery from `.claude/skills/` directories.
//!
//! Scans project-level and personal skill directories for SKILL.md files,
//! parses their frontmatter, and merges them with the built-in command list.

use std::collections::HashMap;
use std::path::Path;

use crate::core::skill::types::{SlashCommand, SlashCommandSource};

use super::builtins::builtin_commands;
use super::frontmatter::parse_frontmatter;

/// Discover skills from project and personal `.claude/skills/` directories.
///
/// Scans `<project_path>/.claude/skills/*/SKILL.md` for project skills and
/// `<home_dir>/.claude/skills/*/SKILL.md` for personal skills.
///
/// Project skills take priority over personal skills with the same name (R-006.2).
/// Skills with `user_invocable: false` are excluded.
pub fn discover_skills(project_path: &Path, home_dir: &Path) -> Vec<SlashCommand> {
    let mut skills: HashMap<String, SlashCommand> = HashMap::new();

    // Scan personal skills first (lower priority)
    let personal_dir = home_dir.join(".claude").join("skills");
    scan_skills_dir(
        &personal_dir,
        SlashCommandSource::PersonalSkill,
        &mut skills,
    );

    // Scan project skills second (higher priority — overwrites personal)
    let project_dir = project_path.join(".claude").join("skills");
    scan_skills_dir(&project_dir, SlashCommandSource::ProjectSkill, &mut skills);

    skills.into_values().collect()
}

/// Discover all slash commands: built-ins merged with discovered skills.
///
/// Skills shadow same-named built-ins (users added them intentionally).
/// The result is sorted alphabetically by name.
pub fn discover_all_commands(project_path: &Path, home_dir: &Path) -> Vec<SlashCommand> {
    let mut commands: HashMap<String, SlashCommand> = HashMap::new();

    // Start with built-ins (lowest priority)
    for cmd in builtin_commands() {
        commands.insert(cmd.name.clone(), cmd);
    }

    // Overlay discovered skills (skills shadow built-ins)
    for skill in discover_skills(project_path, home_dir) {
        commands.insert(skill.name.clone(), skill);
    }

    let mut result: Vec<SlashCommand> = commands.into_values().collect();
    result.sort_by(|a, b| a.name.cmp(&b.name));
    result
}

/// Scan a single skills directory and add discovered skills to the map.
fn scan_skills_dir(
    skills_dir: &Path,
    source: SlashCommandSource,
    skills: &mut HashMap<String, SlashCommand>,
) {
    let entries = match std::fs::read_dir(skills_dir) {
        Ok(e) => e,
        Err(_) => return, // Directory doesn't exist or unreadable — not an error
    };

    for entry in entries.flatten() {
        let entry_path = entry.path();
        if !entry_path.is_dir() {
            continue;
        }

        let skill_md = entry_path.join("SKILL.md");
        if !skill_md.exists() {
            continue;
        }

        let dir_name = entry.file_name().to_string_lossy().to_string();

        let content = match std::fs::read_to_string(&skill_md) {
            Ok(c) => c,
            Err(e) => {
                tracing::warn!(
                    path = %skill_md.display(),
                    error = %e,
                    "failed to read SKILL.md, skipping"
                );
                continue;
            }
        };

        let frontmatter = match parse_frontmatter(&content) {
            Some(fm) => fm,
            None => {
                tracing::warn!(
                    path = %skill_md.display(),
                    "SKILL.md has no parseable frontmatter, skipping"
                );
                continue;
            }
        };

        // Skip non-user-invocable skills (default is true if missing)
        if frontmatter.user_invocable == Some(false) {
            tracing::debug!(
                path = %skill_md.display(),
                "skill is not user-invocable, skipping"
            );
            continue;
        }

        // Derive command name: frontmatter `name` field, or fall back to dir name
        let name = frontmatter.name.unwrap_or(dir_name);

        // Derive argument hint: prefer `argument-hint`, fall back to `arguments`
        let argument_hint = frontmatter.argument_hint.or(frontmatter.arguments);

        let description = frontmatter.description.unwrap_or_default();

        skills.insert(
            name.clone(),
            SlashCommand {
                name,
                description,
                source: source.clone(),
                argument_hint,
            },
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    /// Helper: create a skill directory with a SKILL.md file.
    fn create_skill(base: &Path, dir_name: &str, content: &str) {
        let skill_dir = base.join(".claude").join("skills").join(dir_name);
        std::fs::create_dir_all(&skill_dir).unwrap();
        std::fs::write(skill_dir.join("SKILL.md"), content).unwrap();
    }

    fn valid_skill(name: &str, description: &str) -> String {
        format!(
            "---\nname: {name}\ndescription: {description}\nuser_invocable: true\n---\n\n# Body"
        )
    }

    #[test]
    fn empty_dirs_returns_only_builtins() {
        let project = TempDir::new().unwrap();
        let home = TempDir::new().unwrap();

        let commands = discover_all_commands(project.path(), home.path());
        assert_eq!(commands.len(), builtin_commands().len());
    }

    #[test]
    fn discovers_project_skill() {
        let project = TempDir::new().unwrap();
        let home = TempDir::new().unwrap();

        create_skill(
            project.path(),
            "my-skill",
            &valid_skill("my-skill", "A project skill"),
        );

        let skills = discover_skills(project.path(), home.path());
        assert_eq!(skills.len(), 1);
        assert_eq!(skills[0].name, "my-skill");
        assert_eq!(skills[0].source, SlashCommandSource::ProjectSkill);
    }

    #[test]
    fn discovers_personal_skill() {
        let project = TempDir::new().unwrap();
        let home = TempDir::new().unwrap();

        create_skill(
            home.path(),
            "personal-skill",
            &valid_skill("personal-skill", "A personal skill"),
        );

        let skills = discover_skills(project.path(), home.path());
        assert_eq!(skills.len(), 1);
        assert_eq!(skills[0].name, "personal-skill");
        assert_eq!(skills[0].source, SlashCommandSource::PersonalSkill);
    }

    #[test]
    fn project_skill_shadows_personal_skill() {
        let project = TempDir::new().unwrap();
        let home = TempDir::new().unwrap();

        create_skill(
            home.path(),
            "shared",
            &valid_skill("shared", "Personal version"),
        );
        create_skill(
            project.path(),
            "shared",
            &valid_skill("shared", "Project version"),
        );

        let skills = discover_skills(project.path(), home.path());
        assert_eq!(skills.len(), 1);
        assert_eq!(skills[0].description, "Project version");
        assert_eq!(skills[0].source, SlashCommandSource::ProjectSkill);
    }

    #[test]
    fn user_invocable_false_excluded() {
        let project = TempDir::new().unwrap();
        let home = TempDir::new().unwrap();

        let content =
            "---\nname: internal\ndescription: Not for users\nuser_invocable: false\n---\n";
        create_skill(project.path(), "internal", content);

        let skills = discover_skills(project.path(), home.path());
        assert!(skills.is_empty());
    }

    #[test]
    fn unparseable_frontmatter_skipped() {
        let project = TempDir::new().unwrap();
        let home = TempDir::new().unwrap();

        // No frontmatter delimiters
        create_skill(
            project.path(),
            "broken",
            "# Just a markdown file\n\nNo frontmatter here.",
        );

        let skills = discover_skills(project.path(), home.path());
        assert!(skills.is_empty());
    }

    #[test]
    fn skill_without_name_uses_dir_name() {
        let project = TempDir::new().unwrap();
        let home = TempDir::new().unwrap();

        let content = "---\ndescription: No name field\n---\n";
        create_skill(project.path(), "fallback-name", content);

        let skills = discover_skills(project.path(), home.path());
        assert_eq!(skills.len(), 1);
        assert_eq!(skills[0].name, "fallback-name");
    }

    #[test]
    fn argument_hint_preferred_over_arguments() {
        let project = TempDir::new().unwrap();
        let home = TempDir::new().unwrap();

        let content = "---\nname: my-cmd\ndescription: Test\narguments: feature - name in kebab-case\nargument-hint: <feature>\n---\n";
        create_skill(project.path(), "my-cmd", content);

        let skills = discover_skills(project.path(), home.path());
        assert_eq!(skills.len(), 1);
        // argument_hint should be present (preferred)
        assert_eq!(skills[0].argument_hint.as_deref(), Some("<feature>"));
    }

    #[test]
    fn arguments_used_as_fallback_hint() {
        let project = TempDir::new().unwrap();
        let home = TempDir::new().unwrap();

        let content =
            "---\nname: my-cmd\ndescription: Test\narguments: feature - the feature name\n---\n";
        create_skill(project.path(), "my-cmd", content);

        let skills = discover_skills(project.path(), home.path());
        assert_eq!(skills.len(), 1);
        assert_eq!(
            skills[0].argument_hint.as_deref(),
            Some("feature - the feature name")
        );
    }

    #[test]
    fn skills_shadow_builtins() {
        let project = TempDir::new().unwrap();
        let home = TempDir::new().unwrap();

        // "compact" is a built-in — shadow it with a project skill
        create_skill(
            project.path(),
            "compact",
            &valid_skill("compact", "Custom compact"),
        );

        let commands = discover_all_commands(project.path(), home.path());
        let compact = commands.iter().find(|c| c.name == "compact").unwrap();
        assert_eq!(compact.description, "Custom compact");
        assert_eq!(compact.source, SlashCommandSource::ProjectSkill);
    }

    #[test]
    fn discover_all_commands_sorted_alphabetically() {
        let project = TempDir::new().unwrap();
        let home = TempDir::new().unwrap();

        create_skill(project.path(), "zzz-last", &valid_skill("zzz-last", "Last"));
        create_skill(
            project.path(),
            "aaa-first",
            &valid_skill("aaa-first", "First"),
        );

        let commands = discover_all_commands(project.path(), home.path());
        let names: Vec<&str> = commands.iter().map(|c| c.name.as_str()).collect();
        let mut sorted = names.clone();
        sorted.sort();
        assert_eq!(names, sorted);
    }
}
