<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'

import BaseModal from '@/components/base/BaseModal.vue'
import { useTemplateStore } from '@/stores/useTemplateStore'
import type { TemplateRecord } from '@/types/template'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const templateStore = useTemplateStore()

// -------------------------------------------------------------------------
// Local state
// -------------------------------------------------------------------------

const searchQuery = ref('')
const editingTemplate = ref<TemplateRecord | null>(null)
const isCreating = ref(false)
const confirmDeleteId = ref<string | null>(null)

// Editor form state
const editorName = ref('')
const editorDescription = ref('')
const editorClaudeMd = ref('')
const editorSettingsJson = ref('')
const editorMcpJson = ref('')

// -------------------------------------------------------------------------
// Computed
// -------------------------------------------------------------------------

const filteredCanned = computed(() => {
  const query = searchQuery.value.toLowerCase()
  return templateStore.cannedTemplates.filter(
    (t) => t.name.toLowerCase().includes(query) || t.description.toLowerCase().includes(query),
  )
})

const filteredCustom = computed(() => {
  const query = searchQuery.value.toLowerCase()
  return templateStore.customTemplates.filter(
    (t) => t.name.toLowerCase().includes(query) || t.description.toLowerCase().includes(query),
  )
})

// -------------------------------------------------------------------------
// Lifecycle
// -------------------------------------------------------------------------

onMounted(() => {
  if (templateStore.templates.length === 0) {
    void templateStore.loadTemplates()
  }
})

// -------------------------------------------------------------------------
// Editor actions
// -------------------------------------------------------------------------

function openNewEditor() {
  isCreating.value = true
  editingTemplate.value = null
  editorName.value = ''
  editorDescription.value = ''
  editorClaudeMd.value = ''
  editorSettingsJson.value = ''
  editorMcpJson.value = ''
}

function openEditEditor(template: TemplateRecord) {
  isCreating.value = false
  editingTemplate.value = template
  editorName.value = template.name
  editorDescription.value = template.description
  editorClaudeMd.value = template.claude_md_content
  editorSettingsJson.value = template.settings_overrides
    ? JSON.stringify(template.settings_overrides, null, 2)
    : ''
  editorMcpJson.value = template.mcp_servers ? JSON.stringify(template.mcp_servers, null, 2) : ''
}

function cancelEditor() {
  editingTemplate.value = null
  isCreating.value = false
}

async function saveEditor() {
  const settingsOverrides = editorSettingsJson.value.trim()
    ? JSON.parse(editorSettingsJson.value)
    : null
  const mcpServers = editorMcpJson.value.trim() ? JSON.parse(editorMcpJson.value) : null

  if (isCreating.value) {
    const created = await templateStore.createTemplate(
      editorName.value,
      editorDescription.value,
      editorClaudeMd.value,
      settingsOverrides,
      mcpServers,
    )
    if (created) {
      cancelEditor()
    }
  } else if (editingTemplate.value) {
    const updated = await templateStore.updateTemplate(
      editingTemplate.value.id,
      editorName.value,
      editorDescription.value,
      editorClaudeMd.value,
      settingsOverrides,
      mcpServers,
    )
    if (updated) {
      cancelEditor()
    }
  }
}

// -------------------------------------------------------------------------
// Template actions
// -------------------------------------------------------------------------

async function handleDuplicate(id: string) {
  const copy = await templateStore.duplicateTemplate(id)
  if (copy) {
    openEditEditor(copy)
  }
}

async function handleDelete(id: string) {
  if (confirmDeleteId.value === id) {
    await templateStore.deleteTemplate(id)
    confirmDeleteId.value = null
  } else {
    confirmDeleteId.value = id
  }
}

function handleClose() {
  cancelEditor()
  emit('close')
}

/** Whether the editor view is showing. */
const showEditor = computed(() => isCreating.value || editingTemplate.value !== null)
</script>

