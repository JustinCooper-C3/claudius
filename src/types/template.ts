// ---------------------------------------------------------------------------
// Template domain types — hand-written to match Rust types in
// core/template/types.rs.
// ---------------------------------------------------------------------------

/** A template record stored in ~/.claudius/templates.json or compiled-in. */
export interface TemplateRecord {
  id: string
  name: string
  description: string
  is_canned: boolean
  claude_md_content: string
  settings_overrides: unknown | null
  mcp_servers: unknown | null
  created_at: string
  updated_at: string
}

/** Complete templates file (v1 schema). */
export interface TemplatesFile {
  version: number
  templates: Record<string, TemplateRecord>
}

/** Result of instantiating a template into a config directory. */
export interface InstantiationResult {
  config_dir_path: string
  project_slug: string
  template_id: string | null
}
