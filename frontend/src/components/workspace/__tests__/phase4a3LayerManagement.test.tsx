// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkspaceLayout } from '../WorkspaceLayout'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  descriptor?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function getLayerRowByText(container: HTMLElement, text: string): HTMLElement | undefined {
  return Array.from(container.querySelectorAll<HTMLElement>('.layers-tree .layer-row')).find(
    (row) => row.querySelector('.layer-name-text')?.textContent === text,
  )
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

describe('Phase 4A.3 Advanced Layer Management UI integration', () => {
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

  it('supports inline layer rename via double-click and explicit button with Enter, Escape, and empty-name guard', () => {
    const titleRow = getLayerRowByText(container, 'Main Title')!
    const nameBtn = titleRow.querySelector<HTMLButtonElement>('.layer-name-btn')!

    // Double-click starts inline rename
    act(() => {
      nameBtn.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    let input = container.querySelector<HTMLInputElement>('input.layer-rename-input')!
    expect(input).not.toBeNull()
    expect(input.value).toBe('Main Title')

    // Typing and pressing Escape cancels without renaming
    act(() => {
      setInputValue(input, 'Discarded Title')
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(container.querySelector('input.layer-rename-input')).toBeNull()
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Main Title')

    // Explicit Rename button starts inline rename again; Enter confirms
    const renameActionBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Rename selected layer"]',
    )!
    act(() => {
      renameActionBtn.click()
    })
    input = container.querySelector<HTMLInputElement>('input.layer-rename-input')!
    expect(input).not.toBeNull()

    act(() => {
      setInputValue(input, 'Hero Title')
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })

    expect(container.querySelector('input.layer-rename-input')).toBeNull()
    expect(getLayerRowByText(container, 'Hero Title')).toBeDefined()
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Hero Title')
    expect(
      Array.from(container.querySelectorAll('.track-header-label')).some(
        (el) => el.textContent === 'Hero Title',
      ),
    ).toBe(true)

    // Empty rename is rejected
    act(() => {
      renameActionBtn.click()
    })
    input = container.querySelector<HTMLInputElement>('input.layer-rename-input')!
    act(() => {
      setInputValue(input, '   ')
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(getLayerRowByText(container, 'Hero Title')).toBeDefined()
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Hero Title')

    // Undo / Redo works on the rename
    const undoBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!
    const redoBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Redo"]')!
    act(() => {
      undoBtn.click()
    })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Main Title')
    act(() => {
      redoBtn.click()
    })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Hero Title')
  })

  it('duplicates layers via action button and Ctrl+D with independent SVG rendering and keyframes', () => {
    createObjectViaToolbar(container, 'Circle')
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Circle 1')

    // Keyframe opacity on Circle 1
    const keyOpacityBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Add keyframe for Opacity (%)"]',
    )!
    act(() => {
      keyOpacityBtn.click()
    })

    // Duplicate via LayersPanel action button
    const dupBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Duplicate selected layer"]',
    )!
    act(() => {
      dupBtn.click()
    })

    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Circle 1 Copy')
    const circlesAfterFirstDup = container.querySelectorAll(
      'svg.composition-svg g[data-object-id^="obj-circle-1"] circle',
    )
    expect(circlesAfterFirstDup).toHaveLength(2)

    // Duplicate again via Ctrl+D shortcut
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true, cancelable: true }),
      )
    })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Circle 1 Copy 2')
    expect(
      container.querySelectorAll('svg.composition-svg g[data-object-id^="obj-circle-1"] circle'),
    ).toHaveLength(3)

    // Undo removes Copy 2 cleanly and restores selection to Circle 1 Copy
    const undoBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!
    act(() => {
      undoBtn.click()
    })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Circle 1 Copy')
    expect(
      container.querySelectorAll('svg.composition-svg g[data-object-id^="obj-circle-1"] circle'),
    ).toHaveLength(2)
  })

  it('deletes unlocked layers via button and keyboard shortcuts while protecting locked layers and text inputs', () => {
    // Locked Background layer cannot be deleted via button or keyboard
    const bgRow = getLayerRowByText(container, 'Background')!
    act(() => {
      bgRow.click()
    })
    const deleteBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Delete selected layer"]',
    )!
    expect(deleteBtn.disabled).toBe(true)

    const lockedBackspaceEvent = new KeyboardEvent('keydown', {
      key: 'Backspace',
      bubbles: true,
      cancelable: true,
    })
    act(() => {
      window.dispatchEvent(lockedBackspaceEvent)
    })
    expect(lockedBackspaceEvent.defaultPrevented).toBe(true)
    expect(getLayerRowByText(container, 'Background')).toBeDefined()

    // Select an unlocked object (Rectangle 1) and test input protection first
    createObjectViaToolbar(container, 'Rectangle')
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Rectangle 1')
    const xInput = container.querySelector<HTMLInputElement>('input[aria-label="Position X"]')!
    act(() => {
      xInput.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }),
      )
    })
    // Still present because event target was an editable input
    expect(getLayerRowByText(container, 'Rectangle 1')).toBeDefined()

    // Press Backspace on window (outside inputs) -> deletes Rectangle 1 & prevents navigation
    const deleteEvent = new KeyboardEvent('keydown', {
      key: 'Backspace',
      bubbles: true,
      cancelable: true,
    })
    act(() => {
      window.dispatchEvent(deleteEvent)
    })
    expect(deleteEvent.defaultPrevented).toBe(true)
    expect(getLayerRowByText(container, 'Rectangle 1')).toBeUndefined()
    expect(container.querySelector('.inspector-empty-title')?.textContent).toBe('No Layer Selected')

    // Undo restores Rectangle 1, Redo deletes it again
    const undoBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!
    const redoBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Redo"]')!
    act(() => {
      undoBtn.click()
    })
    expect(getLayerRowByText(container, 'Rectangle 1')).toBeDefined()
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Rectangle 1')

    act(() => {
      redoBtn.click()
    })
    expect(getLayerRowByText(container, 'Rectangle 1')).toBeUndefined()
  })

  it('synchronizes visibility and lock toggles immediately with stage SVG rendering and interaction', () => {
    const titleRow = getLayerRowByText(container, 'Main Title')!
    const svgTitle = () => container.querySelector('g[data-object-id="layer-main-title"]')

    expect(svgTitle()).not.toBeNull()

    // Toggle visibility off -> immediately removed from SVG stage
    const hideBtn = titleRow.querySelector<HTMLButtonElement>('button[aria-label="Hide Main Title"]')!
    act(() => {
      hideBtn.click()
    })
    expect(svgTitle()).toBeNull()

    // Toggle visibility back on -> immediately rendered again
    const showBtn = titleRow.querySelector<HTMLButtonElement>('button[aria-label="Show Main Title"]')!
    act(() => {
      showBtn.click()
    })
    expect(svgTitle()).not.toBeNull()

    // Lock Main Title -> SVG element becomes non-clickable and delete button disables
    const lockBtn = titleRow.querySelector<HTMLButtonElement>('button[aria-label="Lock Main Title"]')!
    act(() => {
      lockBtn.click()
    })
    expect(svgTitle()?.getAttribute('pointer-events')).toBe('none')
    expect(
      container.querySelector<HTMLButtonElement>('button[aria-label="Delete selected layer"]')
        ?.disabled,
    ).toBe(true)

    // Clicking locked Main Title on stage does not select it (pointer-events=none falls through to background)
    const subtitleGroup = container.querySelector('g[data-object-id="layer-subtitle"]')!
    act(() => {
      subtitleGroup.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(container.querySelector('.inspector-target-name')?.textContent).toBe('Subtitle')

    act(() => {
      svgTitle()?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(container.querySelector('.inspector-target-name')?.textContent).not.toBe('Main Title')
    expect(container.querySelector('.inspector-empty-title')?.textContent).toBe('No Layer Selected')
  })
})
