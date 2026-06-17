import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeSession, resetFactoryIds } from '@/test/factories'
import { useWorkspace } from './useWorkspace'

// Mock Tauri event API (used by logger's emit)
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

describe('useWorkspace', () => {
  let workspace: ReturnType<typeof useWorkspace>

  beforeEach(() => {
    resetFactoryIds()
    workspace = useWorkspace()
    workspace._reset()
  })

  // -------------------------------------------------------------------------
  // Open / close / focus lifecycle
  // -------------------------------------------------------------------------

  describe('open/close/focus lifecycle', () => {
    it('openTab adds a tab and sets it as active', () => {
      const session = makeSession({ id: 'sess-1' })
      workspace.openTab('ctx-a', 'tab-1', { sessionId: session.id, sessionMeta: session })

      const tabs = workspace.getTabsForContext('ctx-a')
      expect(tabs).toHaveLength(1)
      expect(tabs[0].tabId).toBe('tab-1')
      expect(tabs[0].sessionId).toBe('sess-1')

      const active = workspace.getActiveTab('ctx-a')
      expect(active).not.toBeNull()
      expect(active!.tabId).toBe('tab-1')
    })

    it('opening an existing tabId focuses it without duplicating', () => {
      const s1 = makeSession({ id: 'sess-1' })
      const s2 = makeSession({ id: 'sess-2' })

      workspace.openTab('ctx-a', 'tab-1', { sessionId: s1.id, sessionMeta: s1 })
      workspace.openTab('ctx-a', 'tab-2', { sessionId: s2.id, sessionMeta: s2 })
      workspace.openTab('ctx-a', 'tab-1') // re-open tab-1

      const tabs = workspace.getTabsForContext('ctx-a')
      expect(tabs).toHaveLength(2)
      expect(workspace.getActiveTab('ctx-a')!.tabId).toBe('tab-1')
    })

    it('closeTab removes the tab from the context', () => {
      const session = makeSession({ id: 'sess-1' })
      workspace.openTab('ctx-a', 'tab-1', { sessionId: session.id, sessionMeta: session })
      workspace.closeTab('ctx-a', 'tab-1')

      expect(workspace.getTabsForContext('ctx-a')).toHaveLength(0)
    })

    it('closing the active tab activates the right neighbor', () => {
      const s1 = makeSession({ id: 'sess-1' })
      const s2 = makeSession({ id: 'sess-2' })
      const s3 = makeSession({ id: 'sess-3' })

      workspace.openTab('ctx-a', 'tab-1', { sessionId: s1.id, sessionMeta: s1 })
      workspace.openTab('ctx-a', 'tab-2', { sessionId: s2.id, sessionMeta: s2 })
      workspace.openTab('ctx-a', 'tab-3', { sessionId: s3.id, sessionMeta: s3 })
      // Active is tab-3 (last opened). Focus tab-2 then close it.
      workspace.focusTab('ctx-a', 'tab-2')
      workspace.closeTab('ctx-a', 'tab-2')

      // Right neighbor of index 1 is tab-3 (now at index 1 after splice)
      expect(workspace.getActiveTab('ctx-a')!.tabId).toBe('tab-3')
    })

    it('closing the active tab with no right neighbor activates the left', () => {
      const s1 = makeSession({ id: 'sess-1' })
      const s2 = makeSession({ id: 'sess-2' })

      workspace.openTab('ctx-a', 'tab-1', { sessionId: s1.id, sessionMeta: s1 })
      workspace.openTab('ctx-a', 'tab-2', { sessionId: s2.id, sessionMeta: s2 })
      // Active is tab-2 (last opened), which is the rightmost tab
      workspace.closeTab('ctx-a', 'tab-2')

      expect(workspace.getActiveTab('ctx-a')!.tabId).toBe('tab-1')
    })

    it('closing the last remaining tab sets active to null', () => {
      const session = makeSession({ id: 'sess-1' })
      workspace.openTab('ctx-a', 'tab-1', { sessionId: session.id, sessionMeta: session })
      workspace.closeTab('ctx-a', 'tab-1')

      expect(workspace.getActiveTab('ctx-a')).toBeNull()
    })

    it('closing a non-active tab preserves the active tab', () => {
      const s1 = makeSession({ id: 'sess-1' })
      const s2 = makeSession({ id: 'sess-2' })
      const s3 = makeSession({ id: 'sess-3' })

      workspace.openTab('ctx-a', 'tab-1', { sessionId: s1.id, sessionMeta: s1 })
      workspace.openTab('ctx-a', 'tab-2', { sessionId: s2.id, sessionMeta: s2 })
      workspace.openTab('ctx-a', 'tab-3', { sessionId: s3.id, sessionMeta: s3 })
      // Active is tab-3. Close tab-1 (not active).
      workspace.closeTab('ctx-a', 'tab-1')

      expect(workspace.getActiveTab('ctx-a')!.tabId).toBe('tab-3')
      expect(workspace.getTabsForContext('ctx-a')).toHaveLength(2)
    })

    it('focusTab sets the active tab', () => {
      const s1 = makeSession({ id: 'sess-1' })
      const s2 = makeSession({ id: 'sess-2' })

      workspace.openTab('ctx-a', 'tab-1', { sessionId: s1.id, sessionMeta: s1 })
      workspace.openTab('ctx-a', 'tab-2', { sessionId: s2.id, sessionMeta: s2 })
      workspace.focusTab('ctx-a', 'tab-1')

      expect(workspace.getActiveTab('ctx-a')!.tabId).toBe('tab-1')
    })
  })

  // -------------------------------------------------------------------------
  // Per-context isolation
  // -------------------------------------------------------------------------

  describe('per-context isolation', () => {
    it('tabs in context A are independent of context B', () => {
      const sA = makeSession({ id: 'sess-a' })
      const sB = makeSession({ id: 'sess-b' })

      workspace.openTab('ctx-a', 'tab-a', { sessionId: sA.id, sessionMeta: sA })
      workspace.openTab('ctx-b', 'tab-b', { sessionId: sB.id, sessionMeta: sB })

      expect(workspace.getTabsForContext('ctx-a')).toHaveLength(1)
      expect(workspace.getTabsForContext('ctx-a')[0].tabId).toBe('tab-a')
      expect(workspace.getTabsForContext('ctx-b')).toHaveLength(1)
      expect(workspace.getTabsForContext('ctx-b')[0].tabId).toBe('tab-b')
    })

    it('closing a tab in one context does not affect another', () => {
      const sA = makeSession({ id: 'sess-a' })
      const sB = makeSession({ id: 'sess-b' })

      workspace.openTab('ctx-a', 'tab-a', { sessionId: sA.id, sessionMeta: sA })
      workspace.openTab('ctx-b', 'tab-b', { sessionId: sB.id, sessionMeta: sB })
      workspace.closeTab('ctx-a', 'tab-a')

      expect(workspace.getTabsForContext('ctx-a')).toHaveLength(0)
      expect(workspace.getTabsForContext('ctx-b')).toHaveLength(1)
    })
  })

  // -------------------------------------------------------------------------
  // Reorder
  // -------------------------------------------------------------------------

  describe('reorder', () => {
    it('reorderTabs moves a tab from one position to another', () => {
      const s1 = makeSession({ id: 'sess-1' })
      const s2 = makeSession({ id: 'sess-2' })
      const s3 = makeSession({ id: 'sess-3' })

      workspace.openTab('ctx-a', 'tab-1', { sessionId: s1.id, sessionMeta: s1 })
      workspace.openTab('ctx-a', 'tab-2', { sessionId: s2.id, sessionMeta: s2 })
      workspace.openTab('ctx-a', 'tab-3', { sessionId: s3.id, sessionMeta: s3 })

      // Move first tab to last position
      workspace.reorderTabs('ctx-a', 0, 2)

      const tabs = workspace.getTabsForContext('ctx-a')
      expect(tabs[0].tabId).toBe('tab-2')
      expect(tabs[1].tabId).toBe('tab-3')
      expect(tabs[2].tabId).toBe('tab-1')
    })

    it('active tab is preserved after reorder', () => {
      const s1 = makeSession({ id: 'sess-1' })
      const s2 = makeSession({ id: 'sess-2' })
      const s3 = makeSession({ id: 'sess-3' })

      workspace.openTab('ctx-a', 'tab-1', { sessionId: s1.id, sessionMeta: s1 })
      workspace.openTab('ctx-a', 'tab-2', { sessionId: s2.id, sessionMeta: s2 })
      workspace.openTab('ctx-a', 'tab-3', { sessionId: s3.id, sessionMeta: s3 })
      workspace.focusTab('ctx-a', 'tab-2')

      workspace.reorderTabs('ctx-a', 0, 2)

      expect(workspace.getActiveTab('ctx-a')!.tabId).toBe('tab-2')
    })

    it('reorder with same fromIndex and toIndex is a no-op', () => {
      const s1 = makeSession({ id: 'sess-1' })
      const s2 = makeSession({ id: 'sess-2' })

      workspace.openTab('ctx-a', 'tab-1', { sessionId: s1.id, sessionMeta: s1 })
      workspace.openTab('ctx-a', 'tab-2', { sessionId: s2.id, sessionMeta: s2 })

      workspace.reorderTabs('ctx-a', 0, 0)

      const tabs = workspace.getTabsForContext('ctx-a')
      expect(tabs[0].tabId).toBe('tab-1')
      expect(tabs[1].tabId).toBe('tab-2')
    })
  })

  // -------------------------------------------------------------------------
  // Reopen last closed
  // -------------------------------------------------------------------------

  describe('reopen last closed', () => {
    it('reopens the last closed tab and activates it', () => {
      const s1 = makeSession({ id: 'sess-1' })
      const s2 = makeSession({ id: 'sess-2' })

      workspace.openTab('ctx-a', 'tab-1', { sessionId: s1.id, sessionMeta: s1 })
      workspace.openTab('ctx-a', 'tab-2', { sessionId: s2.id, sessionMeta: s2 })
      workspace.closeTab('ctx-a', 'tab-2')

      workspace.reopenLastClosed('ctx-a')

      const tabs = workspace.getTabsForContext('ctx-a')
      expect(tabs).toHaveLength(2)
      expect(tabs[1].tabId).toBe('tab-2')
      expect(workspace.getActiveTab('ctx-a')!.tabId).toBe('tab-2')
    })

    it('is a no-op when nothing has been closed', () => {
      const s1 = makeSession({ id: 'sess-1' })
      workspace.openTab('ctx-a', 'tab-1', { sessionId: s1.id, sessionMeta: s1 })

      workspace.reopenLastClosed('ctx-a')

      expect(workspace.getTabsForContext('ctx-a')).toHaveLength(1)
    })

    it('single-level: closing a second tab overwrites the first lastClosed', () => {
      const s1 = makeSession({ id: 'sess-1' })
      const s2 = makeSession({ id: 'sess-2' })
      const s3 = makeSession({ id: 'sess-3' })

      workspace.openTab('ctx-a', 'tab-1', { sessionId: s1.id, sessionMeta: s1 })
      workspace.openTab('ctx-a', 'tab-2', { sessionId: s2.id, sessionMeta: s2 })
      workspace.openTab('ctx-a', 'tab-3', { sessionId: s3.id, sessionMeta: s3 })

      workspace.closeTab('ctx-a', 'tab-1')
      workspace.closeTab('ctx-a', 'tab-2')

      workspace.reopenLastClosed('ctx-a')

      // Only tab-2 is restored (single-level undo)
      const tabs = workspace.getTabsForContext('ctx-a')
      const ids = tabs.map((t) => t.tabId)
      expect(ids).toContain('tab-2')
      expect(ids).toContain('tab-3')
      expect(ids).not.toContain('tab-1')
    })

    it('reopen clears the lastClosed so a second reopen is a no-op', () => {
      const s1 = makeSession({ id: 'sess-1' })
      workspace.openTab('ctx-a', 'tab-1', { sessionId: s1.id, sessionMeta: s1 })
      workspace.closeTab('ctx-a', 'tab-1')

      workspace.reopenLastClosed('ctx-a')
      workspace.reopenLastClosed('ctx-a') // second call

      expect(workspace.getTabsForContext('ctx-a')).toHaveLength(1)
    })
  })

  // -------------------------------------------------------------------------
  // Duplicate prevention
  // -------------------------------------------------------------------------

  describe('duplicate prevention', () => {
    it('opening the same tabId twice does not create a duplicate tab', () => {
      const session = makeSession({ id: 'sess-1' })

      workspace.openTab('ctx-a', 'tab-1', { sessionId: session.id, sessionMeta: session })
      workspace.openTab('ctx-a', 'tab-1', { sessionId: session.id, sessionMeta: session })

      expect(workspace.getTabsForContext('ctx-a')).toHaveLength(1)
    })
  })

  // -------------------------------------------------------------------------
  // Edge cases
  // -------------------------------------------------------------------------

  describe('edge cases', () => {
    it('closing a tab not in the context is a no-op', () => {
      const session = makeSession({ id: 'sess-1' })
      workspace.openTab('ctx-a', 'tab-1', { sessionId: session.id, sessionMeta: session })

      workspace.closeTab('ctx-a', 'nonexistent')

      expect(workspace.getTabsForContext('ctx-a')).toHaveLength(1)
      expect(workspace.getActiveTab('ctx-a')!.tabId).toBe('tab-1')
    })

    it('focusing a tab not in the context is a no-op', () => {
      const session = makeSession({ id: 'sess-1' })
      workspace.openTab('ctx-a', 'tab-1', { sessionId: session.id, sessionMeta: session })

      workspace.focusTab('ctx-a', 'nonexistent')

      expect(workspace.getActiveTab('ctx-a')!.tabId).toBe('tab-1')
    })

    it('getTabsForContext returns empty array for unknown context', () => {
      expect(workspace.getTabsForContext('never-seen')).toHaveLength(0)
    })

    it('getActiveTab returns null for unknown context', () => {
      expect(workspace.getActiveTab('never-seen')).toBeNull()
    })

    it('isSessionOpenInContext returns false for unknown context', () => {
      expect(workspace.isSessionOpenInContext('never-seen', 'sess-1')).toBe(false)
    })

    it('isSessionOpenInContext returns true for an open session', () => {
      const session = makeSession({ id: 'sess-1' })
      workspace.openTab('ctx-a', 'tab-1', { sessionId: session.id, sessionMeta: session })

      expect(workspace.isSessionOpenInContext('ctx-a', 'sess-1')).toBe(true)
    })

    it('openTab with no options creates a tab with null sessionId and sessionMeta', () => {
      workspace.openTab('ctx-a', 'tab-new')

      const tabs = workspace.getTabsForContext('ctx-a')
      expect(tabs).toHaveLength(1)
      expect(tabs[0].tabId).toBe('tab-new')
      expect(tabs[0].sessionId).toBeNull()
      expect(tabs[0].sessionMeta).toBeNull()
      expect(tabs[0].pinned).toBe(true)
    })
  })

  // -------------------------------------------------------------------------
  // Pinned / unpinned tab semantics
  // -------------------------------------------------------------------------

  describe('pinned / unpinned tab semantics', () => {
    it('openTab defaults to pinned: true', () => {
      workspace.openTab('ctx-a', 'tab-1')
      const tabs = workspace.getTabsForContext('ctx-a')
      expect(tabs[0].pinned).toBe(true)
    })

    it('openTab with pinned: false creates an unpinned tab', () => {
      workspace.openTab('ctx-a', 'tab-1', { pinned: false })
      const tabs = workspace.getTabsForContext('ctx-a')
      expect(tabs[0].pinned).toBe(false)
    })

    it('getUnpinnedTab returns null when no unpinned tabs exist', () => {
      workspace.openTab('ctx-a', 'tab-1', { pinned: true })
      workspace.openTab('ctx-a', 'tab-2', { pinned: true })
      expect(workspace.getUnpinnedTab('ctx-a')).toBeNull()
    })

    it('getUnpinnedTab returns the unpinned tab', () => {
      workspace.openTab('ctx-a', 'tab-1', { pinned: true })
      workspace.openTab('ctx-a', 'tab-preview', { pinned: false })

      const unpinned = workspace.getUnpinnedTab('ctx-a')
      expect(unpinned).not.toBeNull()
      expect(unpinned!.tabId).toBe('tab-preview')
    })

    it('getUnpinnedTab returns null for unknown context', () => {
      expect(workspace.getUnpinnedTab('never-seen')).toBeNull()
    })
  })

  // -------------------------------------------------------------------------
  // findTabBySessionId
  // -------------------------------------------------------------------------

  describe('findTabBySessionId', () => {
    it('returns the matching tab entry', () => {
      const session = makeSession({ id: 'sess-42' })
      workspace.openTab('ctx-a', 'tab-1', { sessionId: session.id, sessionMeta: session })
      workspace.openTab('ctx-a', 'tab-2', { sessionId: 'sess-99' })

      const found = workspace.findTabBySessionId('ctx-a', 'sess-42')
      expect(found).not.toBeNull()
      expect(found!.tabId).toBe('tab-1')
    })

    it('returns null when no tab has the sessionId', () => {
      workspace.openTab('ctx-a', 'tab-1', { sessionId: 'sess-1' })
      expect(workspace.findTabBySessionId('ctx-a', 'sess-nope')).toBeNull()
    })

    it('returns null for unknown context', () => {
      expect(workspace.findTabBySessionId('never-seen', 'sess-1')).toBeNull()
    })

    it('returns null for tabs with null sessionId', () => {
      workspace.openTab('ctx-a', 'tab-1') // no sessionId
      expect(workspace.findTabBySessionId('ctx-a', 'sess-1')).toBeNull()
    })
  })

  // -------------------------------------------------------------------------
  // replaceUnpinnedTab
  // -------------------------------------------------------------------------

  describe('replaceUnpinnedTab', () => {
    it('replaces the unpinned tab in-place and returns true', () => {
      const s1 = makeSession({ id: 'sess-1' })
      workspace.openTab('ctx-a', 'tab-pinned', { sessionId: s1.id, sessionMeta: s1, pinned: true })
      workspace.openTab('ctx-a', 'tab-preview', { sessionId: 'sess-old', pinned: false })

      const s2 = makeSession({ id: 'sess-2' })
      const result = workspace.replaceUnpinnedTab('ctx-a', 'tab-new-preview', {
        sessionId: s2.id,
        sessionMeta: s2,
      })

      expect(result).toBe(true)
      const tabs = workspace.getTabsForContext('ctx-a')
      expect(tabs).toHaveLength(2)
      // The replacement should be at the same position (index 1)
      expect(tabs[1].tabId).toBe('tab-new-preview')
      expect(tabs[1].sessionId).toBe('sess-2')
      expect(tabs[1].pinned).toBe(false)
    })

    it('returns false when no unpinned tab exists', () => {
      workspace.openTab('ctx-a', 'tab-1', { pinned: true })

      const result = workspace.replaceUnpinnedTab('ctx-a', 'tab-new', { sessionId: 'sess-1' })
      expect(result).toBe(false)
      expect(workspace.getTabsForContext('ctx-a')).toHaveLength(1)
    })

    it('updates the active tab if the replaced tab was active', () => {
      workspace.openTab('ctx-a', 'tab-pinned', { pinned: true })
      workspace.openTab('ctx-a', 'tab-preview', { pinned: false })
      // tab-preview is now active (last opened)

      workspace.replaceUnpinnedTab('ctx-a', 'tab-new', { sessionId: 'sess-new' })

      expect(workspace.getActiveTab('ctx-a')!.tabId).toBe('tab-new')
    })

    it('does not change active tab if the replaced tab was not active', () => {
      workspace.openTab('ctx-a', 'tab-preview', { pinned: false })
      workspace.openTab('ctx-a', 'tab-pinned', { pinned: true })
      // tab-pinned is now active (last opened)

      workspace.replaceUnpinnedTab('ctx-a', 'tab-new', { sessionId: 'sess-new' })

      expect(workspace.getActiveTab('ctx-a')!.tabId).toBe('tab-pinned')
    })

    it('replacement defaults to pinned: false', () => {
      workspace.openTab('ctx-a', 'tab-preview', { pinned: false })

      workspace.replaceUnpinnedTab('ctx-a', 'tab-new', { sessionId: 'sess-1' })

      const tabs = workspace.getTabsForContext('ctx-a')
      expect(tabs[0].pinned).toBe(false)
    })
  })
})
