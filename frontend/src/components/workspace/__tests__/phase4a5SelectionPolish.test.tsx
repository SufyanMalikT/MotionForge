// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkspaceLayout } from '../WorkspaceLayout'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function createStagePointerEvent(
  type: string,
  options: {
    clientX?: number
    clientY?: number
    pointerId?: number
    button?: number
    shiftKey?: boolean
    ctrlKey?: boolean
    metaKey?: boolean
  } = {},
): Event {
  const EventCtor = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent
  const event = new EventCtor(type, {
    bubbles: true,
    cancelable: true,
    clientX: options.clientX ?? 0,
    clientY: options.clientY ?? 0,
    button: options.button ?? 0,
    shiftKey: options.shiftKey ?? false,
    ctrlKey: options.ctrlKey ?? false,
    metaKey: options.metaKey ?? false,
  })
  if (!('pointerId' in event)) {
    Object.defineProperty(event, 'pointerId', { value: options.pointerId ?? 1 })
  } else if (options.pointerId !== undefined) {
    Object.defineProperty(event, 'pointerId', { value: options.pointerId })
  }
  if (!('pointerType' in event)) {
    Object.defineProperty(event, 'pointerType', { value: 'mouse' })
  }
  return event
}

function clickElementWithPointerSequence(
  target: Element,
  options: {
    clientX?: number
    clientY?: number
    ctrlKey?: boolean
    metaKey?: boolean
    shiftKey?: boolean
  } = {},
) {
  const clientX = options.clientX ?? 480
  const clientY = options.clientY ?? 270
  act(() => {
    target.dispatchEvent(
      createStagePointerEvent('pointerdown', {
        clientX,
        clientY,
        ctrlKey: options.ctrlKey,
        metaKey: options.metaKey,
        shiftKey: options.shiftKey,
      }),
    )
    target.dispatchEvent(
      createStagePointerEvent('pointerup', {
        clientX,
        clientY,
        ctrlKey: options.ctrlKey,
        metaKey: options.metaKey,
        shiftKey: options.shiftKey,
      }),
    )
    target.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
        ctrlKey: options.ctrlKey,
        metaKey: options.metaKey,
        shiftKey: options.shiftKey,
      }),
    )
  })
}

function createObjectViaToolbar(container: HTMLElement, label: string) {
  const addBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Add object"]')
  act(() => {
    addBtn?.click()
  })
  const menu = container.querySelector('div[aria-label="Add object menu"]')
  const item = Array.from(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []).find(
    (btn) => btn.textContent?.includes(label),
  )
  expect(item).toBeDefined()
  act(() => {
    item?.click()
  })
}

function mockSvgRect(svg: SVGSVGElement, rect = { left: 0, top: 0, width: 960, height: 540 }) {
  const fullRect = {
    ...rect,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    x: rect.left,
    y: rect.top,
    toJSON: () => rect,
  }
  vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue(fullRect as DOMRect)
  return fullRect
}

function getLayerRowById(container: HTMLElement, id: string): HTMLElement | null {
  return container.querySelector<HTMLElement>(`.layers-tree .layer-row[data-layer-id="${id}"]`)
}

function getSelectedLayerRowIds(container: HTMLElement): string[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>('.layers-tree .layer-row.is-selected'),
  ).map((el) => el.dataset.layerId ?? '')
}

function getSelectedTimelineHeaderIds(container: HTMLElement): string[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>('.timeline-track-headers .timeline-header-row.is-selected'),
  ).map((el) => el.dataset.layerId ?? '')
}

function getSelectedTimelineLaneIds(container: HTMLElement): string[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>('.timeline-rows-container .timeline-lane-row.is-selected'),
  ).map((el) => el.dataset.layerId ?? '')
}

function dispatchArrowKeySequence(
  key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown',
  options: {
    repeatCount?: number
    shiftKey?: boolean
    target?: EventTarget
    releaseKey?: boolean
  } = {},
) {
  const count = options.repeatCount ?? 1
  const target = options.target ?? window
  const releaseKey = options.releaseKey ?? true

  act(() => {
    for (let i = 0; i < count; i += 1) {
      target.dispatchEvent(
        new KeyboardEvent('keydown', {
          key,
          shiftKey: options.shiftKey ?? false,
          repeat: i > 0,
          bubbles: true,
          cancelable: true,
        }),
      )
    }
    if (releaseKey) {
      target.dispatchEvent(
        new KeyboardEvent('keyup', {
          key,
          shiftKey: options.shiftKey ?? false,
          bubbles: true,
          cancelable: true,
        }),
      )
    }
  })
}

