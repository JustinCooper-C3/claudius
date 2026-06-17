import type { SessionMeta } from './browser'

/** A single open tab referencing a session. */
export interface TabEntry {
  tabId: string
  sessionId: string | null
  sessionMeta: SessionMeta | null
  pinned: boolean
}
