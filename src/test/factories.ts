import type {
  GroupRecord,
  ProjectRecord,
  SessionMeta,
  ConfigDirRecord,
  SessionPage,
  SessionMessage,
  ImageRef,
} from '@/types/browser'
import type { ExitInfo } from '@/types/generated'
import type { LayoutNode, PaneBinding, PaneRecord, SplitDirection } from '@/types/terminal'
import type { Command, DefaultBinding } from '@/types/command'
import type { TabEntry } from '@/types/workspace'
import type { SessionRowData } from '@/composables/useContentPanel'
import type { ControllerOptions } from '@/types/session'
import type {
  TextBlock,
  ThinkingBlock,
  ToolUseBlock,
  ErrorBlock,
  CompletedBlock,
} from '@/types/chat'
import { SessionController } from '@/composables/SessionController'

// ---------------------------------------------------------------------------
// Auto-incrementing ID counter for unique defaults
// ---------------------------------------------------------------------------

let _idCounter = 0

function nextId(prefix: string): string {
  _idCounter += 1
  return `${prefix}-${_idCounter}`
}

/** Reset the ID counter (useful in beforeEach blocks). */
export function resetFactoryIds(): void {
  _idCounter = 0
}

// ---------------------------------------------------------------------------
// Factories
// ---------------------------------------------------------------------------

/** Create a `GroupRecord` with sensible defaults. */
export function makeGroup(overrides: Partial<GroupRecord> = {}): GroupRecord {
  const id = overrides.id ?? nextId('group')
  return {
    id,
    name: overrides.name ?? `Group ${id}`,
    sort_order: overrides.sort_order ?? 0,
    collapsed: overrides.collapsed ?? false,
    icon: overrides.icon ?? null,
    initials: overrides.initials ?? null,
  }
}

/** Create a `ProjectRecord` with sensible defaults. */
export function makeProject(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  const id = overrides.id ?? nextId('proj')
  const path = overrides.path ?? `/home/user/${id}`
  return {
    id,
    path,
    canonical_path: overrides.canonical_path ?? path,
    slugs: overrides.slugs ?? [id],
    display_path: overrides.display_path ?? path,
    display_name: overrides.display_name ?? id,
    group_id: overrides.group_id ?? null,
    sort_order: overrides.sort_order ?? 0,
    tracked: overrides.tracked ?? true,
    config_dirs: overrides.config_dirs ?? [makeConfigDir({ project_slug: id })],
    created_at: overrides.created_at ?? '2026-01-01T00:00:00Z',
    updated_at: overrides.updated_at ?? '2026-01-01T00:00:00Z',
    last_seen_at: overrides.last_seen_at ?? '2026-01-01T00:00:00Z',
    hidden: overrides.hidden ?? false,
    archived: overrides.archived ?? false,
    sort_preference: overrides.sort_preference ?? 'recent',
    state: overrides.state ?? 'active',
  }
}

/** Create a `SessionMeta` with sensible defaults. */
export function makeSession(overrides: Partial<SessionMeta> = {}): SessionMeta {
  const id = overrides.id ?? nextId('sess')
  const projectId = overrides.project_id ?? 'proj-1'
  return {
    id,
    project_id: projectId,
    config_dir: overrides.config_dir ?? '/home/.claude',
    file_path: overrides.file_path ?? `/home/.claude/sessions/${id}.jsonl`,
    file_size: overrides.file_size ?? 1024,
    modified_at: overrides.modified_at ?? '2026-01-15T12:00:00Z',
    first_timestamp: overrides.first_timestamp ?? null,
    last_timestamp: overrides.last_timestamp ?? null,
    last_prompt: overrides.last_prompt ?? 'implement feature',
    model: overrides.model ?? 'claude-sonnet-4',
    git_branch: overrides.git_branch ?? 'master',
    message_count: overrides.message_count ?? 10,
    user_message_count: overrides.user_message_count ?? 5,
    assistant_message_count: overrides.assistant_message_count ?? 5,
    total_input_tokens: overrides.total_input_tokens ?? 1000,
    total_output_tokens: overrides.total_output_tokens ?? 500,
    total_cost_usd: overrides.total_cost_usd ?? null,
    slug: overrides.slug ?? null,
    custom_title: overrides.custom_title ?? null,
    todo_done_count: overrides.todo_done_count ?? null,
    todo_total_count: overrides.todo_total_count ?? null,
    todo_current_task: overrides.todo_current_task ?? null,
  }
}

