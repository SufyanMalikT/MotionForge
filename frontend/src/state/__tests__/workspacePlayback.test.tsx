// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkspaceProvider, useWorkspace } from '../workspaceContext'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface HarnessSnapshot {
  currentFrame: number
  isPlaying: boolean
  activeSceneId: string
}

function PlaybackHarness({
  onUpdate,
}: {
  onUpdate: (
    snapshot: HarnessSnapshot,
    dispatch: ReturnType<typeof useWorkspace>['dispatch'],
  ) => void
}) {
  const { state, dispatch } = useWorkspace()
  onUpdate(
    {
      currentFrame: state.currentFrame,
      isPlaying: state.isPlaying,
      activeSceneId: state.activeSceneId,
    },
    dispatch,
  )
  return null
}

describe('WorkspaceProvider playback lifecycle', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('creates only one interval across frame ticks and cleans up on pause, scene switch, and unmount', () => {
    const setIntervalSpy = vi.spyOn(window, 'setInterval')
    const clearIntervalSpy = vi.spyOn(window, 'clearInterval')

    let latest: HarnessSnapshot = {
      currentFrame: 0,
      isPlaying: false,
      activeSceneId: '',
    }
    let dispatchFn!: ReturnType<typeof useWorkspace>['dispatch']

    act(() => {
      root.render(
        <WorkspaceProvider>
          <PlaybackHarness
            onUpdate={(snapshot, dispatch) => {
              latest = snapshot
              dispatchFn = dispatch
            }}
          />
        </WorkspaceProvider>,
      )
    })

    expect(setIntervalSpy).toHaveBeenCalledTimes(0)
    expect(latest.currentFrame).toBe(36)

    // Start playback once
    act(() => {
      dispatchFn({ type: 'TOGGLE_PLAYING' })
    })
    expect(latest.isPlaying).toBe(true)
    expect(setIntervalSpy).toHaveBeenCalledTimes(1)

    // Repeated SET_PLAYING(true) does not create duplicate timers
    act(() => {
      dispatchFn({ type: 'SET_PLAYING', isPlaying: true })
    })
    expect(setIntervalSpy).toHaveBeenCalledTimes(1)

    // Advance 5 frames (at 30fps -> 33ms interval): interval is NOT recreated per frame
    act(() => {
      vi.advanceTimersByTime(33 * 5)
    })
    expect(latest.currentFrame).toBe(41)
    expect(setIntervalSpy).toHaveBeenCalledTimes(1)

    // Pause clears the interval
    act(() => {
      dispatchFn({ type: 'TOGGLE_PLAYING' })
    })
    expect(latest.isPlaying).toBe(false)
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1)

    const frameAtPause = latest.currentFrame
    act(() => {
      vi.advanceTimersByTime(500)
    })
    expect(latest.currentFrame).toBe(frameAtPause)

    // Restart playback, then switch scene -> playback stops & timer clears
    act(() => {
      dispatchFn({ type: 'TOGGLE_PLAYING' })
    })
    expect(setIntervalSpy).toHaveBeenCalledTimes(2)

    act(() => {
      dispatchFn({ type: 'SELECT_SCENE', sceneId: 'scene-lower-third' })
    })
    expect(latest.activeSceneId).toBe('scene-lower-third')
    expect(latest.isPlaying).toBe(false)
    expect(latest.currentFrame).toBe(0)
    expect(clearIntervalSpy).toHaveBeenCalledTimes(2)

    // Start playback again and unmount -> timer clears on unmount
    act(() => {
      dispatchFn({ type: 'TOGGLE_PLAYING' })
    })
    expect(setIntervalSpy).toHaveBeenCalledTimes(3)

    act(() => {
      root.unmount()
    })
    expect(clearIntervalSpy).toHaveBeenCalledTimes(3)
  })
})
