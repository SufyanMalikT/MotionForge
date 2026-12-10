// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { initialWorkspaceState } from '../../../state/initialWorkspaceState'
import { workspaceReducer } from '../../../state/workspaceReducer'
import { WorkspaceLayout } from '../WorkspaceLayout'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  })
  window.dispatchEvent(new Event('resize'))
}

describe('Responsive workspace stabilization', () => {
  let container: HTMLDivElement
  let root: Root
  const originalInnerWidth = window.innerWidth

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: originalInnerWidth,
    })
  })

  it('keeps both side panels open at 1440px, 1280px, and 1024px, and collapses side panels smoothly at 900px and 768px', async () => {
    setViewportWidth(1440)

    await act(async () => {
      root.render(<WorkspaceLayout />)
      await Promise.resolve()
    })

    // 1440px: both panels open, stage visible, timeline visible
    expect(container.querySelector('aside[aria-label="Scene and Layers"]')).not.toBeNull()
    expect(container.querySelector('aside[aria-label="Properties Inspector"]')).not.toBeNull()
    expect(container.querySelector('section[aria-label="Composition Viewport"]')).not.toBeNull()
    expect(container.querySelector('section[aria-label="Timeline"]')).not.toBeNull()

    // 1280px: both panels remain open
    act(() => {
      setViewportWidth(1280)
    })
    expect(container.querySelector('aside[aria-label="Scene and Layers"]')).not.toBeNull()
    expect(container.querySelector('aside[aria-label="Properties Inspector"]')).not.toBeNull()

    // 1024px: both panels remain open
    act(() => {
      setViewportWidth(1024)
    })
    expect(container.querySelector('aside[aria-label="Scene and Layers"]')).not.toBeNull()
    expect(container.querySelector('aside[aria-label="Properties Inspector"]')).not.toBeNull()

    // 900px: narrow breakpoint collapses left panel into rail so stage stays primary
    act(() => {
      setViewportWidth(900)
    })
    expect(container.querySelector('aside[aria-label="Scene and Layers (collapsed)"]')).not.toBeNull()
    expect(container.querySelector('aside[aria-label="Properties Inspector"]')).not.toBeNull()
    expect(container.querySelector('section[aria-label="Timeline"]')).not.toBeNull()

    // 768px: clicking Layers rail expands Layers and auto-collapses Inspector (never both wide panels together)
    act(() => {
      setViewportWidth(768)
    })
    const expandLayersBtn = container.querySelector<HTMLButtonElement>(
      'aside[aria-label="Scene and Layers (collapsed)"] .rail-expand-btn',
    )
    expect(expandLayersBtn).not.toBeNull()
    expect(expandLayersBtn?.getAttribute('aria-label')).toBe('Expand Scene & Layers panel')

    act(() => {
      expandLayersBtn?.click()
    })
    expect(container.querySelector('aside[aria-label="Scene and Layers"]')).not.toBeNull()
    expect(
      container.querySelector('aside[aria-label="Properties Inspector (collapsed)"]'),
    ).not.toBeNull()

    // Expanding Inspector collapses Layers back to rail
    const expandInspectorBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Expand Properties Inspector"]',
    )
    act(() => {
      expandInspectorBtn?.click()
    })
    expect(container.querySelector('aside[aria-label="Scene and Layers (collapsed)"]')).not.toBeNull()
    expect(container.querySelector('aside[aria-label="Properties Inspector"]')).not.toBeNull()

    // Resizing back up to 1280px restores desktop layout with both side panels open
    act(() => {
      setViewportWidth(1280)
    })
    expect(container.querySelector('aside[aria-label="Scene and Layers"]')).not.toBeNull()
    expect(container.querySelector('aside[aria-label="Properties Inspector"]')).not.toBeNull()
  })

  it('preserves composition 16:9 aspect ratio on the stage frame and handles narrow preset switching safely', async () => {
    setViewportWidth(768)

    await act(async () => {
      root.render(<WorkspaceLayout />)
      await Promise.resolve()
    })

    const frame = container.querySelector<HTMLDivElement>('.composition-frame')
    expect(frame).not.toBeNull()
    const widthPx = Number.parseFloat(frame?.style.width ?? '0')
    const heightPx = Number.parseFloat(frame?.style.height ?? '0')
    expect(widthPx).toBeGreaterThan(0)
    expect(heightPx).toBeGreaterThan(0)
    expect(widthPx / heightPx).toBeCloseTo(16 / 9, 4)
    expect(frame?.style.aspectRatio).toBe('1920 / 1080')

    // Reducer check: switching to standard preset in narrow mode keeps left panel collapsed
    const narrowState = workspaceReducer(initialWorkspaceState, {
      type: 'SET_NARROW_VIEWPORT',
      isNarrow: true,
    })
    expect(narrowState.isNarrowViewport).toBe(true)
    expect(narrowState.leftPanelCollapsed).toBe(true)
    expect(narrowState.rightPanelCollapsed).toBe(false)

    const standardWhileNarrow = workspaceReducer(narrowState, {
      type: 'SET_LAYOUT_PRESET',
      preset: 'standard',
    })
    expect(standardWhileNarrow.leftPanelCollapsed).toBe(true)
    expect(standardWhileNarrow.rightPanelCollapsed).toBe(false)
  })
})
