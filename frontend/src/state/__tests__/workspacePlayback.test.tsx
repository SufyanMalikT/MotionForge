// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkspaceProvider, useWorkspace } from '../workspaceContext'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface HarnessSnapshot {
  currentTime: number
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
      currentTime: state.currentTime,
      currentFrame: state.currentFrame,
      isPlaying: state.isPlaying,
      activeSceneId: state.activeSceneId,
    },
    dispatch,
  )
  return null
}

describe('WorkspaceProvider requestAnimationFrame playback lifecycle', () => {
  let container: HTMLDivElement
  let root: Root
  let currentTimeMs: number
  let nextHandle: number
  let pendingCallbacks: Map<number, FrameRequestCallback>
  let rafSpy: ReturnType<typeof vi.spyOn>
  let cancelRafSpy: ReturnType<typeof vi.spyOn>
  let perfNowSpy: ReturnType<typeof vi.spyOn>

  const stepAnimationFrame = (deltaMs: number) => {
    currentTimeMs += deltaMs
    const entries = Array.from(pendingCallbacks.entries())
    pendingCallbacks.clear()
    for (const [, cb] of entries) {
      cb(currentTimeMs)
    }
  }

  beforeEach(() => {
    currentTimeMs = 1000
    nextHandle = 1
    pendingCallbacks = new Map()

    perfNowSpy = vi.spyOn(performance, 'now').mockImplementation(() => currentTimeMs)
    rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        const id = nextHandle
        nextHandle += 1
        pendingCallbacks.set(id, cb)
        return id
      })
    cancelRafSpy = vi
      .spyOn(window, 'cancelAnimationFrame')
      .mockImplementation((id: number) => {
        pendingCallbacks.delete(id)
      })

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
    perfNowSpy.mockRestore()
    rafSpy.mockRestore()
    cancelRafSpy.mockRestore()
    vi.restoreAllMocks()
  })

  it('plays via requestAnimationFrame, pauses, resumes, seeks, stops, ends cleanly, and cleans up on scene switch/unmount', () => {
    let latest: HarnessSnapshot = {
      currentTime: 0,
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

    expect(rafSpy).toHaveBeenCalledTimes(0)
    expect(latest.currentFrame).toBe(36)
    expect(latest.currentTime).toBeCloseTo(1.2, 6)

    // Play starts one RAF loop
    act(() => {
      dispatchFn({ type: 'TOGGLE_PLAYING' })
    })
    expect(latest.isPlaying).toBe(true)
    expect(pendingCallbacks.size).toBe(1)

    // Repeated SET_PLAYING(true) does not create duplicate RAF loops
    act(() => {
      dispatchFn({ type: 'SET_PLAYING', isPlaying: true })
    })
    expect(pendingCallbacks.size).toBe(1)

    // Advance 5 frames worth of elapsed time at 30fps (166.67ms -> +5 frames -> frame 41)
    act(() => {
      stepAnimationFrame(100)
    })
    act(() => {
      stepAnimationFrame(66.6667)
    })
    expect(latest.currentFrame).toBe(41)
    expect(latest.currentTime).toBeCloseTo(1.366667, 4)

    // Pause cancels RAF and preserves current position
    act(() => {
      dispatchFn({ type: 'TOGGLE_PLAYING' })
    })
    expect(latest.isPlaying).toBe(false)
    expect(pendingCallbacks.size).toBe(0)
    const pausedFrame = latest.currentFrame

    // Seek updates frame & time while paused
    act(() => {
      dispatchFn({ type: 'SET_CURRENT_FRAME', frame: 60 })
    })
    expect(latest.currentFrame).toBe(60)
    expect(latest.currentTime).toBeCloseTo(2.0, 6)

    // Resume continues from sought/paused position (frame 60) rather than resetting
    act(() => {
      dispatchFn({ type: 'TOGGLE_PLAYING' })
    })
    expect(latest.isPlaying).toBe(true)
    act(() => {
      stepAnimationFrame(500)
    })
    expect(latest.currentFrame).toBe(75)
    expect(pausedFrame).toBe(41)

    // Stop resets playhead to 0 and cancels RAF
    act(() => {
      dispatchFn({ type: 'STOP_PLAYBACK' })
    })
    expect(latest.isPlaying).toBe(false)
    expect(latest.currentFrame).toBe(0)
    expect(latest.currentTime).toBe(0)
    expect(pendingCallbacks.size).toBe(0)

    // Switch to CPU Instruction Cycle scene (6s @ 30fps = 180 frames) and play to end
    act(() => {
      dispatchFn({ type: 'SELECT_SCENE', sceneId: 'scene-cpu-cycle' })
    })
    expect(latest.activeSceneId).toBe('scene-cpu-cycle')
    expect(latest.currentFrame).toBe(0)
    expect(latest.isPlaying).toBe(false)

    act(() => {
      dispatchFn({ type: 'TOGGLE_PLAYING' })
    })
    expect(latest.isPlaying).toBe(true)
    expect(pendingCallbacks.size).toBe(1)

    // Advance past 6.0s duration -> stops cleanly at frame 180
    act(() => {
      stepAnimationFrame(6500)
    })
    expect(latest.isPlaying).toBe(false)
    expect(latest.currentTime).toBe(6)
    expect(latest.currentFrame).toBe(180)
    expect(pendingCallbacks.size).toBe(0)

    // Start playing again and switch scene -> stops & cancels RAF
    act(() => {
      dispatchFn({ type: 'TOGGLE_PLAYING' })
    })
    expect(latest.isPlaying).toBe(true)
    expect(pendingCallbacks.size).toBe(1)

    act(() => {
      dispatchFn({ type: 'SELECT_SCENE', sceneId: 'scene-lower-third' })
    })
    expect(latest.isPlaying).toBe(false)
    expect(latest.currentFrame).toBe(0)
    expect(pendingCallbacks.size).toBe(0)

    // Start playing again and unmount -> cancels RAF on unmount
    act(() => {
      dispatchFn({ type: 'TOGGLE_PLAYING' })
    })
    expect(pendingCallbacks.size).toBe(1)

    act(() => {
      root.unmount()
    })
    expect(pendingCallbacks.size).toBe(0)
    expect(cancelRafSpy).toHaveBeenCalled()
  })
})
