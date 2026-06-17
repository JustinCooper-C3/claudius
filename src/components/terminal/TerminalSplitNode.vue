<script setup lang="ts">
import { Pane, Splitpanes } from 'splitpanes'

import { useTerminalStore } from '@/stores/useTerminalStore'
import TerminalPane from './TerminalPane.vue'

import type { SplitpanesResizedPayload } from 'splitpanes'
import type { LayoutNode } from '@/types/terminal'

// Recursive split-tree renderer (design Section 1): a split node renders
// Splitpanes with one Pane per child, a leaf renders TerminalPane. Vue keys
// are the stable nodeId/leafId values so untouched panes never remount on
// sibling mutations (R-002.2). Pane events relay upward to TerminalGrid;
// splitter sizes feed the store directly.

interface Props {
  node: LayoutNode
}

const props = defineProps<Props>()

const emit = defineEmits<{
  'split-right': [leafId: string]
  'split-down': [leafId: string]
  close: [leafId: string]
  announce: [message: string]
}>()

const store = useTerminalStore()

// Methods

/** Stable Vue key per child: leaf id or split node id. */
function keyFor(child: LayoutNode): string {
  return child.type === 'leaf' ? child.leafId : child.nodeId
}

/** Splitter drags (Splitpanes-native, R-002.8) update the stored sizes. */
function handleResized(payload: SplitpanesResizedPayload): void {
  if (props.node.type !== 'split') return
  store.setSizes(
    props.node.nodeId,
    payload.panes.map((pane) => pane.size),
  )
}
</script>

<template>
  <TerminalPane
    v-if="node.type === 'leaf'"
    :leaf-id="node.leafId"
    @split-right="emit('split-right', $event)"
    @split-down="emit('split-down', $event)"
    @close="emit('close', $event)"
    @announce="emit('announce', $event)"
  />
  <Splitpanes
    v-else
    :horizontal="node.direction === 'column'"
    @resized="handleResized"
  >
    <Pane v-for="(child, i) in node.children" :key="keyFor(child)" :size="node.sizes[i]">
      <TerminalSplitNode
        :node="child"
        @split-right="emit('split-right', $event)"
        @split-down="emit('split-down', $event)"
        @close="emit('close', $event)"
        @announce="emit('announce', $event)"
      />
    </Pane>
  </Splitpanes>
</template>
