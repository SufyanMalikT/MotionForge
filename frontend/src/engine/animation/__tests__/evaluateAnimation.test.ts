import { describe, expect, it } from 'vitest'
import type { AnimationKeyframe } from '../../../types/animation'
import { applyEasing } from '../easing'
import {
  evaluateColorTrack,
  evaluateDocumentScene,
  evaluateNumericTrack,
} from '../evaluateAnimation'
import { cpuInstructionCycleDocument } from '../examples/cpuInstructionCycle'
import { interpolateColor, interpolateNumber } from '../interpolation'

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.freeze(value)
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child)
    }
  }
  return value
}

describe('animation evaluation, interpolation, and easing', () => {
  it('computes exact LINEAR, EASE_IN, EASE_OUT, EASE_IN_OUT, and STEP easing curves', () => {
    expect(applyEasing(0.25, 'LINEAR')).toBeCloseTo(0.25, 6)
    expect(applyEasing(0.5, 'EASE_IN')).toBeCloseTo(0.125, 6)
    expect(applyEasing(0.5, 'EASE_OUT')).toBeCloseTo(0.875, 6)
    expect(applyEasing(0.25, 'EASE_IN_OUT')).toBeCloseTo(4 * 0.25 ** 3, 6)
    expect(applyEasing(0.75, 'EASE_IN_OUT')).toBeCloseTo(1 - Math.pow(-2 * 0.75 + 2, 3) / 2, 6)

    expect(applyEasing(0, 'STEP')).toBe(0)
    expect(applyEasing(0.999, 'STEP')).toBe(0)
    expect(applyEasing(1, 'STEP')).toBe(1)
  })

  it('interpolates numeric values cleanly across all easing modes', () => {
    expect(interpolateNumber(100, 300, 0.5, 'LINEAR')).toBe(200)
    expect(interpolateNumber(100, 300, 0.5, 'EASE_IN')).toBe(125)
    expect(interpolateNumber(100, 300, 0.5, 'EASE_OUT')).toBe(275)
    expect(interpolateNumber(100, 300, 0.5, 'EASE_IN_OUT')).toBe(200)
    expect(interpolateNumber(100, 300, 0.99, 'STEP')).toBe(100)
    expect(interpolateNumber(100, 300, 1, 'STEP')).toBe(300)
  })

  it('handles before-first, exact, between, and after-last keyframe times', () => {
    const track: AnimationKeyframe<number>[] = [
      { id: 'k1', time: 1, value: 10, easing: 'LINEAR' },
      { id: 'k2', time: 3, value: 50, easing: 'STEP' },
      { id: 'k3', time: 5, value: 100, easing: 'LINEAR' },
    ]

    expect(evaluateNumericTrack(track, 0, 0)).toBe(10)
    expect(evaluateNumericTrack(track, 0, 1)).toBe(10)
    expect(evaluateNumericTrack(track, 0, 2)).toBe(30)
    expect(evaluateNumericTrack(track, 0, 3)).toBe(50)
    expect(evaluateNumericTrack(track, 0, 4.9)).toBe(50)
    expect(evaluateNumericTrack(track, 0, 5)).toBe(100)
    expect(evaluateNumericTrack(track, 0, 8)).toBe(100)
    expect(evaluateNumericTrack([], 42, 2.5)).toBe(42)
  })

  it('interpolates supported hex colors and explicitly rejects unsupported color formats', () => {
    expect(interpolateColor('#000000', '#ffffff', 0.5, 'LINEAR')).toBe('#808080')
    expect(interpolateColor('#f00', '#00f', 0.5, 'LINEAR')).toBe('#800080')
    expect(interpolateColor('#00000000', '#ffffff80', 0.5, 'LINEAR')).toBe('#80808040')
    expect(interpolateColor('#5c7cfa', '#f59f00', 0.8, 'STEP')).toBe('#5c7cfa')

    expect(() => interpolateColor('rgb(255, 0, 0)', '#ffffff', 0.5, 'LINEAR')).toThrow()
    expect(() => interpolateColor('#ff0000', 'red', 0.5, 'LINEAR')).toThrow()
    expect(() => interpolateColor('none', '#ffffff', 0.5, 'LINEAR')).toThrow()
  })

  it('rejects out-of-order or duplicate keyframe timestamps during evaluation', () => {
    const outOfOrder: AnimationKeyframe<number>[] = [
      { id: 'k1', time: 2, value: 10, easing: 'LINEAR' },
      { id: 'k2', time: 1, value: 20, easing: 'LINEAR' },
    ]
    expect(() => evaluateNumericTrack(outOfOrder, 0, 1.5, 'opacity')).toThrow()

    const duplicateTime: AnimationKeyframe<string>[] = [
      { id: 'c1', time: 1, value: '#000000', easing: 'LINEAR' },
      { id: 'c2', time: 1, value: '#ffffff', easing: 'LINEAR' },
    ]
    expect(() => evaluateColorTrack(duplicateTime, '#000000', 1, 'fill')).toThrow()
  })

  it('evaluates deterministically without mutating the source document', () => {
    const frozenDoc = deepFreeze(structuredClone(cpuInstructionCycleDocument))
    const snapshotBefore = JSON.stringify(frozenDoc)

    const evalA = evaluateDocumentScene(frozenDoc, 'scene-cpu-cycle', 2.0)
    const evalB = evaluateDocumentScene(frozenDoc, 'scene-cpu-cycle', 2.0)

    expect(evalA).toEqual(evalB)
    expect(JSON.stringify(frozenDoc)).toBe(snapshotBefore)

    const indicatorMid = evalA.objects.find((obj) => obj.id === 'cpu-instruction-indicator')
    expect(indicatorMid?.properties.opacity).toBe(100)
    expect(indicatorMid?.properties.position.x).toBeGreaterThan(460)
    expect(indicatorMid?.properties.position.x).toBeLessThan(960)
    expect(indicatorMid?.properties.fill).toBe('#5c7cfa')

    const evalAtDecode = evaluateDocumentScene(frozenDoc, 'scene-cpu-cycle', 2.8)
    const indicatorDecode = evalAtDecode.objects.find(
      (obj) => obj.id === 'cpu-instruction-indicator',
    )
    expect(indicatorDecode?.properties.position.x).toBe(960)
    expect(indicatorDecode?.properties.fill).toBe('#f59f00')
  })
})
