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

function mockSvgRect(svg: SVGSVGElement, rect = { left: 100, top: 60, width: 960, height: 540 }) {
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

describe('Phase 4A.2 Direct Stage Manipulation UI integration', () => {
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

  it('selects unlocked objects on stage, clears selection on empty stage click, and renders non-blocking selection overlay', () => {
    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg)

    // Initially Main Title is selected
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Main Title')

    // Click Subtitle group directly on stage -> selects Subtitle
    const subtitleGroup = container.querySelector('g[data-object-id="layer-subtitle"]')
    expect(subtitleGroup).not.toBeNull()
    act(() => {
      subtitleGroup?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Subtitle')

    // Selection overlay itself must have pointer-events="none" so it does not block underlying objects
    const overlay = container.querySelector('g[data-role="selection-overlay"]')
    expect(overlay).not.toBeNull()
    expect(overlay?.getAttribute('pointer-events')).toBe('none')

    // Clicking empty stage background clears selection
    const bgRect = svg.querySelector('rect[data-role="scene-background"]')
    act(() => {
      svg.dispatchEvent(createStagePointerEvent('pointerdown', { clientX: 120, clientY: 80 }))
      svg.dispatchEvent(createStagePointerEvent('pointerup', { clientX: 120, clientY: 80 }))
      bgRect?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(container.querySelector('.inspector-empty-title')?.textContent).toBe('No Layer Selected')
    expect(container.querySelector('g[data-role="selection-overlay"]')).toBeNull()

    // Layer-panel selection remains intact
    const shapeRowBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.layer-name-btn'),
    ).find((btn) => btn.textContent === 'Shape Layer')
    act(() => {
      shapeRowBtn?.click()
    })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Shape Layer')
    expect(container.querySelector('g[data-role="selection-overlay"]')).not.toBeNull()
  })

  it('respects object locking and visibility during direct stage interaction', () => {
    createObjectViaToolbar(container, 'Rectangle')
    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg)

    // Lock Rectangle 1 via LayersPanel lock button
    const lockBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Lock Rectangle 1"]')
    act(() => {
      lockBtn?.click()
    })

    const rectGroup = container.querySelector('g[data-object-id="obj-rect-1"]')
    expect(rectGroup?.getAttribute('pointer-events')).toBe('none')
    expect(rectGroup?.getAttribute('data-locked')).toBe('true')

    // Locked selection overlay has no resize/rotate handles
    const overlay = container.querySelector('g[data-role="selection-overlay"]')
    expect(overlay?.getAttribute('data-locked')).toBe('true')
    expect(overlay?.querySelector('[data-handle]')).toBeNull()

    // Attempting to drag locked object does not move it
    act(() => {
      rectGroup?.dispatchEvent(createStagePointerEvent('pointerdown', { clientX: 580, clientY: 330 }))
      svg.dispatchEvent(createStagePointerEvent('pointermove', { clientX: 650, clientY: 390 }))
      svg.dispatchEvent(createStagePointerEvent('pointerup', { clientX: 650, clientY: 390 }))
    })
    expect(rectGroup?.getAttribute('transform')).toBe('translate(960 540) rotate(0) scale(1 1)')

    // Hide Rectangle 1 -> removed from SVG stage completely
    const hideBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Hide Rectangle 1"]')
    act(() => {
      hideBtn?.click()
    })
    expect(container.querySelector('g[data-object-id="obj-rect-1"]')).toBeNull()
  })

  it('drags objects with accurate screen-to-composition conversion and records exactly one Undo entry per gesture', () => {
    createObjectViaToolbar(container, 'Rectangle')
    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg, { left: 100, top: 60, width: 960, height: 540 }) // exact 0.5x scale

    const undoBtn = () => container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')
    const rectGroup = container.querySelector('g[data-object-id="obj-rect-1"]')!

    // Screen (+50, -30) at 0.5x scale = (+100, -60) in composition coordinates -> (1060, 480)
    act(() => {
      rectGroup.dispatchEvent(createStagePointerEvent('pointerdown', { clientX: 580, clientY: 330 }))
      svg.dispatchEvent(createStagePointerEvent('pointermove', { clientX: 605, clientY: 315 }))
      svg.dispatchEvent(createStagePointerEvent('pointermove', { clientX: 630, clientY: 300 }))
      svg.dispatchEvent(createStagePointerEvent('pointerup', { clientX: 630, clientY: 300 }))
    })

    expect(rectGroup.getAttribute('transform')).toBe('translate(1060 480) rotate(0) scale(1 1)')
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Position X"]')?.value).toBe('1060')
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Position Y"]')?.value).toBe('480')

    // Single Undo reverts the entire multi-move drag back to (960, 540)
    act(() => {
      undoBtn()?.click()
    })
    expect(rectGroup.getAttribute('transform')).toBe('translate(960 540) rotate(0) scale(1 1)')
  })

  it('resizes (with Shift proportional support) and rotates objects via stage handles in one history entry', () => {
    createObjectViaToolbar(container, 'Rectangle')
    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg, { left: 0, top: 0, width: 960, height: 540 }) // 0.5x scale; 1px screen = 2px comp

    const rectGroup = container.querySelector('g[data-object-id="obj-rect-1"]')!
    const eastHandle = container.querySelector('[data-handle="e"]')!
    expect(eastHandle).not.toBeNull()

    // Drag East edge right by +30 screen px (+60 comp px): west edge pinned at 840, width 240->300 (scaleX 125%), center 960->990
    act(() => {
      eastHandle.dispatchEvent(createStagePointerEvent('pointerdown', { clientX: 540, clientY: 270 }))
      svg.dispatchEvent(createStagePointerEvent('pointermove', { clientX: 570, clientY: 270 }))
      svg.dispatchEvent(createStagePointerEvent('pointerup', { clientX: 570, clientY: 270 }))
    })
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Scale X (%)"]')?.value).toBe('125')
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Position X"]')?.value).toBe('990')

    // Shift proportional resize via SE corner
    const seHandle = container.querySelector('[data-handle="se"]')!
    act(() => {
      seHandle.dispatchEvent(
        createStagePointerEvent('pointerdown', { clientX: 570, clientY: 305, shiftKey: true }),
      )
      svg.dispatchEvent(
        createStagePointerEvent('pointermove', { clientX: 645, clientY: 320, shiftKey: true }),
      )
      svg.dispatchEvent(
        createStagePointerEvent('pointerup', { clientX: 645, clientY: 320, shiftKey: true }),
      )
    })
    const scaleXAfterShift = Number(
      container.querySelector<HTMLInputElement>('input[aria-label="Scale X (%)"]')?.value,
    )
    const scaleYAfterShift = Number(
      container.querySelector<HTMLInputElement>('input[aria-label="Scale Y (%)"]')?.value,
    )
    expect(scaleXAfterShift / scaleYAfterShift).toBeCloseTo(1.25, 1)

    // Center after resize is (1065, 575) -> screen (532.5, 287.5). Drag from straight above to straight right -> 90°
    const rotateHandle = container.querySelector('[data-handle="rotate"]')!
    expect(rotateHandle).not.toBeNull()
    act(() => {
      rotateHandle.dispatchEvent(createStagePointerEvent('pointerdown', { clientX: 532.5, clientY: 200 }))
      svg.dispatchEvent(createStagePointerEvent('pointermove', { clientX: 632.5, clientY: 287.5 }))
      svg.dispatchEvent(createStagePointerEvent('pointerup', { clientX: 632.5, clientY: 287.5 }))
    })
    expect(rectGroup.getAttribute('transform')).toContain('rotate(90)')

    // Single Undo reverts rotation back to 0°
    act(() => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')?.click()
    })
    expect(rectGroup.getAttribute('transform')).toContain('rotate(0)')
  })

  it('renders endpoint handles for LINE objects instead of rectangle handles and edits endpoints cleanly', () => {
    createObjectViaToolbar(container, 'Line')
    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg, { left: 0, top: 0, width: 960, height: 540 }) // 0.5x scale

    const overlay = container.querySelector('g[data-role="selection-overlay"]')!
    expect(overlay.querySelector('[data-handle="line-start"]')).not.toBeNull()
    expect(overlay.querySelector('[data-handle="line-end"]')).not.toBeNull()
    expect(overlay.querySelector('[data-handle="nw"]')).toBeNull()
    expect(overlay.querySelector('[data-handle="rotate"]')).toBeNull()

    const lineEndHandle = overlay.querySelector('[data-handle="line-end"]')!
    // Line center is (960, 540), screen (480, 270). Drag line-end to screen (580, 310) -> comp (1160, 620) -> local (+200, +80)
    act(() => {
      lineEndHandle.dispatchEvent(createStagePointerEvent('pointerdown', { clientX: 540, clientY: 270 }))
      svg.dispatchEvent(createStagePointerEvent('pointermove', { clientX: 580, clientY: 310 }))
      svg.dispatchEvent(createStagePointerEvent('pointerup', { clientX: 580, clientY: 310 }))
    })

    const lineEl = container.querySelector('g[data-object-id="obj-line-1"] line')!
    expect(lineEl.getAttribute('x2')).toBe('200')
    expect(lineEl.getAttribute('y2')).toBe('80')

    // Undo reverts line-end back to (120, 0)
    act(() => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')?.click()
    })
    expect(lineEl.getAttribute('x2')).toBe('120')
    expect(lineEl.getAttribute('y2')).toBe('0')
  })

  it('restores original values without creating history on pointercancel and cleans up on lostpointercapture', () => {
    createObjectViaToolbar(container, 'Circle')
    // Undo the creation first? No, remember creation pushed 1 history entry. Let's check Redo/Undo count or test cancel preserves exact Undo behavior!
    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg, { left: 0, top: 0, width: 960, height: 540 })

    const circleGroup = container.querySelector('g[data-object-id="obj-circle-1"]')!

    // Move and then cancel via pointercancel
    act(() => {
      circleGroup.dispatchEvent(createStagePointerEvent('pointerdown', { clientX: 480, clientY: 270 }))
      svg.dispatchEvent(createStagePointerEvent('pointermove', { clientX: 550, clientY: 320 }))
    })
    expect(circleGroup.getAttribute('transform')).toBe('translate(1100 640) rotate(0) scale(1 1)')

    act(() => {
      svg.dispatchEvent(createStagePointerEvent('pointercancel', { clientX: 550, clientY: 320 }))
    })
    // Restored immediately to (960, 540)
    expect(circleGroup.getAttribute('transform')).toBe('translate(960 540) rotate(0) scale(1 1)')

    // Clicking Undo once undoes the Circle creation itself (proving zero history entry was created for the cancelled drag)
    act(() => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')?.click()
    })
    expect(container.querySelector('g[data-object-id="obj-circle-1"]')).toBeNull()

    // Redo brings Circle back, then verify lostpointercapture stops further movement
    act(() => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Redo"]')?.click()
    })
    const circleAgain = container.querySelector('g[data-object-id="obj-circle-1"]')!
    act(() => {
      circleAgain.dispatchEvent(createStagePointerEvent('pointerdown', { clientX: 480, clientY: 270 }))
      svg.dispatchEvent(createStagePointerEvent('pointermove', { clientX: 500, clientY: 270 }))
      svg.dispatchEvent(createStagePointerEvent('lostpointercapture', { clientX: 500, clientY: 270 }))
      // Subsequent move after lostpointercapture must be ignored
      svg.dispatchEvent(createStagePointerEvent('pointermove', { clientX: 600, clientY: 400 }))
    })
    expect(circleAgain.getAttribute('transform')).toBe('translate(1000 540) rotate(0) scale(1 1)')
  })

  it('preserves Phase 3C keyframe semantics when manipulating animated objects on stage', () => {
    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg, { left: 0, top: 0, width: 960, height: 540 })

    // Switch to CPU Instruction Cycle scene where cpu-instruction-indicator has keyframes on position.x at 0s, 2.8s, 4.5s
    const cpuSceneBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.scene-item'),
    ).find((btn) => btn.textContent?.includes('CPU Instruction Cycle'))
    act(() => {
      cpuSceneBtn?.click()
    })

    // Select cpu-instruction-indicator on stage at t=0s (note: at t=0s, position.x IS keyframed at 0s -> editable, position.y is unanimated -> editable)
    // Seek to 2.0s (no keyframe at 2.0s for position.x!)
    const markerAt28 = container.querySelector<HTMLButtonElement>('button[data-keyframe-id="kf-ind-x-1"]')!
    // First seek to 2.0s by clicking ruler at ~360px
    const ruler = container.querySelector('.timeline-ruler')!
    vi.spyOn(ruler, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 1000,
      height: 26,
      right: 1000,
      bottom: 26,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect)
    act(() => {
      // At 1x zoom (180px/s), 360px = 2.0s
      ruler.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 360 }))
    })

    const indicator = container.querySelector('g[data-object-id="cpu-instruction-indicator"]')!
    const beforeTransformAt2s = indicator.getAttribute('transform')
    expect(beforeTransformAt2s).toContain('translate(')

    // Dragging indicator horizontally at 2.0s must NOT silently modify animated position.x
    act(() => {
      indicator.dispatchEvent(createStagePointerEvent('pointerdown', { clientX: 300, clientY: 195 }))
      svg.dispatchEvent(createStagePointerEvent('pointermove', { clientX: 350, clientY: 195 }))
      svg.dispatchEvent(createStagePointerEvent('pointerup', { clientX: 350, clientY: 195 }))
    })
    // Position X stays identical to interpolated value at 2.0s
    const posXAt2s = container.querySelector<HTMLInputElement>('input[aria-label="Position X"]')?.value
    expect(beforeTransformAt2s).toContain(`translate(${posXAt2s}`)

    // Now click keyframe marker kf-ind-x-1 (seeks to 2.8s where position.x HAS an existing keyframe at 960)
    act(() => {
      markerAt28.click()
    })
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Position X"]')?.value).toBe('960')

    // Dragging horizontally at 2.8s updates the existing keyframe at 2.8s!
    act(() => {
      indicator.dispatchEvent(createStagePointerEvent('pointerdown', { clientX: 480, clientY: 195 }))
      svg.dispatchEvent(createStagePointerEvent('pointermove', { clientX: 520, clientY: 195 }))
      svg.dispatchEvent(createStagePointerEvent('pointerup', { clientX: 520, clientY: 195 }))
    })
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Position X"]')?.value).toBe('1040')
    expect(
      container.querySelector<HTMLInputElement>('input[aria-label="Selected keyframe value"]')?.value,
    ).toBe('1040')
  })
})
