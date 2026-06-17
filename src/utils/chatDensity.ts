/**
 * Chat Density B+ — Pure-function utility module for smart collapse rendering.
 *
 * Transforms a flat ContentBlock[] into a structured RenderBlock[] render model.
 * Zero Vue/component dependencies. All functions are pure and suitable for memoization.
 */

import type {
  CompletedBlock,
  ContentBlock,
  ErrorBlock,
  TextBlock,
  ThinkingBlock,
  ToolUseBlock,
} from '@/types/chat'
import { TASK_TOOL_NAMES } from '@/types/todo'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Lines beyond which a tool result is truncated with a gradient fade. */
export const TRUNCATION_THRESHOLD = 8

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ResultAnalysis {
  lineCount: number
  needsTruncation: boolean
  isSingleLine: boolean
  displayText: string
}

export interface AnalyzedTool {
  block: ToolUseBlock
  verb: string
  target: string
  failed: boolean
  /** True when `block.result === null`: in a historical transcript this
   *  means the tool call was interrupted and no result was recorded. */
  incomplete: boolean
  result: ResultAnalysis
  /** Narration text that preceded this tool in the conversation.
   *  Captured from TextBlocks between tools within a tool-use loop. */
  narration: string | null
}

export interface RenderTextBlock {
  kind: 'text'
  block: TextBlock
}

export interface RenderThinkingBlock {
  kind: 'thinking'
  block: ThinkingBlock
  charCount: number
}

export interface RenderToolGroup {
  kind: 'tool-group'
  tools: AnalyzedTool[]
}

export interface RenderToolSingle {
  kind: 'tool-single'
  tool: AnalyzedTool
}

export interface RenderErrorBlock {
  kind: 'error'
  block: ErrorBlock
}

export interface RenderCompletedBlock {
  kind: 'completed'
  block: CompletedBlock
}

export interface RenderTodoBlock {
  kind: 'todo'
  block: ToolUseBlock
}

export type RenderBlock =
  | RenderTextBlock
  | RenderThinkingBlock
  | RenderToolGroup
  | RenderToolSingle
  | RenderErrorBlock
  | RenderCompletedBlock
  | RenderTodoBlock

// ---------------------------------------------------------------------------
// Verb Map
// ---------------------------------------------------------------------------

/** Maps tool names to human-readable verbs for headers and summaries. */
export const VERB_MAP: Record<string, { header: string; summary: string }> = {
  Read: { header: 'Read', summary: 'read' },
  Write: { header: 'Wrote', summary: 'wrote' },
  Edit: { header: 'Edited', summary: 'edited' },
  Bash: { header: 'Ran', summary: 'ran' },
  Grep: { header: 'Searched', summary: 'searched' },
  Glob: { header: 'Globbed', summary: 'globbed' },
  WebSearch: { header: 'Searched web', summary: 'searched web' },
  WebFetch: { header: 'Fetched', summary: 'fetched' },
}

/**
 * Returns the verb pair for a tool name, falling back to the raw name
 * for unknown tools.
 */
export function getToolVerb(toolName: string): { header: string; summary: string } {
  const entry = VERB_MAP[toolName]
  if (entry) return entry
  return { header: toolName, summary: toolName.toLowerCase() }
}

// ---------------------------------------------------------------------------
// Tool Target Extraction
// ---------------------------------------------------------------------------

/**
 * Extracts a human-readable target string from a tool's input payload.
 * Uses safe property access with fallback to the raw toolName.
 */
export function getToolTarget(block: ToolUseBlock): string {
  const input = block.input as Record<string, unknown> | null | undefined

  if (!input || typeof input !== 'object') return block.toolName

  switch (block.toolName) {
    case 'Read':
    case 'Write':
    case 'Edit': {
      const filePath = input.file_path
      if (typeof filePath === 'string') return filePath
      return block.toolName
    }
    case 'Bash': {
      const command = input.command
      if (typeof command === 'string') {
        return command.length > 60 ? `${command.slice(0, 60)}...` : command
      }
      return block.toolName
    }
    case 'Grep':
    case 'Glob': {
      const pattern = input.pattern
      if (typeof pattern === 'string') return pattern
      return block.toolName
    }
    default: {
      // Unknown tool: return first string value from input, or raw toolName
      for (const value of Object.values(input)) {
        if (typeof value === 'string') return value
      }
      return block.toolName
    }
  }
}

// ---------------------------------------------------------------------------
// Failure Detection
// ---------------------------------------------------------------------------

/**
 * Extensible array of predicate functions for detecting tool failure.
 * Each predicate receives the raw `block.result` and returns true if it
 * indicates failure.
 */
