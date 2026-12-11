// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkspaceLayout } from '../WorkspaceLayout'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function createMockDataTransfer(): DataTransfer {
  const store = new Map<string, string>()
  return {
    dropEffect: 'none',
    effectAllowed: 'all',
    files: [] as unknown as FileList,
    items: [] as unknown as DataTransferItemList,
    types: [],
    clearData: () => store.clear(),
    getData: (format: string) => store.get(format) ?? '',
    setData: (format: string, data: string) => {
      store.set(format, data)
    },
    setDragImage: () => {},
  } as unknown as DataTransfer
}

function dispatchDragEvent(
  element: Element,
  type: 'dragstart' | 'dragover' | 'dragleave' | 'drop' | 'dragend',
  options: {
    clientY?: number
    dataTransfer?: DataTransfer
  } = {},
): Event {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clientY', { value: options.clientY ?? 0 })
  Object.defineProperty(event, 'dataTransfer', {
    value: options.dataTransfer ?? createMockDataTransfer(),
  })
  element.dispatchEvent(event)
  return event
}

function mockRowRect(row: HTMLElement, top = 100, height = 40) {
  vi.spyOn(row, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    right: 240,
    top,
    bottom: top + height,
    width: 240,
    height,
    x: 0,
    y: top,
    toJSON: () => ({}),
  } as DOMRect)
}

function getLayerRowById(container: HTMLElement, id: string): HTMLElement | null {
  return container.querySelector<HTMLElement>(`.layers-tree .layer-row[data-layer-id="${id}"]`)
}

function getVisibleLayerOrder(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll<HTMLElement>('.layers-tree .layer-row')).map(
    (el) => el.dataset.layerId ?? '',
  )
}

function getSvgPaintOrderIds(container: HTMLElement): string[] {
  return Array.from(
    container.querySelectorAll<SVGGElement>('svg.composition-svg g[data-object-id]'),
  ).map((el) => el.getAttribute('data-object-id') ?? '')
}

function createStagePointerEvent(
  type: string,
  options: { clientX?: number; clientY?: number } = {},
): Event {
  const EventCtor = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent
  const event = new EventCtor(type, {
    bubbles: true,
    cancelable: true,
    clientX: options.clientX ?? 0,
    clientY: options.clientY ?? 0,
    button: 0,
  })
  if (!('pointerId' in event)) {
    Object.defineProperty(event, 'pointerId', { value: 1 })
  }
  if (!('pointerType' in event)) {
    Object.defineProperty(event, 'pointerType', { value: 'mouse' })
  }
  return event
}