/** Create a `SessionRowData` view model with sensible defaults. */
export function makeSessionRowData(overrides: Partial<SessionRowData> = {}): SessionRowData {
  const id = overrides.id ?? nextId('srow')
  return {
    id,
    sessionMeta: overrides.sessionMeta ?? makeSession({ id }),
    status: overrides.status ?? 'idle',
    title: overrides.title ?? `Test session ${id}`,
    codebaseName: overrides.codebaseName ?? 'test-codebase',
    codebaseId: overrides.codebaseId ?? `cb-test-${id}`,
    codebasePath: overrides.codebasePath ?? '/test/path',
    lensLabel: overrides.lensLabel ?? null,
    age: overrides.age ?? '1h',
    isDefault: overrides.isDefault ?? true,
  }
}

/** Create a `ConfigDirRecord` with sensible defaults. */
export function makeConfigDir(overrides: Partial<ConfigDirRecord> = {}): ConfigDirRecord {
  return {
    path: overrides.path ?? '/home/.claude',
    project_slug: overrides.project_slug ?? 'proj-default',
    is_default: overrides.is_default ?? true,
    account_uuid: overrides.account_uuid ?? null,
    template_id: overrides.template_id ?? null,
  }
}

/** Create a markdown-it Token-like object representing a fenced code block. */
export function makeCodeBlockToken(
  overrides: Partial<{
    type: string
    tag: string
    content: string
    info: string
    nesting: number
    attrs: null | [string, string][]
    map: null | [number, number]
    meta: unknown
    block: boolean
    hidden: boolean
    markup: string
    children: null | unknown[]
    level: number
  }> = {},
) {
  return {
    type: overrides.type ?? 'fence',
    tag: overrides.tag ?? 'code',
    content: overrides.content ?? '// code here',
    info: overrides.info ?? '',
    nesting: overrides.nesting ?? 0,
    attrs: overrides.attrs ?? null,
    map: overrides.map ?? null,
    meta: overrides.meta ?? null,
    block: overrides.block ?? true,
    hidden: overrides.hidden ?? false,
    markup: overrides.markup ?? '```',
    children: overrides.children ?? null,
    level: overrides.level ?? 0,
  }
}

/** Create a `TabEntry` with sensible defaults. Delegates to `makeSession()` for sessionMeta. */
export function makeTabEntry(overrides: Partial<TabEntry> = {}): TabEntry {
  const tabId = overrides.tabId ?? nextId('tab')
  const sessionMeta =
    overrides.sessionMeta ?? (overrides.sessionMeta === null ? null : makeSession())
  return {
    tabId,
    sessionId: overrides.sessionId ?? (sessionMeta ? sessionMeta.id : null),
    sessionMeta: sessionMeta ?? null,
    pinned: overrides.pinned ?? true,
  }
}

/** Create a `Command` with sensible defaults. */
export function makeCommand(overrides: Partial<Command> = {}): Command {
  const id = overrides.id ?? nextId('cmd')
  return {
    id,
    label: overrides.label ?? `Command ${id}`,
    group: overrides.group ?? 'General',
    when: overrides.when ?? [],
    handler: overrides.handler ?? (() => {}),
  }
}

/** Create a `DefaultBinding` with sensible defaults. */
export function makeDefaultBinding(overrides: Partial<DefaultBinding> = {}): DefaultBinding {
  return {
    key: overrides.key ?? 'Ctrl+KeyX',
    command: overrides.command ?? nextId('cmd'),
    when: overrides.when ?? [],
  }
}

