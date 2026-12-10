import { describe, expect, it } from 'vitest'
import type { AnimationDocument, AnimationObject } from '../../../types/animation'
import { cpuInstructionCycleDocument } from '../examples/cpuInstructionCycle'
import { evaluateObjectAtTime } from '../evaluateAnimation'
import {
  collectObjectKeyframeIds,
  deleteKeyframeById,
  setObjectInitialProperty,
  updateKeyframeById,
  upsertKeyframe,
  validatePropertyValue,
} from '../keyframeOperations'
import { validateAnimationDocument } from '../validation'

function cloneCpuFetchBox(): AnimationObject {
  return structuredClone(cpuInstructionCycleDocument.scenes[0].objects[2])
}

function cloneCpuTitle(): AnimationObject {
  return structuredClone(cpuInstructionCycleDocument.scenes[0].objects[1])
}

describe('keyframeOperations', () => {
  it('creates keyframes in strictly ascending timestamp order with unique IDs', () => {
    const box = cloneCpuFetchBox()

    const first = upsertKeyframe({
      object: box,
      property: 'position.x',
      time: 3.0,
      value: 700,
      easing: 'EASE_IN_OUT',
      sceneDuration: 6,
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return

    const second = upsertKeyframe({
      object: first.value.object,
      property: 'position.x',
      time: 1.0,
      value: 460,
      easing: 'LINEAR',
      sceneDuration: 6,
      existingIds: collectObjectKeyframeIds(first.value.object),
    })
    expect(second.ok).toBe(true)
    if (!second.ok) return

    const track = second.value.object.animatedProperties['position.x'] ?? []
    expect(track).toHaveLength(2)
    expect(track[0].time).toBe(1.0)
    expect(track[1].time).toBe(3.0)
    expect(track[0].id).not.toBe(track[1].id)
  })

  it('updates an existing keyframe at matching timestamp instead of creating a duplicate', () => {
    const title = cloneCpuTitle()
    const existingTrack = title.animatedProperties.opacity ?? []
    expect(existingTrack).toHaveLength(2)
    const originalId = existingTrack[1].id

    // Time 0.80002s matches 0.8s within KEYFRAME_TIME_EPSILON
    const result = upsertKeyframe({
      object: title,
      property: 'opacity',
      time: 0.80002,
      value: 75,
      sceneDuration: 6,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.value.created).toBe(false)
    const updatedTrack = result.value.object.animatedProperties.opacity ?? []
    expect(updatedTrack).toHaveLength(2)
    expect(updatedTrack[1].id).toBe(originalId)
    expect(updatedTrack[1].value).toBe(75)
    expect(updatedTrack[1].easing).toBe('LINEAR')
    expect(updatedTrack[0].value).toBe(0)
  })

  it('updates keyframe value, easing, and time while rejecting duplicate timestamp collisions', () => {
    const title = cloneCpuTitle()

    const updated = updateKeyframeById({
      object: title,
      property: 'opacity',
      keyframeId: 'kf-title-op-1',
      patch: { value: 90, easing: 'STEP', time: 1.2 },
      sceneDuration: 6,
    })
    expect(updated.ok).toBe(true)
    if (!updated.ok) return

    expect(updated.value.keyframe.id).toBe('kf-title-op-1')
    expect(updated.value.keyframe.value).toBe(90)
    expect(updated.value.keyframe.easing).toBe('STEP')
    expect(updated.value.keyframe.time).toBe(1.2)

    const collision = updateKeyframeById({
      object: updated.value.object,
      property: 'opacity',
      keyframeId: 'kf-title-op-1',
      patch: { time: 0 },
      sceneDuration: 6,
    })
    expect(collision.ok).toBe(false)
  })

  it('deletes a keyframe and preserves unrelated keyframes', () => {
    const doc: AnimationDocument = structuredClone(cpuInstructionCycleDocument)
    const indicator = doc.scenes[0].objects[5]

    const deleted = deleteKeyframeById({
      object: indicator,
      property: 'position.x',
      keyframeId: 'kf-ind-x-1',
    })
    expect(deleted.ok).toBe(true)
    if (!deleted.ok) return

    const remainingX = deleted.value.animatedProperties['position.x'] ?? []
    expect(remainingX.map((kf) => kf.id)).toEqual(['kf-ind-x-0', 'kf-ind-x-2'])
    expect(deleted.value.animatedProperties.fill).toHaveLength(3)

    doc.scenes[0].objects[5] = deleted.value
    expect(validateAnimationDocument(doc).valid).toBe(true)
  })

  it('enforces Phase 3A validation rules for numeric, color, duration, and text-only properties', () => {
    const box = cloneCpuFetchBox()

    expect(validatePropertyValue('RECTANGLE', 'opacity', 120).ok).toBe(false)
    expect(validatePropertyValue('RECTANGLE', 'opacity', -5).ok).toBe(false)
    expect(validatePropertyValue('RECTANGLE', 'strokeWidth', -1).ok).toBe(false)
    expect(validatePropertyValue('TEXT', 'fontSize', 0).ok).toBe(false)
    expect(validatePropertyValue('RECTANGLE', 'fill', 'rgb(10, 20, 30)').ok).toBe(false)
    expect(validatePropertyValue('RECTANGLE', 'fill', '#abc').valueOf()).toEqual({
      ok: true,
      value: '#aabbcc',
    })

    const textOnlyOnRect = upsertKeyframe({
      object: box,
      property: 'fontSize',
      time: 1,
      value: 40,
      sceneDuration: 6,
    })
    expect(textOnlyOnRect.ok).toBe(false)

    const outOfRangeTime = upsertKeyframe({
      object: box,
      property: 'opacity',
      time: 7.5,
      value: 50,
      sceneDuration: 6,
    })
    expect(outOfRangeTime.ok).toBe(false)

    const initialUpdate = setObjectInitialProperty(box, 'fill', '#336699')
    expect(initialUpdate.ok).toBe(true)
    if (!initialUpdate.ok) return
    expect(evaluateObjectAtTime(initialUpdate.value, 0).properties.fill).toBe('#336699')
  })
})
