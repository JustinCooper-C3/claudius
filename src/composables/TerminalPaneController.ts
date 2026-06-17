import { ref, watch } from 'vue'

import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'

import { useTheme } from '@/core/theme/use-theme'
import { ClaudiusIpcError } from '@/ipc/errors'
import { ptyKill, ptyPause, ptyResize, ptyResume, ptySpawn, ptyWrite } from '@/ipc/pty'
import { useTerminalStore } from '@/stores/useTerminalStore'
import { createLogger } from '@/utils/logger'
import { buildXtermTheme } from '@/utils/terminalTheme'
import { createWatermarkController } from '@/utils/watermarkFlowControl'
import { useTerminalRenderer } from './useTerminalRenderer'

import type { Ref, WatchStopHandle } from 'vue'
import type { PaneId, SpawnConfig } from '@/types/generated'
import type { PaneBinding } from '@/types/terminal'
import type { WatermarkController } from '@/utils/watermarkFlowControl'

const log = createLogger('terminal:pane')

/** Scrollback lines per pane: within the 1000-2000 mandate (R-001.6). */
const SCROLLBACK_LINES = 1500

/** Smallest cell grid ever sent to the backend (degenerate fits clamp up). */
const MIN_CELLS = 2

/** SYN control byte: makes the Claude Code TUI read the OS clipboard itself. */
const CTRL_V_BYTE = '\x16'

/**
 * Pane-scoped controller (amended ADR-014): owns everything live and
 * non-serializable for one terminal pane.
 *
 * One controller per leaf, created at spawn time and registered in the
 * `useTerminalControllers` module map. Owns the xterm `Terminal` (created
 * once), fit addon, output Channel subscription, watermark flow control, and
 * a controller-owned host element that `TerminalPane.vue` reparents on mount
 * so terminal buffers survive layout restructuring (Key Decision 3). Focus
 * and layout position live in the `useTerminalStore` record it mirrors.
 */
export class TerminalPaneController {
  readonly leafId: string

  /**
   * Controller-owned div the terminal is `open()`ed into exactly once.
   * `attach`/`detach` reparent this element instead of recreating the
   * terminal, which is what keeps buffers alive across layout mutations.
   */
  readonly hostEl: HTMLElement

  /** Live terminal instance, created once per controller. */
  readonly term: Terminal

  /** Backend pane handle; null before spawn and after exit/error/dispose. */
  paneId: PaneId | null = null

  /** True while the terminal's textarea owns DOM focus (drives `terminalFocus`). */
  readonly focused: Ref<boolean> = ref(false)

  private readonly fit: FitAddon
  private readonly flow: WatermarkController
  private readonly stopThemeWatch: WatchStopHandle
  /** cwd and config dir reused verbatim on respawn (R-007.2). */
  private spawnBase: { cwd: string; configDir: string | null } | null = null
  private opened = false
  private disposed = false
  /** Re-entrancy guard: status-watch spawn triggers can race respawn. */
  private spawnInFlight = false

  constructor(leafId: string) {
    this.leafId = leafId

    this.hostEl = document.createElement('div')
    this.hostEl.className = 'terminal-pane-host'
    this.hostEl.style.width = '100%'
    this.hostEl.style.height = '100%'

    const { currentTheme } = useTheme()
    this.term = new Terminal({
      scrollback: SCROLLBACK_LINES,
      fontFamily: currentTheme.value.fonts.mono,
      fontSize: 13,
      cursorBlink: true,
      // Never repaint the TUI's own colors (design Section 4).
      minimumContrastRatio: 1,
      theme: buildXtermTheme(currentTheme.value),
    })

    this.fit = new FitAddon()
    this.term.loadAddon(this.fit)

    this.flow = createWatermarkController({
      onPause: async () => {
        if (this.paneId !== null) await ptyPause(this.paneId)
      },
      onResume: async () => {
        if (this.paneId !== null) await ptyResume(this.paneId)
      },
      logContext: () => ({ leafId: this.leafId, paneId: this.paneId }),
    })

    // Input path (R-001.4): verbatim, synchronous, no transformation.
    // onBinary covers legacy mouse-protocol reports; ptyWrite re-encodes code
    // units above 0x7F as UTF-8, so those reports may be mangled. Acceptable
    // this milestone (mouse-heavy flows unsupported); a base64 write path is
    // the documented future fix.
    this.term.onData((data) => this.forwardInput(data))
    this.term.onBinary((data) => this.forwardInput(data))
    this.term.attachCustomKeyEventHandler((event) => this.handleCustomKey(event))

    // Theme sync in place, no PTY restart (R-001.5).
    this.stopThemeWatch = watch(currentTheme, (theme) => {
      this.term.options.theme = buildXtermTheme(theme)
      this.term.options.fontFamily = theme.fonts.mono
    })
  }

