// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WorkspaceLayout } from '../WorkspaceLayout'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function setReactInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  descriptor?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function clickMenuOption(menuContainer: Element | null, labelText: string) {
  const items = Array.from(menuContainer?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])
  const match = items.find((item) => item.textContent?.includes(labelText))
  expect(match).toBeDefined()
  act(() => {
    match?.click()
  })
}

describe('Phase 4A.1 Object Creation UI integration', () => {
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
  })

  it('creates all 5 object types from the toolbar Add menu, renders them in SVG, selects them, and edits properties + keyframes', () => {
    const addButton = () => container.querySelector<HTMLButtonElement>('button[aria-label="Add object"]')

    const cases = [
      { label: 'Rectangle', id: 'obj-rect-1', svgType: 'RECTANGLE', tag: 'rect', displayName: 'Rectangle 1' },
      { label: 'Circle', id: 'obj-circle-1', svgType: 'CIRCLE', tag: 'circle', displayName: 'Circle 1' },
      { label: 'Ellipse', id: 'obj-ellipse-1', svgType: 'ELLIPSE', tag: 'ellipse', displayName: 'Ellipse 1' },
      { label: 'Line', id: 'obj-line-1', svgType: 'LINE', tag: 'line', displayName: 'Line 1' },
      { label: 'Text', id: 'obj-text-1', svgType: 'TEXT', tag: 'text', displayName: 'Text 1' },
    ] as const

    for (const item of cases) {
      act(() => {
        addButton()?.click()
      })
      const menu = container.querySelector('div[aria-label="Add object menu"]')
      expect(menu).not.toBeNull()

      clickMenuOption(menu, item.label)

      // Menu closes automatically after creation
      expect(container.querySelector('div[aria-label="Add object menu"]')).toBeNull()

      // Object appears in LayersPanel & is selected
      const layersTree = container.querySelector('.layers-tree')
      expect(layersTree?.textContent).toContain(item.displayName)

      // Object appears in StageViewport SVG with expected primitive & centered transform
      const svgGroup = container.querySelector(`g[data-object-id="${item.id}"]`)
      expect(svgGroup).not.toBeNull()
      expect(svgGroup?.getAttribute('data-object-type')).toBe(item.svgType)
      expect(svgGroup?.getAttribute('transform')).toBe('translate(960 540) rotate(0) scale(1 1)')
      expect(svgGroup?.querySelector(item.tag)).not.toBeNull()

      // Inspector opens for the newly created object
      const inspectorTarget = container.querySelector('.inspector-target-name')
      expect(inspectorTarget?.textContent).toBe(item.displayName)
    }

    // Verify Text layer is currently selected and can be edited + keyframed in Inspector
    const posXInput = container.querySelector<HTMLInputElement>('input[aria-label="Position X"]')
    expect(posXInput?.value).toBe('960')

    act(() => {
      if (posXInput) {
        setReactInputValue(posXInput, '1120')
      }
    })
    expect(
      container.querySelector('g[data-object-id="obj-text-1"]')?.getAttribute('transform'),
    ).toBe('translate(1120 540) rotate(0) scale(1 1)')

    // Add a keyframe on the newly created object
    const addPosXKfBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Add keyframe for Position X"]',
    )
    act(() => {
      addPosXKfBtn?.click()
    })
    expect(container.querySelector('.selected-keyframe-card')).not.toBeNull()
  })

  it('supports creating objects from LayersPanel + Add Layer menu and undoing/redoing object creation cleanly', () => {
    const layersAddBtn = () => container.querySelector<HTMLButtonElement>('button[aria-label="Add Layer"]')
    expect(layersAddBtn()?.disabled).toBe(false)

    act(() => {
      layersAddBtn()?.click()
    })
    const layersMenu = container.querySelector('div[aria-label="Add layer object menu"]')
    expect(layersMenu).not.toBeNull()
    clickMenuOption(layersMenu, 'Circle')

    expect(container.querySelector('g[data-object-id="obj-circle-1"]')).not.toBeNull()
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Circle 1')

    const undoBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')
    const redoBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Redo"]')
    expect(undoBtn?.disabled).toBe(false)

    // Undo removes the newly created circle and restores previous selection
    act(() => {
      undoBtn?.click()
    })
    expect(container.querySelector('g[data-object-id="obj-circle-1"]')).toBeNull()
    expect(container.querySelector('.layers-tree')?.textContent).not.toContain('Circle 1')
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Main Title')
    expect(redoBtn?.disabled).toBe(false)

    // Redo restores the exact same circle and re-selects it
    act(() => {
      redoBtn?.click()
    })
    expect(container.querySelector('g[data-object-id="obj-circle-1"]')).not.toBeNull()
    expect(container.querySelector('.layers-tree')?.textContent).toContain('Circle 1')
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Circle 1')
  })
})
