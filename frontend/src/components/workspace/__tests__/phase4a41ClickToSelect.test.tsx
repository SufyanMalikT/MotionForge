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

function clickObjectViaFullPointerSequence(
  target: Element,
  options: {
    clientX?: number
    clientY?: number
    ctrlKey?: boolean
    metaKey?: boolean
    shiftKey?: boolean
    dispatchClickOn?: Element
  } = {},
) {
  const clientX = options.clientX ?? 480
  const clientY = options.clientY ?? 270
  const clickTarget = options.dispatchClickOn ?? target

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
    clickTarget.dispatchEvent(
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

describe('Phase 4A.4.1 Click-to-Select regression fixes', () => {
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

  it('selects unlocked objects on a single click without dragging, updates Inspector & LayersPanel, shows handles, preserves coords, and adds zero history', () => {
    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg)

    const setPointerCaptureSpy = vi.fn()
    svg.setPointerCapture = setPointerCaptureSpy
    svg.hasPointerCapture = vi.fn().mockReturnValue(false)
    svg.releasePointerCapture = vi.fn()

    const undoBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!
    expect(undoBtn.disabled).toBe(true)

    // Initial selection is Main Title; click Shape Layer (RECTANGLE) with full pointerdown -> pointerup -> click
    const shapeGroup = container.querySelector('g[data-object-id="layer-shape-primary"]')!
    const beforeTransform = shapeGroup.getAttribute('transform')
    clickObjectViaFullPointerSequence(shapeGroup, { clientX: 480, clientY: 220 })

    // Pointer capture MUST NOT happen on a non-dragged click
    expect(setPointerCaptureSpy).not.toHaveBeenCalled()
    // Selection updated immediately in Inspector, LayersPanel, and selection overlay
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Shape Layer')
    expect(getSelectedLayerRowIds(container)).toEqual(['layer-shape-primary'])
    expect(container.querySelector('g[data-role="selection-overlay"]')).not.toBeNull()
    expect(container.querySelector('[data-handle="nw"]')).not.toBeNull()
    // Coordinates unchanged and zero history created
    expect(shapeGroup.getAttribute('transform')).toBe(beforeTransform)
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Position X"]')?.value).toBe(
      '960',
    )
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Position Y"]')?.value).toBe(
      '440',
    )
    expect(undoBtn.disabled).toBe(true)

    // Even if Chromium retargets the click event onto <svg> instead of <g>, clicking must NOT deselect!
    const subtitleGroup = container.querySelector('g[data-object-id="layer-subtitle"]')!
    clickObjectViaFullPointerSequence(subtitleGroup, {
      clientX: 480,
      clientY: 311,
      dispatchClickOn: svg,
    })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Subtitle')
    expect(getSelectedLayerRowIds(container)).toEqual(['layer-subtitle'])
    expect(undoBtn.disabled).toBe(true)

    // Clicking empty stage background afterward clears selection cleanly without creating history
    const bgRect = svg.querySelector('rect[data-role="scene-background"]')!
    clickObjectViaFullPointerSequence(bgRect, { clientX: 40, clientY: 40 })
    expect(container.querySelector('.inspector-empty-title')?.textContent).toBe('No Layer Selected')
    expect(getSelectedLayerRowIds(container)).toEqual([])
    expect(container.querySelector('g[data-role="selection-overlay"]')).toBeNull()
    expect(undoBtn.disabled).toBe(true)
  })

  it('selects all supported object types (RECTANGLE, CIRCLE, ELLIPSE, LINE with hit target, TEXT) and already-selected objects via simple click', () => {
    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg)

    createObjectViaToolbar(container, 'Circle')
    createObjectViaToolbar(container, 'Ellipse')
    createObjectViaToolbar(container, 'Line')
    createObjectViaToolbar(container, 'Text')

    // Click each created object by its rendered geometry child (simulating real target inside <g>)
    const circleEl = container.querySelector('g[data-object-id="obj-circle-1"] circle')!
    clickObjectViaFullPointerSequence(circleEl, { clientX: 480, clientY: 270 })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Circle 1')
    expect(container.querySelector('[data-handle="nw"]')).not.toBeNull()

    // Click already-selected Circle 1 again -> stays selected cleanly
    clickObjectViaFullPointerSequence(circleEl, { clientX: 480, clientY: 270 })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Circle 1')
    expect(getSelectedLayerRowIds(container)).toEqual(['obj-circle-1'])

    const ellipseEl = container.querySelector('g[data-object-id="obj-ellipse-1"] ellipse')!
    clickObjectViaFullPointerSequence(ellipseEl, { clientX: 480, clientY: 270 })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Ellipse 1')
    expect(container.querySelector('[data-handle="e"]')).not.toBeNull()

    // Click LINE via its wide transparent hit-target stroke
    const lineHitTarget = container.querySelector(
      'g[data-object-id="obj-line-1"] line[data-role="hit-target"]',
    )!
    expect(lineHitTarget).not.toBeNull()
    clickObjectViaFullPointerSequence(lineHitTarget, { clientX: 480, clientY: 270 })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Line 1')
    expect(container.querySelector('[data-handle="line-start"]')).not.toBeNull()
    expect(container.querySelector('[data-handle="line-end"]')).not.toBeNull()

    const textEl = container.querySelector('g[data-object-id="obj-text-1"] text')!
    clickObjectViaFullPointerSequence(textEl, { clientX: 480, clientY: 270 })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Text 1')
    expect(container.querySelector('[data-handle="se"]')).not.toBeNull()
  })

  it('enforces the 4px CSS drag threshold so sub-threshold jitter does not move or record history, while >= 4px drags capture pointer and update coords', () => {
    createObjectViaToolbar(container, 'Rectangle')
    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg)

    const setPointerCaptureSpy = vi.fn()
    svg.setPointerCapture = setPointerCaptureSpy
    svg.hasPointerCapture = vi.fn().mockReturnValue(false)
    svg.releasePointerCapture = vi.fn()

    const rectGroup = container.querySelector('g[data-object-id="obj-rect-1"]')!
    // Deselect first via background click so Undo reflects only Rectangle creation (1 item)
    // Wait: let's click Main Title first, then click Rectangle with 2.5px jitter
    clickObjectViaFullPointerSequence(container.querySelector('g[data-object-id="layer-main-title"]')!)

    const undoBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!
    // Click Undo once to clear creation history? No, let's keep creation and verify Undo button still undoes creation (not jitter)
    act(() => {
      rectGroup.dispatchEvent(createStagePointerEvent('pointerdown', { clientX: 480, clientY: 270 }))
      // Move 2.5px (< 4px threshold)
      svg.dispatchEvent(
        createStagePointerEvent('pointermove', { clientX: 482, clientY: 271.5 }),
      )
      svg.dispatchEvent(
        createStagePointerEvent('pointerup', { clientX: 482, clientY: 271.5 }),
      )
      rectGroup.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 482, clientY: 271.5 }))
    })

    // Selected cleanly, coordinates stayed (960, 540), pointer was NEVER captured
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Rectangle 1')
    expect(rectGroup.getAttribute('transform')).toBe('translate(960 540) rotate(0) scale(1 1)')
    expect(setPointerCaptureSpy).not.toHaveBeenCalled()

    // Now drag 10px (>= 4px threshold): pointer IS captured and object moves
    act(() => {
      rectGroup.dispatchEvent(createStagePointerEvent('pointerdown', { clientX: 480, clientY: 270 }))
      svg.dispatchEvent(createStagePointerEvent('pointermove', { clientX: 490, clientY: 270 }))
      svg.dispatchEvent(createStagePointerEvent('pointerup', { clientX: 490, clientY: 270 }))
    })

    expect(setPointerCaptureSpy).toHaveBeenCalledTimes(1)
    expect(rectGroup.getAttribute('transform')).toBe('translate(980 540) rotate(0) scale(1 1)')

    // Single Undo reverts only the drag back to (960, 540)
    act(() => {
      undoBtn.click()
    })
    expect(rectGroup.getAttribute('transform')).toBe('translate(960 540) rotate(0) scale(1 1)')
  })

  it('selects nested objects inside multi-level groups on a single click without movement and respects parent lock/visibility', () => {
    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg)

    // Group Main Title + Subtitle into Group 1
    act(() => {
      getLayerRowById(container, 'layer-subtitle')!.dispatchEvent(
        new MouseEvent('click', { bubbles: true, ctrlKey: true }),
      )
    })
    act(() => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Group selected layers"]')?.click()
    })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Group 1')

    // Click Group 1 -> wrap inside Group 2 (2-level nested hierarchy)
    createObjectViaToolbar(container, 'Rectangle')
    act(() => {
      getLayerRowById(container, 'obj-group-1')!.dispatchEvent(
        new MouseEvent('click', { bubbles: true, ctrlKey: true }),
      )
    })
    act(() => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Group selected layers"]')?.click()
    })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Group 2')

    // Rotate Group 2 by 20 degrees so child handles require full ancestor world-matrix composition
    const rotInput = container.querySelector<HTMLInputElement>('input[aria-label="Rotation (°)"]')!
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
    act(() => {
      descriptor?.set?.call(rotInput, '20')
      rotInput.dispatchEvent(new Event('change', { bubbles: true }))
    })

    // Clear selection first
    const bgRect = svg.querySelector('rect[data-role="scene-background"]')!
    clickObjectViaFullPointerSequence(bgRect, { clientX: 20, clientY: 20 })
    expect(container.querySelector('.inspector-empty-title')?.textContent).toBe('No Layer Selected')

    // Click deeply nested Main Title text inside Group 2 -> Group 1 -> Main Title
    const nestedTitle = container.querySelector('g[data-object-id="layer-main-title"]')!
    const beforeLocalTransform = nestedTitle.getAttribute('transform')
    clickObjectViaFullPointerSequence(nestedTitle, { clientX: 480, clientY: 264 })

    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Main Title')
    expect(getSelectedLayerRowIds(container)).toEqual(['layer-main-title'])
    expect(container.querySelector('g[data-role="selection-overlay"]')).not.toBeNull()
    expect(nestedTitle.getAttribute('transform')).toBe(beforeLocalTransform)

    // Locking Group 2 blocks clicking nested Main Title (falls through to background)
    const lockGroup2Btn = getLayerRowById(container, 'obj-group-2')!.querySelector<HTMLButtonElement>(
      'button[aria-label="Lock Group 2"]',
    )!
    act(() => {
      lockGroup2Btn.click()
    })
    expect(nestedTitle.getAttribute('pointer-events')).toBe('none')
    expect(
      container.querySelector('g[data-role="selection-overlay"]')?.getAttribute('data-locked'),
    ).toBe('true')

    // Unlock Group 2 and hide Group 1 -> nested objects removed from stage
    act(() => {
      getLayerRowById(container, 'obj-group-2')!
        .querySelector<HTMLButtonElement>('button[aria-label="Unlock Group 2"]')!
        .click()
      getLayerRowById(container, 'obj-group-1')!
        .querySelector<HTMLButtonElement>('button[aria-label="Hide Group 1"]')!
        .click()
    })
    expect(container.querySelector('g[data-object-id="layer-main-title"]')).toBeNull()
  })

  it('maintains multi-selection compatibility on stage (Ctrl+Click toggle, plain click narrows selection) and preserves handle transforms', () => {
    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg)

    // Initially Main Title is selected; Ctrl+Click Subtitle on stage -> both selected!
    const subtitleGroup = container.querySelector('g[data-object-id="layer-subtitle"]')!
    clickObjectViaFullPointerSequence(subtitleGroup, {
      clientX: 480,
      clientY: 311,
      ctrlKey: true,
    })
    expect(getSelectedLayerRowIds(container)).toEqual(['layer-main-title', 'layer-subtitle'])
    expect(container.querySelector('.panel-footer-hint')?.textContent).toContain('2 layers selected')

    // Ctrl+Click Shape Layer on stage -> 3 layers selected!
    const shapeGroup = container.querySelector('g[data-object-id="layer-shape-primary"]')!
    clickObjectViaFullPointerSequence(shapeGroup, {
      clientX: 480,
      clientY: 220,
      ctrlKey: true,
    })
    expect(getSelectedLayerRowIds(container)).toEqual([
      'layer-shape-primary',
      'layer-main-title',
      'layer-subtitle',
    ])

    // Ctrl+Click Shape Layer again -> toggles Shape Layer OFF while keeping remaining 2 selected
    clickObjectViaFullPointerSequence(shapeGroup, {
      clientX: 480,
      clientY: 220,
      ctrlKey: true,
    })
    expect(getSelectedLayerRowIds(container)).toEqual(['layer-main-title', 'layer-subtitle'])

    // Plain click (no modifier) on Subtitle (even though it's primary selectedLayerId) narrows selection to [Subtitle]
    clickObjectViaFullPointerSequence(subtitleGroup, { clientX: 480, clientY: 311 })
    expect(getSelectedLayerRowIds(container)).toEqual(['layer-subtitle'])
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Subtitle')

    // Existing transform interaction: resize handle on Shape Layer still works smoothly & supports Escape cancel
    clickObjectViaFullPointerSequence(shapeGroup, { clientX: 480, clientY: 220 })
    const eastHandle = container.querySelector('[data-handle="e"]')!
    expect(eastHandle).not.toBeNull()
    act(() => {
      eastHandle.dispatchEvent(createStagePointerEvent('pointerdown', { clientX: 560, clientY: 220 }))
      svg.dispatchEvent(createStagePointerEvent('pointermove', { clientX: 600, clientY: 220 }))
    })
    expect(
      Number(container.querySelector<HTMLInputElement>('input[aria-label="Scale X (%)"]')?.value),
    ).toBeGreaterThan(100)

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Scale X (%)"]')?.value).toBe(
      '100',
    )
  })
})
