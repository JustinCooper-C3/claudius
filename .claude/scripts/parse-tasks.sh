#!/usr/bin/env bash
# parse-tasks.sh -- Parse a tasks.md file and output a formatted status table
#
# Usage:
#   bash parse-tasks.sh <path-to-tasks.md>
#
# Example:
#   bash .claude/scripts/parse-tasks.sh specs/user-auth/tasks.md
#   bash .claude/scripts/parse-tasks.sh specs/apps/web/20260216-user-auth/tasks.md
#
# Parameters:
#   $1 -- Path to the tasks.md file to parse
#
# Output:
#   Formatted table showing task ID, status, title, effort, requirements, and dependencies

set -euo pipefail

TASKS_FILE="${1:?Usage: parse-tasks.sh <path-to-tasks.md>}"

if [ ! -f "$TASKS_FILE" ]; then
  echo "ERROR: Tasks file not found: $TASKS_FILE"
  exit 1
fi

# Count tasks by status
pending=$(grep -c '^\- \*\*Status:\*\* \[ \]' "$TASKS_FILE" 2>/dev/null) || pending=0
in_progress=$(grep -cP '^\- \*\*Status:\*\* \[~[^\]]*\]' "$TASKS_FILE" 2>/dev/null) || in_progress=0
complete=$(grep -c '^\- \*\*Status:\*\* \[x\]' "$TASKS_FILE" 2>/dev/null) || complete=0
skipped=$(grep -c '^\- \*\*Status:\*\* \[-\]' "$TASKS_FILE" 2>/dev/null) || skipped=0
total=$((pending + in_progress + complete + skipped))

echo "=== Task Status: $(basename "$(dirname "$TASKS_FILE")") ==="
echo ""
printf "%-8s %-6s %-35s %-8s %-15s %-12s\n" "Task" "Status" "Title" "Effort" "Requirements" "Depends On"
printf "%-8s %-6s %-35s %-8s %-15s %-12s\n" "--------" "------" "-----------------------------------" "--------" "---------------" "------------"

# Parse tasks using Python for reliable multi-line parsing
python3 -c "
import re, sys

with open(sys.argv[1], 'r', encoding='utf-8') as f:
    content = f.read()

# Find all task blocks
pattern = r'### (T-\d+): (.+?)\n(.*?)(?=\n### T-|\n## |\Z)'
for match in re.finditer(pattern, content, re.DOTALL):
    tid = match.group(1)
    title = match.group(2).strip()
    block = match.group(3)

    status_m = re.search(r'\*\*Status:\*\* \[([^\]]+)\]', block)
    effort_m = re.search(r'\*\*Effort:\*\* (\S+)', block)
    dep_m = re.search(r'\*\*Depends on:\*\* (.+)', block)
    req_m = re.search(r'\*\*Requirements:\*\* (.+)', block)

    raw_status = status_m.group(1) if status_m else '?'
    # Normalize session-tagged markers: ~:abc12345 -> ~
    status = raw_status.split(':')[0] if raw_status.startswith('~') else raw_status
    effort = effort_m.group(1) if effort_m else '-'
    depends = dep_m.group(1).strip() if dep_m else 'None'
    reqs = req_m.group(1).strip() if req_m else '-'

    status_map = {' ': '[ ]', '~': '[~]', 'x': '[x]', '-': '[-]'}
    status_str = status_map.get(status, '[?]')

    if len(title) > 33:
        title = title[:30] + '...'
    if len(reqs) > 13:
        reqs = reqs[:10] + '...'

    print(f'{tid:<8s} {status_str:<6s} {title:<35s} {effort:<8s} {reqs:<15s} {depends:<12s}')
" "$TASKS_FILE"

echo ""
echo "Summary: $complete/$total complete | $in_progress in progress | $skipped skipped | $pending pending"
