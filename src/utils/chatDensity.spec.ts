import { describe, it, expect } from 'vitest'

import {
  TRUNCATION_THRESHOLD,
  VERB_MAP,
  getToolVerb,
  getToolTarget,
  FAILURE_PREDICATES,
  isToolFailed,
  analyzeResult,
  analyzeTool,
  groupBlocks,
  generateGroupSummary,
  generateTurnSummary,
} from './chatDensity'
import type { AnalyzedTool } from './chatDensity'
import type { ContentBlock, ToolUseBlock } from '@/types/chat'
import {
  makeTextBlock,
  makeThinkingBlock,
  makeToolUseBlock,
  makeErrorBlock,
  makeCompletedBlock,
} from '@/test/factories'

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** Shortcut to build an AnalyzedTool (via analyzeTool) from overrides. */
function analyzed(overrides: Partial<ToolUseBlock> = {}): AnalyzedTool {
  return analyzeTool(makeToolUseBlock(overrides))
}

// ---------------------------------------------------------------------------
// groupBlocks
// ---------------------------------------------------------------------------

describe('groupBlocks', () => {
  it('returns empty array for empty input', () => {
    expect(groupBlocks([])).toEqual([])
  })

  it('emits RenderTextBlock for a single text block', () => {
    const blocks: ContentBlock[] = [makeTextBlock()]
    const result = groupBlocks(blocks)
    expect(result).toHaveLength(1)
    expect(result[0].kind).toBe('text')
  })

  it('emits RenderThinkingBlock with charCount for a single thinking block', () => {
    const content = 'I am thinking deeply'
    const blocks: ContentBlock[] = [makeThinkingBlock({ content })]
    const result = groupBlocks(blocks)
    expect(result).toHaveLength(1)
    expect(result[0].kind).toBe('thinking')
    if (result[0].kind === 'thinking') {
      expect(result[0].charCount).toBe(content.length)
    }
  })

  it('emits RenderToolSingle for a single tool block', () => {
    const blocks: ContentBlock[] = [makeToolUseBlock()]
    const result = groupBlocks(blocks)
    expect(result).toHaveLength(1)
    expect(result[0].kind).toBe('tool-single')
  })

  it('emits RenderToolGroup for 2 consecutive tool blocks', () => {
    const blocks: ContentBlock[] = [
      makeToolUseBlock({ toolName: 'Read', toolId: 't1' }),
      makeToolUseBlock({ toolName: 'Edit', toolId: 't2' }),
    ]
    const result = groupBlocks(blocks)
    expect(result).toHaveLength(1)
    expect(result[0].kind).toBe('tool-group')
    if (result[0].kind === 'tool-group') {
      expect(result[0].tools).toHaveLength(2)
    }
  })

  it('emits single RenderToolGroup for 5 consecutive tool blocks', () => {
    const blocks: ContentBlock[] = Array.from({ length: 5 }, (_, i) =>
      makeToolUseBlock({ toolId: `t${i}` }),
    )
    const result = groupBlocks(blocks)
    expect(result).toHaveLength(1)
    expect(result[0].kind).toBe('tool-group')
    if (result[0].kind === 'tool-group') {
      expect(result[0].tools).toHaveLength(5)
    }
  })

  it('absorbs text between tools as narration within a tool-use loop', () => {
    const blocks: ContentBlock[] = [
      makeToolUseBlock({ toolId: 't1' }),
      makeToolUseBlock({ toolId: 't2' }),
      makeTextBlock({ content: 'Let me check the next file.' }),
      makeToolUseBlock({ toolId: 't3' }),
    ]
    const result = groupBlocks(blocks)
    // All 3 tools form one group — text is absorbed as narration on t3
    expect(result).toHaveLength(1)
    expect(result[0].kind).toBe('tool-group')
    if (result[0].kind === 'tool-group') {
      expect(result[0].tools).toHaveLength(3)
      expect(result[0].tools[0].narration).toBeNull()
      expect(result[0].tools[1].narration).toBeNull()
      expect(result[0].tools[2].narration).toBe('Let me check the next file.')
    }
  })

  it('emits trailing text after tool loop as standalone text block', () => {
    const blocks: ContentBlock[] = [
      makeToolUseBlock({ toolId: 't1' }),
      makeTextBlock({ content: 'Here are the results.' }),
    ]
    const result = groupBlocks(blocks)
    // tool-single + trailing text
    expect(result).toHaveLength(2)
    expect(result[0].kind).toBe('tool-single')
    expect(result[1].kind).toBe('text')
  })

  it('routes task tool to RenderTodoBlock and excludes from adjacent group', () => {
    const blocks: ContentBlock[] = [
      makeToolUseBlock({ toolName: 'Read', toolId: 't1' }),
      makeToolUseBlock({ toolName: 'TaskCreate', toolId: 't2', input: { subject: 'test' } }),
      makeToolUseBlock({ toolName: 'Edit', toolId: 't3' }),
    ]
    const result = groupBlocks(blocks)
    // Read is flushed as single (accumulator had 1 when TaskCreate arrived),
    // TaskCreate is todo, Edit is single
    expect(result).toHaveLength(3)
    expect(result[0].kind).toBe('tool-single')
    expect(result[1].kind).toBe('todo')
    expect(result[2].kind).toBe('tool-single')
  })

  it('filters out session blocks', () => {
    const blocks: ContentBlock[] = [
      { type: 'session', sessionId: 's1', model: 'claude-sonnet-4', tools: [] },
      makeTextBlock(),
    ]
    const result = groupBlocks(blocks)
    expect(result).toHaveLength(1)
    expect(result[0].kind).toBe('text')
  })

  it('emits RenderErrorBlock for error blocks', () => {
    const blocks: ContentBlock[] = [makeErrorBlock()]
    const result = groupBlocks(blocks)
    expect(result).toHaveLength(1)
    expect(result[0].kind).toBe('error')
  })

  it('emits RenderCompletedBlock for completed blocks', () => {
    const blocks: ContentBlock[] = [makeCompletedBlock()]
    const result = groupBlocks(blocks)
    expect(result).toHaveLength(1)
    expect(result[0].kind).toBe('completed')
  })

  it('preserves order in a mixed block sequence', () => {
    const blocks: ContentBlock[] = [
      makeTextBlock({ content: 'intro' }),
      makeThinkingBlock({ content: 'hmm' }),
      makeToolUseBlock({ toolId: 't1' }),
      makeToolUseBlock({ toolId: 't2' }),
      makeErrorBlock(),
      makeCompletedBlock(),
    ]
    const result = groupBlocks(blocks)
    expect(result.map((b) => b.kind)).toEqual([
      'text',
      'thinking',
      'tool-group',
      'error',
      'completed',
    ])
  })

  it('flushes tool accumulator at end of blocks array', () => {
    const blocks: ContentBlock[] = [
      makeTextBlock(),
      makeToolUseBlock({ toolId: 't1' }),
      makeToolUseBlock({ toolId: 't2' }),
      makeToolUseBlock({ toolId: 't3' }),
    ]
    const result = groupBlocks(blocks)
    expect(result).toHaveLength(2)
    expect(result[0].kind).toBe('text')
    expect(result[1].kind).toBe('tool-group')
    if (result[1].kind === 'tool-group') {
      expect(result[1].tools).toHaveLength(3)
    }
  })

  it('thinking block flushes tool accumulator', () => {
    const blocks: ContentBlock[] = [
      makeToolUseBlock({ toolId: 't1' }),
      makeToolUseBlock({ toolId: 't2' }),
      makeThinkingBlock(),
      makeToolUseBlock({ toolId: 't3' }),
    ]
    const result = groupBlocks(blocks)
    expect(result.map((b) => b.kind)).toEqual(['tool-group', 'thinking', 'tool-single'])
  })
})

