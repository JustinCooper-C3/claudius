#!/usr/bin/env bash
# resolve-research.sh -- Resolve a topic name to its full research project path
#
# Given a topic name (e.g., "agent-memory-system"), finds its full path under
# docs/research/, including date-prefixed name matching.
#
# Usage:
#   bash resolve-research.sh <topic-name> [research-dir]
#
# Example:
#   bash .claude/scripts/resolve-research.sh agent-memory-system
#   bash .claude/scripts/resolve-research.sh agent-memory-system docs/research
#
# Parameters:
#   $1 -- (Required) Topic name to resolve (e.g., "agent-memory-system")
#   $2 -- (Optional) Path to research directory. Defaults to "docs/research"
#
# Exit codes:
#   0 -- Exactly 1 match found (prints the path)
#   1 -- No matches found (prints error)
#   2 -- Multiple matches found (prints all matches for disambiguation)

set -euo pipefail

TOPIC="${1:?Usage: resolve-research.sh <topic-name> [research-dir]}"
RESEARCH_DIR="${2:-docs/research}"

if [ ! -d "$RESEARCH_DIR" ]; then
  echo "ERROR: Research directory not found: $RESEARCH_DIR"
  exit 1
fi

# Search for matching directories under research dir
matches=$(python3 -c "
import glob, os, sys, re

topic = sys.argv[1]
research_dir = sys.argv[2]

# Find all directories directly under research_dir
matches = []
seen = set()

if not os.path.isdir(research_dir):
    sys.exit(0)

for entry in sorted(os.listdir(research_dir)):
    full = os.path.join(research_dir, entry)
    if not os.path.isdir(full):
        continue

    norm = os.path.normpath(full).replace(os.sep, '/')
    if norm in seen:
        continue
    seen.add(norm)

    dirname = entry

    # Exact match
    if dirname == topic:
        matches.append(norm)
        continue

    # Date-prefixed match: YYYYMMDD-topic
    stripped = re.sub(r'^\d{8}-', '', dirname)
    if stripped == topic:
        matches.append(norm)
        continue

for m in matches:
    print(m)
" "$TOPIC" "$RESEARCH_DIR" 2>/dev/null) || true

if [ -z "$matches" ]; then
  echo "ERROR: No research project found matching '$TOPIC' in $RESEARCH_DIR"
  echo "Searched for: exact match or date-prefixed match (e.g., YYYYMMDD-$TOPIC)"
  echo ""
  echo "Existing projects:"
  ls -1 "$RESEARCH_DIR" 2>/dev/null | head -20 || echo "  (none)"
  exit 1
fi

match_count=$(echo "$matches" | wc -l | tr -d ' ')

if [ "$match_count" -eq 1 ]; then
  echo "$matches"
  exit 0
else
  echo "AMBIGUOUS: Multiple research projects match '$TOPIC':"
  echo "$matches" | while read -r m; do
    echo "  - $m"
  done
  echo ""
  echo "Please specify the full directory name"
  exit 2
fi
