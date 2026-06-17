performance.mark('app-start')
console.info(
  `[perf] main.ts executing at ${performance.now().toFixed(0)}ms (Vite boot gap: ${(performance.now() - (window as any).__CLAUDIUS_SPLASH_TIME || 0).toFixed(0)}ms)`,
)

import { createApp } from 'vue'
import { createPinia } from 'pinia'

import { applyTheme, getInitialTheme } from '@/core/theme'
import App from './App.vue'
import './assets/styles/fonts.css'
import './assets/styles/main.css'
import './assets/styles/typography.css'
import './assets/styles/markdown.css'

// Apply theme synchronously BEFORE Vue mounts — prevents FOUC
performance.mark('theme-start')
applyTheme(getInitialTheme())
performance.mark('theme-end')

performance.mark('create-app-start')
const app = createApp(App)
performance.mark('create-app-end')

performance.mark('create-pinia-start')
const pinia = createPinia()
performance.mark('create-pinia-end')
app.use(pinia)

performance.mark('mount-start')
app.mount('#app')
performance.mark('mount-end')

// Log startup phase summary
performance.measure('theme', 'theme-start', 'theme-end')
performance.measure('create-app', 'create-app-start', 'create-app-end')
performance.measure('create-pinia', 'create-pinia-start', 'create-pinia-end')
performance.measure('mount', 'mount-start', 'mount-end')

const entries = performance.getEntriesByType('measure')
const summary = entries
  .filter((e) => ['theme', 'create-app', 'create-pinia', 'mount'].includes(e.name))
  .map((e) => `${e.name}: ${e.duration.toFixed(1)}ms`)
  .join(', ')
console.info(`[perf] main.ts — ${summary}`)