// ---------------------------------------------------------------------------
// Session controller factories
// ---------------------------------------------------------------------------

/** Default controller options for testing. */
function defaultControllerOptions(overrides: Partial<ControllerOptions> = {}): ControllerOptions {
  return {
    projectId: overrides.projectId ?? 'proj-test',
    configDir: overrides.configDir ?? '/home/.claude',
    workingDirectory: overrides.workingDirectory ?? '/home/user/project',
    sessionId: overrides.sessionId ?? undefined,
    sessionMeta: overrides.sessionMeta ?? undefined,
  }
}

/**
 * Create a `SessionController` with sensible defaults.
 *
 * The caller is responsible for mocking the `@/ipc/browser` module
 * at the top of the test file via `vi.mock(...)`. This factory just creates the instance.
 */
export function makeSessionController(
  overrides: Partial<ControllerOptions> & { tabId?: string } = {},
): SessionController {
  const tabId = overrides.tabId ?? nextId('tab')
  const { tabId: _, ...optionOverrides } = overrides
  const options = defaultControllerOptions(optionOverrides)
  return new SessionController(tabId, options)
}

// ---------------------------------------------------------------------------
// Session page / message factories (pagination testing)
// ---------------------------------------------------------------------------

/** Create a `SessionPage` with sensible defaults. */
export function makeSessionPage(overrides: Partial<SessionPage> = {}): SessionPage {
  return {
    messages: overrides.messages ?? [],
    total_count: overrides.total_count ?? 0,
    offset: overrides.offset ?? 0,
    has_more: overrides.has_more ?? false,
  }
}

/**
 * Generate `count` `SessionMessage` objects with sequential UUIDs,
 * alternating user/assistant message types.
 */
export function makeSessionMessages(
  count: number,
  overrides: Partial<SessionMessage> = {},
): SessionMessage[] {
  return Array.from({ length: count }, (_, i) => {
    const isUser = i % 2 === 0
    const messageType = isUser ? 'user' : 'assistant'
    return {
      uuid: overrides.uuid ?? `msg-${i + 1}`,
      parent_uuid: overrides.parent_uuid ?? null,
      message_type: overrides.message_type ?? messageType,
      timestamp: overrides.timestamp ?? `2026-01-15T12:${String(i).padStart(2, '0')}:00Z`,
      session_id: overrides.session_id ?? 'sess-default',
      content:
        overrides.content ??
        (isUser
          ? { type: 'Text' as const, data: `User message ${i + 1}` }
          : {
              type: 'Blocks' as const,
              data: [{ block_type: 'Text' as const, text: `Assistant message ${i + 1}` }],
            }),
      model: overrides.model ?? (isUser ? null : 'claude-sonnet-4'),
      git_branch: overrides.git_branch ?? null,
      is_sidechain: overrides.is_sidechain ?? false,
    }
  })
}

// ---------------------------------------------------------------------------
// AnalyzedTool factories (for density component tests)
// ---------------------------------------------------------------------------

import type { AnalyzedTool, ResultAnalysis } from '@/utils/chatDensity'

/** Create a `ResultAnalysis` with sensible defaults. */
export function makeResultAnalysis(overrides: Partial<ResultAnalysis> = {}): ResultAnalysis {
  return {
    lineCount: overrides.lineCount ?? 1,
    needsTruncation: overrides.needsTruncation ?? false,
    isSingleLine: overrides.isSingleLine ?? true,
    displayText: overrides.displayText ?? 'file contents here',
  }
}

/** Create an `AnalyzedTool` with sensible defaults for a completed, successful tool. */
export function makeAnalyzedTool(overrides: Partial<AnalyzedTool> = {}): AnalyzedTool {
  return {
    block: overrides.block ?? makeToolUseBlock(),
    verb: overrides.verb ?? 'Read',
    target: overrides.target ?? '/src/main.ts',
    failed: overrides.failed ?? false,
    incomplete: overrides.incomplete ?? false,
    result: overrides.result ?? makeResultAnalysis(),
    narration: overrides.narration ?? null,
  }
}

