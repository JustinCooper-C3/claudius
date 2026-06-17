import { typedInvoke } from './invoke'
import type { TemplateRecord, TemplatesFile, InstantiationResult } from '../types/template'

// ---------------------------------------------------------------------------
// Command wrappers — never use raw invoke()
// ---------------------------------------------------------------------------

/**
 * List all templates (custom + canned).
 *
 * Rust command: `list_templates`
 */
export async function invokeListTemplates(): Promise<TemplatesFile> {
  return typedInvoke<TemplatesFile>('list_templates')
}

/**
 * Get a single template by ID.
 *
 * Rust command: `get_template`
 */
export async function invokeGetTemplate(id: string): Promise<TemplateRecord> {
  return typedInvoke<TemplateRecord>('get_template', { id })
}

/**
 * Create a new custom template.
 *
 * Rust command: `create_template`
 */
export async function invokeCreateTemplate(
  name: string,
  description: string,
  claudeMdContent: string,
  settingsOverrides: unknown | null,
  mcpServers: unknown | null,
): Promise<TemplateRecord> {
  return typedInvoke<TemplateRecord>('create_template', {
    name,
    description,
    claudeMdContent,
    settingsOverrides,
    mcpServers,
  })
}

/**
 * Update an existing custom template.
 *
 * Rust command: `update_template`
 */
export async function invokeUpdateTemplate(
  id: string,
  name: string,
  description: string,
  claudeMdContent: string,
  settingsOverrides: unknown | null,
  mcpServers: unknown | null,
): Promise<TemplateRecord> {
  return typedInvoke<TemplateRecord>('update_template', {
    id,
    name,
    description,
    claudeMdContent,
    settingsOverrides,
    mcpServers,
  })
}

/**
 * Delete a custom template by ID.
 *
 * Rust command: `delete_template`
 */
export async function invokeDeleteTemplate(id: string): Promise<void> {
  return typedInvoke<void>('delete_template', { id })
}

/**
 * Duplicate a template (custom or canned) as a new custom template.
 *
 * Creates a copy with name "Copy of <original>".
 *
 * Rust command: `duplicate_template`
 */
export async function invokeDuplicateTemplate(id: string): Promise<TemplateRecord> {
  return typedInvoke<TemplateRecord>('duplicate_template', { id })
}

/**
 * Create a config directory from a template (or blank).
 *
 * Pass `undefined` for templateId to create a blank config dir.
 *
 * Rust command: `instantiate_template`
 */
export async function invokeInstantiateTemplate(
  projectId: string,
  templateId?: string,
): Promise<InstantiationResult> {
  return typedInvoke<InstantiationResult>('instantiate_template', {
    projectId,
    templateId: templateId ?? null,
  })
}