  // -------------------------------------------------------------------------
  // Host element lifecycle
  // -------------------------------------------------------------------------

  /**
   * Parents `hostEl` into the pane component's container. The first attach
   * opens the terminal; later attaches reparent the live element with a
   * renderer demote-before-move/restore-after-move cycle (Key Decision 3).
   */
  attach(container: HTMLElement): void {
    if (this.disposed) {
      log.warn('attach on disposed controller', { leafId: this.leafId })
      return
    }

    const renderer = useTerminalRenderer()
    if (!this.opened) {
      container.appendChild(this.hostEl)
      this.term.open(this.hostEl)
      this.opened = true
      this.wireFocusTracking()
      renderer.register(this.leafId, this.term)
    } else {
      renderer.demoteForMove(this.leafId)
      container.appendChild(this.hostEl)
      renderer.restoreAfterMove(this.leafId)
    }
    log.debug('host attached', { leafId: this.leafId, paneId: this.paneId })
  }

  /**
   * Removes `hostEl` from the DOM ahead of a layout move, demoting the WebGL
   * renderer first. When `fromContainer` is given, a stale detach (the host
   * already moved to a newer container) is skipped, which makes
   * mount-before-unmount orderings during tree restructuring safe.
   */
  detach(fromContainer?: HTMLElement): void {
    if (fromContainer !== undefined && this.hostEl.parentElement !== fromContainer) {
      log.debug('stale detach skipped', { leafId: this.leafId })
      return
    }
    useTerminalRenderer().demoteForMove(this.leafId)
    this.hostEl.remove()
    log.debug('host detached', { leafId: this.leafId, paneId: this.paneId })
  }

  // -------------------------------------------------------------------------
  // Spawn lifecycle
  // -------------------------------------------------------------------------

  /**
   * Fits first so `SpawnConfig` carries real dimensions (R-001.2), then
   * spawns `claude` and binds the returned pane id into the store. Failure
   * routes to the store's error state so no orphan leaf remains (R-003.5).
   */
  async spawn(binding: PaneBinding): Promise<void> {
    if (this.disposed || this.spawnInFlight || this.paneId !== null) return
    this.spawnInFlight = true
    try {
      await this.doSpawn(binding)
    } finally {
      this.spawnInFlight = false
    }
  }

  private async doSpawn(binding: PaneBinding): Promise<void> {
    const store = useTerminalStore()

    this.spawnBase = { cwd: binding.projectPath, configDir: binding.configDir }
    const dims = this.fitNow()
    const config: SpawnConfig = {
      cwd: binding.projectPath,
      config_dir: binding.configDir,
      resume_session_id: binding.resumeSessionId,
      cols: dims?.cols ?? MIN_CELLS,
      rows: dims?.rows ?? MIN_CELLS,
    }

    log.info('spawning pane', {
      leafId: this.leafId,
      cwd: config.cwd,
      resume: config.resume_session_id !== null,
      cols: config.cols,
      rows: config.rows,
    })

    try {
      const paneId = await ptySpawn(config, (chunk) => this.handleOutput(chunk))
      this.paneId = paneId
      store.bindSpawned(this.leafId, paneId)
      log.info('pane spawned', { leafId: this.leafId, paneId })
    } catch (error: unknown) {
      const message = error instanceof ClaudiusIpcError ? error.message : String(error)
      store.markError(this.leafId, message)
      log.warn('pane spawn failed', { leafId: this.leafId, error: message })
    }
  }