// ---------------------------------------------------------------------------
// getToolVerb
// ---------------------------------------------------------------------------

describe('getToolVerb', () => {
  it.each([
    ['Read', 'Read', 'read'],
    ['Write', 'Wrote', 'wrote'],
    ['Edit', 'Edited', 'edited'],
    ['Bash', 'Ran', 'ran'],
    ['Grep', 'Searched', 'searched'],
    ['Glob', 'Globbed', 'globbed'],
    ['WebSearch', 'Searched web', 'searched web'],
    ['WebFetch', 'Fetched', 'fetched'],
  ])('maps %s to header="%s" summary="%s"', (toolName, expectedHeader, expectedSummary) => {
    const result = getToolVerb(toolName)
    expect(result.header).toBe(expectedHeader)
    expect(result.summary).toBe(expectedSummary)
  })

  it('falls back to raw name for unknown tool', () => {
    const result = getToolVerb('CustomTool')
    expect(result.header).toBe('CustomTool')
    expect(result.summary).toBe('customtool')
  })
})

// ---------------------------------------------------------------------------
// getToolTarget
// ---------------------------------------------------------------------------

describe('getToolTarget', () => {
  it('extracts file_path for Read', () => {
    const block = makeToolUseBlock({ toolName: 'Read', input: { file_path: '/src/foo.ts' } })
    expect(getToolTarget(block)).toBe('/src/foo.ts')
  })

  it('extracts file_path for Write', () => {
    const block = makeToolUseBlock({ toolName: 'Write', input: { file_path: '/src/bar.ts' } })
    expect(getToolTarget(block)).toBe('/src/bar.ts')
  })

  it('extracts file_path for Edit', () => {
    const block = makeToolUseBlock({ toolName: 'Edit', input: { file_path: '/src/baz.ts' } })
    expect(getToolTarget(block)).toBe('/src/baz.ts')
  })

  it('extracts and truncates Bash command at 60 chars', () => {
    const longCommand = 'a'.repeat(80)
    const block = makeToolUseBlock({ toolName: 'Bash', input: { command: longCommand } })
    expect(getToolTarget(block)).toBe('a'.repeat(60) + '...')
  })

  it('does not truncate short Bash command', () => {
    const block = makeToolUseBlock({ toolName: 'Bash', input: { command: 'ls -la' } })
    expect(getToolTarget(block)).toBe('ls -la')
  })

  it('extracts pattern for Grep', () => {
    const block = makeToolUseBlock({ toolName: 'Grep', input: { pattern: 'TODO' } })
    expect(getToolTarget(block)).toBe('TODO')
  })

  it('extracts pattern for Glob', () => {
    const block = makeToolUseBlock({ toolName: 'Glob', input: { pattern: '**/*.ts' } })
    expect(getToolTarget(block)).toBe('**/*.ts')
  })

  it('falls back to first string value for unknown tool', () => {
    const block = makeToolUseBlock({
      toolName: 'CustomTool',
      input: { url: 'https://example.com', count: 5 },
    })
    expect(getToolTarget(block)).toBe('https://example.com')
  })

  it('falls back to toolName when input has no string values', () => {
    const block = makeToolUseBlock({ toolName: 'CustomTool', input: { count: 5, flag: true } })
    expect(getToolTarget(block)).toBe('CustomTool')
  })

  it('falls back to toolName when input is null', () => {
    const block = makeToolUseBlock({ toolName: 'Read', input: null })
    expect(getToolTarget(block)).toBe('Read')
  })

  it('falls back to toolName when file_path is missing', () => {
    const block = makeToolUseBlock({ toolName: 'Read', input: { other: 'stuff' } })
    expect(getToolTarget(block)).toBe('Read')
  })
})

