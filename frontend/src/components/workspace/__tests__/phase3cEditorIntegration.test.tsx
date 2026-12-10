// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WorkspaceProvider, useWorkspace } from '../../../state/workspaceContext'
import { InspectorPanel } from '../InspectorPanel'
import { StageViewport } from '../StageViewport'
import { TimelinePanel } from '../TimelinePanel'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function TestWorkspaceHarness({
  onMountDispatch,
}: {
  onMountDispatch: (dispatch: ReturnType<typeof useWorkspace>['dispatch']) => void
}) {
  const { dispatch } = useWorkspace()
  onMountDispatch(dispatch)
  return (
    <div style={{ display: 'flex', width: '1280px', height: '720px' }}>
      <StageViewport />
      <InspectorPanel />
      <TimelinePanel />
    </div>
  )
}

function setReactInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  descriptor?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function setReactSelectValue(select: HTMLSelectElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')
  descriptor?.set?.call(select, value)
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

describe('Phase 3C Inspector, Timeline, and SVG Stage integration', () => {
  let container: HTMLDivElement
  let root: Root
  let dispatchFn!: ReturnType<typeof useWorkspace>['dispatch']

  beforeEach(async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    await act(async () => {
      root.render(
        <WorkspaceProvider>
          <TestWorkspaceHarness
            onMountDispatch={(dispatch) => {
              dispatchFn = dispatch
            }}
          />
        </WorkspaceProvider>,
      )
      await Promise.resolve()
    })
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
  })

  it('edits unkeyed initial properties and updates the SVG stage immediately while hiding text props for shapes', () => {
    act(() => {
      dispatchFn({ type: 'SELECT_SCENE', sceneId: 'scene-cpu-cycle' })
      dispatchFn({ type: 'SELECT_LAYER', layerId: 'cpu-stage-fetch' })
    })

    // Non-TEXT shape must NOT expose Typography / Font size / Letter spacing
    expect(container.querySelector('input[aria-label="Font size (px)"]')).toBeNull()
    expect(container.querySelector('input[aria-label="Letter spacing"]')).toBeNull()

    const fillHexInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="Fill color value"]',
    )
    expect(fillHexInput).not.toBeNull()

    act(() => {
      if (fillHexInput) {
        setReactInputValue(fillHexInput, '#2b4c7e')
      }
    })

    const fetchRect = container.querySelector('g[data-object-id="cpu-stage-fetch"] rect')
    expect(fetchRect?.getAttribute('fill')).toBe('#2b4c7e')

    // Invalid hex color must show validation error and leave SVG intact
    act(() => {
      if (fillHexInput) {
        setReactInputValue(fillHexInput, 'invalid-color')
      }
    })
    expect(container.querySelector('[role="alert"]')).not.toBeNull()
    expect(fetchRect?.getAttribute('fill')).toBe('#2b4c7e')
  })

  it('positions timeline keyframe markers by time & zoom, seeks on click, and edits/deletes keyframes via Inspector', () => {
    act(() => {
      dispatchFn({ type: 'SELECT_SCENE', sceneId: 'scene-cpu-cycle' })
      dispatchFn({ type: 'SELECT_LAYER', layerId: 'cpu-instruction-indicator' })
    })

    // Keyframe kf-ind-x-1 is at 2.8s; at 30fps & 1x zoom (6px/frame -> 180px/s) -> 504px
    const markerBeforeZoom = container.querySelector<HTMLButtonElement>(
      'button[data-keyframe-id="kf-ind-x-1"]',
    )
    expect(markerBeforeZoom).not.toBeNull()
    expect(markerBeforeZoom?.style.left).toBe('504px')

    // Zoom timeline to 2.0 -> 1008px
    act(() => {
      dispatchFn({ type: 'SET_TIMELINE_ZOOM', zoom: 2 })
    })
    const markerAfterZoom = container.querySelector<HTMLButtonElement>(
      'button[data-keyframe-id="kf-ind-x-1"]',
    )
    expect(markerAfterZoom?.style.left).toBe('1008px')

    // Click marker -> seeks playhead to 2.8s, selects keyframe, opens Selected Keyframe card
    act(() => {
      markerAfterZoom?.click()
    })
    expect(markerAfterZoom?.classList.contains('is-selected-kf')).toBe(true)
    const selectedKfCard = container.querySelector('section[aria-label="Selected Keyframe"]')
    expect(selectedKfCard).not.toBeNull()
    expect(selectedKfCard?.textContent).toContain('kf-ind-x-1')

    // SVG indicator should now be at x=960
    const indicatorGroup = container.querySelector(
      'g[data-object-id="cpu-instruction-indicator"]',
    )
    expect(indicatorGroup?.getAttribute('transform')).toContain('translate(960 390)')

    // Edit keyframe value & easing in Selected Keyframe inspector -> SVG updates immediately
    const kfValueInput = selectedKfCard?.querySelector<HTMLInputElement>(
      'input[aria-label="Selected keyframe value"]',
    )
    const kfEasingSelect = selectedKfCard?.querySelector<HTMLSelectElement>(
      'select[aria-label="Keyframe easing"]',
    )
    expect(kfValueInput).not.toBeNull()
    expect(kfEasingSelect).not.toBeNull()

    act(() => {
      if (kfValueInput) {
        setReactInputValue(kfValueInput, '1120')
      }
      if (kfEasingSelect) {
        setReactSelectValue(kfEasingSelect, 'STEP')
      }
    })
    expect(indicatorGroup?.getAttribute('transform')).toContain('translate(1120 390)')

    // Seek to 2.0s (animated position.x without keyframe at 2.0s) -> explicit + Key button appears
    act(() => {
      dispatchFn({ type: 'SET_CURRENT_TIME', time: 2.0 })
    })
    const posXInput = container.querySelector<HTMLInputElement>('input[aria-label="Position X"]')
    expect(posXInput?.disabled).toBe(true)

    const addKeyBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Add keyframe for Position X at current time"]',
    )
    expect(addKeyBtn).not.toBeNull()

    act(() => {
      addKeyBtn?.click()
    })
    expect(posXInput?.disabled).toBe(false)

    // Delete the newly created keyframe using Timeline's Delete Keyframe button
    const deleteTimelineBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Delete selected keyframe"]',
    )
    expect(deleteTimelineBtn).not.toBeNull()
    act(() => {
      deleteTimelineBtn?.click()
    })
    expect(container.querySelector('section[aria-label="Selected Keyframe"]')).toBeNull()
  })

  it('supports text-only animatable properties (fontSize, letterSpacing) on TEXT objects and updates SVG text', () => {
    act(() => {
      dispatchFn({ type: 'SELECT_SCENE', sceneId: 'scene-cpu-cycle' })
      dispatchFn({ type: 'SELECT_LAYER', layerId: 'cpu-title' })
      dispatchFn({ type: 'SET_CURRENT_TIME', time: 0.8 })
    })

    const fontSizeInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="Font size (px)"]',
    )
    const trackingInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="Letter spacing"]',
    )
    expect(fontSizeInput).not.toBeNull()
    expect(trackingInput).not.toBeNull()

    // Add keyframe on fontSize at 0.8s and edit value -> updates <text> font-size in SVG
    const addFontSizeKfBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Add keyframe for Size (px)"]',
    )
    act(() => {
      addFontSizeKfBtn?.click()
    })
    act(() => {
      if (fontSizeInput) {
        setReactInputValue(fontSizeInput, '84')
      }
    })

    const titleTextEl = container.querySelector('g[data-object-id="cpu-title"] text')
    expect(titleTextEl?.getAttribute('font-size')).toBe('84')
  })
})