describe('Phase 4A.4 Layer Reordering, Grouping & Hierarchy UI integration', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    await act(async () => {
      root.render(<WorkspaceLayout />)
      await Promise.resolve()
    })
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
    vi.restoreAllMocks()
  })

  it('reorders layers via drag-and-drop (before/after/inside), shows visual drop indicators, updates SVG paint order, and blocks invalid drops', () => {
    // Initially in Title Reveal: Main Title comes before Subtitle
    const initialDomOrder = getVisibleLayerOrder(container)
    const initialSvgOrder = getSvgPaintOrderIds(container)
    expect(initialDomOrder.indexOf('layer-main-title')).toBeLessThan(
      initialDomOrder.indexOf('layer-subtitle'),
    )
    expect(initialSvgOrder.indexOf('layer-main-title')).toBeLessThan(
      initialSvgOrder.indexOf('layer-subtitle'),
    )

    // Background is locked and must not be draggable
    const bgRow = getLayerRowById(container, 'layer-background')!
    expect(bgRow.getAttribute('draggable')).toBe('false')

    // Drag Subtitle before Main Title
    const subtitleRow = getLayerRowById(container, 'layer-subtitle')!
    const mainTitleRow = getLayerRowById(container, 'layer-main-title')!
    mockRowRect(mainTitleRow, 100, 40) // upper band < 28% -> clientY 104 => 'before'

    const dt = createMockDataTransfer()
    act(() => {
      dispatchDragEvent(subtitleRow, 'dragstart', { dataTransfer: dt })
    })
    expect(getLayerRowById(container, 'layer-subtitle')?.classList.contains('is-dragging')).toBe(
      true,
    )

    act(() => {
      dispatchDragEvent(mainTitleRow, 'dragover', { clientY: 104, dataTransfer: dt })
    })
    expect(getLayerRowById(container, 'layer-main-title')?.classList.contains('drop-before')).toBe(
      true,
    )

    act(() => {
      dispatchDragEvent(mainTitleRow, 'drop', { clientY: 104, dataTransfer: dt })
      dispatchDragEvent(subtitleRow, 'dragend', { dataTransfer: dt })
    })

    // Both LayersPanel DOM order and SVG paint order now have Subtitle before Main Title
    const afterOrder = getVisibleLayerOrder(container)
    const afterSvgOrder = getSvgPaintOrderIds(container)
    expect(afterOrder.indexOf('layer-subtitle')).toBeLessThan(
      afterOrder.indexOf('layer-main-title'),
    )
    expect(afterSvgOrder.indexOf('layer-subtitle')).toBeLessThan(
      afterSvgOrder.indexOf('layer-main-title'),
    )

    // Now drag Main Title INSIDE Decorative Elements group (middle band 28%-72% => 'inside')
    const decorGroupRow = getLayerRowById(container, 'layer-decor-group')!
    mockRowRect(decorGroupRow, 200, 40)
    const dt2 = createMockDataTransfer()
    act(() => {
      dispatchDragEvent(getLayerRowById(container, 'layer-main-title')!, 'dragstart', {
        dataTransfer: dt2,
      })
      dispatchDragEvent(decorGroupRow, 'dragover', { clientY: 220, dataTransfer: dt2 })
    })
    expect(
      getLayerRowById(container, 'layer-decor-group')?.classList.contains('drop-inside'),
    ).toBe(true)

    act(() => {
      dispatchDragEvent(decorGroupRow, 'drop', { clientY: 220, dataTransfer: dt2 })
      dispatchDragEvent(getLayerRowById(container, 'layer-main-title')!, 'dragend', {
        dataTransfer: dt2,
      })
    })

    const movedTitleRow = getLayerRowById(container, 'layer-main-title')!
    expect(movedTitleRow.dataset.depth).toBe('1')
    expect(
      container
        .querySelector('g[data-object-id="layer-decor-group"]')
        ?.querySelector('g[data-object-id="layer-main-title"]'),
    ).not.toBeNull()

    // Invalid drop: dragging Decorative Elements group onto its child Orbit Ring must NOT show indicator or mutate state
    const undoBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!
    const orbitRow = getLayerRowById(container, 'layer-decor-orbit')!
    mockRowRect(orbitRow, 240, 40)
    const dt3 = createMockDataTransfer()
    act(() => {
      dispatchDragEvent(getLayerRowById(container, 'layer-decor-group')!, 'dragstart', {
        dataTransfer: dt3,
      })
      dispatchDragEvent(orbitRow, 'dragover', { clientY: 250, dataTransfer: dt3 })
    })
    expect(orbitRow.classList.contains('drop-before')).toBe(false)
    expect(orbitRow.classList.contains('drop-inside')).toBe(false)
    act(() => {
      dispatchDragEvent(orbitRow, 'drop', { clientY: 250, dataTransfer: dt3 })
      dispatchDragEvent(getLayerRowById(container, 'layer-decor-group')!, 'dragend', {
        dataTransfer: dt3,
      })
    })
    // Still depth 1 inside decor group (unchanged by invalid drop)
    expect(getLayerRowById(container, 'layer-main-title')?.dataset.depth).toBe('1')

    // Undo twice reverts Main Title move out of group and Subtitle reorder
    act(() => {
      undoBtn.click()
    })
    expect(getLayerRowById(container, 'layer-main-title')?.dataset.depth).toBe('0')
    act(() => {
      undoBtn.click()
    })
    expect(getVisibleLayerOrder(container).indexOf('layer-main-title')).toBeLessThan(
      getVisibleLayerOrder(container).indexOf('layer-subtitle'),
    )
  })

  it('supports Ctrl+Click and Shift+Click multi-selection, Group/Ungroup via buttons and shortcuts, expand/collapse, Undo/Redo, and Phase 4A.2 stage drag', () => {
    // Ctrl+Click Subtitle while Main Title is selected -> 2 layers selected
    const subtitleRow = getLayerRowById(container, 'layer-subtitle')!
    act(() => {
      subtitleRow.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    })
    expect(container.querySelector('.panel-footer-hint')?.textContent).toContain('2 layers selected')

    const groupBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Group selected layers"]',
    )!
    expect(groupBtn.disabled).toBe(false)

    // Record world transform attributes before grouping
    const titleSvgBefore = container
      .querySelector('g[data-object-id="layer-main-title"]')!
      .getAttribute('transform')
    const subtitleSvgBefore = container
      .querySelector('g[data-object-id="layer-subtitle"]')!
      .getAttribute('transform')
    expect(titleSvgBefore).toBe('translate(960 528) rotate(0) scale(1 1)')
    expect(subtitleSvgBefore).toBe('translate(960 622) rotate(0) scale(1 1)')

    // Click Group button
    act(() => {
      groupBtn.click()
    })

    // Group 1 created & selected; Main Title and Subtitle are depth 1 inside Group 1
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Group 1')
    const groupRow = getLayerRowById(container, 'obj-group-1')!
    expect(groupRow).not.toBeNull()
    expect(groupRow.getAttribute('aria-expanded')).toBe('true')
    expect(getLayerRowById(container, 'layer-main-title')?.dataset.depth).toBe('1')
    expect(getLayerRowById(container, 'layer-subtitle')?.dataset.depth).toBe('1')

    // Group 1 renders in SVG containing both children, and Group center is (960, 575)
    const svgGroupEl = container.querySelector('g[data-object-id="obj-group-1"]')!
    expect(svgGroupEl).not.toBeNull()
    expect(svgGroupEl.getAttribute('transform')).toBe('translate(960 575) rotate(0) scale(1 1)')
    expect(
      svgGroupEl.querySelector('g[data-object-id="layer-main-title"]')?.getAttribute('transform'),
    ).toBe('translate(0 -47) rotate(0) scale(1 1)')
    expect(
      svgGroupEl.querySelector('g[data-object-id="layer-subtitle"]')?.getAttribute('transform'),
    ).toBe('translate(0 47) rotate(0) scale(1 1)')

    // Expand/collapse group hides/shows nested child rows
    const collapseBtn = groupRow.querySelector<HTMLButtonElement>(
      'button[aria-label="Collapse Group 1"]',
    )!
    act(() => {
      collapseBtn.click()
    })
    expect(getLayerRowById(container, 'layer-main-title')).toBeNull()
    const expandBtn = getLayerRowById(container, 'obj-group-1')!.querySelector<HTMLButtonElement>(
      'button[aria-label="Expand Group 1"]',
    )!
    act(() => {
      expandBtn.click()
    })
    expect(getLayerRowById(container, 'layer-main-title')).not.toBeNull()

    // Phase 4A.2 stage drag on nested Main Title inside Group 1 works smoothly
    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 960,
      height: 540,
      right: 960,
      bottom: 540,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect)

    const nestedTitleSvg = svgGroupEl.querySelector('g[data-object-id="layer-main-title"]')!
    act(() => {
      nestedTitleSvg.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      nestedTitleSvg.dispatchEvent(createStagePointerEvent('pointerdown', { clientX: 480, clientY: 264 }))
      svg.dispatchEvent(createStagePointerEvent('pointermove', { clientX: 500, clientY: 274 }))
      svg.dispatchEvent(createStagePointerEvent('pointerup', { clientX: 500, clientY: 274 }))
    })
    // Local transform moved by (+40, +20) at 0.5x stage scale
    expect(
      container
        .querySelector('g[data-object-id="layer-main-title"]')
        ?.getAttribute('transform'),
    ).toBe('translate(40 -27) rotate(0) scale(1 1)')

    // Select Group 1 and Ungroup via Ctrl+Shift+G
    act(() => {
      getLayerRowById(container, 'obj-group-1')!.click()
    })
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'G',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      )
    })

    expect(getLayerRowById(container, 'obj-group-1')).toBeNull()
    expect(getLayerRowById(container, 'layer-main-title')?.dataset.depth).toBe('0')
    expect(getLayerRowById(container, 'layer-subtitle')?.dataset.depth).toBe('0')
    // Subtitle reverted cleanly back to (960, 568) in root world space
    expect(
      container.querySelector('g[data-object-id="layer-subtitle"]')?.getAttribute('transform'),
    ).toBe(subtitleSvgBefore)

    // Undo restores Group 1, Redo removes it again
    const undoBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!
    const redoBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Redo"]')!
    act(() => {
      undoBtn.click()
    })
    expect(getLayerRowById(container, 'obj-group-1')).not.toBeNull()
    act(() => {
      redoBtn.click()
    })
    expect(getLayerRowById(container, 'obj-group-1')).toBeNull()

    // Shift+Click range selection works and TopToolbar Edit -> Group Layers (Ctrl+G) works
    act(() => {
      getLayerRowById(container, 'layer-main-title')!.click()
      getLayerRowById(container, 'layer-subtitle')!.dispatchEvent(
        new MouseEvent('click', { bubbles: true, shiftKey: true }),
      )
    })
    expect(container.querySelector('.panel-footer-hint')?.textContent).toContain('2 layers selected')

    const editMenuBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.menu-trigger'),
    ).find((b) => b.textContent === 'Edit')!
    act(() => {
      editMenuBtn.click()
    })
    const groupMenuItem = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.menu-item'),
    ).find((b) => b.textContent?.includes('Group Layers'))!
    act(() => {
      groupMenuItem.click()
    })
    expect(getLayerRowById(container, 'obj-group-1')).not.toBeNull()
  })
})
