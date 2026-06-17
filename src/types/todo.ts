/** A single normalized task derived from TaskCreate/TaskUpdate tool events. */
export interface TodoItem {
  id: string
  subject: string
  description: string
  status: 'pending' | 'in_progress' | 'completed' | 'deleted'
  activeForm?: string
  blockedBy?: string[]
  blocks?: string[]
}

/** The reactive todo state shape. */
export interface TodoState {
  /** Task map keyed by Claude's numeric task ID (e.g. "1", "2"). */
  items: Map<string, TodoItem>
  /** Session ID this state belongs to. */
  sessionId: string | null
}

/** Input payload for TaskCreate tool_use blocks. */
export interface TaskCreateInput {
  subject: string
  description: string
  activeForm?: string
}

/** Input payload for TaskUpdate tool_use blocks. */
export interface TaskUpdateInput {
  taskId: string
  status?: 'pending' | 'in_progress' | 'completed' | 'deleted'
  subject?: string
  description?: string
  activeForm?: string
  addBlockedBy?: string[]
  addBlocks?: string[]
  metadata?: Record<string, unknown>
}

/** A task file from Claude Code's tasks/<session-id>/ directory. */
export interface TaskFile {
  id: string
  subject: string
  description: string
  status: string
  blocks: string[]
  blockedBy: string[]
}

/** Tool names that belong to the task/todo subsystem. */
export const TASK_TOOL_NAMES = new Set([
  'TaskCreate',
  'TaskUpdate',
  'TaskGet',
  'TaskList',
  'TaskStop',
  'TaskOutput',
])
