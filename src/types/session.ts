import type { Ref } from 'vue'

import type { SessionMeta } from './browser'
import type { ChatMessage } from './chat'

/** Options for creating a SessionController. */
export interface ControllerOptions {
  projectId: string
  configDir: string
  workingDirectory: string
  sessionId?: string | null
  sessionMeta?: SessionMeta | null
}

/** Public API surface of a SessionController instance. */
export interface SessionControllerInterface {
  // Identity (readonly after construction)
  readonly tabId: string
  readonly projectId: string
  readonly configDir: string
  readonly workingDirectory: string

  // Session identity
  readonly sessionId: Ref<string | null>

  // Messages
  readonly messages: Ref<ChatMessage[]>
  readonly previewLoaded: Ref<boolean>

  // Pagination
  readonly hasMoreMessages: Ref<boolean>
  readonly isLoadingOlder: Ref<boolean>
  readonly totalMessageCount: Ref<number>
  readonly loadOlderError: Ref<string | null>

  // Scroll
  readonly scrollPosition: Ref<number>

  // Methods
  loadPreview(sessionMeta: SessionMeta): Promise<void>
  loadOlderMessages(): Promise<void>
  pin(): void
  dispose(): void
}