// ---------------------------------------------------------------------------
// isToolFailed / FAILURE_PREDICATES
// ---------------------------------------------------------------------------

describe('isToolFailed', () => {
  it('returns false for null result (incomplete)', () => {
    const block = makeToolUseBlock({ result: null })
    expect(isToolFailed(block)).toBe(false)
  })

  it('returns false for clean result', () => {
    const block = makeToolUseBlock({ result: 'all good, no issues' })
    expect(isToolFailed(block)).toBe(false)
  })

  it('detects "error" keyword (case-insensitive) in first 200 chars', () => {
    const block = makeToolUseBlock({ result: 'Error: file not found' })
    expect(isToolFailed(block)).toBe(true)
  })

  it('detects non-zero exit code', () => {
    const block = makeToolUseBlock({ result: 'Process exited with exit code 1' })
    expect(isToolFailed(block)).toBe(true)
  })

  it('detects "FAILED" keyword', () => {
    const block = makeToolUseBlock({ result: 'Build FAILED with 3 errors' })
    expect(isToolFailed(block)).toBe(true)
  })

  it('detects "ENOENT"', () => {
    const block = makeToolUseBlock({ result: 'ENOENT: no such file or directory' })
    expect(isToolFailed(block)).toBe(true)
  })

  it('detects "Permission denied"', () => {
    const block = makeToolUseBlock({ result: 'Permission denied (publickey)' })
    expect(isToolFailed(block)).toBe(true)
  })

  it('detects Rust compiler error pattern "error[E"', () => {
    const block = makeToolUseBlock({ result: 'error[E0308]: mismatched types' })
    expect(isToolFailed(block)).toBe(true)
  })

  it('detects object with is_error: true', () => {
    const block = makeToolUseBlock({ result: { is_error: true, message: 'oops' } })
    expect(isToolFailed(block)).toBe(true)
  })

  it('detects object with error property', () => {
    const block = makeToolUseBlock({ result: { error: 'something broke' } })
    expect(isToolFailed(block)).toBe(true)
  })

  it('returns false for object without error properties', () => {
    const block = makeToolUseBlock({ result: { data: 'fine', status: 'ok' } })
    expect(isToolFailed(block)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// analyzeResult
// ---------------------------------------------------------------------------

describe('analyzeResult', () => {
  it('returns isSingleLine for single-line result', () => {
    const block = makeToolUseBlock({ result: 'one line' })
    const analysis = analyzeResult(block)
    expect(analysis.isSingleLine).toBe(true)
    expect(analysis.needsTruncation).toBe(false)
    expect(analysis.lineCount).toBe(1)
    expect(analysis.displayText).toBe('one line')
  })

  it('does not truncate result at exactly TRUNCATION_THRESHOLD lines', () => {
    const lines = Array.from({ length: TRUNCATION_THRESHOLD }, (_, i) => `line ${i + 1}`)
    const block = makeToolUseBlock({ result: lines.join('\n') })
    const analysis = analyzeResult(block)
    expect(analysis.needsTruncation).toBe(false)
    expect(analysis.lineCount).toBe(TRUNCATION_THRESHOLD)
  })

  it('truncates result beyond TRUNCATION_THRESHOLD lines', () => {
    const lines = Array.from({ length: TRUNCATION_THRESHOLD + 1 }, (_, i) => `line ${i + 1}`)
    const block = makeToolUseBlock({ result: lines.join('\n') })
    const analysis = analyzeResult(block)
    expect(analysis.needsTruncation).toBe(true)
    expect(analysis.lineCount).toBe(TRUNCATION_THRESHOLD + 1)
  })

  it('returns empty displayText and lineCount 0 for null result (incomplete)', () => {
    const block = makeToolUseBlock({ result: null })
    const analysis = analyzeResult(block)
    expect(analysis.displayText).toBe('')
    expect(analysis.lineCount).toBe(0)
    expect(analysis.isSingleLine).toBe(false)
    expect(analysis.needsTruncation).toBe(false)
  })

  it('JSON-stringifies non-string results', () => {
    const block = makeToolUseBlock({ result: { key: 'value' } })
    const analysis = analyzeResult(block)
    expect(analysis.displayText).toContain('"key"')
    expect(analysis.displayText).toContain('"value"')
  })
})

// ---------------------------------------------------------------------------
// analyzeTool — incomplete derivation
// ---------------------------------------------------------------------------

describe('analyzeTool — incomplete', () => {
  it('marks a null result as incomplete (interrupted tool call)', () => {
    const tool = analyzed({ result: null })
    expect(tool.incomplete).toBe(true)
    expect(tool.failed).toBe(false)
  })

  it('marks a recorded result as not incomplete', () => {
    const tool = analyzed({ result: 'done' })
    expect(tool.incomplete).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// generateGroupSummary
// ---------------------------------------------------------------------------

describe('generateGroupSummary', () => {
  it('generates summary for single verb type', () => {
    const tools = [
      analyzed({ toolName: 'Read', toolId: 't1' }),
      analyzed({ toolName: 'Read', toolId: 't2' }),
      analyzed({ toolName: 'Read', toolId: 't3' }),
    ]
    expect(generateGroupSummary(tools)).toBe('Read 3 files')
  })

  it('generates summary for mixed verbs', () => {
    const tools = [
      analyzed({ toolName: 'Read', toolId: 't1' }),
      analyzed({ toolName: 'Read', toolId: 't2' }),
      analyzed({ toolName: 'Edit', toolId: 't3' }),
      analyzed({ toolName: 'Bash', toolId: 't4' }),
    ]
    expect(generateGroupSummary(tools)).toBe('Read 2 files, edited 1 file, ran 1 command')
  })

  it('uses singular noun for count of 1', () => {
    const tools = [analyzed({ toolName: 'Read', toolId: 't1' })]
    expect(generateGroupSummary(tools)).toBe('Read 1 file')
  })

  it('pluralizes nouns for count > 1', () => {
    const tools = [
      analyzed({ toolName: 'Bash', toolId: 't1' }),
      analyzed({ toolName: 'Bash', toolId: 't2' }),
      analyzed({ toolName: 'Bash', toolId: 't3' }),
    ]
    expect(generateGroupSummary(tools)).toBe('Ran 3 commands')
  })

  it('uses "pattern" noun for Grep/Glob', () => {
    const tools = [
      analyzed({ toolName: 'Grep', toolId: 't1' }),
      analyzed({ toolName: 'Glob', toolId: 't2' }),
    ]
    // Grep is "searched", Glob is "globbed" — both map to "pattern"
    expect(generateGroupSummary(tools)).toBe('Searched 1 pattern, globbed 1 pattern')
  })

  it('capitalizes only the first verb', () => {
    const tools = [
      analyzed({ toolName: 'Edit', toolId: 't1' }),
      analyzed({ toolName: 'Read', toolId: 't2' }),
    ]
    const summary = generateGroupSummary(tools)
    expect(summary).toMatch(/^Edited/)
    expect(summary).toContain(', read')
  })
})

// ---------------------------------------------------------------------------
// generateTurnSummary
// ---------------------------------------------------------------------------

describe('generateTurnSummary', () => {
  it('returns null for 0 tool blocks', () => {
    const blocks: ContentBlock[] = [makeTextBlock()]
    expect(generateTurnSummary(blocks)).toBeNull()
  })

  it('returns null for 1 tool block', () => {
    const blocks: ContentBlock[] = [makeToolUseBlock()]
    expect(generateTurnSummary(blocks)).toBeNull()
  })

  it('returns summary string for 2+ tool blocks', () => {
    const blocks: ContentBlock[] = [
      makeToolUseBlock({ toolName: 'Read', toolId: 't1' }),
      makeToolUseBlock({ toolName: 'Edit', toolId: 't2' }),
    ]
    const result = generateTurnSummary(blocks)
    expect(result).toBe('Read 1 file, edited 1 file')
  })

  it('excludes task tools from count', () => {
    const blocks: ContentBlock[] = [
      makeToolUseBlock({ toolName: 'Read', toolId: 't1' }),
      makeToolUseBlock({ toolName: 'TaskCreate', toolId: 't2', input: { subject: 'test' } }),
      makeToolUseBlock({ toolName: 'Edit', toolId: 't3' }),
    ]
    // Only Read + Edit = 2 non-task tools
    const result = generateTurnSummary(blocks)
    expect(result).toBe('Read 1 file, edited 1 file')
  })

  it('returns null when only task tools present', () => {
    const blocks: ContentBlock[] = [
      makeToolUseBlock({ toolName: 'TaskCreate', toolId: 't1', input: { subject: 'a' } }),
      makeToolUseBlock({ toolName: 'TaskUpdate', toolId: 't2', input: { taskId: '1' } }),
    ]
    expect(generateTurnSummary(blocks)).toBeNull()
  })

  it('counts mixed tool types correctly', () => {
    const blocks: ContentBlock[] = [
      makeTextBlock(),
      makeToolUseBlock({ toolName: 'Read', toolId: 't1' }),
      makeToolUseBlock({ toolName: 'Read', toolId: 't2' }),
      makeToolUseBlock({ toolName: 'Bash', toolId: 't3' }),
      makeThinkingBlock(),
      makeToolUseBlock({ toolName: 'Write', toolId: 't4' }),
    ]
    const result = generateTurnSummary(blocks)
    expect(result).toBe('Read 2 files, ran 1 command, wrote 1 file')
  })
})
