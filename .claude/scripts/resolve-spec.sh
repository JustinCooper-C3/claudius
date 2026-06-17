#!/usr/bin/env bash
# resolve-spec.sh -- Resolve a feature name to its full spec path
#
# Given a feature name (e.g., "user-auth"), finds its full path across flat
# and monorepo layouts, including date-prefixed name matching.
#
# Usage:
#   bash resolve-spec.sh <feature-name> [specs-dir]
#
# Example:
#   bash .claude/scripts/resolve-spec.sh user-auth
#   bash .claude/scripts/resolve-spec.sh user-auth specs
#
# Parameters:
#   $1 -- (Required) Feature name to resolve (e.g., "user-auth")
#   $2 -- (Optional) Path to specs directory. Defaults to "specs"
#
# Exit codes:
#   0 -- Exactly 1 match found (prints the path)
#   1 -- No matches found (prints error)
#   2 -- Multiple matches found (prints all matches for disambiguation)

set -euo pipefail

FEATURE="${1:?Usage: resolve-spec.sh <feature-name> [specs-dir]}"
SPECS_DIR="${2:-docs/specs}"

if [ ! -d "$SPECS_DIR" ]; then
  echo "ERROR: Specs directory not found: $SPECS_DIR"
  exit 1
fi

# Search across all layouts and match by exact name or date-prefixed suffix
matches=$(python3 -c "
import glob, os, sys, re

feature = sys.argv[1]
specs_dir = sys.argv[2]

# Patterns to search for spec directories (look for any spec file as proof of spec)
patterns = [
    os.path.join(specs_dir, '*/requirements.md'),
    os.path.join(specs_dir, '*/design.md'),
    os.path.join(specs_dir, '*/tasks.md'),
    os.path.join(specs_dir, 'apps/*/*/requirements.md'),
    os.path.join(specs_dir, 'apps/*/*/design.md'),
    os.path.join(specs_dir, 'apps/*/*/tasks.md'),
    os.path.join(specs_dir, 'global/*/requirements.md'),
    os.path.join(specs_dir, 'global/*/design.md'),
    os.path.join(specs_dir, 'global/*/tasks.md'),
]

matches = []
seen = set()

for pattern in patterns:
    for path in sorted(glob.glob(pattern)):
        d = os.path.dirname(path)
        norm = os.path.normpath(d).replace(os.sep, '/')
        if '/_templates' in norm:
            continue
        if norm in seen:
            continue
        seen.add(norm)

        dirname = os.path.basename(d)

        # Exact match
        if dirname == feature:
            matches.append(norm)
            continue

        # Date-prefixed match: YYYYMMDD-feature or YYYYMMDD-NNNN-feature
        # Strip optional date prefix and optional ticket number
        stripped = re.sub(r'^\d{8}-(\d+-)?', '', dirname)
        if stripped == feature:
            matches.append(norm)
            continue

        # Also try matching the full path relative to specs_dir
        rel = os.path.relpath(d, specs_dir).replace(os.sep, '/')
        if rel == feature:
            matches.append(norm)

for m in matches:
    print(m)
" "$FEATURE" "$SPECS_DIR" 2>/dev/null) || true

if [ -z "$matches" ]; then
  echo "ERROR: No spec found matching '$FEATURE' in $SPECS_DIR"
  echo "Searched: flat (specs/<name>/), monorepo (specs/apps/*/<name>/, specs/global/<name>/)"
  echo "Also tried date-prefixed matching (e.g., YYYYMMDD-$FEATURE)"
  exit 1
fi

match_count=$(echo "$matches" | wc -l | tr -d ' ')

if [ "$match_count" -eq 1 ]; then
  echo "$matches"
  exit 0
else
  echo "AMBIGUOUS: Multiple specs match '$FEATURE':"
  echo "$matches" | while read -r m; do
    echo "  - $m"
  done
  echo ""
  echo "Please specify the full path (e.g., apps/web/$FEATURE)"
  exit 2
fi