/** Create an `AnalyzedTool` representing a failed tool. */
export function makeFailedTool(overrides: Partial<AnalyzedTool> = {}): AnalyzedTool {
  return makeAnalyzedTool({
    verb: 'Ran',
    target: 'npm test',
    failed: true,
    incomplete: false,
    block: makeToolUseBlock({
      toolName: 'Bash',
      input: { command: 'npm test' },
      result: 'Error: test failed',
    }),
    result: makeResultAnalysis({
      displayText: 'Error: test failed',
      isSingleLine: false,
      lineCount: 3,
    }),
    ...overrides,
  })
}

/** Create an `AnalyzedTool` representing an incomplete (interrupted) tool:
 *  the historical transcript recorded the tool call but no result. */
export function makeIncompleteTool(overrides: Partial<AnalyzedTool> = {}): AnalyzedTool {
  return makeAnalyzedTool({
    verb: 'Read',
    target: '/src/index.ts',
    incomplete: true,
    block: makeToolUseBlock({ result: null }),
    result: makeResultAnalysis({ displayText: '', lineCount: 0, isSingleLine: false }),
    ...overrides,
  })
}

// ---------------------------------------------------------------------------
// ContentBlock factories (for chatDensity and component tests)
// ---------------------------------------------------------------------------

/** Create a `TextBlock` with sensible defaults. */
export function makeTextBlock(overrides: Partial<TextBlock> = {}): TextBlock {
  return {
    type: 'text',
    content: overrides.content ?? 'Hello world',
  }
}

/** Create a `ThinkingBlock` with sensible defaults. */
export function makeThinkingBlock(overrides: Partial<ThinkingBlock> = {}): ThinkingBlock {
  return {
    type: 'thinking',
    content: overrides.content ?? 'Let me think about this...',
  }
}

/** Create a `ToolUseBlock` with sensible defaults. */
export function makeToolUseBlock(overrides: Partial<ToolUseBlock> = {}): ToolUseBlock {
  return {
    type: 'tool-use',
    toolName: overrides.toolName ?? 'Read',
    toolId: overrides.toolId ?? nextId('tool'),
    input: 'input' in overrides ? overrides.input : { file_path: '/src/main.ts' },
    result: overrides.result !== undefined ? overrides.result : 'file contents here',
  }
}

/** Create an `ErrorBlock` with sensible defaults. */
export function makeErrorBlock(overrides: Partial<ErrorBlock> = {}): ErrorBlock {
  return {
    type: 'error',
    severity: overrides.severity ?? 'failed',
    message: overrides.message ?? 'Something went wrong',
  }
}

/** Create a `CompletedBlock` with sensible defaults. */
export function makeCompletedBlock(overrides: Partial<CompletedBlock> = {}): CompletedBlock {
  return {
    type: 'completed',
    result: overrides.result !== undefined ? overrides.result : 'success',
    costUsd: overrides.costUsd !== undefined ? overrides.costUsd : 0.05,
    durationMs: overrides.durationMs !== undefined ? overrides.durationMs : 1500,
    numTurns: overrides.numTurns !== undefined ? overrides.numTurns : 1,
    usage: overrides.usage !== undefined ? overrides.usage : { inputTokens: 100, outputTokens: 50 },
  }
}

// ---------------------------------------------------------------------------
// Historical image factories
// ---------------------------------------------------------------------------

/** Create an `ImageRef` with sensible defaults. */
export function makeImageRef(overrides: Partial<ImageRef> = {}): ImageRef {
  const path = overrides.path ?? `/home/user/images/${nextId('img')}.png`
  return {
    path,
    display_name: overrides.display_name !== undefined ? overrides.display_name : 'screenshot.png',
  }
}

