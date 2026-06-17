<script setup lang="ts">
// ---------------------------------------------------------------------------
// WorkspaceEmptyState
// ---------------------------------------------------------------------------
// Shown when no tabs are open in the current context. Displays a decorative
// icon, a heading, and keyboard shortcut hints to guide the user.
// ---------------------------------------------------------------------------
</script>

<template>
  <div class="workspace-empty-state">
    <!-- Decorative icon — no semantic meaning -->
    <span class="workspace-empty-state__icon" aria-hidden="true">&#9109;</span>

    <h3 class="workspace-empty-state__heading">No open sessions</h3>

    <p class="workspace-empty-state__hint">
      Click a session in the sidebar to open it as a tab, or use a shortcut:
    </p>

    <ul class="workspace-empty-state__shortcuts">
      <li>
        <kbd class="workspace-empty-state__kbd">Ctrl</kbd>+<kbd class="workspace-empty-state__kbd">N</kbd>
        <span class="workspace-empty-state__label">New session</span>
      </li>
      <li>
        <kbd class="workspace-empty-state__kbd">Ctrl</kbd>+<kbd class="workspace-empty-state__kbd">P</kbd>
        <span class="workspace-empty-state__label">Command palette</span>
      </li>
      <li>
        <kbd class="workspace-empty-state__kbd">Ctrl</kbd>+<kbd class="workspace-empty-state__kbd">B</kbd>
        <span class="workspace-empty-state__label">Toggle sidebar</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.workspace-empty-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  user-select: none;
}

.workspace-empty-state__icon {
  font-size: 28px;
  opacity: 0.2;
  color: var(--text-muted);
}

.workspace-empty-state__heading {
  font-family: var(--font-heading);
  font-size: 9px;
  color: var(--text-secondary);
  letter-spacing: 0.5px;
}

.workspace-empty-state__hint {
  font-family: var(--font-body);
  font-size: 11px;
  color: var(--text-muted);
  text-align: center;
  max-width: 300px;
  line-height: 1.5;
}

.workspace-empty-state__shortcuts {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  list-style: none;
  padding: 0;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-muted);
}

.workspace-empty-state__shortcuts li {
  display: flex;
  align-items: center;
  gap: 6px;
}

.workspace-empty-state__kbd {
  display: inline-block;
  padding: 1px 5px;
  background: var(--surface);
  border: 1px solid var(--stroke);
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-secondary);
  line-height: 1.4;
}

.workspace-empty-state__label {
  color: var(--text-muted);
}
</style>