<template>
  <BaseModal
    :open="open"
    title="Manage Templates"
    max-width="640px"
    @close="handleClose"
  >
    <!-- Editor view -->
    <div v-if="showEditor" class="template-manager__editor">
      <div class="template-manager__editor-note">
        Changes only affect future config dirs, not existing ones.
      </div>
      <label class="template-manager__field">
        <span class="template-manager__label">Name</span>
        <input
          v-model="editorName"
          class="template-manager__input"
          type="text"
          placeholder="Template name"
        />
      </label>
      <label class="template-manager__field">
        <span class="template-manager__label">Description</span>
        <textarea
          v-model="editorDescription"
          class="template-manager__textarea"
          rows="2"
          placeholder="Short description"
        />
      </label>
      <label class="template-manager__field">
        <span class="template-manager__label">CLAUDE.md Content</span>
        <textarea
          v-model="editorClaudeMd"
          class="template-manager__textarea template-manager__textarea--tall"
          rows="8"
          placeholder="Markdown instructions for the agent..."
        />
      </label>
      <label class="template-manager__field">
        <span class="template-manager__label">Settings Overrides (JSON)</span>
        <textarea
          v-model="editorSettingsJson"
          class="template-manager__textarea template-manager__textarea--mono"
          rows="3"
          placeholder='{"key": "value"}'
        />
      </label>
      <label class="template-manager__field">
        <span class="template-manager__label">MCP Servers (JSON)</span>
        <textarea
          v-model="editorMcpJson"
          class="template-manager__textarea template-manager__textarea--mono"
          rows="3"
          placeholder='{"server-name": {"command": "..."}}'
        />
      </label>
      <div v-if="templateStore.error" class="template-manager__error">
        {{ templateStore.error }}
      </div>
      <div class="template-manager__editor-actions">
        <button
          class="template-manager__btn template-manager__btn--secondary"
          type="button"
          @click="cancelEditor"
        >
          Cancel
        </button>
        <button
          class="template-manager__btn template-manager__btn--primary"
          type="button"
          :disabled="!editorName.trim()"
          @click="saveEditor"
        >
          {{ isCreating ? 'Create' : 'Save' }}
        </button>
      </div>
    </div>

    <!-- List view -->
    <div v-else class="template-manager__list">
      <div class="template-manager__header">
        <input
          v-model="searchQuery"
          class="template-manager__search"
          type="text"
          placeholder="Search templates..."
        />
        <button
          class="template-manager__btn template-manager__btn--primary"
          type="button"
          @click="openNewEditor"
        >
          + New Template
        </button>
      </div>

      <!-- Loading -->
      <div v-if="templateStore.isLoading" class="template-manager__loading">
        Loading templates...
      </div>

      <template v-else>
        <!-- Built-in section -->
        <div v-if="filteredCanned.length > 0" class="template-manager__section">
          <h3 class="template-manager__section-title">Built-in Templates</h3>
          <div
            v-for="tmpl in filteredCanned"
            :key="tmpl.id"
            class="template-manager__card"
          >
            <div class="template-manager__card-info">
              <span class="template-manager__card-name">{{ tmpl.name }}</span>
              <span class="template-manager__badge template-manager__badge--canned">Built-in</span>
            </div>
            <div class="template-manager__card-desc">{{ tmpl.description }}</div>
            <div class="template-manager__card-actions">
              <button
                class="template-manager__action"
                type="button"
                title="Clone to custom template"
                @click="handleDuplicate(tmpl.id)"
              >
                Duplicate
              </button>
            </div>
          </div>
        </div>

        <!-- Custom section -->
        <div class="template-manager__section">
          <h3 class="template-manager__section-title">My Templates</h3>
          <div
            v-for="tmpl in filteredCustom"
            :key="tmpl.id"
            class="template-manager__card"
          >
            <div class="template-manager__card-info">
              <span class="template-manager__card-name">{{ tmpl.name }}</span>
              <span class="template-manager__badge template-manager__badge--custom">Custom</span>
            </div>
            <div class="template-manager__card-desc">{{ tmpl.description }}</div>
            <div class="template-manager__card-actions">
              <button
                class="template-manager__action"
                type="button"
                @click="openEditEditor(tmpl)"
              >
                Edit
              </button>
              <button
                class="template-manager__action"
                type="button"
                @click="handleDuplicate(tmpl.id)"
              >
                Duplicate
              </button>
              <button
                class="template-manager__action template-manager__action--danger"
                type="button"
                @click="handleDelete(tmpl.id)"
              >
                {{ confirmDeleteId === tmpl.id ? 'Confirm Delete' : 'Delete' }}
              </button>
            </div>
          </div>
          <div v-if="filteredCustom.length === 0" class="template-manager__empty">
            No custom templates yet. Create one or duplicate a built-in.
          </div>
        </div>
      </template>
    </div>
  </BaseModal>