// ---------------------------------------------------------------------------
// Terminal grid factories (design Test Helpers table)
// ---------------------------------------------------------------------------

/** Create a `PaneBinding` with sensible defaults (null configDir/resume/model). */
export function makePaneBinding(overrides: Partial<PaneBinding> = {}): PaneBinding {
  return {
    projectPath: 'C:/dev/claudius',
    configDir: null,
    resumeSessionId: null,
    model: null,
    ...overrides,
  }
}

/** Create a `PaneRecord` with sensible defaults (a running, webgl-less pane). */
export function makePaneRecord(overrides: Partial<PaneRecord> = {}): PaneRecord {
  const leafId = overrides.leafId ?? nextId('leaf')
  return {
    leafId,
    paneId: 'paneId' in overrides ? (overrides.paneId ?? null) : null,
    status: overrides.status ?? 'running',
    binding: overrides.binding ?? makePaneBinding(),
    projectName: overrides.projectName ?? 'claudius',
    exitCode: 'exitCode' in overrides ? (overrides.exitCode ?? null) : null,
    errorMessage: 'errorMessage' in overrides ? (overrides.errorMessage ?? null) : null,
    rendererMode: overrides.rendererMode ?? 'dom',
    cwdMissing: overrides.cwdMissing ?? false,
  }
}

/**
 * Compact split-tree spec for {@link makeLayoutTree}: a string is a leaf id,
 * an array is a split node `[direction, ...children]`.
 *
 * Example: `['row', 'a', ['column', 'b', 'c']]`
 */
export type LayoutTreeShape = string | [SplitDirection, ...LayoutTreeShape[]]

/**
 * Build a live layout tree (plus matching pane records) from a compact shape.
 *
 * Sizes are distributed evenly per split. Every string leaf id gets a
 * `makePaneRecord({ leafId })` entry so the result can seed `useTerminalStore`
 * directly (`store.root` + `store.panes`).
 */
export function makeLayoutTree(shape: LayoutTreeShape): {
  root: LayoutNode
  panes: Map<string, PaneRecord>
} {
  const panes = new Map<string, PaneRecord>()

  function build(node: LayoutTreeShape): LayoutNode {
    if (typeof node === 'string') {
      panes.set(node, makePaneRecord({ leafId: node }))
      return { type: 'leaf', leafId: node }
    }
    const [direction, ...childShapes] = node
    const children = childShapes.map(build)
    return {
      type: 'split',
      nodeId: nextId('node'),
      direction,
      sizes: children.map(() => 100 / children.length),
      children,
    }
  }

  return { root: build(shape), panes }
}

/** Create an `ExitInfo` payload. Pass `exit_code: null` for signal/unknown exits. */
export function makeExitInfo(overrides: Partial<ExitInfo> = {}): ExitInfo {
  return {
    pane_id: overrides.pane_id ?? nextId('pane'),
    exit_code: overrides.exit_code !== undefined ? overrides.exit_code : 0,
  }
}

/** Disposable handle shape mirrored from xterm's `IDisposable`. */
interface MockDisposable {
  dispose(): void
}

/**
 * Hand-written xterm `Terminal` double (kept deliberately minimal per the
 * design's mock-drift risk). Cast with `as unknown as Terminal` at use sites.
 *
 * Write callbacks are DEFERRED by default: `write(data, cb)` queues `cb`
 * until `flushNextWrite()`/`flushWrites()` runs, giving tests control over
 * flow-control accounting timing. Set `autoFlushWrites = true` to run each
 * callback synchronously instead.
 */
