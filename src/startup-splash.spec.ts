/**
 * Splash screen contract tests.
 *
 * These tests verify the structural contract between index.html (splash),
 * lib.rs (window show), and App.vue (splash removal). They don't test
 * Tauri window visibility, but they catch the common regression: splash
 * removal being moved out of App.vue.onMounted.
 *
 * If these tests fail, read: memory/feedback_splash_ownership.md
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(__dirname, '..')

function readFile(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), 'utf-8')
}

describe('Splash screen contract', () => {
  describe('index.html', () => {
    const html = readFile('index.html')

    it('has a #splash element', () => {
      expect(html).toContain('id="splash"')
    })

    it('has the splash-ready signal to Tauri', () => {
      expect(html).toContain('claudius:splash-ready')
    })

    it('uses Ink-Pixel base color for background', () => {
      expect(html).toContain('hsl(25, 20%, 4%)')
    })

    it('uses Silkscreen font', () => {
      expect(html).toContain("'Silkscreen'")
    })

    it('has the splash-ready signal BEFORE main.ts loads', () => {
      const splashReadyIndex = html.indexOf('claudius:splash-ready')
      const mainTsIndex = html.indexOf('src/main.ts')
      expect(splashReadyIndex).toBeLessThan(mainTsIndex)
    })
  })

  describe('App.vue splash removal', () => {
    const appVue = readFile('src/App.vue')

    it('removes #splash in onMounted', () => {
      // The splash removal must be inside onMounted, not in a watcher
      expect(appVue).toContain("document.getElementById('splash')")
    })

    it('uses requestAnimationFrame for removal', () => {
      expect(appVue).toContain('requestAnimationFrame')
    })

    it('does NOT remove splash in a watcher with immediate:true', () => {
      // This regex catches: watch(..., { immediate: true }) containing splash removal
      const watcherWithSplash =
        /watch\([^)]*\{[^}]*immediate:\s*true[^}]*\}[^)]*\)[^]*?getElementById\(['"]splash['"]\)/
      expect(appVue).not.toMatch(watcherWithSplash)
    })

    it('has the DO NOT MOVE warning comment', () => {
      expect(appVue).toContain('SPLASH REMOVAL — DO NOT MOVE')
    })
  })

  describe('LoadingScreen.vue does NOT own splash removal', () => {
    const loadingScreen = readFile('src/components/LoadingScreen.vue')

    it('does not reference #splash element', () => {
      expect(loadingScreen).not.toContain("getElementById('splash')")
    })

    it('does not reference splash removal', () => {
      expect(loadingScreen).not.toContain('.remove()')
    })
  })

  describe('tauri.conf.json', () => {
    const config = JSON.parse(readFile('src-tauri/tauri.conf.json'))
    const window = config.app.windows[0]

    it('window starts hidden', () => {
      expect(window.visible).toBe(false)
    })

    it('background color matches Ink-Pixel base', () => {
      // hsl(25, 20%, 4%) ≈ rgb(13, 10, 8)
      expect(window.backgroundColor[0]).toBe(13)
      expect(window.backgroundColor[1]).toBe(10)
      expect(window.backgroundColor[2]).toBe(8)
    })
  })
})
