import { ref, computed } from 'vue'
import { defineStore } from 'pinia'

import { createLogger } from '@/utils/logger'
import {
  invokeListTemplates,
  invokeCreateTemplate,
  invokeUpdateTemplate,
  invokeDeleteTemplate,
  invokeDuplicateTemplate,
  invokeInstantiateTemplate,
} from '@/ipc/template'
import { useBrowserStore } from './useBrowserStore'
import type { TemplateRecord, InstantiationResult } from '@/types/template'

/**
 * Template store — manages template CRUD and config dir instantiation.
 */
export const useTemplateStore = defineStore('template', () => {
  const log = createLogger('stores:useTemplateStore')

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------

  /** All templates (custom + canned). */
  const templates = ref<TemplateRecord[]>([])
  /** Whether templates are currently being loaded. */
  const isLoading = ref(false)
  /** Last error encountered. */
  const error = ref<string | null>(null)

  // -------------------------------------------------------------------------
  // Computed
  // -------------------------------------------------------------------------

  /** Canned (built-in) templates only. */
  const cannedTemplates = computed(() => templates.value.filter((t) => t.is_canned))

  /** Custom (user-created) templates only. */
  const customTemplates = computed(() => templates.value.filter((t) => !t.is_canned))

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  /** Load all templates from the backend. */
  async function loadTemplates() {
    isLoading.value = true
    error.value = null

    try {
      const file = await invokeListTemplates()
      templates.value = Object.values(file.templates)
      log.info('loaded templates', { count: templates.value.length })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to load templates', { error: error.value })
    } finally {
      isLoading.value = false
    }
  }

  /** Create a new custom template. */
  async function createTemplate(
    name: string,
    description: string,
    claudeMdContent: string,
    settingsOverrides: unknown | null = null,
    mcpServers: unknown | null = null,
  ): Promise<TemplateRecord | null> {
    error.value = null
    try {
      const created = await invokeCreateTemplate(
        name,
        description,
        claudeMdContent,
        settingsOverrides,
        mcpServers,
      )
      templates.value.push(created)
      log.info('created template', { id: created.id, name: created.name })
      return created
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to create template', { error: error.value })
      return null
    }
  }

  /** Update an existing custom template. */
  async function updateTemplate(
    id: string,
    name: string,
    description: string,
    claudeMdContent: string,
    settingsOverrides: unknown | null = null,
    mcpServers: unknown | null = null,
  ): Promise<TemplateRecord | null> {
    error.value = null
    try {
      const updated = await invokeUpdateTemplate(
        id,
        name,
        description,
        claudeMdContent,
        settingsOverrides,
        mcpServers,
      )
      const idx = templates.value.findIndex((t) => t.id === id)
      if (idx >= 0) {
        templates.value[idx] = updated
      }
      log.info('updated template', { id, name })
      return updated
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to update template', { id, error: error.value })
      return null
    }
  }

  /** Delete a custom template. */
  async function deleteTemplate(id: string): Promise<boolean> {
    error.value = null
    try {
      await invokeDeleteTemplate(id)
      templates.value = templates.value.filter((t) => t.id !== id)
      log.info('deleted template', { id })
      return true
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to delete template', { id, error: error.value })
      return false
    }
  }

  /** Duplicate a template (custom or canned). */
  async function duplicateTemplate(id: string): Promise<TemplateRecord | null> {
    error.value = null
    try {
      const copy = await invokeDuplicateTemplate(id)
      templates.value.push(copy)
      log.info('duplicated template', { sourceId: id, newId: copy.id })
      return copy
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to duplicate template', { id, error: error.value })
      return null
    }
  }

  /** Instantiate a template (or blank) for a project. */
  async function instantiateTemplate(
    projectId: string,
    templateId?: string,
  ): Promise<InstantiationResult | null> {
    error.value = null
    try {
      const result = await invokeInstantiateTemplate(projectId, templateId)
      // Refresh projects to pick up the new config dir
      const browserStore = useBrowserStore()
      await browserStore.loadProjects()
      log.info('instantiated template', {
        projectId,
        templateId: templateId ?? 'blank',
        configDir: result.config_dir_path,
      })
      return result
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to instantiate template', {
        projectId,
        templateId,
        error: error.value,
      })
      return null
    }
  }

  /** Find a template by ID. */
  function getTemplate(id: string): TemplateRecord | undefined {
    return templates.value.find((t) => t.id === id)
  }

  return {
    // State
    templates,
    isLoading,
    error,
    // Computed
    cannedTemplates,
    customTemplates,
    // Actions
    loadTemplates,
    createTemplate,
    updateTemplate,
    deleteTemplate,
    duplicateTemplate,
    instantiateTemplate,
    getTemplate,
  }
})