export interface MockTerminal {
  // xterm surface consumed by the terminal modules
  cols: number
  rows: number
  options: Record<string, unknown>
  textarea: HTMLTextAreaElement | undefined
  open(parent: HTMLElement): void
  loadAddon(addon: unknown): void
  write(data: string | Uint8Array, callback?: () => void): void
  reset(): void
  dispose(): void
  focus(): void
  hasSelection(): boolean
  getSelection(): string
  onData(handler: (data: string) => void): MockDisposable
  onBinary(handler: (data: string) => void): MockDisposable
  attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean): void

  // Test introspection
  openedInto: HTMLElement | null
  loadedAddons: unknown[]
  writes: (string | Uint8Array)[]
  resetCount: number
  disposeCount: number
  focusCount: number
  /** Backs `hasSelection()`/`getSelection()`. Set directly in tests. */
  selection: string
  /** When true, write callbacks run synchronously instead of queueing. */
  autoFlushWrites: boolean
  /** Number of queued (unflushed) write callbacks. */
  readonly pendingWriteCallbacks: number

  // Test controls
  /** Fires the captured `onData` handlers (keyboard/paste input path). */
  emitData(data: string): void
  /** Fires the captured `onBinary` handlers (legacy mouse-protocol path). */
  emitBinary(data: string): void
  /** Runs the captured custom key handler; returns true when none is set. */
  dispatchKeyEvent(event: KeyboardEvent): boolean
  /** Runs the oldest queued write callback. Returns false when none queued. */
  flushNextWrite(): boolean
  /** Runs every queued write callback in order. */
  flushWrites(): void
}

/** Create a {@link MockTerminal}. Override `cols`/`rows` for fit-derived dims. */
export function createMockTerminal(
  overrides: Partial<Pick<MockTerminal, 'cols' | 'rows'>> = {},
): MockTerminal {
  const dataHandlers: ((data: string) => void)[] = []
  const binaryHandlers: ((data: string) => void)[] = []
  const writeCallbacks: (() => void)[] = []
  let customKeyHandler: ((event: KeyboardEvent) => boolean) | null = null

  const term: MockTerminal = {
    cols: overrides.cols ?? 80,
    rows: overrides.rows ?? 24,
    options: {},
    textarea: document.createElement('textarea'),

    openedInto: null,
    loadedAddons: [],
    writes: [],
    resetCount: 0,
    disposeCount: 0,
    focusCount: 0,
    selection: '',
    autoFlushWrites: false,
    get pendingWriteCallbacks() {
      return writeCallbacks.length
    },

    open(parent: HTMLElement): void {
      term.openedInto = parent
    },
    loadAddon(addon: unknown): void {
      term.loadedAddons.push(addon)
    },
    write(data: string | Uint8Array, callback?: () => void): void {
      term.writes.push(data)
      if (callback === undefined) return
      if (term.autoFlushWrites) {
        callback()
      } else {
        writeCallbacks.push(callback)
      }
    },
    reset(): void {
      term.resetCount += 1
    },
    dispose(): void {
      term.disposeCount += 1
    },
    focus(): void {
      term.focusCount += 1
      term.textarea?.focus()
    },
    hasSelection(): boolean {
      return term.selection.length > 0
    },
    getSelection(): string {
      return term.selection
    },
    onData(handler: (data: string) => void): MockDisposable {
      dataHandlers.push(handler)
      return {
        dispose: () => {
          const index = dataHandlers.indexOf(handler)
          if (index !== -1) dataHandlers.splice(index, 1)
        },
      }
    },
    onBinary(handler: (data: string) => void): MockDisposable {
      binaryHandlers.push(handler)
      return {
        dispose: () => {
          const index = binaryHandlers.indexOf(handler)
          if (index !== -1) binaryHandlers.splice(index, 1)
        },
      }
    },
    attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean): void {
      customKeyHandler = handler
    },

    emitData(data: string): void {
      for (const handler of [...dataHandlers]) handler(data)
    },
    emitBinary(data: string): void {
      for (const handler of [...binaryHandlers]) handler(data)
    },
    dispatchKeyEvent(event: KeyboardEvent): boolean {
      return customKeyHandler === null ? true : customKeyHandler(event)
    },
    flushNextWrite(): boolean {
      const callback = writeCallbacks.shift()
      if (callback === undefined) return false
      callback()
      return true
    },
    flushWrites(): void {
      while (term.flushNextWrite()) {
        // drain in order
      }
    },
  }

  return term
}

