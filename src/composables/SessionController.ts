import { ref } from 'vue'

import { createLogger } from '@/utils/logger'
import { invokeLoadSessionPage } from '@/ipc/browser'

import type { Ref } from 'vue'
import type { ChatMessage, ContentBlock, ToolUseBlock } from '@/types/chat'
import type { SessionMeta, SessionMessage } from '@/types/browser'
import type { ControllerOptions, SessionControllerInterface } from '@/types/session'

const log = createLogger('composables:SessionController')

/** Number of raw SessionMessages per pagination chunk. Sized to account
 *  for message coalescing — 50 raw messages often coalesce to ~8 visible
 *  ChatMessages, so 200 ensures the viewport fills on initial load. */
const PAGE_SIZE = 200

/** Max pages the IntersectionObserver can auto-load before requiring
 *  manual scroll. Prevents runaway loading on huge sessions. */
const MAX_AUTO_LOAD_PAGES = 5

/**
 * Per-tab reactive controller owning the historical preview state for a
 * single Claude Code session.
 *
 * Plain TypeScript class (not a composable) — instantiated by the
 * `useSessionControllers` registry. Owns identity, preview messages,
 * pagination, and scroll position (amended ADR-014 scope: the JSONL
 * preview transform and tab/preview lifecycle; no execution state).
 */
export class SessionController implements SessionControllerInterface {
  // ---------------------------------------------------------------------------
  // Identity (readonly after construction)
  // ---------------------------------------------------------------------------

  readonly tabId: string
  readonly projectId: string
  readonly configDir: string
  readonly workingDirectory: string

  // ---------------------------------------------------------------------------
  // Session identity
  // ---------------------------------------------------------------------------

  readonly sessionId: Ref<string | null>

  // ---------------------------------------------------------------------------
  // Messages
  // ---------------------------------------------------------------------------

  readonly messages: Ref<ChatMessage[]>
  readonly previewLoaded: Ref<boolean>

  // ---------------------------------------------------------------------------
  // Scroll
  // ---------------------------------------------------------------------------

  readonly scrollPosition: Ref<number>

  // ---------------------------------------------------------------------------
  // Pagination
  // ---------------------------------------------------------------------------

  readonly hasMoreMessages: Ref<boolean>
  readonly isLoadingOlder: Ref<boolean>
  readonly totalMessageCount: Ref<number>
  readonly loadOlderError: Ref<string | null>

  // ---------------------------------------------------------------------------
  // Internal state
  // ---------------------------------------------------------------------------

  /** Auto-incrementing message ID counter, scoped to this controller. */
  private nextMessageId = 0

  /** Tracks how many messages from the tail have been loaded so far. */
  private currentOffset = 0

  /** How many pages the observer has auto-loaded without user pause. */
  private autoLoadCount = 0
  /** Timestamp of the last successful older-messages load. */
  private lastLoadTime = 0

  /** Stored from SessionMeta on first loadPreview call, needed for loadOlderMessages. */
  private sessionFilePath: string | null = null

  constructor(tabId: string, options: ControllerOptions) {
    this.tabId = tabId
    this.projectId = options.projectId
    this.configDir = options.configDir
    this.workingDirectory = options.workingDirectory

    // Session identity — may be known at construction (reopening existing session)
    this.sessionId = ref(options.sessionId ?? null)

    // Messages
    this.messages = ref([])
    this.previewLoaded = ref(false)

    // Scroll — Infinity means "scroll to bottom" for new sessions
    this.scrollPosition = ref(Number.POSITIVE_INFINITY)

    // Pagination
    this.hasMoreMessages = ref(false)
    this.isLoadingOlder = ref(false)
    this.totalMessageCount = ref(0)
    this.loadOlderError = ref(null)

    log.info('controller created', {
      tabId,
      projectId: options.projectId,
      sessionId: options.sessionId ?? null,
    })
  }

  // ---------------------------------------------------------------------------
  // Message ID generation
  // ---------------------------------------------------------------------------

  /** Generate a unique message ID scoped to this controller instance. */
  generateMessageId(): string {
    return `ctrl-${this.tabId.slice(0, 8)}-${++this.nextMessageId}`
  }

  // ---------------------------------------------------------------------------
  // Preview loading
  // ---------------------------------------------------------------------------

  /**
   * Transform backend `SessionMessage[]` into `ChatMessage[]` for the chat thread.
   *
   * Handles the mapping from the session browser's data model to the shared
   * chat rendering model. Attaches `ToolResult` blocks to their matching
   * `ToolUseBlock` entries.
   */
  private transformSessionMessages(messages: SessionMessage[]): ChatMessage[] {
    const result: ChatMessage[] = []
    const toolUseMap = new Map<string, ToolUseBlock>()

    for (const msg of messages) {
      const blocks: ContentBlock[] = []

      if (msg.content.type === 'Text') {
        blocks.push({ type: 'text', content: msg.content.data })
      } else if (msg.content.type === 'Blocks') {
        for (const block of msg.content.data) {
          switch (block.block_type) {
            case 'Text':
              blocks.push({ type: 'text', content: block.text })
              break
            case 'Thinking':
              blocks.push({ type: 'thinking', content: block.thinking })
              break
            case 'ToolUse': {
              const toolBlock: ToolUseBlock = {
                type: 'tool-use',
                toolName: block.name,
                toolId: block.id,
                input: block.input,
                result: null,
              }
              blocks.push(toolBlock)
              toolUseMap.set(block.id, toolBlock)
              break
            }
            case 'ToolResult': {
              const matchingTool = toolUseMap.get(block.tool_use_id)
              if (matchingTool) {
                matchingTool.result = block.is_error ? { error: block.content } : block.content
              }
              break
            }
          }
        }
      }

      if (blocks.length > 0) {
        // Coalesce consecutive assistant messages into a single ChatMessage.
        // Claude Code's JSONL format creates a separate message per API call,
        // but the UI should present an entire assistant "turn" (potentially
        // spanning multiple API calls with tool use loops) as one message
        // so that tool grouping and density collapse work correctly.
        const prev = result[result.length - 1]
        if (prev && prev.role === 'assistant' && msg.message_type === 'assistant') {
          prev.blocks.push(...blocks)
          // Keep the latest timestamp
          if (msg.timestamp) {
            prev.timestamp = new Date(msg.timestamp).getTime()
          }
        } else {
          result.push({
            id: msg.uuid,
            role: msg.message_type,
            blocks,
            timestamp: msg.timestamp ? new Date(msg.timestamp).getTime() : null,
            attachments:
              msg.attachments && msg.attachments.length > 0 ? msg.attachments : undefined,
          })
        }
      }
    }

    return result
  }