  /**
   * Launches a fresh `claude` in the same pane: same cwd and config dir,
   * `resume_session_id` always null, fresh buffer on the existing terminal
   * instance (R-007.2, Key Decision 16).
   */
  async respawn(): Promise<void> {
    if (this.disposed) return
    if (this.spawnBase === null) {
      log.warn('respawn without a prior spawn', { leafId: this.leafId })
      return
    }

    useTerminalStore().resetForRespawn(this.leafId)
    this.flow.reset()
    this.term.reset()

    // Re-registration clears a permanent context-loss demotion (Key Decision
    // 8: excluded "until respawn or close").
    if (this.opened) {
      const renderer = useTerminalRenderer()
      renderer.unregister(this.leafId)
      renderer.register(this.leafId, this.term)
    }

    log.info('respawning pane', { leafId: this.leafId })
    await this.spawn({
      projectPath: this.spawnBase.cwd,
      configDir: this.spawnBase.configDir,
      resumeSessionId: null,
      model: null,
    })
  }

  /** Registry callback for the `claudius:pty:exit` event (self-exit only). */
  handleExit(exitCode: number | null): void {
    log.info('pane process exited', { leafId: this.leafId, paneId: this.paneId, exitCode })
    this.paneId = null
    // The PTY is gone: clear pending-byte accounting and any paused state.
    this.flow.reset()
  }

  // -------------------------------------------------------------------------
  // Output, input, resize, focus
  // -------------------------------------------------------------------------

  /** Channel handler: writes chunks to this pane's terminal only (R-001.3). */
  private handleOutput(chunk: Uint8Array): void {
    if (this.disposed) return
    // Watermark accounting around term.write (R-004.4).
    this.flow.enqueue(chunk.byteLength)
    this.term.write(chunk, () => this.flow.drain(chunk.byteLength))
  }

  private forwardInput(data: string): void {
    if (this.paneId === null) return
    const paneId = this.paneId
    // Synchronous dispatch on the input path (no debounce, no batching).
    void ptyWrite(paneId, data).catch((error: unknown) => {
      const code = error instanceof ClaudiusIpcError ? error.code : 'UNKNOWN'
      log.warn('input write failed', { leafId: this.leafId, paneId, code })
    })
  }

  /**
   * Clipboard handling (design Section 4, Key Decision 12). Everything not
   * matched returns true so Escape, arrows, Enter, Tab, and unmodified
   * printables are never intercepted (R-005.6).
   */
  private handleCustomKey(event: KeyboardEvent): boolean {
    if (event.type !== 'keydown') return true
    const ctrlOnly = event.ctrlKey && !event.altKey && !event.metaKey

    // Ctrl+V: forward the literal SYN byte; the TUI reads the OS clipboard
    // itself (text and images), exactly like a native terminal.
    if (ctrlOnly && !event.shiftKey && event.code === 'KeyV') {
      this.forwardInput(CTRL_V_BYTE)
      event.preventDefault()
      return false
    }

    // Ctrl+Shift+V: leave to the browser's native paste into xterm's
    // textarea (plain-text fallback path via onData bracketed paste).
    if (ctrlOnly && event.shiftKey && event.code === 'KeyV') {
      return true
    }

    // Ctrl+Shift+C: copy the selection when one exists; otherwise fall
    // through (plain Ctrl+C interrupt always reaches the TUI untouched).
    if (ctrlOnly && event.shiftKey && event.code === 'KeyC' && this.term.hasSelection()) {
      const selection = this.term.getSelection()
      void navigator.clipboard?.writeText(selection).catch((error: unknown) => {
        log.warn('clipboard copy failed', { leafId: this.leafId, error: String(error) })
      })
      event.preventDefault()
      return false
    }

    return true
  }

