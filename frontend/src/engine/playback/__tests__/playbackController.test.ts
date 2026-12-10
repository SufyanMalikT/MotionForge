import { describe, expect, it, vi } from 'vitest'
import { PlaybackController, type PlaybackSnapshot } from '../playbackController'

function createMockClock() {
  let currentTimeMs = 1000
  let nextHandle = 1
  const pending = new Map<number, FrameRequestCallback>()

  const requestFrame = vi.fn((cb: FrameRequestCallback) => {
    const id = nextHandle
    nextHandle += 1
    pending.set(id, cb)
    return id
  })

  const cancelFrame = vi.fn((id: number) => {
    pending.delete(id)
  })

  const stepFrame = (deltaMs: number) => {
    currentTimeMs += deltaMs
    const callbacks = Array.from(pending.entries())
    pending.clear()
    for (const [, cb] of callbacks) {
      cb(currentTimeMs)
    }
  }

  return {
    now: () => currentTimeMs,
    requestFrame,
    cancelFrame,
    stepFrame,
    pendingCount: () => pending.size,
  }
}

describe('PlaybackController', () => {
  it('advances time using elapsed timestamps, keeps FPS consistency, and prevents duplicate RAF loops', () => {
    const clock = createMockClock()
    const snapshots: PlaybackSnapshot[] = []

    const controller = new PlaybackController({
      duration: 5,
      fps: 30,
      onUpdate: (snap) => snapshots.push(snap),
      requestFrame: clock.requestFrame,
      cancelFrame: clock.cancelFrame,
      now: clock.now,
    })

    controller.play()
    expect(clock.requestFrame).toHaveBeenCalledTimes(1)
    expect(clock.pendingCount()).toBe(1)

    // Calling play() again while already playing must not create a second loop
    controller.play()
    expect(clock.requestFrame).toHaveBeenCalledTimes(1)
    expect(clock.pendingCount()).toBe(1)

    // Variable frame deltas (100ms, then 200ms) -> 0.3s -> frame 9 at 30fps
    clock.stepFrame(100)
    expect(controller.getSnapshot().currentTime).toBeCloseTo(0.1, 6)
    expect(controller.getSnapshot().currentFrame).toBe(3)

    clock.stepFrame(200)
    expect(controller.getSnapshot().currentTime).toBeCloseTo(0.3, 6)
    expect(controller.getSnapshot().currentFrame).toBe(9)
    expect(snapshots[snapshots.length - 1].isPlaying).toBe(true)
  })

  it('supports pause, resume from paused time, seek, and stop resetting to 0', () => {
    const clock = createMockClock()
    const controller = new PlaybackController({
      duration: 4,
      fps: 24,
      requestFrame: clock.requestFrame,
      cancelFrame: clock.cancelFrame,
      now: clock.now,
    })

    controller.play()
    clock.stepFrame(500)
    expect(controller.getSnapshot().currentTime).toBeCloseTo(0.5, 6)
    expect(controller.getSnapshot().currentFrame).toBe(12)

    controller.pause()
    expect(controller.getSnapshot().isPlaying).toBe(false)
    expect(controller.getSnapshot().status).toBe('paused')
    expect(clock.cancelFrame).toHaveBeenCalledTimes(1)
    expect(clock.pendingCount()).toBe(0)

    // Seek while paused
    controller.seek(1.5)
    expect(controller.getSnapshot().currentTime).toBeCloseTo(1.5, 6)
    expect(controller.getSnapshot().currentFrame).toBe(36)

    // Resume continues from 1.5s without resetting
    controller.play()
    clock.stepFrame(250)
    expect(controller.getSnapshot().currentTime).toBeCloseTo(1.75, 6)
    expect(controller.getSnapshot().currentFrame).toBe(42)

    // Seek while playing
    controller.seek(2.5)
    expect(controller.getSnapshot().isPlaying).toBe(true)
    clock.stepFrame(250)
    expect(controller.getSnapshot().currentTime).toBeCloseTo(2.75, 6)
    expect(controller.getSnapshot().currentFrame).toBe(66)

    // Stop resets to start and cancels RAF
    controller.stop()
    expect(controller.getSnapshot().isPlaying).toBe(false)
    expect(controller.getSnapshot().status).toBe('idle')
    expect(controller.getSnapshot().currentTime).toBe(0)
    expect(controller.getSnapshot().currentFrame).toBe(0)
    expect(clock.pendingCount()).toBe(0)
  })

  it('stops cleanly at scene end and cleans up on dispose', () => {
    const clock = createMockClock()
    const controller = new PlaybackController({
      duration: 1.0,
      fps: 60,
      requestFrame: clock.requestFrame,
      cancelFrame: clock.cancelFrame,
      now: clock.now,
    })

    controller.play()
    clock.stepFrame(1200)

    expect(controller.getSnapshot().currentTime).toBe(1.0)
    expect(controller.getSnapshot().currentFrame).toBe(60)
    expect(controller.getSnapshot().isPlaying).toBe(false)
    expect(clock.pendingCount()).toBe(0)

    // Restart from end resets to 0 and plays again
    controller.play()
    expect(controller.getSnapshot().isPlaying).toBe(true)
    expect(controller.getSnapshot().currentTime).toBe(0)
    expect(clock.pendingCount()).toBe(1)

    controller.dispose()
    expect(clock.pendingCount()).toBe(0)
    expect(clock.cancelFrame).toHaveBeenCalled()
  })
})
