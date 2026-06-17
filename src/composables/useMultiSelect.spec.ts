import { describe, it, expect } from 'vitest'
import { useMultiSelect } from './useMultiSelect'

interface TestItem {
  id: string
  name: string
}

function makeItems(count: number): TestItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `item-${i}`,
    name: `Item ${i}`,
  }))
}

describe('useMultiSelect', () => {
  it('starts with empty selection', () => {
    const { selected, selectedCount, hasSelection, lastSelected } = useMultiSelect<TestItem>()
    expect(selected.value.size).toBe(0)
    expect(selectedCount.value).toBe(0)
    expect(hasSelection.value).toBe(false)
    expect(lastSelected.value).toBeNull()
  })

  it('selectSingle selects one item and clears others', () => {
    const { selectSingle, selected, selectedCount, lastSelected } = useMultiSelect<TestItem>()

    selectSingle('item-0')
    expect(selected.value.has('item-0')).toBe(true)
    expect(selectedCount.value).toBe(1)
    expect(lastSelected.value).toBe('item-0')

    // Selecting another clears the first
    selectSingle('item-1')
    expect(selected.value.has('item-0')).toBe(false)
    expect(selected.value.has('item-1')).toBe(true)
    expect(selectedCount.value).toBe(1)
    expect(lastSelected.value).toBe('item-1')
  })

  it('toggle adds and removes without clearing others', () => {
    const { toggle, selected, selectedCount } = useMultiSelect<TestItem>()

    toggle('item-0')
    expect(selected.value.has('item-0')).toBe(true)
    expect(selectedCount.value).toBe(1)

    toggle('item-1')
    expect(selected.value.has('item-0')).toBe(true)
    expect(selected.value.has('item-1')).toBe(true)
    expect(selectedCount.value).toBe(2)

    // Toggle off
    toggle('item-0')
    expect(selected.value.has('item-0')).toBe(false)
    expect(selected.value.has('item-1')).toBe(true)
    expect(selectedCount.value).toBe(1)
  })

  it('rangeSelect selects from anchor to target', () => {
    const items = makeItems(5)
    const { selectSingle, rangeSelect, selected, selectedCount } = useMultiSelect<TestItem>()

    // Set anchor at item-1
    selectSingle('item-1')
    expect(selectedCount.value).toBe(1)

    // Shift+Click item-3: should select 1, 2, 3
    rangeSelect('item-3', items)
    expect(selectedCount.value).toBe(3)
    expect(selected.value.has('item-1')).toBe(true)
    expect(selected.value.has('item-2')).toBe(true)
    expect(selected.value.has('item-3')).toBe(true)
    expect(selected.value.has('item-0')).toBe(false)
    expect(selected.value.has('item-4')).toBe(false)
  })

  it('rangeSelect works in reverse direction', () => {
    const items = makeItems(5)
    const { selectSingle, rangeSelect, selected, selectedCount } = useMultiSelect<TestItem>()

    selectSingle('item-3')
    rangeSelect('item-1', items)
    expect(selectedCount.value).toBe(3)
    expect(selected.value.has('item-1')).toBe(true)
    expect(selected.value.has('item-2')).toBe(true)
    expect(selected.value.has('item-3')).toBe(true)
  })

  it('rangeSelect with no anchor falls back to single', () => {
    const items = makeItems(5)
    const { rangeSelect, selected, selectedCount, lastSelected } = useMultiSelect<TestItem>()

    rangeSelect('item-2', items)
    expect(selectedCount.value).toBe(1)
    expect(selected.value.has('item-2')).toBe(true)
    expect(lastSelected.value).toBe('item-2')
  })

  it('rangeSelect adds to existing selection', () => {
    const items = makeItems(5)
    const { toggle, rangeSelect, selected, selectedCount } = useMultiSelect<TestItem>()

    toggle('item-0')
    toggle('item-4')
    // anchor is now item-4

    rangeSelect('item-2', items)
    // Should add 2, 3, 4 to existing selection of {0, 4}
    expect(selectedCount.value).toBe(4) // 0, 2, 3, 4
    expect(selected.value.has('item-0')).toBe(true)
    expect(selected.value.has('item-2')).toBe(true)
    expect(selected.value.has('item-3')).toBe(true)
    expect(selected.value.has('item-4')).toBe(true)
  })

  it('clear resets everything', () => {
    const { toggle, clear, selected, selectedCount, hasSelection, lastSelected } =
      useMultiSelect<TestItem>()

    toggle('item-0')
    toggle('item-1')
    expect(selectedCount.value).toBe(2)

    clear()
    expect(selected.value.size).toBe(0)
    expect(selectedCount.value).toBe(0)
    expect(hasSelection.value).toBe(false)
    expect(lastSelected.value).toBeNull()
  })

  it('selectAll selects all items', () => {
    const items = makeItems(3)
    const { selectAll, selected, selectedCount } = useMultiSelect<TestItem>()

    selectAll(items)
    expect(selectedCount.value).toBe(3)
    expect(selected.value.has('item-0')).toBe(true)
    expect(selected.value.has('item-1')).toBe(true)
    expect(selected.value.has('item-2')).toBe(true)
  })

  it('isSelected returns correct values', () => {
    const { toggle, isSelected } = useMultiSelect<TestItem>()

    expect(isSelected('item-0')).toBe(false)
    toggle('item-0')
    expect(isSelected('item-0')).toBe(true)
    expect(isSelected('item-1')).toBe(false)
  })

  it('hasSelection is reactive', () => {
    const { toggle, hasSelection, clear } = useMultiSelect<TestItem>()

    expect(hasSelection.value).toBe(false)
    toggle('item-0')
    expect(hasSelection.value).toBe(true)
    clear()
    expect(hasSelection.value).toBe(false)
  })

  it('rangeSelect with unknown anchor falls back to single', () => {
    const items = makeItems(3)
    const { selectSingle, rangeSelect, selected, selectedCount } = useMultiSelect<TestItem>()

    // Select an item that won't be in the items list
    selectSingle('nonexistent')
    rangeSelect('item-1', items)
    // Anchor not found in items -> falls back to single select
    expect(selectedCount.value).toBe(1)
    expect(selected.value.has('item-1')).toBe(true)
  })
})
