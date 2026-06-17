#!/usr/bin/env bash
# validate-spec.sh -- Validate that a spec directory has the required structure
#
# Usage:
#   bash validate-spec.sh <spec-dir> [--phase requirements|design|tasks]
#
# Examples:
#   bash .claude/scripts/validate-spec.sh specs/user-auth
#   bash .claude/scripts/validate-spec.sh specs/user-auth --phase requirements
#   bash .claude/scripts/validate-spec.sh specs/apps/web/20260216-user-auth --phase design
#
# Parameters:
#   $1 -- Path to the spec directory to validate (e.g., specs/user-auth)
#   --phase <phase> -- Optional. Validate only the files expected for a specific phase:
#                      requirements: only requirements.md required
#                      design: requirements.md + design.md required
#                      tasks: all three files required (same as no --phase)
#
# Output:
#   Lists missing or present files, plus optional cross-reference warnings.
#   Exits 0 if valid, 1 if missing required files.

set -euo pipefail

SPEC_DIR="${1:?Usage: validate-spec.sh <spec-dir> [--phase requirements|design|tasks]}"
shift

PHASE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --phase)
      PHASE="${2:?--phase requires a value: requirements, design, or tasks}"
      shift 2
      ;;
    *)
      echo "Unknown argument: $1"
      exit 1
      ;;
  esac
done

if [ ! -d "$SPEC_DIR" ]; then
  echo "ERROR: Spec directory does not exist: $SPEC_DIR"
  exit 1
fi

feature=$(basename "$SPEC_DIR")
errors=0

echo "Validating spec: $feature"

# Determine which files are required based on phase
case "$PHASE" in
  requirements)
    required_files="requirements.md"
    echo "(Phase: requirements)"
    ;;
  design)
    required_files="requirements.md design.md"
    echo "(Phase: design)"
    ;;
  tasks|"")
    required_files="requirements.md design.md tasks.md"
    if [ -n "$PHASE" ]; then
      echo "(Phase: tasks)"
    fi
    ;;
  *)
    echo "ERROR: Unknown phase '$PHASE'. Use: requirements, design, or tasks"
    exit 1
    ;;
esac

echo ""

for required_file in $required_files; do
  filepath="$SPEC_DIR/$required_file"
  if [ -f "$filepath" ]; then
    echo "  [OK] $required_file"
  else
    echo "  [MISSING] $required_file"
    errors=$((errors + 1))
  fi
done

# Optional: cross-reference validation for requirement IDs
if [ -f "$SPEC_DIR/tasks.md" ] && [ -f "$SPEC_DIR/requirements.md" ]; then
  xref_warnings=$(python3 -c "
import re, sys

tasks_path = sys.argv[1] + '/tasks.md'
reqs_path = sys.argv[1] + '/requirements.md'

with open(tasks_path, 'r', encoding='utf-8') as f:
    tasks_content = f.read()
with open(reqs_path, 'r', encoding='utf-8') as f:
    reqs_content = f.read()

# Find all R-numbers referenced in tasks.md Requirements fields
task_refs = set()
for m in re.finditer(r'\*\*Requirements:\*\* (.+)', tasks_content):
    for r in re.findall(r'R-\d+\.\d+', m.group(1)):
        task_refs.add(r)

# Find all R-numbers defined in requirements.md
req_defs = set(re.findall(r'R-\d+\.\d+', reqs_content))

# Warn about task refs that don't exist in requirements
if task_refs:
    missing = task_refs - req_defs
    for r in sorted(missing):
        print(f'  [WARN] {r} referenced in tasks.md but not found in requirements.md')
" "$SPEC_DIR" 2>/dev/null) || true

  if [ -n "$xref_warnings" ]; then
    echo ""
    echo "Cross-reference warnings:"
    echo "$xref_warnings"
  fi
fi

echo ""

if [ "$errors" -gt 0 ]; then
  echo "INVALID: $errors required file(s) missing."
  exit 1
else
  echo "VALID: All required files present."
  exit 0
fi
