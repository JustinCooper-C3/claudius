# Search Scoring Algorithm

> Fuzzy search specification for the command palette (`Ctrl+P`). Determines how results are ranked when the user types a query.

---

## Ranking Tiers

Results are scored by match quality, from highest to lowest. A result's tier is determined by the best match type found.

| Tier | Match Type | Base Score | Example |
|------|-----------|------------|---------|
| 1 | **Exact match** (case-insensitive) | 1000 | Query `claudius` matches project "claudius" |
| 2 | **Prefix match** (query is start of name) | 800 | Query `clau` matches "claudius" |
| 3 | **Word boundary match** (query chars match start of words) | 600 | Query `pb` matches "Project Browser" |
| 4 | **Substring match** (query appears anywhere) | 400 | Query `aud` matches "claudius" |
| 5 | **Fuzzy match** (characters appear in order with gaps) | 200 | Query `cdus` matches "claudius" |

Items that don't match at any tier are excluded from results.

---

## Category Weights

Applied as a flat bonus on top of the match score.

| Category | Weight | Rationale |
|----------|--------|-----------|
| Running sessions | +100 | Always surface active work first |
| Recent sessions (last 24h) | +50 | Recently touched = likely relevant |
| Tracked/active projects | +30 | User has explicitly organized these |
| Older sessions | +0 | Baseline -- no penalty, no boost |
| Untracked projects (in "Other") | -20 | Likely noise; user hasn't organized them |

---

## Recency Boost

Applied to sessions only. Decays linearly over 24 hours.

```
boost = max(0, 50 - floor(hours_since_last_activity / 24 * 50))
```

- A session active 1 hour ago gets +48
- A session active 12 hours ago gets +25
- A session active 24+ hours ago gets +0
- Capped at 50 points maximum

---

## Final Score Formula

```
score = base_tier_score + category_weight + recency_boost
```

Results are sorted by `score` descending. Ties broken by `modified_at` descending (most recent first).

---

## Display Rules

| Rule | Detail |
|------|--------|
| Highlight matched characters | Wrap matched chars in `<mark>` or apply `--color-accent-blue` |
| Category icon | Show a project icon or session icon to distinguish result types |
| Parent context | Session results show their parent project name as secondary text |
| Result limit | Maximum 20 results visible; load more on scroll |
| Debounce | 50ms debounce on query input before re-scoring |
| Empty query | Show recent sessions first (sorted by `modified_at` descending), then projects |

---

## Actions

When the query matches an action keyword, action results appear in a separate "Actions" category at the bottom of results.

| Action | Keywords | Shortcut |
|--------|----------|----------|
| New Session | `new`, `session`, `create` | `Ctrl+N` |
| Fork Session | `fork`, `branch` | -- |
| Organize Projects | `organize`, `manage`, `group` | -- |

Actions have a fixed score of 100 (below all match tiers) so they appear after content results but above non-matching items.
