import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'

import { makeImageRef } from '@/test/factories'
import type { ImageRef } from '@/types/browser'
import MessageImageGallery from './MessageImageGallery.vue'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

// Logger bridge reaches Tauri events; stub those so vitest/jsdom doesn't
// blow up when `log.debug`/`log.warn` fire inside the gallery.
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// Deterministic `convertFileSrc` so we can assert `<img src>` values directly.
vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: vi.fn((path: string) => `mock-asset://${path}`),
}))

// Stub the lightbox. The gallery's job is "open at index N" — exercising the
// real lightbox here would drag in context-flag + command-registry setup
// that's already covered by `ImageLightbox.spec.ts`. A stub lets us assert
// the props the gallery passes down.
vi.mock('@/components/ImageLightbox.vue', () => ({
  default: defineComponent({
    name: 'ImageLightboxStub',
    props: {
      attachments: { type: Array, required: true },
      startIndex: { type: Number, required: true },
      open: { type: Boolean, required: true },
    },
    emits: ['close', 'navigate'],
    setup(props) {
      return () =>
        h('div', {
          class: 'lightbox-stub',
          'data-open': String(props.open),
          'data-start-index': String(props.startIndex),
          'data-count': String((props.attachments as unknown[]).length),
        })
    },
  }),
}))

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mountGallery(attachments: ImageRef[]): VueWrapper {
  return mount(MessageImageGallery, {
    props: { attachments },
  })
}

function makeRefs(n: number): ImageRef[] {
  return Array.from({ length: n }, (_, i) =>
    makeImageRef({ path: `/cache/gallery-${i}.png`, display_name: `img-${i}.png` }),
  )
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('MessageImageGallery', () => {
  let wrapper: VueWrapper | undefined

  afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
  })

  it('renders one thumbnail per attachment with convertFileSrc sources (R-007.1)', () => {
    const refs = makeRefs(4)
    wrapper = mountGallery(refs)

    const thumbs = wrapper.findAll('button.gallery-thumb')
    expect(thumbs).toHaveLength(4)

    const imgs = wrapper.findAll('img.gallery-thumb__img')
    expect(imgs).toHaveLength(4)
    imgs.forEach((img, i) => {
      expect(img.attributes('src')).toBe(`mock-asset:///cache/gallery-${i}.png`)
      expect(img.attributes('alt')).toBe(`img-${i}.png`)
    })
  })

  it('renders all thumbnails as siblings inside the wrap container (R-007.3)', () => {
    // jsdom does not evaluate scoped <style> — instead assert the structural
    // contract the CSS relies on: every thumbnail is a direct child of the
    // `.message-image-gallery` container (which has `flex-wrap: wrap` in the
    // component stylesheet). That way a layout regression — e.g. nesting
    // thumbs inside a sub-wrapper — would break this test.
    wrapper = mountGallery(makeRefs(7))

    const container = wrapper.get('.message-image-gallery')
    const directChildButtons = Array.from(container.element.children).filter(
      (el) => el.tagName === 'BUTTON' && el.classList.contains('gallery-thumb'),
    )
    expect(directChildButtons).toHaveLength(7)
  })

  it('click on a thumbnail opens the lightbox at the matching index (R-007.4)', async () => {
    wrapper = mountGallery(makeRefs(3))

    // Initially closed.
    let stub = wrapper.get('.lightbox-stub')
    expect(stub.attributes('data-open')).toBe('false')
    expect(stub.attributes('data-count')).toBe('3')

    // Click the third thumbnail.
    await wrapper.findAll('button.gallery-thumb')[2].trigger('click')

    stub = wrapper.get('.lightbox-stub')
    expect(stub.attributes('data-open')).toBe('true')
    expect(stub.attributes('data-start-index')).toBe('2')
  })

  it('swaps to the broken-image placeholder when <img> onerror fires, keeping the button clickable (R-012.1)', async () => {
    const refs = makeRefs(2)
    wrapper = mountGallery(refs)

    const imgs = wrapper.findAll('img.gallery-thumb__img')
    expect(imgs).toHaveLength(2)

    // Fire onerror on the second thumbnail — the gallery should flip that
    // slot into broken-placeholder mode without unmounting the button.
    await imgs[1].trigger('error')

    const thumbs = wrapper.findAll('button.gallery-thumb')
    expect(thumbs).toHaveLength(2)
    // First still has its <img>, second should have swapped to the placeholder.
    expect(thumbs[0].find('img.gallery-thumb__img').exists()).toBe(true)
    expect(thumbs[0].find('.gallery-thumb__broken').exists()).toBe(false)
    expect(thumbs[1].find('img.gallery-thumb__img').exists()).toBe(false)
    const placeholder = thumbs[1].find('.gallery-thumb__broken')
    expect(placeholder.exists()).toBe(true)
    expect(placeholder.attributes('title')).toContain('/cache/gallery-1.png')
    expect(thumbs[1].classes()).toContain('gallery-thumb--broken')

    // Button is still clickable and still opens the lightbox at index 1.
    await thumbs[1].trigger('click')
    const stub = wrapper.get('.lightbox-stub')
    expect(stub.attributes('data-open')).toBe('true')
    expect(stub.attributes('data-start-index')).toBe('1')
  })

  it('maps ImageRef[] plus brokenMap into LightboxImage[] for the lightbox', async () => {
    const refs = makeRefs(2)
    wrapper = mountGallery(refs)

    // Break the second thumbnail — the mapping must carry broken state through.
    await wrapper.findAll('img.gallery-thumb__img')[1].trigger('error')

    const stub = wrapper.getComponent({ name: 'ImageLightboxStub' })
    const images = stub.props('attachments') as Array<{
      path: string
      displayName: string | null
      broken: boolean
    }>
    expect(images).toEqual([
      { path: '/cache/gallery-0.png', displayName: 'img-0.png', broken: false },
      { path: '/cache/gallery-1.png', displayName: 'img-1.png', broken: true },
    ])
  })

  it('exposes role="list" on the container and role="listitem" on each thumbnail (R-017.3)', () => {
    const refs = makeRefs(3)
    wrapper = mountGallery(refs)

    const container = wrapper.get('.message-image-gallery')
    expect(container.attributes('role')).toBe('list')
    expect(container.attributes('aria-label')).toBe('3 attached images')

    const thumbs = wrapper.findAll('button.gallery-thumb')
    expect(thumbs).toHaveLength(3)
    thumbs.forEach((thumb, i) => {
      expect(thumb.attributes('role')).toBe('listitem')
      expect(thumb.attributes('aria-label')).toBe(`Open img-${i}.png`)
    })
  })

  it('renders nothing when the attachment list is empty', () => {
    wrapper = mountGallery([])
    expect(wrapper.find('.message-image-gallery').exists()).toBe(false)
    expect(wrapper.find('button.gallery-thumb').exists()).toBe(false)
  })
})