export const FAILURE_PREDICATES: Array<(result: unknown) => boolean> = [
  // Object with `is_error` property set to truthy value
  (result: unknown): boolean => {
    if (result !== null && typeof result === 'object') {
      return !!(result as Record<string, unknown>).is_error
    }
    return false
  },

  // Object with `error` property
  (result: unknown): boolean => {
    if (result !== null && typeof result === 'object') {
      return 'error' in (result as Record<string, unknown>)
    }
    return false
  },

  // String containing "error" (case-insensitive) in the first 200 chars
  (result: unknown): boolean => {
    if (typeof result === 'string') {
      return /error/i.test(result.slice(0, 200))
    }
    return false
  },

  // Bash non-zero exit code pattern
  (result: unknown): boolean => {
    if (typeof result === 'string') {
      return /exit code\s+[1-9]\d*/i.test(result)
    }
    return false
  },

  // "FAILED" keyword
  (result: unknown): boolean => {
    if (typeof result === 'string') {
      return result.includes('FAILED')
    }
    return false
  },

  // Rust compiler error pattern
  (result: unknown): boolean => {
    if (typeof result === 'string') {
      return result.includes('error[E')
    }
    return false
  },

  // "Error:" pattern
  (result: unknown): boolean => {
    if (typeof result === 'string') {
      return result.includes('Error:')
    }
    return false
  },

  // ENOENT (file not found)
  (result: unknown): boolean => {
    if (typeof result === 'string') {
      return result.includes('ENOENT')
    }
    return false
  },

  // Permission denied
  (result: unknown): boolean => {
    if (typeof result === 'string') {
      return result.includes('Permission denied')
    }
    return false
  },
]

/**
 * Determines whether a tool's result indicates failure.
 * Returns false for null results (incomplete: interrupted, never recorded).
 */
export function isToolFailed(block: ToolUseBlock): boolean {
  if (block.result === null) return false

  for (const predicate of FAILURE_PREDICATES) {
    if (predicate(block.result)) return true
  }

  return false
}

// ---------------------------------------------------------------------------
// Result Analysis
// ---------------------------------------------------------------------------

/**
 * Analyzes a tool's result for display: stringifies, counts lines,
 * determines truncation needs.
 */
export function analyzeResult(block: ToolUseBlock): ResultAnalysis {
  if (block.result === null) {
    return {
      lineCount: 0,
      needsTruncation: false,
      isSingleLine: false,
      displayText: '',
    }
  }

  const displayText =
    typeof block.result === 'string' ? block.result : JSON.stringify(block.result, null, 2)

  const lines = displayText.split('\n')
  const lineCount = lines.length

  return {
    lineCount,
    needsTruncation: lineCount > TRUNCATION_THRESHOLD,
    isSingleLine: lineCount <= 1,
    displayText,
  }
}

// ---------------------------------------------------------------------------
// Tool Analysis (composite)
// ---------------------------------------------------------------------------

/**
 * Produces a fully analyzed tool object from a raw ToolUseBlock.
 * All expensive computation (verb mapping, target extraction, failure
 * detection, result analysis) happens here, once per tool.
 */
export function analyzeTool(block: ToolUseBlock, narration?: string | null): AnalyzedTool {
  const verb = getToolVerb(block.toolName)
  return {
    block,
    verb: verb.header,
    target: getToolTarget(block),
    failed: isToolFailed(block),
    incomplete: block.result === null,
    result: analyzeResult(block),
    narration: narration ?? null,
  }
}

// ---------------------------------------------------------------------------
// Block Grouping — Tool-loop aware, single-pass O(n)
// ---------------------------------------------------------------------------

/** Internal accumulator entry: a tool_use block with optional preceding narration. */
interface ToolEntry {
  block: ToolUseBlock
  narration: string | null
}

/**
 * Transforms a flat ContentBlock[] into a structured RenderBlock[] render model.
 *
 * Groups by **tool-use loop**, not by adjacency. A tool-use loop is the entire
 * sequence from the first tool_use through the last tool_use within a turn.
 * Text blocks between tools are absorbed as narration (part of the group's
 * detail), not emitted as standalone render blocks.
 *
 * Algorithm:
 * 1. Scan forward. When we see a tool_use, enter "loop mode."
 * 2. In loop mode, text blocks are captured as narration for the NEXT tool.
 *    If another tool_use follows, the text was mid-loop narration.
 * 3. Loop mode ends when we encounter a non-text, non-tool_use block
 *    (thinking, error, completed, session), or reach the end of blocks.
 * 4. On exit from loop mode, if pending narration text has no following tool,
 *    it's actually trailing text — emit it as a standalone RenderTextBlock.
 *
 * Special cases:
 * - Session blocks are always skipped.
 * - Task tools (TASK_TOOL_NAMES) break the loop and emit as RenderTodoBlock.
 * - Thinking blocks break the loop (they represent a new reasoning phase).
 * - Error/Completed blocks break the loop.
 */