/**
 * Pushable stand-in for the Tauri `Channel`: assign or capture `onmessage`,
 * then `push()` payloads through it. Pushes before a handler is set are
 * recorded in `messages` but not delivered (matching a dead channel).
 */
export interface MockChannel<T = ArrayBuffer> {
  onmessage: ((data: T) => void) | null
  /** Every payload ever pushed, delivered or not. */
  messages: T[]
  push(data: T): void
}

/** Create a {@link MockChannel}. */
export function createMockChannel<T = ArrayBuffer>(): MockChannel<T> {
  const channel: MockChannel<T> = {
    onmessage: null,
    messages: [],
    push(data: T): void {
      channel.messages.push(data)
      channel.onmessage?.(data)
    },
  }
  return channel
}

/** One captured `ResizeObserver` construction from {@link stubResizeObserver}. */
export interface ResizeObserverRecord {
  instance: ResizeObserver
  callback: ResizeObserverCallback
  observed: Element[]
  disconnected: boolean
}

/** Handle returned by {@link stubResizeObserver}. */
export interface ResizeObserverStub {
  /** Every observer constructed since the stub was installed. */
  observers: ResizeObserverRecord[]
  /**
   * Fires an observer's callback with one synthetic entry of the given
   * content-rect size. Targets the most recently constructed observer unless
   * `observerIndex` is given; the entry's target is the last observed element.
   */
  fire(size: { width: number; height: number }, observerIndex?: number): void
  /** Restores the previous global `ResizeObserver`. */
  restore(): void
}

/**
 * Installs a global `ResizeObserver` stub that captures callbacks for manual
 * firing (jsdom has no ResizeObserver). Call `restore()` in cleanup.
 */
export function stubResizeObserver(): ResizeObserverStub {
  const observers: ResizeObserverRecord[] = []
  const globalRef = globalThis as { ResizeObserver?: typeof ResizeObserver }
  const previous = globalRef.ResizeObserver

  class StubResizeObserver {
    private readonly record: ResizeObserverRecord

    constructor(callback: ResizeObserverCallback) {
      this.record = {
        instance: this as unknown as ResizeObserver,
        callback,
        observed: [],
        disconnected: false,
      }
      observers.push(this.record)
    }

    observe(target: Element): void {
      this.record.disconnected = false
      if (!this.record.observed.includes(target)) this.record.observed.push(target)
    }

    unobserve(target: Element): void {
      const index = this.record.observed.indexOf(target)
      if (index !== -1) this.record.observed.splice(index, 1)
    }

    disconnect(): void {
      this.record.disconnected = true
      this.record.observed.length = 0
    }
  }

  globalRef.ResizeObserver = StubResizeObserver as unknown as typeof ResizeObserver

  function fire(
    size: { width: number; height: number },
    observerIndex = observers.length - 1,
  ): void {
    const record = observers[observerIndex]
    if (record === undefined) {
      throw new Error('stubResizeObserver.fire: no ResizeObserver constructed yet')
    }
    const target = record.observed[record.observed.length - 1] ?? document.createElement('div')
    const contentRect = {
      width: size.width,
      height: size.height,
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: size.width,
      bottom: size.height,
      toJSON: () => ({}),
    } as DOMRectReadOnly
    const entry = {
      target,
      contentRect,
      borderBoxSize: [],
      contentBoxSize: [],
      devicePixelContentBoxSize: [],
    } as unknown as ResizeObserverEntry
    record.callback([entry], record.instance)
  }

  function restore(): void {
    if (previous === undefined) {
      Reflect.deleteProperty(globalRef, 'ResizeObserver')
    } else {
      globalRef.ResizeObserver = previous
    }
  }

  return { observers, fire, restore }
}
