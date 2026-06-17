#!/usr/bin/env bash
# prompt-spec-reminder.sh -- UserPromptSubmit hook
# Detects implementation-related keywords in user prompts.
# If no [~] task is active, injects a soft reminder about the spec workflow.
# NEVER blocks -- only adds context to the conversation.
#
# Usage (called by Claude Code hook system):
#   bash .claude/hooks/prompt-spec-reminder.sh
#
# Environment:
#   Reads user prompt from stdin (JSON with "prompt" field)
#
# Output:
#   JSON with optional "additionalContext" field to inject into conversation

set -euo pipefail

# Read the hook input from stdin
input=$(cat)

# Extract the user's prompt text
prompt=$(echo "$input" | python3 -c "
import json, sys
data = json.load(sys.stdin)
print(data.get('prompt', ''))
" 2>/dev/null || echo "")

# Check for implementation-related keywords (case-insensitive)
is_implementation=$(echo "$prompt" | python3 -c "
import re, sys
text = sys.stdin.read().lower()
keywords = [
    r'\bimplement\b', r'\bbuild\b', r'\bcreate\b', r'\badd\b',
    r'\bwrite\b', r'\bcode\b', r'\brefactor\b', r'\bfix\b',
    r'\bupdate\b', r'\bmodify\b', r'\bchange\b', r'\bintegrate\b',
    r'\bmigrate\b', r'\bsetup\b', r'\bconfigure\b'
]
# Exclude if it looks like a spec/task command
if any(cmd in text for cmd in ['/spec', '/task', 'spec-new', 'spec-design', 'spec-tasks', 'task-run', 'task-next', 'task-run-all', 'task-list', 'task-done']):
    print('no')
else:
    print('yes' if any(re.search(k, text) for k in keywords) else 'no')
" 2>/dev/null || echo "no")

if [ "$is_implementation" != "yes" ]; then
  # Not an implementation request, pass through silently
  echo '{}'
  exit 0
fi

# Check if there's an active [~] task
active=$(bash .claude/scripts/find-active-spec.sh 2>/dev/null || echo "No active task")

if echo "$active" | grep -q "^ACTIVE|"; then
  # There IS an active task, no reminder needed
  echo '{}'
  exit 0
fi

# No active task -- inject a reminder
echo '{
  "additionalContext": "[Spec Workflow Reminder] No task is currently in-progress [~]. Before writing implementation code, please:\n1. Check existing specs: /spec-status\n2. Create a new spec: /spec-new <feature> -> /spec-design <feature> -> /spec-tasks <feature>\n3. Start tasks: /task-run-all <feature> or /task-next <feature>\n\nThis is a reminder only -- your prompt will still be processed."
}'