  /**
   * Runs the fit addon and returns the resulting cell grid (clamped to a
   * 2x2 minimum), or null when the terminal is not measurable yet. Feeds
   * both spawn dimensions and the `useTerminalResize` pipeline.
   */
  fitNow(): { cols: number; rows: number } | null {
    if (!this.opened || this.disposed) return null
    try {
      this.fit.fit()
    } catch (error: unknown) {
      log.debug('fit failed', { leafId: this.leafId, error: String(error) })
      return null
    }
    return {
      cols: Math.max(MIN_CELLS, this.term.cols),
      rows: Math.max(MIN_CELLS, this.term.rows),
    }
  }

  /** Pushes a debounced container resize to the PTY (R-001.7). */
  async resizeTo(cols: number, rows: number): Promise<void> {
    if (this.paneId === null || this.disposed) return
    const paneId = this.paneId
    try {
      await ptyResize(paneId, cols, rows)
    } catch (error: unknown) {
      const code = error instanceof ClaudiusIpcError ? error.code : 'UNKNOWN'
      log.warn('pty resize failed', { leafId: this.leafId, paneId, code })
    }
  }

  /** Moves DOM focus into the terminal. */
  focusTerminal(): void {
    if (this.disposed) return
    this.term.focus()
  }

  private readonly handleTermFocus = (): void => {
    this.focused.value = true
    log.debug('terminal focus gained', { leafId: this.leafId, paneId: this.paneId })
    useTerminalStore().focusLeaf(this.leafId)
    // Focused panes get WebGL priority (R-004.2).
    useTerminalRenderer().notifyFocused(this.leafId)
  }

  private readonly handleTermBlur = (): void => {
    this.focused.value = false
    log.debug('terminal focus lost', { leafId: this.leafId, paneId: this.paneId })
  }

  /** Binds `focused` to xterm's hidden textarea (available after open). */
  private wireFocusTracking(): void {
    const textarea = this.term.textarea
    if (textarea === undefined) {
      log.warn('terminal textarea unavailable, focus tracking disabled', { leafId: this.leafId })
      return
    }
    textarea.addEventListener('focus', this.handleTermFocus)
    textarea.addEventListener('blur', this.handleTermBlur)
  }

  // -------------------------------------------------------------------------
  // Disposal
  // -------------------------------------------------------------------------

  /**
   * Tears the pane down in the design order: kill the PTY (ignoring
   * `PTY_PANE_NOT_FOUND` for already-dead panes, R-007.3), reset flow
   * control, release the WebGL context (R-004.6), dispose the terminal, and
   * release the host element. Registry removal is the registry's job.
   */
  async dispose(opts: { kill: boolean }): Promise<void> {
    if (this.disposed) return
    this.disposed = true

    if (opts.kill && this.paneId !== null) {
      const paneId = this.paneId
      try {
        await ptyKill(paneId)
      } catch (error: unknown) {
        if (!(error instanceof ClaudiusIpcError && error.code === 'PTY_PANE_NOT_FOUND')) {
          const code = error instanceof ClaudiusIpcError ? error.code : 'UNKNOWN'
          log.warn('pty kill failed during dispose', { leafId: this.leafId, paneId, code })
        }
      }
    }
    this.paneId = null

    this.flow.reset()
    useTerminalRenderer().unregister(this.leafId)
    this.stopThemeWatch()

    const textarea = this.term.textarea
    if (textarea !== undefined) {
      textarea.removeEventListener('focus', this.handleTermFocus)
      textarea.removeEventListener('blur', this.handleTermBlur)
    }
    this.term.dispose()
    this.hostEl.remove()
    this.focused.value = false

    log.info('pane controller disposed', { leafId: this.leafId, killed: opts.kill })
  }
}
