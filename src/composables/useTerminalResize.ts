import { getCurrentScope, onScopeDispose, watch } from 'vue'

import { createLogger } from '@/utils/logger'

import type { Ref } from 'vue'

const log = createLogger('terminal:resize')

// ---------------------------------------------------------------------------
// Constants and types
// ---------------------------------------------------------------------------

/** Default debounce for the fit-then-resize pipeline (ADR-016, R-001.7). */
export const RESIZE_DEBOUNCE_MS = 75

/** Smallest cell grid ever dispatched (degenerate fits are clamped up). */
const MIN_CELLS = 2

export interface UseTerminalResizeOptions {
  /**
   * Measurement hook: runs the fit addon's `fit()` against the live terminal
   * and returns the resulting cell grid, or null when no terminal exists yet.
   * Injected (instead of fit/term objects) so this module stays xterm-free
   * and jsdom-testable per the requirements testing rules; the controller's
   * `fitNow()` is the production implementation.
   */
  measure: () => { cols: number; rows: number } | null
  /** Receives the clamped cell grid; the controller wires it to `ptyResize`. */
  onResize: (cols: number, rows: number) => void
  /** Debounce window in milliseconds. Defaults to {@link RESIZE_DEBOUNCE_MS}. */
  debounceMs?: number
  /** Structured-log identity for dispatched resizes. */
  leafId?: string
}

// ---------------------------------------------------------------------------
// Public composable
// ---------------------------------------------------------------------------

/**
 * Per-pane debounced resize pipeline (design Section 8, R-001.7).
 *
 * Observes the pane's container with one ResizeObserver; observations reset
 * a ~75 ms timer. On fire: skip while the container has zero width or height
 * (the grid may be `v-show` hidden), measure via `fit()`, clamp to >= 2, and
 * dispatch only when the cell grid actually changed since the last dispatch.
 * A continuous splitter or window drag therefore produces at most one
 * dispatch per debounce window. When the grid becomes visible again (a size
 * change from zero), the same path refits once. The observer disconnects on
 * scope dispose.
 */
export function useTerminalResize(
  containerRef: Ref<HTMLElement | null>,
  opts: UseTerminalResizeOptions,
) {
  const debounceMs = opts.debounceMs ?? RESIZE_DEBOUNCE_MS

  let observer: ResizeObserver | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let observedWidth = 0
  let observedHeight = 0
  let lastCols: number | null = null
  let lastRows: number | null = null

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  /** Runs the measure-and-dispatch pipeline immediately. */
  function fire(): void {
    clearTimer()
    if (containerRef.value === null) return
    if (observedWidth <= 0 || observedHeight <= 0) {
      log.debug('resize skipped, container has zero size', { leafId: opts.leafId })
      return
    }

    const dims = opts.measure()
    if (dims === null) return

    const cols = Math.max(MIN_CELLS, Math.floor(dims.cols))
    const rows = Math.max(MIN_CELLS, Math.floor(dims.rows))
    if (cols === lastCols && rows === lastRows) return

    lastCols = cols
    lastRows = rows
    log.debug('resize dispatched', { leafId: opts.leafId, cols, rows })
    opts.onResize(cols, rows)
  }

  function schedule(): void {
    clearTimer()
    timer = setTimeout(fire, debounceMs)
  }

  function handleEntries(entries: ResizeObserverEntry[]): void {
    const entry = entries[entries.length - 1]
    if (entry !== undefined) {
      observedWidth = entry.contentRect.width
      observedHeight = entry.contentRect.height
    }
    schedule()
  }

  watch(
    containerRef,
    (el) => {
      observer?.disconnect()
      if (el === null) return
      observer ??= new ResizeObserver(handleEntries)
      observer.observe(el)
    },
    { immediate: true },
  )

  function disconnect(): void {
    clearTimer()
    observer?.disconnect()
    observer = null
  }

  if (getCurrentScope()) {
    onScopeDispose(disconnect)
  }

  return {
    /** Bypasses the debounce and runs the pipeline now (e.g. font changes). */
    refit: fire,
    /** Stops observing and cancels any pending dispatch. */
    disconnect,
  }
}