  /**
   * Load historical messages from a session's JSONL file.
   *
   * Fetches the most recent page of messages via the paginated IPC,
   * transforms into ChatMessage format, and sets them as the
   * preview messages.
   */
  async loadPreview(sessionMeta: SessionMeta): Promise<void> {
    const sessionId = sessionMeta.id
    this.sessionFilePath = sessionMeta.file_path

    try {
      const page = await invokeLoadSessionPage(sessionId, sessionMeta.file_path, 0, PAGE_SIZE)
      const chatMessages = this.transformSessionMessages(page.messages)

      // Pagination state
      this.totalMessageCount.value = page.total_count
      this.currentOffset = page.messages.length
      this.hasMoreMessages.value = page.has_more

      this.messages.value = chatMessages
      this.previewLoaded.value = true

      log.info('loadPreview: loaded session preview (paginated)', {
        tabId: this.tabId,
        sessionId,
        messageCount: chatMessages.length,
        totalCount: page.total_count,
        hasMore: page.has_more,
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.error('loadPreview: failed to load session preview', {
        tabId: this.tabId,
        sessionId,
        error: message,
      })
    }
  }

  /**
   * Load the next chunk of older messages and prepend them.
   *
   * No-op if there are no more messages or a load is already in flight.
   * Errors are captured in `loadOlderError` — the method never throws.
   */
  async loadOlderMessages(): Promise<void> {
    if (!this.hasMoreMessages.value || this.isLoadingOlder.value) {
      return
    }

    // Prevent runaway auto-loading. The observer can fire rapidly when
    // coalesced messages don't fill the viewport. Reset the counter if
    // the user paused (>1s since last load = deliberate scroll action).
    const now = Date.now()
    if (now - this.lastLoadTime > 1000) {
      this.autoLoadCount = 0
    }
    if (this.autoLoadCount >= MAX_AUTO_LOAD_PAGES) {
      return
    }

    const sessionId = this.sessionId.value
    const filePath = this.sessionFilePath
    if (!sessionId || !filePath) {
      log.warn('loadOlderMessages: missing sessionId or filePath', {
        tabId: this.tabId,
      })
      return
    }

    this.isLoadingOlder.value = true
    this.loadOlderError.value = null

    try {
      const page = await invokeLoadSessionPage(sessionId, filePath, this.currentOffset, PAGE_SIZE)
      const olderChatMessages = this.transformSessionMessages(page.messages)

      // Prepend older messages before current messages
      this.messages.value = [...olderChatMessages, ...this.messages.value]
      this.currentOffset += page.messages.length
      this.hasMoreMessages.value = page.has_more
      this.autoLoadCount++
      this.lastLoadTime = Date.now()

      log.info('loadOlderMessages: loaded older chunk', {
        tabId: this.tabId,
        sessionId,
        chunkSize: page.messages.length,
        autoLoadCount: this.autoLoadCount,
        currentOffset: this.currentOffset,
        hasMore: page.has_more,
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      this.loadOlderError.value = message
      log.error('loadOlderMessages: failed to load older messages', {
        tabId: this.tabId,
        sessionId,
        error: message,
      })
    } finally {
      this.isLoadingOlder.value = false
    }
  }

  // ---------------------------------------------------------------------------
  // Utility methods
  // ---------------------------------------------------------------------------

  /**
   * Pin this controller's tab (mark it as non-replaceable).
   *
   * The actual tab pinning is handled by the workspace via the registry.
   * The controller signals intent — the registry updates the
   * TabEntry.pinned flag through useWorkspace.
   */
  pin(): void {
    log.info('pin: pinning tab', { tabId: this.tabId })
  }

  /**
   * Dispose this controller, resetting all reactive refs to initial values.
   */
  dispose(): void {
    log.info('dispose: cleaning up controller', {
      tabId: this.tabId,
      sessionId: this.sessionId.value,
    })

    this.sessionId.value = null
    this.messages.value = []
    this.previewLoaded.value = false
    this.scrollPosition.value = Number.POSITIVE_INFINITY
    this.nextMessageId = 0

    // Pagination state
    this.hasMoreMessages.value = false
    this.isLoadingOlder.value = false
    this.totalMessageCount.value = 0
    this.loadOlderError.value = null
    this.currentOffset = 0
    this.sessionFilePath = null
  }
}
