// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlaybackController } from '../../../engine/playback/playbackController'
import { WorkspaceLayout } from '../WorkspaceLayout'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function setReactInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  descriptor?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function dispatchShortcut(
  target: EventTarget,
  key: string,
  options: { ctrlKey?: boolean; shiftKey?: boolean } = {},
) {
  const event = new KeyboardEvent('keydown', {
    key,
    ctrlKey: options.ctrlKey ?? true,
    shiftKey: options.shiftKey ?? false,
    bubbles: true,
    cancelable: true,
  })
  target.dispatchEvent(event)
  return event
}

describe('Phase 3D Undo/Redo toolbar, coalescing, playback safety, and shortcuts', () => {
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

  it('enables Undo/Redo toolbar buttons on edits, coalesces slider drag, and handles Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z', () => {
    const undoBtn = () => container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')
    const redoBtn = () => container.querySelector<HTMLButtonElement>('button[aria-label="Redo"]')

    expect(undoBtn()?.disabled).toBe(true)
    expect(redoBtn()?.disabled).toBe(true)

    const opacitySlider = container.querySelector<HTMLInputElement>(
      'input[aria-label="Opacity slider"]',
    )
    expect(opacitySlider).not.toBeNull()

    // Simulate continuous slider drag: pointerdown -> multiple changes -> pointerup
    act(() => {
      opacitySlider?.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      if (opacitySlider) {
        setReactInputValue(opacitySlider, '80')
        setReactInputValue(opacitySlider, '55')
        setReactInputValue(opacitySlider, '35')
      }
    })

    // Stage SVG updates immediately during drag
    const titleGroup = container.querySelector('g[data-object-id="layer-main-title"]')
    expect(titleGroup?.getAttribute('opacity')).toBe('0.35')

    act(() => {
      opacitySlider?.dispatchEvent(new Event('pointerup', { bubbles: true }))
    })

    expect(undoBtn()?.disabled).toBe(false)
    expect(redoBtn()?.disabled).toBe(true)

    // Single Undo button click reverts entire drag gesture back to 100% (1)
    act(() => {
      undoBtn()?.click()
    })
    expect(titleGroup?.getAttribute('opacity')).toBe('1')
    expect(undoBtn()?.disabled).toBe(true)
    expect(redoBtn()?.disabled).toBe(false)

    // Ctrl+Y -> Redo back to 35%
    act(() => {
      dispatchShortcut(window, 'y', { ctrlKey: true })
    })
    expect(titleGroup?.getAttribute('opacity')).toBe('0.35')
    expect(undoBtn()?.disabled).toBe(false)
    expect(redoBtn()?.disabled).toBe(true)

    // Ctrl+Z -> Undo back to 100%
    act(() => {
      dispatchShortcut(window, 'z', { ctrlKey: true })
    })
    expect(titleGroup?.getAttribute('opacity')).toBe('1')

    // Ctrl+Shift+Z -> Redo back to 35%
    act(() => {
      dispatchShortcut(window, 'z', { ctrlKey: true, shiftKey: true })
    })
    expect(titleGroup?.getAttribute('opacity')).toBe('0.35')
  })

  it('does not trigger global Undo/Redo shortcuts when typing inside editable text inputs or textareas', () => {
    const posXInput = container.querySelector<HTMLInputElement>('input[aria-label="Position X"]')
    expect(posXInput).not.toBeNull()

    // Perform an edit so Undo stack is non-empty
    act(() => {
      if (posXInput) {
        setReactInputValue(posXInput, '888')
      }
    })
    expect(posXInput?.value).toBe('888')

    // Dispatch Ctrl+Z originating from inside a text input -> must NOT trigger workspace Undo
    const textInput = container.querySelector<HTMLInputElement>('input[type="text"]')
    expect(textInput).not.toBeNull()
    act(() => {
      if (textInput) {
        dispatchShortcut(textInput, 'z', { ctrlKey: true })
      }
    })
    expect(posXInput?.value).toBe('888')

    // Dispatch Ctrl+Z from a textarea -> must NOT trigger workspace Undo
    const textarea = document.createElement('textarea')
    container.appendChild(textarea)
    act(() => {
      dispatchShortcut(textarea, 'z', { ctrlKey: true })
    })
    expect(posXInput?.value).toBe('888')
    textarea.remove()

    // Dispatch Ctrl+Z from non-editable button/window -> triggers workspace Undo
    act(() => {
      dispatchShortcut(window, 'z', { ctrlKey: true })
    })
    expect(posXInput?.value).toBe('960')
  })

  it('does not dispose or reinitialize PlaybackController during ordinary undo/redo operations', () => {
    const disposeSpy = vi.spyOn(PlaybackController.prototype, 'dispose')

    const visibilityBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Hide Main Title"]',
    )
    expect(visibilityBtn).not.toBeNull()

    act(() => {
      visibilityBtn?.click()
    })
    expect(container.querySelector('g[data-object-id="layer-main-title"]')).toBeNull()

    act(() => {
      dispatchShortcut(window, 'z', { ctrlKey: true })
    })
    expect(container.querySelector('g[data-object-id="layer-main-title"]')).not.toBeNull()

    act(() => {
      dispatchShortcut(window, 'y', { ctrlKey: true })
    })
    expect(container.querySelector('g[data-object-id="layer-main-title"]')).toBeNull()

    expect(disposeSpy).not.toHaveBeenCalled()
  })
})
