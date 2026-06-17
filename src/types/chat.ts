import type { ImageRef } from '@/types/browser'

/** A single chat message in the conversation thread. */
export interface ChatMessage {
  /** Unique key for Vue v-for rendering. */
  id: string
  /** Who sent this message. */
  role: 'user' | 'assistant' | 'system'
  /** Content blocks within this message, in chronological order. */
  blocks: ContentBlock[]
  /** Timestamp of the first event in this message (if available). */
  timestamp: number | null
  /**
   * Image attachments parsed from `[Image: ...]` tokens in user messages.
   * The text body has already had its tokens stripped upstream.
   */
  attachments?: ImageRef[]
}

/** Discriminated union of content block types within a message. */
export type ContentBlock =
  | TextBlock
  | ThinkingBlock
  | ToolUseBlock
  | ErrorBlock
  | SessionBlock
  | CompletedBlock

export interface TextBlock {
  type: 'text'
  /** Accumulated text content (may be built from multiple TextOutput events). */
  content: string
}

export interface ThinkingBlock {
  type: 'thinking'
  /** Accumulated thinking content. */
  content: string
}

export interface ToolUseBlock {
  type: 'tool-use'
  toolName: string
  toolId: string
  input: unknown
  /** Null until the ToolResult event arrives. */
  result: unknown | null
}

export interface ErrorBlock {
  type: 'error'
  /** 'failed' for execution failures, 'stream' for stream errors. */
  severity: 'failed' | 'stream'
  message: string
}

export interface SessionBlock {
  type: 'session'
  sessionId: string
  model: string | null
  tools: string[]
}

export interface CompletedBlock {
  type: 'completed'
  result: string | null
  costUsd: number | null
  durationMs: number | null
  numTurns: number | null
  usage: { inputTokens: number; outputTokens: number } | null
}
