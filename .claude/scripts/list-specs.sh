#!/usr/bin/env bash
# list-specs.sh -- List all feature specs with progress summary
#
# Supports flat layout (specs/<feature>/), monorepo layout
# (specs/apps/<pkg>/<feature>/, specs/global/<feature>/), and date-prefixed names.
#
# Usage:
#   bash list-specs.sh [specs-dir]
#
# Example:
#   bash .claude/scripts/list-specs.sh
#   bash .claude/scripts/list-specs.sh specs
#
# Parameters:
#   $1 -- (optional) Path to specs directory. Defaults to "specs"
#
# Output:
#   Dashboard table showing each feature's task progress

set -euo pipefail

SPECS_DIR="${1:-docs/specs}"

if [ ! -d "$SPECS_DIR" ]; then
  echo "No feature specs found. Use /spec-new <feature> to create one."
  exit 0
fi

# Discover all spec directories across flat and monorepo layouts
spec_dirs=$(python3 -c "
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
        d = os.path.dirname(path)
        norm = os.path.normpath(d).replace(os.sep, '/')
        if '/_templates' in norm:
            continue
        rel = os.path.relpath(d, specs_dir).replace(os.sep, '/')
        if rel not in seen:
            seen.add(rel)
            print(rel + '|' + norm)
" "$SPECS_DIR" 2>/dev/null) || true

if [ -z "$spec_dirs" ]; then
  echo "No feature specs found. Use /spec-new <feature> to create one."
  exit 0
fi

echo "=== Spec Dashboard ==="
echo ""
printf "%-30s %-10s %-10s %-10s %-10s %-10s %-8s\n" "Feature" "Total" "Done" "Active" "Pending" "Skipped" "Progress"
printf "%-30s %-10s %-10s %-10s %-10s %-10s %-8s\n" "------------------------------" "----------" "----------" "----------" "----------" "----------" "--------"

while IFS='|' read -r feature dir_path; do
  tasks_file="$dir_path/tasks.md"
  if [ ! -f "$tasks_file" ]; then
    printf "%-30s %-10s\n" "$feature" "(no tasks.md)"
    continue
  fi

  pending=$(grep -c '^\- \*\*Status:\*\* \[ \]' "$tasks_file" 2>/dev/null) || pending=0
  in_progress=$(grep -cP '^\- \*\*Status:\*\* \[~[^\]]*\]' "$tasks_file" 2>/dev/null) || in_progress=0
  complete=$(grep -c '^\- \*\*Status:\*\* \[x\]' "$tasks_file" 2>/dev/null) || complete=0
  skipped=$(grep -c '^\- \*\*Status:\*\* \[-\]' "$tasks_file" 2>/dev/null) || skipped=0
  total=$((pending + in_progress + complete + skipped))

  if [ "$total" -gt 0 ]; then
    pct=$(( (complete * 100) / total ))
  else
    pct=0
  fi

  printf "%-30s %-10s %-10s %-10s %-10s %-10s %s%%\n" "$feature" "$total" "$complete" "$in_progress" "$pending" "$skipped" "$pct"
done <<< "$spec_dirs"

echo ""
