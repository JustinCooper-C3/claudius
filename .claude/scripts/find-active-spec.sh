#!/usr/bin/env bash
# find-active-spec.sh -- Find the currently in-progress [~] task across all specs
#
# Supports flat layout (specs/<feature>/), monorepo layout
# (specs/apps/<pkg>/<feature>/, specs/global/<feature>/), and date-prefixed names.
#
# Usage:
#   bash find-active-spec.sh [specs-dir]
#
# Example:
#   bash .claude/scripts/find-active-spec.sh
#   bash .claude/scripts/find-active-spec.sh specs
#
# Parameters:
#   $1 -- (optional) Path to specs directory. Defaults to "specs"
#
# Output:
#   If found: prints ACTIVE|<feature-path>|<task-id>|<task-title>
#     where <feature-path> is relative to specs dir (e.g., "apps/web/user-auth" or "20260216-user-auth")
#   If not found: prints "No active task" and exits with code 1

set -euo pipefail

SPECS_DIR="${1:-docs/specs}"

if [ ! -d "$SPECS_DIR" ]; then
  echo "No active task"
  exit 1
fi

# Discover all tasks.md files across flat and monorepo layouts
# Excludes _templates directory
tasks_files=$(python3 -c "
import glob, os, sys

specs_dir = sys.argv[1]
patterns = [
    os.path.join(specs_dir, '*/tasks.md'),
    os.path.join(specs_dir, 'apps/*/*/tasks.md'),
    os.path.join(specs_dir, 'global/*/tasks.md'),
]

seen = set()
for pattern in patterns:
    for path in sorted(glob.glob(pattern)):
        norm = os.path.normpath(path).replace(os.sep, '/')
        if '/_templates/' in norm or '/_templates\\\\' in norm:
            continue
        if norm not in seen:
            seen.add(norm)
            print(norm)
" "$SPECS_DIR" 2>/dev/null) || true

if [ -z "$tasks_files" ]; then
  echo "No active task"
  exit 1
fi

found=0

while IFS= read -r tasks_file; do
  [ -f "$tasks_file" ] || continue

  # Extract feature path relative to SPECS_DIR
  feature=$(python3 -c "
import os, sys
specs_dir = sys.argv[1]
tasks_file = sys.argv[2]
rel = os.path.relpath(os.path.dirname(tasks_file), specs_dir).replace(os.sep, '/')
print(rel)
" "$SPECS_DIR" "$tasks_file" 2>/dev/null)

  python3 -c "
import re, os, sys

session_id = os.environ.get('CLAUDE_SESSION_ID', '')

with open(sys.argv[1], 'r', encoding='utf-8') as f:
    content = f.read()

# Split into task blocks, then check each block individually
pattern = r'### (T-\d+): (.+?)\n(.*?)(?=\n### T-|\n## |\Z)'
for match in re.finditer(pattern, content, re.DOTALL):
    block = match.group(3)
    m = re.search(r'\*\*Status:\*\* \[~([^\]]*)\]', block)
    if m:
        tag = m.group(1)  # empty for [~], ':SESSION_ID' for [~:abc12345]
        if session_id:
            # Session-aware filtering: match unclaimed [~] or our own [~:ID]
            if tag == '' or tag == ':' + session_id:
                print(f'ACTIVE|{sys.argv[2]}|{match.group(1)}|{match.group(2).strip()}')
                sys.exit(0)
            # Skip markers owned by other sessions
        else:
            # No session ID -- match everything (backwards compat)
            print(f'ACTIVE|{sys.argv[2]}|{match.group(1)}|{match.group(2).strip()}')
            sys.exit(0)
sys.exit(1)
" "$tasks_file" "$feature" 2>/dev/null && found=1 && break

done <<< "$tasks_files"

if [ "$found" -eq 0 ]; then
  echo "No active task"
  exit 1
fi