export function groupBlocks(blocks: ContentBlock[]): RenderBlock[] {
  const result: RenderBlock[] = []
  const loopTools: ToolEntry[] = []
  let pendingNarration: TextBlock | null = null

  function flushLoop(): void {
    if (loopTools.length === 0) {
      // No tools accumulated — emit any pending narration as standalone text
      if (pendingNarration) {
        result.push({ kind: 'text', block: pendingNarration })
        pendingNarration = null
      }
      return
    }

    if (loopTools.length === 1) {
      const entry = loopTools[0]
      result.push({
        kind: 'tool-single',
        tool: analyzeTool(entry.block, entry.narration),
      })
    } else {
      result.push({
        kind: 'tool-group',
        tools: loopTools.map((entry) => analyzeTool(entry.block, entry.narration)),
      })
    }

    loopTools.length = 0

    // Trailing narration after the last tool is standalone text, not part
    // of the group (there's no following tool to attach it to).
    if (pendingNarration) {
      result.push({ kind: 'text', block: pendingNarration })
      pendingNarration = null
    }
  }

  for (const block of blocks) {
    switch (block.type) {
      case 'session':
        // Skip session blocks entirely
        break

      case 'text':
        if (loopTools.length > 0) {
          // Inside a tool loop: capture as narration for the next tool.
          // If there was already pending narration (text → text → tool),
          // merge them.
          if (pendingNarration) {
            pendingNarration = {
              type: 'text',
              content: pendingNarration.content + '\n' + block.content,
            }
          } else {
            pendingNarration = block
          }
        } else {
          // Not in a loop — emit as standalone text
          result.push({ kind: 'text', block })
        }
        break

      case 'thinking':
        flushLoop()
        result.push({
          kind: 'thinking',
          block,
          charCount: block.content.length,
        })
        break

      case 'error':
        flushLoop()
        result.push({ kind: 'error', block })
        break

      case 'completed':
        flushLoop()
        result.push({ kind: 'completed', block })
        break

      case 'tool-use':
        if (TASK_TOOL_NAMES.has(block.toolName)) {
          flushLoop()
          result.push({ kind: 'todo', block })
        } else {
          // Add to tool loop with any pending narration
          loopTools.push({
            block,
            narration: pendingNarration?.content ?? null,
          })
          pendingNarration = null
        }
        break
    }
  }

  // Flush remaining loop
  flushLoop()

  // If there's trailing narration after the last tool (text after the loop
  // ended but no more tools followed), emit it as standalone text.
  // This is handled inside flushLoop when loopTools is empty.

  return result
}

// ---------------------------------------------------------------------------
// Noun helpers (for summaries)
// ---------------------------------------------------------------------------

/** Maps verb summary forms to their noun (singular). */
const NOUN_MAP: Record<string, string> = {
  ran: 'command',
  searched: 'pattern',
  globbed: 'pattern',
}

function getNoun(summaryVerb: string, count: number): string {
  const base = NOUN_MAP[summaryVerb] ?? 'file'
  return count === 1 ? base : `${base}s`
}

// ---------------------------------------------------------------------------
// Summary Generation
// ---------------------------------------------------------------------------

/**
 * Generates a counted verb summary for a group of analyzed tools.
 * Example: "Read 3 files, edited 1 file, ran 2 commands"
 */
export function generateGroupSummary(tools: AnalyzedTool[]): string {
  // Count tools by summary verb, preserving insertion order
  const counts = new Map<string, number>()
  for (const tool of tools) {
    const verb = getToolVerb(tool.block.toolName)
    const current = counts.get(verb.summary) ?? 0
    counts.set(verb.summary, current + 1)
  }

  const parts: string[] = []
  let isFirst = true
  for (const [verb, count] of counts) {
    const noun = getNoun(verb, count)
    // Capitalize first segment, lowercase rest
    const displayVerb = isFirst ? `${verb.charAt(0).toUpperCase()}${verb.slice(1)}` : verb
    parts.push(`${displayVerb} ${count} ${noun}`)
    isFirst = false
  }

  return parts.join(', ')
}

/**
 * Generates a one-line turn summary for an entire assistant message.
 * Returns null if the message contains fewer than 2 non-task tool blocks.
 */
export function generateTurnSummary(blocks: ContentBlock[]): string | null {
  // Collect all non-task tool-use blocks
  const toolBlocks = blocks.filter(
    (b): b is ToolUseBlock => b.type === 'tool-use' && !TASK_TOOL_NAMES.has(b.toolName),
  )

  if (toolBlocks.length < 2) return null

  // Reuse the same counting logic via analyzeTool (lightweight, these are
  // pure functions with no side effects). Explicit lambda: analyzeTool's
  // optional second param must not receive map's index argument.
  const analyzed = toolBlocks.map((b) => analyzeTool(b))
  return generateGroupSummary(analyzed)
}