function setControlledNumberInput(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  act(() => {
    descriptor?.set?.call(input, value)
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

describe('Phase 4A.5 Selection & Interaction Polish', () => {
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

  it('clears selection on Escape without history, prioritizes cancelling active transforms or open menus first, and clears on outer viewport click', () => {
    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg)

    const undoBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!
    expect(undoBtn.disabled).toBe(true)

    // 1. If a top menu is open, Escape closes menu WITHOUT clearing current selection
    const editMenuTrigger = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.menu-trigger'),
    ).find((btn) => btn.textContent === 'Edit')!
    act(() => {
      editMenuTrigger.click()
    })
    expect(container.querySelector('[role="menu"]')).not.toBeNull()

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('[role="menu"]')).toBeNull()
    expect(getSelectedLayerRowIds(container)).toEqual(['layer-main-title'])

    // 2. If Layers Add menu is open, Escape closes it WITHOUT clearing current selection
    const addLayerBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Add Layer"]')!
    act(() => {
      addLayerBtn.click()
    })
    expect(container.querySelector('[aria-label="Add layer object menu"]')).not.toBeNull()
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('[aria-label="Add layer object menu"]')).toBeNull()
    expect(getSelectedLayerRowIds(container)).toEqual(['layer-main-title'])

    // 3. During an active stage transform, first Escape cancels transform and keeps selection; second Escape clears selection
    const shapeGroup = container.querySelector('g[data-object-id="layer-shape-primary"]')!
    clickElementWithPointerSequence(shapeGroup, { clientX: 480, clientY: 220 })
    const eastHandle = container.querySelector('[data-handle="e"]')!
    act(() => {
      eastHandle.dispatchEvent(createStagePointerEvent('pointerdown', { clientX: 560, clientY: 220 }))
      svg.dispatchEvent(createStagePointerEvent('pointermove', { clientX: 610, clientY: 220 }))
    })
    expect(
      Number(container.querySelector<HTMLInputElement>('input[aria-label="Scale X (%)"]')?.value),
    ).toBeGreaterThan(100)

    // First Escape cancels active resize -> restores Scale X = 100%, keeps Shape Layer selected
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Scale X (%)"]')?.value).toBe('100')
    expect(getSelectedLayerRowIds(container)).toEqual(['layer-shape-primary'])

    // Second Escape clears selection with zero history
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(getSelectedLayerRowIds(container)).toEqual([])
    expect(container.querySelector('.inspector-empty-title')?.textContent).toBe('No Layer Selected')
    expect(container.querySelector('g[data-role="selection-overlay"]')).toBeNull()
    expect(undoBtn.disabled).toBe(true)

    // 4. Clicking outer viewport-canvas-host clears multi-selection cleanly
    clickElementWithPointerSequence(shapeGroup, { clientX: 480, clientY: 220 })
    clickElementWithPointerSequence(container.querySelector('g[data-object-id="layer-subtitle"]')!, {
      clientX: 480,
      clientY: 311,
      ctrlKey: true,
    })
    expect(getSelectedLayerRowIds(container)).toHaveLength(2)

    const canvasHost = container.querySelector<HTMLElement>('.viewport-canvas-host')!
    act(() => {
      canvasHost.dispatchEvent(createStagePointerEvent('pointerdown', { clientX: 10, clientY: 10 }))
      canvasHost.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    })
    expect(getSelectedLayerRowIds(container)).toEqual([])
    expect(undoBtn.disabled).toBe(true)
  })

  it('displays non-blocking multi-selection outlines on stage and synchronizes Stage, LayersPanel, TimelinePanel, and InspectorPanel across groups and children', () => {
    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg)

    // Group Shape Layer + Subtitle into Group 1
    clickElementWithPointerSequence(container.querySelector('g[data-object-id="layer-shape-primary"]')!)
    act(() => {
      getLayerRowById(container, 'layer-subtitle')!.dispatchEvent(
        new MouseEvent('click', { bubbles: true, ctrlKey: true }),
      )
    })
    act(() => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Group selected layers"]')?.click()
    })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Group 1')

    // Clicking nested child on stage selects child (not parent Group 1) and syncs all panels
    const nestedSubtitle = container.querySelector('g[data-object-id="layer-subtitle"]')!
    clickElementWithPointerSequence(nestedSubtitle, { clientX: 480, clientY: 311 })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Subtitle')
    expect(getSelectedLayerRowIds(container)).toEqual(['layer-subtitle'])
    expect(getSelectedTimelineHeaderIds(container)).toEqual(['layer-subtitle'])
    expect(getSelectedTimelineLaneIds(container)).toEqual(['layer-subtitle'])
    expect(container.querySelector('.inspector-multi-select-banner')).toBeNull()

    // Ctrl+Click Main Title on stage -> multi-selection [layer-subtitle, layer-main-title]
    const mainTitle = container.querySelector('g[data-object-id="layer-main-title"]')!
    clickElementWithPointerSequence(mainTitle, {
      clientX: 480,
      clientY: 264,
      ctrlKey: true,
    })

    expect(getSelectedLayerRowIds(container)).toEqual(['layer-subtitle', 'layer-main-title'])
    expect(getSelectedTimelineHeaderIds(container)).toEqual(['layer-subtitle', 'layer-main-title'])
    expect(getSelectedTimelineLaneIds(container)).toEqual(['layer-subtitle', 'layer-main-title'])
    expect(container.querySelector('.inspector-multi-select-banner')?.textContent).toContain(
      '2 layers selected',
    )
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Main Title')

    // Primary selection overlay + non-blocking multi-selection outline rendered on stage
    expect(container.querySelector('g[data-role="selection-overlay"]')).not.toBeNull()
    const multiContainer = container.querySelector('g[data-role="multi-selection-overlays"]')!
    expect(multiContainer).not.toBeNull()
    expect(multiContainer.getAttribute('pointer-events')).toBe('none')
    const secondaryOutline = multiContainer.querySelector(
      'g[data-role="multi-selection-outline"][data-selection-target-id="layer-subtitle"]',
    )
    expect(secondaryOutline).not.toBeNull()
    expect(secondaryOutline?.getAttribute('pointer-events')).toBe('none')
    // Overlays must never expose data-object-id
    expect(multiContainer.querySelector('[data-object-id]')).toBeNull()

    // Clicking Group 1 in Timeline header row selects Group 1 everywhere and clears multi-select banner
    const groupTimelineHdr = container.querySelector<HTMLElement>(
      '.timeline-header-row[data-layer-id="obj-group-1"]',
    )!
    act(() => {
      groupTimelineHdr.click()
    })
    expect(getSelectedLayerRowIds(container)).toEqual(['obj-group-1'])
    expect(getSelectedTimelineHeaderIds(container)).toEqual(['obj-group-1'])
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Group 1')
    expect(container.querySelector('g[data-role="multi-selection-overlays"]')).toBeNull()
  })

  it('nudges with Arrow (1 unit) and Shift+Arrow (10 units), coalesces repeated presses into 1 Undo operation, and ignores editable/slider targets', () => {
    createObjectViaToolbar(container, 'Rectangle')
    const rectGroup = container.querySelector('g[data-object-id="obj-rect-1"]')!
    expect(rectGroup.getAttribute('transform')).toBe('translate(960 540) rotate(0) scale(1 1)')

    // 1. Single ArrowRight -> +1 on X
    dispatchArrowKeySequence('ArrowRight')
    expect(rectGroup.getAttribute('transform')).toBe('translate(961 540) rotate(0) scale(1 1)')

    // 2. Shift + ArrowDown -> +10 on Y
    dispatchArrowKeySequence('ArrowDown', { shiftKey: true })
    expect(rectGroup.getAttribute('transform')).toBe('translate(961 550) rotate(0) scale(1 1)')

    // 3. Repeated held ArrowLeft x5 before keyup -> -5 on X, recorded as ONE undo step
    dispatchArrowKeySequence('ArrowLeft', { repeatCount: 5 })
    expect(rectGroup.getAttribute('transform')).toBe('translate(956 550) rotate(0) scale(1 1)')

    // 4. Pressing ArrowUp inside editable input or slider must NOT nudge Rectangle 1
    const posXInput = container.querySelector<HTMLInputElement>('input[aria-label="Position X"]')!
    posXInput.focus()
    dispatchArrowKeySequence('ArrowUp', { target: posXInput })
    expect(rectGroup.getAttribute('transform')).toBe('translate(956 550) rotate(0) scale(1 1)')

    const timelineRuler = container.querySelector<HTMLElement>('.timeline-ruler')!
    timelineRuler.focus()
    dispatchArrowKeySequence('ArrowRight', { target: timelineRuler })
    expect(rectGroup.getAttribute('transform')).toBe('translate(956 550) rotate(0) scale(1 1)')
    expect(container.querySelector('.timeline-frame-meta')?.textContent).toContain('Frame 37 /')

    const rotSlider = container.querySelector<HTMLInputElement>('input[aria-label="Rotation slider"]')!
    rotSlider.focus()
    dispatchArrowKeySequence('ArrowLeft', { target: rotSlider })
    expect(rectGroup.getAttribute('transform')).toBe('translate(956 550) rotate(0) scale(1 1)')

    // 5. Undo reverts the entire 5x coalesced ArrowLeft back to 961,550 in ONE step!
    const undoBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!
    const redoBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Redo"]')!

    act(() => {
      undoBtn.click()
    })
    expect(rectGroup.getAttribute('transform')).toBe('translate(961 550) rotate(0) scale(1 1)')

    // Next Undo reverts Shift+ArrowDown back to 961,540
    act(() => {
      undoBtn.click()
    })
    expect(rectGroup.getAttribute('transform')).toBe('translate(961 540) rotate(0) scale(1 1)')

    // Redo restores step-by-step back to 956,550
    act(() => {
      redoBtn.click()
      redoBtn.click()
    })
    expect(rectGroup.getAttribute('transform')).toBe('translate(956 550) rotate(0) scale(1 1)')
  })

  it('nudges multi-selections accurately (deduplicating group+child and mapping screen directions inside rotated parent groups) while protecting locked layers', () => {
    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg)

    createObjectViaToolbar(container, 'Rectangle')
    createObjectViaToolbar(container, 'Circle')

    // Group Circle 1 alone, rotate Group 1 by 90 deg, then select nested Circle 1
    act(() => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Group selected layers"]')?.click()
    })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Group 1')

    const rotInput = container.querySelector<HTMLInputElement>('input[aria-label="Rotation (°)"]')!
    setControlledNumberInput(rotInput, '90')

    // Select nested Circle 1 inside Group 1 (rotated +90 deg)
    const nestedCircle = container.querySelector('g[data-object-id="obj-circle-1"]')!
    clickElementWithPointerSequence(nestedCircle, { clientX: 480, clientY: 270 })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Circle 1')

    // Shift+ArrowRight moves composition right (+10 screen X) -> in 90-deg-rotated parent local coords, that's local Y = -10!
    dispatchArrowKeySequence('ArrowRight', { shiftKey: true })
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Position X"]')?.value).toBe('0')
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Position Y"]')?.value).toBe(
      '-10',
    )

    // Test group + child both selected: Shift+ArrowDown moves Group 1 by +10 Y, NOT double-moving Circle 1
    act(() => {
      getLayerRowById(container, 'obj-group-1')!.dispatchEvent(
        new MouseEvent('click', { bubbles: true, ctrlKey: true }),
      )
    })
    expect(getSelectedLayerRowIds(container)).toEqual(['obj-group-1', 'obj-circle-1'])
    dispatchArrowKeySequence('ArrowDown', { shiftKey: true })

    // Primary is Group 1 (starts at 960, 540 -> now 960, 550), while Circle 1 local Y stayed -10!
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Position Y"]')?.value).toBe(
      '550',
    )
    clickElementWithPointerSequence(nestedCircle, { clientX: 480, clientY: 275 })
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Position Y"]')?.value).toBe(
      '-10',
    )

    // Lock Rectangle 1, select ONLY Rectangle 1 -> Arrow nudging must be a complete no-op with 0 new history
    const rectRow = getLayerRowById(container, 'obj-rect-1')!
    act(() => {
      rectRow.querySelector<HTMLButtonElement>('button[aria-label="Lock Rectangle 1"]')?.click()
    })
    act(() => {
      rectRow.click()
    })
    const rectGroup = container.querySelector('g[data-object-id="obj-rect-1"]')!
    expect(rectGroup.getAttribute('transform')).toBe('translate(960 540) rotate(0) scale(1 1)')

    dispatchArrowKeySequence('ArrowRight', { shiftKey: true })
    expect(rectGroup.getAttribute('transform')).toBe('translate(960 540) rotate(0) scale(1 1)')

    // Mixed selection: [Rectangle 1 (locked), Group 1 (unlocked)] -> Shift+ArrowLeft moves Group 1 by -10 X, leaves Rectangle 1 unchanged
    act(() => {
      getLayerRowById(container, 'obj-group-1')!.dispatchEvent(
        new MouseEvent('click', { bubbles: true, ctrlKey: true }),
      )
    })
    expect(container.querySelector('.inspector-multi-select-banner')?.textContent).toContain(
      '1 locked',
    )

    dispatchArrowKeySequence('ArrowLeft', { shiftKey: true })
    expect(rectGroup.getAttribute('transform')).toBe('translate(960 540) rotate(0) scale(1 1)')
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Position X"]')?.value).toBe(
      '950',
    )

    // One Undo reverts Group 1 back to 960 while Rectangle 1 remains at 960, 540
    act(() => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')?.click()
    })
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Position X"]')?.value).toBe(
      '960',
    )
    expect(rectGroup.getAttribute('transform')).toBe('translate(960 540) rotate(0) scale(1 1)')
  })
})
