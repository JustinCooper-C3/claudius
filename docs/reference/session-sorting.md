# Session Sort Specification

> Defines the available sort options for session lists within a project. Sort is applied per-project in the sidebar.

---

## Sort Options

| Sort Option | Field | Direction | Description |
|------------|-------|-----------|-------------|
| Recent | `modified_at` | Descending | Last message timestamp. **Default sort.** |
| Oldest | `modified_at` | Ascending | First created / earliest activity |
| Most Messages | `message_count` | Descending | Total user + assistant messages (excludes progress, queue-operation event types) |
| Branch | `git_branch` | Alphabetical | Group by branch name, then by recent within branch |

---

## Persistence

Sort preference is stored per-project in `projects.json` under the `sort_preference` field.

| Field | Type | Values | Default |
|-------|------|--------|---------|
| `sort_preference` | `string` | `"recent"`, `"oldest"`, `"messages"`, `"branch"` | `"recent"` |

Example `projects.json` entry:

```json
{
  "slug": "claudius",
  "display_name": "Claudius",
  "group": "example-app",
  "sort_preference": "recent",
  "hidden": false
}
```

---

## Branch Sort Detail

When "Branch" sort is active:

1. Sessions are grouped by `git_branch` value
2. Branch groups are sorted alphabetically (case-insensitive)
3. Within each branch group, sessions are sorted by `modified_at` descending (most recent first)
4. Sessions with no branch data (`null` or empty `git_branch`) are grouped under a "No branch" section, sorted last

Visual rendering: branch name appears as a subheader within the session list, styled like group headers (uppercase, muted, small text).

---

## Performance

Sort is performed client-side on the already-loaded session metadata list. No additional backend query is needed. Session metadata includes all required sort fields:

| Field | Source | Always Present? |
|-------|--------|----------------|
| `modified_at` | JSONL file modification time or last message timestamp | Yes |
| `message_count` | Counted from parsed JSONL (user + assistant messages only) | Yes |
| `git_branch` | Extracted from session metadata in JSONL | No (nullable) |

---

## UI Behavior

| Rule | Detail |
|------|--------|
| Sort control | Dropdown in the project's session list header |
| Active indicator | Currently selected sort option is highlighted in the dropdown |
| Instant feedback | Sorting is applied immediately on selection (no confirm) |
| Persistence | Selection saved to `projects.json` on change |
| Default | New projects default to "Recent" until the user changes it |
