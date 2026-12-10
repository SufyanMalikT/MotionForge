import { describe, expect, it } from 'vitest'
import {
  formatTimecode,
  frameToSeconds,
  getFrameCount,
  secondsToFrame,
  secondsToTimecode,
} from '../time'

describe('animation time & frame utilities', () => {
  it('converts seconds to frames with explicit rounding modes and drift stabilization', () => {
    expect(secondsToFrame(0, 30)).toBe(0)
    expect(secondsToFrame(1, 30)).toBe(30)
    expect(secondsToFrame(0.3, 30)).toBe(9)
    expect(secondsToFrame(0.1 * 3, 30)).toBe(9)

    // 1.05s at 30fps = 31.5 frames
    expect(secondsToFrame(1.05, 30, 'round')).toBe(32)
    expect(secondsToFrame(1.05, 30, 'floor')).toBe(31)
    expect(secondsToFrame(1.05, 30, 'ceil')).toBe(32)
  })

  it('converts frames to seconds and preserves round-trips across standard frame rates', () => {
    for (const fps of [24, 30, 60]) {
      for (let frame = 0; frame <= 180; frame += 1) {
        const seconds = frameToSeconds(frame, fps)
        expect(secondsToFrame(seconds, fps, 'round')).toBe(frame)
      }
    }
  })

  it('calculates frame counts from scene duration and FPS', () => {
    expect(getFrameCount(6, 30)).toBe(180)
    expect(getFrameCount(2.5, 24)).toBe(60)
  })

  it('formats frame and second timecodes consistently', () => {
    expect(formatTimecode(0, 30)).toBe('00:00:00:00')
    expect(formatTimecode(36, 30)).toBe('00:00:01:06')
    expect(formatTimecode(1800, 30)).toBe('00:01:00:00')
    expect(secondsToTimecode(2.5, 24)).toBe('00:00:02:12')
    expect(secondsToTimecode(3661, 30)).toBe('01:01:01:00')
  })

  it('rejects invalid seconds, frames, and FPS', () => {
    expect(() => secondsToFrame(-1, 30)).toThrow(RangeError)
    expect(() => secondsToFrame(1, 0)).toThrow(RangeError)
    expect(() => frameToSeconds(-2, 30)).toThrow(RangeError)
    expect(() => getFrameCount(0, 30)).toThrow(RangeError)
  })
})
