#!/usr/bin/env bash
# check-spec-context.sh -- PreToolUse hook for Write|Edit
# HARD BLOCKS writes to implementation files when no task is [~] active.
# Allow-listed paths: specs/, .claude/, docs/, and root config files.
#
# Usage (called by Claude Code hook system):
#   bash .claude/hooks/check-spec-context.sh "$TOOL_INPUT"
#
# Parameters:
#   $1 -- Tool input JSON string containing the file path being written
#
# Output:
#   JSON with "permissionDecision": "allow" or "deny" and optional "permissionDecisionReason"

set -euo pipefail

TOOL_INPUT="${1:-}"

# Extract the file path from tool input
file_path=$(echo "$TOOL_INPUT" | python3 -c "
import json, sys
try:
    data = json.load(sys.stdin)
    # Handle both Write (file_path) and Edit (file_path) tool inputs
    path = data.get('file_path', data.get('path', ''))
    print(path)
except:
    print('')
" 2>/dev/null || echo "")

if [ -z "$file_path" ]; then
  # Can't determine file path, allow to avoid false blocks
  echo '{"permissionDecision": "allow"}'
  exit 0
fi

# Normalize path separators to forward slashes
file_path=$(echo "$file_path" | sed 's|\\|/|g')

# Check if the file is in an allow-listed path
is_exempt=$(python3 -c "
import sys, os

path = sys.argv[1]

# Normalize to relative path if absolute
# Strip common project root patterns
for prefix in [os.getcwd().replace(chr(92), '/') + '/', './', '../']:
    if path.startswith(prefix):
        path = path[len(prefix):]
        break

# Allow-listed paths (case-insensitive on Windows)
path_lower = path.lower()
exempt_prefixes = [
    'docs/specs/', 'docs/specs\\\\',
    '.claude/', '.claude\\\\',
    'docs/', 'docs\\\\',
]
exempt_files = [
    'claude.md', 'readme.md', 'license', 'license.md',
    '.gitignore', '.editorconfig', '.prettierrc', '.eslintrc',
    'package.json', 'tsconfig.json', 'pyproject.toml',
    'cargo.toml', 'go.mod', 'requirements.txt',
    'dockerfile', 'docker-compose.yml', 'docker-compose.yaml',
    'makefile', '.env.example',
]

if any(path_lower.startswith(p) for p in exempt_prefixes):
    print('yes')
elif os.path.basename(path_lower) in exempt_files:
    print('yes')
elif path_lower.startswith('.') and '/' not in path_lower:
    # Root dotfiles
    print('yes')
else:
    print('no')
" "$file_path" 2>/dev/null || echo "yes")

if [ "$is_exempt" = "yes" ]; then
  echo '{"permissionDecision": "allow"}'
  exit 0
fi

# Not exempt -- check for active task
active=$(bash .claude/scripts/find-active-spec.sh 2>/dev/null || echo "No active task")

if echo "$active" | grep -q "^ACTIVE|"; then
  # Active task exists, allow the write
  echo '{"permissionDecision": "allow"}'
  exit 0
fi

# No active task -- DENY the write
echo '{
  "permissionDecision": "deny",
  "permissionDecisionReason": "BLOCKED: No spec task is currently in-progress [~]. You must start a task before writing implementation code.\n\nTo proceed:\n1. /spec-status -- check existing specs\n2. Create a spec (3 phases): /spec-new <feature> -> /spec-design <feature> -> /spec-tasks <feature>\n3. Run tasks: /task-run-all <feature> or /task-next <feature>"
}'