</template>

<style scoped>
.template-manager__header {
  display: flex;
  gap: 0.5rem;
  margin-bottom: 1rem;
}

.template-manager__search {
  flex: 1;
  padding: 0.4rem 0.6rem;
  background: var(--base);
  border: 1px solid var(--stroke);
  border-radius: 4px;
  color: var(--text-default);
  font-size: 12px;
  outline: none;
}

.template-manager__search:focus {
  border-color: var(--info);
}

.template-manager__section {
  margin-bottom: 1.25rem;
}

.template-manager__section-title {
  font-size: 10px;
  font-weight: 600;
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin: 0 0 0.5rem;
}

.template-manager__card {
  padding: 0.6rem 0.75rem;
  border: 1px solid var(--stroke);
  border-radius: 6px;
  margin-bottom: 0.4rem;
  background: var(--base);
}

.template-manager__card-info {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin-bottom: 0.2rem;
}

.template-manager__card-name {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-default);
}

.template-manager__badge {
  font-size: 0.65rem;
  padding: 0.1rem 0.35rem;
  border-radius: 3px;
  font-weight: 500;
}

.template-manager__badge--canned {
  background: color-mix(in srgb, var(--info) 20%, transparent);
  color: var(--info);
}

.template-manager__badge--custom {
  background: color-mix(in srgb, var(--success) 20%, transparent);
  color: var(--success);
}

.template-manager__card-desc {
  font-size: 10px;
  color: var(--text-muted);
  margin-bottom: 0.3rem;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.template-manager__card-actions {
  display: flex;
  gap: 0.4rem;
}

.template-manager__action {
  background: none;
  border: 1px solid var(--stroke);
  color: var(--text-secondary);
  font-size: 10px;
  padding: 0.15rem 0.4rem;
  border-radius: 3px;
  cursor: pointer;
  transition: all var(--transition-fast);
}

.template-manager__action:hover {
  color: var(--text-default);
  border-color: var(--text-muted);
}

.template-manager__action--danger {
  color: var(--danger);
}

.template-manager__action--danger:hover {
  color: var(--danger);
  border-color: var(--danger);
}

.template-manager__loading,
.template-manager__empty {
  padding: 1rem;
  text-align: center;
  font-size: 12px;
  color: var(--text-muted);
  font-style: italic;
}

/* Editor styles */

.template-manager__editor-note {
  font-size: 10px;
  color: var(--text-muted);
  font-style: italic;
  margin-bottom: 0.75rem;
}

.template-manager__field {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  margin-bottom: 0.6rem;
}

.template-manager__label {
  font-size: 10px;
  font-weight: 500;
  color: var(--text-secondary);
}

.template-manager__input,
.template-manager__textarea {
  padding: 0.4rem 0.6rem;
  background: var(--base);
  border: 1px solid var(--stroke);
  border-radius: 4px;
  color: var(--text-default);
  font-size: 12px;
  outline: none;
  resize: vertical;
}

.template-manager__input:focus,
.template-manager__textarea:focus {
  border-color: var(--info);
}

.template-manager__textarea--tall {
  min-height: 120px;
}

.template-manager__textarea--mono {
  font-family: var(--font-mono);
  font-size: 10px;
}

.template-manager__error {
  font-size: 10px;
  color: var(--danger);
  margin-bottom: 0.5rem;
}

.template-manager__editor-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 0.5rem;
}

.template-manager__btn {
  padding: 0.35rem 0.75rem;
  border-radius: 4px;
  font-size: 12px;
  cursor: pointer;
  border: 1px solid var(--stroke);
  transition: all var(--transition-fast);
}

.template-manager__btn--primary {
  background: var(--info);
  color: #fff;
  border-color: var(--info);
}

.template-manager__btn--primary:hover:not(:disabled) {
  opacity: 0.9;
}

.template-manager__btn--primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.template-manager__btn--secondary {
  background: none;
  color: var(--text-secondary);
}

.template-manager__btn--secondary:hover {
  color: var(--text-default);
  border-color: var(--text-muted);
}
</style>
