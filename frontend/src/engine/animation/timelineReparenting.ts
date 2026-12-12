import type {
  AnimationKeyframe,
  AnimationObject,
  AnimationScene,
  EvaluatedAnimationObject,
  NumericAnimatableProperty,
  PropertyTrackMap,
} from '../../types/animation'
import { evaluateNumericTrack, evaluateObjectAtTime } from './evaluateAnimation'
import {
  KEYFRAME_TIME_EPSILON,
  generateUniqueKeyframeId,
  getPropertyTrackKeyframes,
  normalizeCanonicalTime,
  timesMatch,
} from './keyframeOperations'
import {
  IDENTITY_MATRIX_2D,
  SKEW_ZERO_EPSILON_DEG,
  applyMatrixToPoint,
  composeAffineMatrix2D,
  computeObjectLocalBounds,
  createObjectLocalMatrix,
  decomposeAffineMatrix2D,
  invertMatrix2D,
  multiplyMatrices2D,
  roundToPrecision,
  type AffineMatrix2D,
  type StageBox,
  type StagePoint,
} from './stageTransform'

export type TransformPreservationStatus = 'exact' | 'sampled' | 'blocked'

export type TransformBlockCode =
  | 'singular-parent'
  | 'locked'
  | 'locked-child'
  | 'invalid-target'
  | 'no-op'
  | 'empty-selection'

export interface TransformPreservationOutcome {
  status: TransformPreservationStatus
  blockCode?: TransformBlockCode
  reason?: string
  maxVisualDeviationPx: number
  maxOpacityDeviation: number
}

const TRANSFORM_TRACK_PROPERTIES = [
  'position.x',
  'position.y',
  'scale.x',
  'scale.y',
  'rotation',
  'skewX',
] as const satisfies readonly NumericAnimatableProperty[]

const ALL_REPARENT_NUMERIC_PROPERTIES = [
  ...TRANSFORM_TRACK_PROPERTIES,
  'opacity',
] as const satisfies readonly NumericAnimatableProperty[]

const MATRIX_ZERO_EPS = 1e-6
const VALUE_CONST_EPS = 1e-4
const EXACT_MAX_CORNER_DEVIATION_PX = 1e-2
const EXACT_MAX_OPACITY_DEVIATION = 1e-2

interface ChainEvalResult {
  worldMatrix: AffineMatrix2D
  opacityFactor: number
  singular: boolean
}

function isNearIdentityMatrix(m: AffineMatrix2D): boolean {
  return (
    Math.abs(m[0] - 1) < MATRIX_ZERO_EPS &&
    Math.abs(m[1]) < MATRIX_ZERO_EPS &&
    Math.abs(m[2]) < MATRIX_ZERO_EPS &&
    Math.abs(m[3] - 1) < MATRIX_ZERO_EPS &&
    Math.abs(m[4]) < MATRIX_ZERO_EPS &&
    Math.abs(m[5]) < MATRIX_ZERO_EPS
  )
}

function isPureTranslationMatrix(m: AffineMatrix2D): boolean {
  return (
    Math.abs(m[0] - 1) < MATRIX_ZERO_EPS &&
    Math.abs(m[1]) < MATRIX_ZERO_EPS &&
    Math.abs(m[2]) < MATRIX_ZERO_EPS &&
    Math.abs(m[3] - 1) < MATRIX_ZERO_EPS
  )
}

function isDiagonalLinearMatrix(m: AffineMatrix2D): boolean {
  return Math.abs(m[1]) < MATRIX_ZERO_EPS && Math.abs(m[2]) < MATRIX_ZERO_EPS
}

function clampOpacityPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 100
  }
  return Math.max(0, Math.min(100, roundToPrecision(value, 4)))
}

function cleanZero(value: number, decimals = 4): number {
  const rounded = roundToPrecision(value, decimals)
  return Math.abs(rounded) < 1e-9 ? 0 : rounded
}

function cleanSkewDegrees(value: number): number | undefined {
  const rounded = roundToPrecision(value, 4)
  return Math.abs(rounded) > SKEW_ZERO_EPSILON_DEG ? rounded : undefined
}

export function getAncestorIdChainFromObjects(
  startParentId: string | null | undefined,
  objectById: ReadonlyMap<string, AnimationObject>,
): string[] {
  const chain: string[] = []
  const visited = new Set<string>()
  let cursor = startParentId ?? null
  while (cursor && !visited.has(cursor)) {
    visited.add(cursor)
    const parent = objectById.get(cursor)
    if (!parent) {
      break
    }
    chain.unshift(parent.id)
    cursor = parent.parentId ?? null
  }
  return chain
}

function getCommonPrefixLength(a: readonly string[], b: readonly string[]): number {
  const limit = Math.min(a.length, b.length)
  let i = 0
  while (i < limit && a[i] === b[i]) {
    i += 1
  }
  return i
}

function collectNumericTimestampsForObject(
  obj: AnimationObject,
  properties: readonly NumericAnimatableProperty[],
  sceneDuration: number,
  target: number[],
): void {
  for (const prop of properties) {
    const track = obj.animatedProperties[prop]
    if (!Array.isArray(track)) {
      continue
    }
    for (const kf of track) {
      if (Number.isFinite(kf.time) && kf.time >= 0) {
        target.push(Math.min(sceneDuration, normalizeCanonicalTime(kf.time)))
      }
    }
  }
}

export function buildTimelineSampleGrid(
  durationFrames: number,
  fps: number,
  sceneDuration: number,
  extraTimestamps: readonly number[],
): number[] {
  const safeFps = Math.max(1, fps)
  const safeFrames = Math.max(1, Math.round(durationFrames))
  const candidates: number[] = [0, normalizeCanonicalTime(sceneDuration)]

  for (let frame = 0; frame <= safeFrames; frame += 1) {
    const rawSec = (frame / safeFps)
    const clamped = Math.min(sceneDuration, normalizeCanonicalTime(rawSec))
    candidates.push(clamped)
  }

  for (const t of extraTimestamps) {
    if (Number.isFinite(t) && t >= 0) {
      candidates.push(Math.min(sceneDuration, normalizeCanonicalTime(t)))
    }
  }

  candidates.sort((a, b) => a - b)

  const grid: number[] = []
  for (const t of candidates) {
    if (grid.length === 0) {
      grid.push(t)
      continue
    }
    const prev = grid[grid.length - 1]
    if (t - prev > KEYFRAME_TIME_EPSILON) {
      grid.push(t)
    }
  }

  return grid
}

export function buildValidationTimestamps(sampleGrid: readonly number[]): number[] {
  const validationTimes: number[] = []
  for (let i = 0; i < sampleGrid.length; i += 1) {
    const t = sampleGrid[i]
    validationTimes.push(t)
    if (i + 1 < sampleGrid.length) {
      const next = sampleGrid[i + 1]
      if (next - t > 2e-5) {
        validationTimes.push((t + next) / 2)
      }
    }
  }
  return validationTimes
}

function evaluateChainAtTime(
  chainIds: readonly string[],
  objectById: ReadonlyMap<string, AnimationObject>,
  time: number,
): ChainEvalResult {
  let worldMatrix: AffineMatrix2D = IDENTITY_MATRIX_2D
  let opacityFactor = 1

  for (const id of chainIds) {
    const obj = objectById.get(id)
    if (!obj) {
      continue
    }
    const evalObj = evaluateObjectAtTime(obj, time)
    const localMat = createObjectLocalMatrix(evalObj)
    if (invertMatrix2D(localMat) === null) {
      return {
        worldMatrix: multiplyMatrices2D(worldMatrix, localMat),
        opacityFactor: 0,
        singular: true,
      }
    }
    worldMatrix = multiplyMatrices2D(worldMatrix, localMat)
    const unitOpacity = Math.max(0, Math.min(100, evalObj.properties.opacity)) / 100
    opacityFactor *= unitOpacity
  }

  return {
    worldMatrix,
    opacityFactor,
    singular: invertMatrix2D(worldMatrix) === null,
  }
}

function hasAnyAnimatedProperty(
  obj: AnimationObject,
  properties: readonly NumericAnimatableProperty[],
): boolean {
  for (const prop of properties) {
    const track = obj.animatedProperties[prop]
    if (Array.isArray(track) && track.length > 0) {
      return true
    }
  }
  return false
}

function chainHasAnimatedProperty(
  chainIds: readonly string[],
  objectById: ReadonlyMap<string, AnimationObject>,
  properties: readonly NumericAnimatableProperty[],
): boolean {
  for (const id of chainIds) {
    const obj = objectById.get(id)
    if (obj && hasAnyAnimatedProperty(obj, properties)) {
      return true
    }
  }
  return false
}

function unwrapAngleNext(prevAngleDeg: number, rawAngleDeg: number): number {
  let delta = rawAngleDeg - prevAngleDeg
  while (delta > 180) {
    delta -= 360
  }
  while (delta < -180) {
    delta += 360
  }
  return prevAngleDeg + delta
}

function areKeyframesTimingAndEasingMatched(
  trackA: readonly AnimationKeyframe<number>[],
  trackB: readonly AnimationKeyframe<number>[],
): boolean {
  if (trackA.length !== trackB.length) {
    return false
  }
  for (let i = 0; i < trackA.length; i += 1) {
    if (!timesMatch(trackA[i].time, trackB[i].time)) {
      return false
    }
    if (i < trackA.length - 1 && trackA[i].easing !== trackB[i].easing) {
      return false
    }
  }
  return true
}

function cloneTrackTransformed(
  track: readonly AnimationKeyframe<number>[],
  mapValue: (val: number) => number,
): AnimationKeyframe<number>[] {
  return track.map((kf) => ({
    ...kf,
    value: cleanZero(mapValue(kf.value), 4),
  }))
}

function createSampledTrack(
  objectId: string,
  property: NumericAnimatableProperty,
  times: readonly number[],
  values: readonly number[],
  existingKeyframeIds: Set<string>,
): AnimationKeyframe<number>[] {
  const track: AnimationKeyframe<number>[] = []
  for (let i = 0; i < times.length; i += 1) {
    const kfId = generateUniqueKeyframeId(existingKeyframeIds, objectId, property)
    existingKeyframeIds.add(kfId)
    track.push({
      id: kfId,
      time: times[i],
      value: values[i],
      easing: 'LINEAR',
    })
  }
  return track
}

function assignChannelValueOrTrack(
  objectId: string,
  property: NumericAnimatableProperty,
  times: readonly number[],
  values: readonly number[],
  tracksOut: PropertyTrackMap,
  existingKeyframeIds: Set<string>,
): { initial: number; isAnimated: boolean } {
  let minVal = Infinity
  let maxVal = -Infinity
  for (const v of values) {
    if (v < minVal) minVal = v
    if (v > maxVal) maxVal = v
  }
  if (maxVal - minVal <= VALUE_CONST_EPS || times.length <= 1) {
    delete tracksOut[property]
    return { initial: values[0] ?? 0, isAnimated: false }
  }

  tracksOut[property] = createSampledTrack(objectId, property, times, values, existingKeyframeIds)
  return { initial: values[0] ?? 0, isAnimated: true }
}

function resolveLocalTestBox(
  obj: AnimationObject,
  animScene: AnimationScene,
  animById: ReadonlyMap<string, AnimationObject>,
): StageBox {
  const evalMap = new Map<string, EvaluatedAnimationObject>()
  const childrenByParent = new Map<string | null, EvaluatedAnimationObject[]>()
  for (const candidate of animScene.objects) {
    const ev = evaluateObjectAtTime(candidate, 0)
    evalMap.set(candidate.id, ev)
    const pKey = ev.parentId && animById.has(ev.parentId) ? ev.parentId : null
    const list = childrenByParent.get(pKey)
    if (list) {
      list.push(ev)
    } else {
      childrenByParent.set(pKey, [ev])
    }
  }
  const targetEval = evalMap.get(obj.id) ?? evaluateObjectAtTime(obj, 0)
  return computeObjectLocalBounds(targetEval, childrenByParent)
}

function getBoxCorners(box: StageBox): StagePoint[] {
  return [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x + box.width, y: box.y + box.height },
    { x: box.x, y: box.y + box.height },
  ]
}

function measurePreservationDeviations(input: {
  oldObject: AnimationObject
  newObject: AnimationObject
  oldParentChain: readonly string[]
  newParentChain: readonly string[]
  oldObjectById: ReadonlyMap<string, AnimationObject>
  newObjectById: ReadonlyMap<string, AnimationObject>
  validationTimes: readonly number[]
  localBox: StageBox
}): { maxVisualDeviationPx: number; maxOpacityDeviation: number } {
  const corners = getBoxCorners(input.localBox)
  let maxVisualDeviationPx = 0
  let maxOpacityDeviation = 0

  for (const t of input.validationTimes) {
    const oldParent = evaluateChainAtTime(input.oldParentChain, input.oldObjectById, t)
    const newParent = evaluateChainAtTime(input.newParentChain, input.newObjectById, t)

    const evalOld = evaluateObjectAtTime(input.oldObject, t)
    const evalNew = evaluateObjectAtTime(input.newObject, t)

    const expectedWorld = multiplyMatrices2D(
      oldParent.worldMatrix,
      createObjectLocalMatrix(evalOld),
    )
    const actualWorld = multiplyMatrices2D(
      newParent.worldMatrix,
      createObjectLocalMatrix(evalNew),
    )

    for (const corner of corners) {
      const pExpected = applyMatrixToPoint(expectedWorld, corner)
      const pActual = applyMatrixToPoint(actualWorld, corner)
      const dist = Math.hypot(pActual.x - pExpected.x, pActual.y - pExpected.y)
      if (dist > maxVisualDeviationPx) {
        maxVisualDeviationPx = dist
      }
    }

    const expectedOpacity =
      oldParent.opacityFactor * Math.max(0, Math.min(100, evalOld.properties.opacity))
    const actualOpacity =
      newParent.opacityFactor * Math.max(0, Math.min(100, evalNew.properties.opacity))
    const opDiff = Math.abs(actualOpacity - expectedOpacity)
    if (opDiff > maxOpacityDeviation) {
      maxOpacityDeviation = opDiff
    }
  }

  return { maxVisualDeviationPx, maxOpacityDeviation }
}

function tryExactTransformTransfer(input: {
  oldObj: AnimationObject
  oldSuffix: readonly string[]
  newSuffix: readonly string[]
  oldObjectById: ReadonlyMap<string, AnimationObject>
  newObjectById: ReadonlyMap<string, AnimationObject>
  existingKeyframeIds: Set<string>
}): AnimationObject | null {
  const { oldObj, oldSuffix, newSuffix, oldObjectById, newObjectById, existingKeyframeIds } = input
  const oldAnim = oldObj.animatedProperties
  const hasPosX = Array.isArray(oldAnim['position.x']) && oldAnim['position.x'].length > 0
  const hasPosY = Array.isArray(oldAnim['position.y']) && oldAnim['position.y'].length > 0
  const hasScaleX = Array.isArray(oldAnim['scale.x']) && oldAnim['scale.x'].length > 0
  const hasScaleY = Array.isArray(oldAnim['scale.y']) && oldAnim['scale.y'].length > 0
  const hasRot = Array.isArray(oldAnim.rotation) && oldAnim.rotation.length > 0
  const hasSkewX = Array.isArray(oldAnim.skewX) && oldAnim.skewX.length > 0
  const hasChildTransformAnim = hasPosX || hasPosY || hasScaleX || hasScaleY || hasRot || hasSkewX
  const hasChildLinearAnim = hasScaleX || hasScaleY || hasRot || hasSkewX

  const oldSuffixAnim = chainHasAnimatedProperty(oldSuffix, oldObjectById, TRANSFORM_TRACK_PROPERTIES)
  const newSuffixAnim = chainHasAnimatedProperty(newSuffix, newObjectById, TRANSFORM_TRACK_PROPERTIES)

  // Case 1: Suffix chains are completely static in transform
  if (!oldSuffixAnim && !newSuffixAnim) {
    const oldEval = evaluateChainAtTime(oldSuffix, oldObjectById, 0)
    const newEval = evaluateChainAtTime(newSuffix, newObjectById, 0)
    const invNew = invertMatrix2D(newEval.worldMatrix)
    if (!invNew) {
      return null
    }
    const mDelta = multiplyMatrices2D(invNew, oldEval.worldMatrix)

    if (isNearIdentityMatrix(mDelta)) {
      return oldObj
    }

    const nextTracks: PropertyTrackMap = { ...oldAnim }
    const init = oldObj.initialProperties

    // Static child transform -> exact static affine composition
    if (!hasChildTransformAnim) {
      const childEval = evaluateObjectAtTime(oldObj, 0)
      const combined = multiplyMatrices2D(mDelta, createObjectLocalMatrix(childEval))
      const dec = decomposeAffineMatrix2D(combined)
      const cleanedSkew = cleanSkewDegrees(dec.skewX)
      return {
        ...oldObj,
        initialProperties: {
          ...init,
          position: { x: cleanZero(dec.x, 4), y: cleanZero(dec.y, 4) },
          scale: { x: cleanZero(dec.scaleX, 4), y: cleanZero(dec.scaleY, 4) },
          rotation: cleanZero(dec.rotation, 4),
          ...(cleanedSkew !== undefined ? { skewX: cleanedSkew } : { skewX: undefined }),
        },
        animatedProperties: nextTracks,
      }
    }

    // Pure translation mDelta commutes identically with every easing & track
    if (isPureTranslationMatrix(mDelta)) {
      const dx = mDelta[4]
      const dy = mDelta[5]
      if (hasPosX) {
        nextTracks['position.x'] = cloneTrackTransformed(oldAnim['position.x']!, (v) => v + dx)
      }
      if (hasPosY) {
        nextTracks['position.y'] = cloneTrackTransformed(oldAnim['position.y']!, (v) => v + dy)
      }
      return {
        ...oldObj,
        initialProperties: {
          ...init,
          position: {
            x: cleanZero(init.position.x + dx, 4),
            y: cleanZero(init.position.y + dy, 4),
          },
        },
        animatedProperties: nextTracks,
      }
    }

    // General constant mDelta with animated child tracks:
    // Step A: Translation tracks
    let nextPosXInit = init.position.x
    let nextPosYInit = init.position.y
    const mappedInitPos = applyMatrixToPoint(mDelta, init.position)
    nextPosXInit = cleanZero(mappedInitPos.x, 4)
    nextPosYInit = cleanZero(mappedInitPos.y, 4)

    if (hasPosX || hasPosY) {
      if (isDiagonalLinearMatrix(mDelta)) {
        if (hasPosX) {
          nextTracks['position.x'] = cloneTrackTransformed(
            oldAnim['position.x']!,
            (x) => mDelta[0] * x + mDelta[4],
          )
        }
        if (hasPosY) {
          nextTracks['position.y'] = cloneTrackTransformed(
            oldAnim['position.y']!,
            (y) => mDelta[3] * y + mDelta[5],
          )
        }
      } else if (hasPosX && !hasPosY) {
        const trackX = oldAnim['position.x']!
        const constY = init.position.y
        const mappedX: AnimationKeyframe<number>[] = []
        const mappedY: AnimationKeyframe<number>[] = []
        for (const kf of trackX) {
          const pt = applyMatrixToPoint(mDelta, { x: kf.value, y: constY })
          mappedX.push({ ...kf, value: cleanZero(pt.x, 4) })
          const idY = generateUniqueKeyframeId(existingKeyframeIds, oldObj.id, 'position.y')
          existingKeyframeIds.add(idY)
          mappedY.push({
            id: idY,
            time: kf.time,
            value: cleanZero(pt.y, 4),
            easing: kf.easing,
          })
        }
        nextTracks['position.x'] = mappedX
        nextTracks['position.y'] = mappedY
      } else if (!hasPosX && hasPosY) {
        const trackY = oldAnim['position.y']!
        const constX = init.position.x
        const mappedX: AnimationKeyframe<number>[] = []
        const mappedY: AnimationKeyframe<number>[] = []
        for (const kf of trackY) {
          const pt = applyMatrixToPoint(mDelta, { x: constX, y: kf.value })
          const idX = generateUniqueKeyframeId(existingKeyframeIds, oldObj.id, 'position.x')
          existingKeyframeIds.add(idX)
          mappedX.push({
            id: idX,
            time: kf.time,
            value: cleanZero(pt.x, 4),
            easing: kf.easing,
          })
          mappedY.push({ ...kf, value: cleanZero(pt.y, 4) })
        }
        nextTracks['position.x'] = mappedX
        nextTracks['position.y'] = mappedY
      } else {
        const trackX = oldAnim['position.x']!
        const trackY = oldAnim['position.y']!
        if (!areKeyframesTimingAndEasingMatched(trackX, trackY)) {
          return null
        }
        const mappedX: AnimationKeyframe<number>[] = []
        const mappedY: AnimationKeyframe<number>[] = []
        for (let i = 0; i < trackX.length; i += 1) {
          const pt = applyMatrixToPoint(mDelta, { x: trackX[i].value, y: trackY[i].value })
          mappedX.push({ ...trackX[i], value: cleanZero(pt.x, 4) })
          mappedY.push({ ...trackY[i], value: cleanZero(pt.y, 4) })
        }
        nextTracks['position.x'] = mappedX
        nextTracks['position.y'] = mappedY
      }
    }

    // Step B: Linear part (rotation, skewX, scale)
    const mDeltaLinear: AffineMatrix2D = [mDelta[0], mDelta[1], mDelta[2], mDelta[3], 0, 0]
    const deltaLinearDec = decomposeAffineMatrix2D(mDeltaLinear)

    let nextScaleXInit = init.scale.x
    let nextScaleYInit = init.scale.y
    let nextRotInit = init.rotation
    let nextSkewInit = init.skewX

    if (!hasChildLinearAnim) {
      const childLinear = composeAffineMatrix2D({
        x: 0,
        y: 0,
        scaleX: init.scale.x,
        scaleY: init.scale.y,
        rotation: init.rotation,
        skewX: init.skewX ?? 0,
      })
      const decL = decomposeAffineMatrix2D(multiplyMatrices2D(mDeltaLinear, childLinear))
      nextScaleXInit = cleanZero(decL.scaleX, 4)
      nextScaleYInit = cleanZero(decL.scaleY, 4)
      nextRotInit = cleanZero(decL.rotation, 4)
      nextSkewInit = cleanSkewDegrees(decL.skewX)
    } else if (
      Math.abs(deltaLinearDec.skewX) <= SKEW_ZERO_EPSILON_DEG &&
      deltaLinearDec.scaleX > 0 &&
      deltaLinearDec.scaleY > 0 &&
      Math.abs(deltaLinearDec.scaleX - deltaLinearDec.scaleY) <= VALUE_CONST_EPS
    ) {
      // Positive uniform similarity: s * R(drot) commutes cleanly with R(rot(t)) * SkewX(phi(t)) * S(sx(t), sy(t))
      const factor = deltaLinearDec.scaleX / 100
      const drot = deltaLinearDec.rotation
      nextRotInit = cleanZero(init.rotation + drot, 4)
      nextScaleXInit = cleanZero(init.scale.x * factor, 4)
      nextScaleYInit = cleanZero(init.scale.y * factor, 4)

      if (hasRot && Math.abs(drot) > MATRIX_ZERO_EPS) {
        nextTracks.rotation = cloneTrackTransformed(oldAnim.rotation!, (r) => r + drot)
      }
      if (hasScaleX && Math.abs(factor - 1) > MATRIX_ZERO_EPS) {
        nextTracks['scale.x'] = cloneTrackTransformed(oldAnim['scale.x']!, (s) => s * factor)
      }
      if (hasScaleY && Math.abs(factor - 1) > MATRIX_ZERO_EPS) {
        nextTracks['scale.y'] = cloneTrackTransformed(oldAnim['scale.y']!, (s) => s * factor)
      }
    } else if (
      isDiagonalLinearMatrix(mDeltaLinear) &&
      !hasRot &&
      Math.abs(init.rotation) <= SKEW_ZERO_EPSILON_DEG &&
      !hasSkewX &&
      Math.abs(init.skewX ?? 0) <= SKEW_ZERO_EPSILON_DEG
    ) {
      nextScaleXInit = cleanZero(init.scale.x * mDelta[0], 4)
      nextScaleYInit = cleanZero(init.scale.y * mDelta[3], 4)
      if (hasScaleX) {
        nextTracks['scale.x'] = cloneTrackTransformed(oldAnim['scale.x']!, (s) => s * mDelta[0])
      }
      if (hasScaleY) {
        nextTracks['scale.y'] = cloneTrackTransformed(oldAnim['scale.y']!, (s) => s * mDelta[3])
      }
    } else {
      return null
    }

    return {
      ...oldObj,
      initialProperties: {
        ...init,
        position: { x: nextPosXInit, y: nextPosYInit },
        scale: { x: nextScaleXInit, y: nextScaleYInit },
        rotation: nextRotInit,
        ...(nextSkewInit !== undefined ? { skewX: nextSkewInit } : { skewX: undefined }),
      },
      animatedProperties: nextTracks,
    }
  }

  // Case 2: Animated oldSuffix (e.g., ungrouping animated group) + static newSuffix + static child transform
  if (!newSuffixAnim && !hasChildTransformAnim && oldSuffix.length === 1) {
    const groupObj = oldObjectById.get(oldSuffix[0])
    if (!groupObj) {
      return null
    }
    const newEval = evaluateChainAtTime(newSuffix, newObjectById, 0)
    const invNew = invertMatrix2D(newEval.worldMatrix)
    if (!invNew) {
      return null
    }

    const gAnim = groupObj.animatedProperties
    const gHasScaleOrSkew =
      (Array.isArray(gAnim['scale.x']) && gAnim['scale.x'].length > 0) ||
      (Array.isArray(gAnim['scale.y']) && gAnim['scale.y'].length > 0) ||
      (Array.isArray(gAnim.skewX) && gAnim.skewX.length > 0)
    const gHasRot = Array.isArray(gAnim.rotation) && gAnim.rotation.length > 0
    const gHasPosX = Array.isArray(gAnim['position.x']) && gAnim['position.x'].length > 0
    const gHasPosY = Array.isArray(gAnim['position.y']) && gAnim['position.y'].length > 0

    const childEval = evaluateObjectAtTime(oldObj, 0)
    const childPos = childEval.properties.position
    const childLinear = composeAffineMatrix2D({
      x: 0,
      y: 0,
      scaleX: childEval.properties.scale.x,
      scaleY: childEval.properties.scale.y,
      rotation: childEval.properties.rotation,
      skewX: childEval.properties.skewX ?? 0,
    })

    // Subcase 2a: Group animates ONLY position (linear part of group is constant)
    if (!gHasScaleOrSkew && !gHasRot && (gHasPosX || gHasPosY)) {
      const gLinear = composeAffineMatrix2D({
        x: 0,
        y: 0,
        scaleX: groupObj.initialProperties.scale.x,
        scaleY: groupObj.initialProperties.scale.y,
        rotation: groupObj.initialProperties.rotation,
        skewX: groupObj.initialProperties.skewX ?? 0,
      })
      const rotatedChildOffset = applyMatrixToPoint(gLinear, childPos)
      const combinedLinear = multiplyMatrices2D(
        [invNew[0], invNew[1], invNew[2], invNew[3], 0, 0],
        multiplyMatrices2D(gLinear, childLinear),
      )
      const decL = decomposeAffineMatrix2D(combinedLinear)
      const cleanedSkew = cleanSkewDegrees(decL.skewX)

      // Check position mapping through invNew
      const nextTracks: PropertyTrackMap = { ...oldAnim }
      let nextPosInit = applyMatrixToPoint(invNew, {
        x: groupObj.initialProperties.position.x + rotatedChildOffset.x,
        y: groupObj.initialProperties.position.y + rotatedChildOffset.y,
      })
      nextPosInit = { x: cleanZero(nextPosInit.x, 4), y: cleanZero(nextPosInit.y, 4) }

      if (isPureTranslationMatrix(invNew) || isDiagonalLinearMatrix(invNew)) {
        const mapGx = (gx: number) =>
          invNew[0] * (gx + rotatedChildOffset.x) + invNew[4]
        const mapGy = (gy: number) =>
          invNew[3] * (gy + rotatedChildOffset.y) + invNew[5]

        if (gHasPosX) {
          nextTracks['position.x'] = gAnim['position.x']!.map((kf) => {
            const idX = generateUniqueKeyframeId(existingKeyframeIds, oldObj.id, 'position.x')
            existingKeyframeIds.add(idX)
            return { ...kf, id: idX, value: cleanZero(mapGx(kf.value), 4) }
          })
        }
        if (gHasPosY) {
          nextTracks['position.y'] = gAnim['position.y']!.map((kf) => {
            const idY = generateUniqueKeyframeId(existingKeyframeIds, oldObj.id, 'position.y')
            existingKeyframeIds.add(idY)
            return { ...kf, id: idY, value: cleanZero(mapGy(kf.value), 4) }
          })
        }
      } else {
        // Non-axis-aligned outer parent: requires single-axis or identical timing/easing
        if (gHasPosX && !gHasPosY) {
          const constGy = groupObj.initialProperties.position.y + rotatedChildOffset.y
          const mx: AnimationKeyframe<number>[] = []
          const my: AnimationKeyframe<number>[] = []
          for (const kf of gAnim['position.x']!) {
            const pt = applyMatrixToPoint(invNew, { x: kf.value + rotatedChildOffset.x, y: constGy })
            const idX = generateUniqueKeyframeId(existingKeyframeIds, oldObj.id, 'position.x')
            existingKeyframeIds.add(idX)
            const idY = generateUniqueKeyframeId(existingKeyframeIds, oldObj.id, 'position.y')
            existingKeyframeIds.add(idY)
            mx.push({ id: idX, time: kf.time, value: cleanZero(pt.x, 4), easing: kf.easing })
            my.push({ id: idY, time: kf.time, value: cleanZero(pt.y, 4), easing: kf.easing })
          }
          nextTracks['position.x'] = mx
          nextTracks['position.y'] = my
        } else if (!gHasPosX && gHasPosY) {
          const constGx = groupObj.initialProperties.position.x + rotatedChildOffset.x
          const mx: AnimationKeyframe<number>[] = []
          const my: AnimationKeyframe<number>[] = []
          for (const kf of gAnim['position.y']!) {
            const pt = applyMatrixToPoint(invNew, { x: constGx, y: kf.value + rotatedChildOffset.y })
            const idX = generateUniqueKeyframeId(existingKeyframeIds, oldObj.id, 'position.x')
            existingKeyframeIds.add(idX)
            const idY = generateUniqueKeyframeId(existingKeyframeIds, oldObj.id, 'position.y')
            existingKeyframeIds.add(idY)
            mx.push({ id: idX, time: kf.time, value: cleanZero(pt.x, 4), easing: kf.easing })
            my.push({ id: idY, time: kf.time, value: cleanZero(pt.y, 4), easing: kf.easing })
          }
          nextTracks['position.x'] = mx
          nextTracks['position.y'] = my
        } else if (
          gHasPosX &&
          gHasPosY &&
          areKeyframesTimingAndEasingMatched(gAnim['position.x']!, gAnim['position.y']!)
        ) {
          const tx = gAnim['position.x']!
          const ty = gAnim['position.y']!
          const mx: AnimationKeyframe<number>[] = []
          const my: AnimationKeyframe<number>[] = []
          for (let i = 0; i < tx.length; i += 1) {
            const pt = applyMatrixToPoint(invNew, {
              x: tx[i].value + rotatedChildOffset.x,
              y: ty[i].value + rotatedChildOffset.y,
            })
            const idX = generateUniqueKeyframeId(existingKeyframeIds, oldObj.id, 'position.x')
            existingKeyframeIds.add(idX)
            const idY = generateUniqueKeyframeId(existingKeyframeIds, oldObj.id, 'position.y')
            existingKeyframeIds.add(idY)
            mx.push({ id: idX, time: tx[i].time, value: cleanZero(pt.x, 4), easing: tx[i].easing })
            my.push({ id: idY, time: ty[i].time, value: cleanZero(pt.y, 4), easing: ty[i].easing })
          }
          nextTracks['position.x'] = mx
          nextTracks['position.y'] = my
        } else {
          return null
        }
      }

      return {
        ...oldObj,
        initialProperties: {
          ...oldObj.initialProperties,
          position: nextPosInit,
          scale: { x: cleanZero(decL.scaleX, 4), y: cleanZero(decL.scaleY, 4) },
          rotation: cleanZero(decL.rotation, 4),
          ...(cleanedSkew !== undefined ? { skewX: cleanedSkew } : { skewX: undefined }),
        },
        animatedProperties: nextTracks,
      }
    }

    // Subcase 2b: Coincident pivot child (x=0, y=0) inside unskewed, uniformly scaled rotating group & pure-translation new parent
    if (
      !gHasScaleOrSkew &&
      Math.hypot(childPos.x, childPos.y) <= MATRIX_ZERO_EPS &&
      Math.abs(groupObj.initialProperties.scale.x - 100) <= VALUE_CONST_EPS &&
      Math.abs(groupObj.initialProperties.scale.y - 100) <= VALUE_CONST_EPS &&
      Math.abs(groupObj.initialProperties.skewX ?? 0) <= SKEW_ZERO_EPSILON_DEG &&
      isPureTranslationMatrix(invNew)
    ) {
      const nextTracks: PropertyTrackMap = { ...oldAnim }
      const ox = invNew[4]
      const oy = invNew[5]
      if (gHasPosX) {
        nextTracks['position.x'] = gAnim['position.x']!.map((kf) => {
          const idX = generateUniqueKeyframeId(existingKeyframeIds, oldObj.id, 'position.x')
          existingKeyframeIds.add(idX)
          return { ...kf, id: idX, value: cleanZero(kf.value + ox, 4) }
        })
      }
      if (gHasPosY) {
        nextTracks['position.y'] = gAnim['position.y']!.map((kf) => {
          const idY = generateUniqueKeyframeId(existingKeyframeIds, oldObj.id, 'position.y')
          existingKeyframeIds.add(idY)
          return { ...kf, id: idY, value: cleanZero(kf.value + oy, 4) }
        })
      }
      if (gHasRot) {
        const childRot = childEval.properties.rotation
        nextTracks.rotation = gAnim.rotation!.map((kf) => {
          const idR = generateUniqueKeyframeId(existingKeyframeIds, oldObj.id, 'rotation')
          existingKeyframeIds.add(idR)
          return { ...kf, id: idR, value: cleanZero(kf.value + childRot, 4) }
        })
      }
      return {
        ...oldObj,
        initialProperties: {
          ...oldObj.initialProperties,
          position: {
            x: cleanZero(groupObj.initialProperties.position.x + ox, 4),
            y: cleanZero(groupObj.initialProperties.position.y + oy, 4),
          },
          rotation: cleanZero(groupObj.initialProperties.rotation + childEval.properties.rotation, 4),
        },
        animatedProperties: nextTracks,
      }
    }
  }

  return null
}

function tryExactOpacityTransfer(input: {
  oldObj: AnimationObject
  currentObjWithTransform: AnimationObject
  oldSuffix: readonly string[]
  newSuffix: readonly string[]
  oldObjectById: ReadonlyMap<string, AnimationObject>
  newObjectById: ReadonlyMap<string, AnimationObject>
  existingKeyframeIds: Set<string>
}): AnimationObject | null {
  const {
    oldObj,
    currentObjWithTransform,
    oldSuffix,
    newSuffix,
    oldObjectById,
    newObjectById,
    existingKeyframeIds,
  } = input

  const oldOpacityTrack = getPropertyTrackKeyframes(oldObj, 'opacity') as AnimationKeyframe<number>[]
  const hasChildOpacityAnim = oldOpacityTrack.length > 0
  const oldSuffixOpacityAnim = chainHasAnimatedProperty(oldSuffix, oldObjectById, ['opacity'])
  const newSuffixOpacityAnim = chainHasAnimatedProperty(newSuffix, newObjectById, ['opacity'])

  // Case 1: Both suffix chains static in opacity
  if (!oldSuffixOpacityAnim && !newSuffixOpacityAnim) {
    const oldOp = evaluateChainAtTime(oldSuffix, oldObjectById, 0).opacityFactor
    const newOp = evaluateChainAtTime(newSuffix, newObjectById, 0).opacityFactor
    if (newOp <= 1e-6) {
      if (oldOp <= 1e-6) {
        return currentObjWithTransform
      }
      return null
    }
    const ratio = oldOp / newOp
    if (Math.abs(ratio - 1) <= MATRIX_ZERO_EPS) {
      return currentObjWithTransform
    }

    if (!hasChildOpacityAnim) {
      const scaled = oldObj.initialProperties.opacity * ratio
      if (scaled > 100 + 1e-4) {
        return null
      }
      return {
        ...currentObjWithTransform,
        initialProperties: {
          ...currentObjWithTransform.initialProperties,
          opacity: clampOpacityPercent(scaled),
        },
      }
    }

    // Check every keyframe stays within [0, 100] so clamping does not warp easing interpolation
    for (const kf of oldOpacityTrack) {
      const scaled = kf.value * ratio
      if (scaled < -1e-4 || scaled > 100 + 1e-4) {
        return null
      }
    }

    return {
      ...currentObjWithTransform,
      initialProperties: {
        ...currentObjWithTransform.initialProperties,
        opacity: clampOpacityPercent(oldObj.initialProperties.opacity * ratio),
      },
      animatedProperties: {
        ...currentObjWithTransform.animatedProperties,
        opacity: oldOpacityTrack.map((kf) => ({
          ...kf,
          value: clampOpacityPercent(kf.value * ratio),
        })),
      },
    }
  }

  // Case 2: Single animated parent/group opacity transferred into static-opacity child
  if (oldSuffixOpacityAnim && !newSuffixOpacityAnim && !hasChildOpacityAnim && oldSuffix.length === 1) {
    const groupObj = oldObjectById.get(oldSuffix[0])
    const newOp = evaluateChainAtTime(newSuffix, newObjectById, 0).opacityFactor
    if (!groupObj || newOp <= 1e-6) {
      return null
    }
    const groupOpacityTrack = getPropertyTrackKeyframes(
      groupObj,
      'opacity',
    ) as AnimationKeyframe<number>[]
    if (groupOpacityTrack.length === 0) {
      return null
    }

    const childOpacityFactor = Math.max(0, Math.min(100, oldObj.initialProperties.opacity)) / 100
    const scaleFactor = childOpacityFactor / newOp
    for (const kf of groupOpacityTrack) {
      const val = kf.value * scaleFactor
      if (val < -1e-4 || val > 100 + 1e-4) {
        return null
      }
    }

    const nextOpacityTrack = groupOpacityTrack.map((kf) => {
      const nextId = generateUniqueKeyframeId(existingKeyframeIds, oldObj.id, 'opacity')
      existingKeyframeIds.add(nextId)
      return {
        ...kf,
        id: nextId,
        value: clampOpacityPercent(kf.value * scaleFactor),
      }
    })

    return {
      ...currentObjWithTransform,
      initialProperties: {
        ...currentObjWithTransform.initialProperties,
        opacity: clampOpacityPercent(groupObj.initialProperties.opacity * scaleFactor),
      },
      animatedProperties: {
        ...currentObjWithTransform.animatedProperties,
        opacity: nextOpacityTrack,
      },
    }
  }

  return null
}

function buildSampledTransformObject(input: {
  oldObj: AnimationObject
  baseTargetObj: AnimationObject
  oldSuffix: readonly string[]
  newSuffix: readonly string[]
  oldObjectById: ReadonlyMap<string, AnimationObject>
  newObjectById: ReadonlyMap<string, AnimationObject>
  sampleGrid: readonly number[]
  existingKeyframeIds: Set<string>
}): AnimationObject {
  const {
    oldObj,
    baseTargetObj,
    oldSuffix,
    newSuffix,
    oldObjectById,
    newObjectById,
    sampleGrid,
    existingKeyframeIds,
  } = input

  const xVals: number[] = []
  const yVals: number[] = []
  const sxVals: number[] = []
  const syVals: number[] = []
  const rotVals: number[] = []
  const skewVals: number[] = []

  let prevRot: number | null = null

  for (const t of sampleGrid) {
    const oldEval = evaluateChainAtTime(oldSuffix, oldObjectById, t)
    const newEval = evaluateChainAtTime(newSuffix, newObjectById, t)
    const invNew = invertMatrix2D(newEval.worldMatrix) ?? IDENTITY_MATRIX_2D
    const mDelta = multiplyMatrices2D(invNew, oldEval.worldMatrix)

    const evalOld = evaluateObjectAtTime(oldObj, t)
    const desiredLocal = multiplyMatrices2D(mDelta, createObjectLocalMatrix(evalOld))
    const dec = decomposeAffineMatrix2D(desiredLocal)

    const unwrappedRot: number =
      prevRot === null ? dec.rotation : unwrapAngleNext(prevRot, dec.rotation)
    prevRot = unwrappedRot

    xVals.push(cleanZero(dec.x, 4))
    yVals.push(cleanZero(dec.y, 4))
    sxVals.push(cleanZero(dec.scaleX, 4))
    syVals.push(cleanZero(dec.scaleY, 4))
    rotVals.push(cleanZero(unwrappedRot, 4))
    skewVals.push(cleanZero(dec.skewX, 4))
  }

  const nextTracks: PropertyTrackMap = { ...baseTargetObj.animatedProperties }

  const posXRes = assignChannelValueOrTrack(
    oldObj.id,
    'position.x',
    sampleGrid,
    xVals,
    nextTracks,
    existingKeyframeIds,
  )
  const posYRes = assignChannelValueOrTrack(
    oldObj.id,
    'position.y',
    sampleGrid,
    yVals,
    nextTracks,
    existingKeyframeIds,
  )
  const sxRes = assignChannelValueOrTrack(
    oldObj.id,
    'scale.x',
    sampleGrid,
    sxVals,
    nextTracks,
    existingKeyframeIds,
  )
  const syRes = assignChannelValueOrTrack(
    oldObj.id,
    'scale.y',
    sampleGrid,
    syVals,
    nextTracks,
    existingKeyframeIds,
  )
  const rotRes = assignChannelValueOrTrack(
    oldObj.id,
    'rotation',
    sampleGrid,
    rotVals,
    nextTracks,
    existingKeyframeIds,
  )
  const skewRes = assignChannelValueOrTrack(
    oldObj.id,
    'skewX',
    sampleGrid,
    skewVals,
    nextTracks,
    existingKeyframeIds,
  )

  const cleanedSkewInit = cleanSkewDegrees(skewRes.initial)
  if (!skewRes.isAnimated && cleanedSkewInit === undefined) {
    delete nextTracks.skewX
  }

  return {
    ...baseTargetObj,
    initialProperties: {
      ...baseTargetObj.initialProperties,
      position: { x: posXRes.initial, y: posYRes.initial },
      scale: { x: sxRes.initial, y: syRes.initial },
      rotation: rotRes.initial,
      ...(cleanedSkewInit !== undefined || skewRes.isAnimated
        ? { skewX: cleanZero(skewRes.initial, 4) }
        : { skewX: undefined }),
    },
    animatedProperties: nextTracks,
  }
}

function buildSampledOpacityObject(input: {
  oldObj: AnimationObject
  baseTargetObj: AnimationObject
  oldSuffix: readonly string[]
  newSuffix: readonly string[]
  oldObjectById: ReadonlyMap<string, AnimationObject>
  newObjectById: ReadonlyMap<string, AnimationObject>
  sampleGrid: readonly number[]
  existingKeyframeIds: Set<string>
}): AnimationObject {
  const {
    oldObj,
    baseTargetObj,
    oldSuffix,
    newSuffix,
    oldObjectById,
    newObjectById,
    sampleGrid,
    existingKeyframeIds,
  } = input

  const opacityVals: number[] = []
  for (let i = 0; i < sampleGrid.length; i += 1) {
    const t = sampleGrid[i]
    const oldFactor = evaluateChainAtTime(oldSuffix, oldObjectById, t).opacityFactor
    const newFactor = evaluateChainAtTime(newSuffix, newObjectById, t).opacityFactor
    const evalOld = evaluateObjectAtTime(oldObj, t)
    const childOpacity = Math.max(0, Math.min(100, evalOld.properties.opacity))
    const desiredEffective = oldFactor * childOpacity

    let desiredLocal: number
    if (newFactor > 1e-6) {
      desiredLocal = clampOpacityPercent(desiredEffective / newFactor)
    } else if (desiredEffective <= 1e-6) {
      desiredLocal = opacityVals.length > 0 ? opacityVals[opacityVals.length - 1] : clampOpacityPercent(childOpacity)
    } else {
      desiredLocal = 100
    }
    opacityVals.push(desiredLocal)
  }

  const nextTracks: PropertyTrackMap = { ...baseTargetObj.animatedProperties }
  const opRes = assignChannelValueOrTrack(
    oldObj.id,
    'opacity',
    sampleGrid,
    opacityVals,
    nextTracks,
    existingKeyframeIds,
  )

  return {
    ...baseTargetObj,
    initialProperties: {
      ...baseTargetObj.initialProperties,
      opacity: clampOpacityPercent(opRes.initial),
    },
    animatedProperties: nextTracks,
  }
}

export interface TimelineReparentObjectResult {
  object: AnimationObject
  outcome: TransformPreservationOutcome
}

/**
 * Computes the transformed AnimationObject across the entire scene timeline when
 * moving an object from `oldParentChain` into `newParentChain`.
 *
 * Guarantees:
 * - Blocks singular/non-invertible parent chains across all samples and fractional midpoints.
 * - Uses Mode A ('exact') when algebraically exact, preserving keyframe IDs/easings/timings.
 * - Uses Mode B ('sampled') with rotation unwrapping and skewX support when coupled or animated.
 * - Reports measured maximum visual corner deviation (px) and opacity deviation across midpoints.
 */
export function reparentAnimationObjectAcrossTimeline(input: {
  oldScene: AnimationScene
  objectId: string
  oldParentChain: readonly string[]
  newParentChain: readonly string[]
  oldObjectById: ReadonlyMap<string, AnimationObject>
  newObjectById?: ReadonlyMap<string, AnimationObject>
  durationFrames: number
  existingKeyframeIds: Set<string>
  localBox?: StageBox
}): TimelineReparentObjectResult {
  const {
    oldScene,
    objectId,
    oldParentChain,
    newParentChain,
    oldObjectById,
    durationFrames,
    existingKeyframeIds,
  } = input
  const newObjectById = input.newObjectById ?? oldObjectById

  const oldObj = oldObjectById.get(objectId)
  if (!oldObj) {
    return {
      object: oldObj as never,
      outcome: {
        status: 'blocked',
        blockCode: 'invalid-target',
        reason: `Layer "${objectId}" could not be found for reparenting.`,
        maxVisualDeviationPx: 0,
        maxOpacityDeviation: 0,
      },
    }
  }

  const sceneDuration = Math.max(
    oldScene.duration,
    durationFrames / Math.max(1, oldScene.fps),
  )

  const extraTimestamps: number[] = []
  collectNumericTimestampsForObject(
    oldObj,
    ALL_REPARENT_NUMERIC_PROPERTIES,
    sceneDuration,
    extraTimestamps,
  )
  const involvedParentIds = new Set<string>([...oldParentChain, ...newParentChain])
  for (const pid of involvedParentIds) {
    const pOld = oldObjectById.get(pid)
    if (pOld) {
      collectNumericTimestampsForObject(
        pOld,
        ALL_REPARENT_NUMERIC_PROPERTIES,
        sceneDuration,
        extraTimestamps,
      )
    }
    const pNew = newObjectById.get(pid)
    if (pNew && pNew !== pOld) {
      collectNumericTimestampsForObject(
        pNew,
        ALL_REPARENT_NUMERIC_PROPERTIES,
        sceneDuration,
        extraTimestamps,
      )
    }
  }

  const sampleGrid = buildTimelineSampleGrid(
    durationFrames,
    oldScene.fps,
    sceneDuration,
    extraTimestamps,
  )
  const validationTimes = buildValidationTimestamps(sampleGrid)

  // Up-front full-timeline singularity check for old & new parent chains
  for (const t of validationTimes) {
    if (oldParentChain.length > 0) {
      const oldChainEval = evaluateChainAtTime(oldParentChain, oldObjectById, t)
      if (oldChainEval.singular) {
        return {
          object: oldObj,
          outcome: {
            status: 'blocked',
            blockCode: 'singular-parent',
            reason:
              'Blocked: a source parent transform becomes singular (zero scale or degenerate) on the timeline.',
            maxVisualDeviationPx: 0,
            maxOpacityDeviation: 0,
          },
        }
      }
    }
    if (newParentChain.length > 0) {
      const newChainEval = evaluateChainAtTime(newParentChain, newObjectById, t)
      if (newChainEval.singular) {
        return {
          object: oldObj,
          outcome: {
            status: 'blocked',
            blockCode: 'singular-parent',
            reason:
              'Blocked: a target parent transform becomes singular (zero scale or degenerate) on the timeline.',
            maxVisualDeviationPx: 0,
            maxOpacityDeviation: 0,
          },
        }
      }
    }
  }

  const commonPrefixLen = getCommonPrefixLength(oldParentChain, newParentChain)
  const oldSuffix = oldParentChain.slice(commonPrefixLen)
  const newSuffix = newParentChain.slice(commonPrefixLen)
  const localBox = input.localBox ?? resolveLocalTestBox(oldObj, oldScene, oldObjectById)

  // Quick identity exit if differing suffixes are empty
  if (oldSuffix.length === 0 && newSuffix.length === 0) {
    return {
      object: oldObj,
      outcome: {
        status: 'exact',
        maxVisualDeviationPx: 0,
        maxOpacityDeviation: 0,
      },
    }
  }

  // Step 1: Attempt exact transfer for transform & opacity separately, preserving untouched tracks
  let exactTransformFailed = false
  let exactOpacityFailed = false

  // Work on a local copy of keyframe IDs so failed exact attempts never leak allocated IDs
  const tempIds = new Set(existingKeyframeIds)
  let transformCandidate = tryExactTransformTransfer({
    oldObj,
    oldSuffix,
    newSuffix,
    oldObjectById,
    newObjectById,
    existingKeyframeIds: tempIds,
  })

  if (!transformCandidate) {
    exactTransformFailed = true
    transformCandidate = buildSampledTransformObject({
      oldObj,
      baseTargetObj: oldObj,
      oldSuffix,
      newSuffix,
      oldObjectById,
      newObjectById,
      sampleGrid,
      existingKeyframeIds: tempIds,
    })
  } else {
    // Verify transform candidate against fractional-frame midpoints (with opacity temporarily held constant)
    const transformCheck = measurePreservationDeviations({
      oldObject: oldObj,
      newObject: transformCandidate,
      oldParentChain: oldSuffix,
      newParentChain: newSuffix,
      oldObjectById,
      newObjectById,
      validationTimes,
      localBox,
    })
    if (transformCheck.maxVisualDeviationPx > EXACT_MAX_CORNER_DEVIATION_PX) {
      exactTransformFailed = true
      const retryIds = new Set(existingKeyframeIds)
      transformCandidate = buildSampledTransformObject({
        oldObj,
        baseTargetObj: oldObj,
        oldSuffix,
        newSuffix,
        oldObjectById,
        newObjectById,
        sampleGrid,
        existingKeyframeIds: retryIds,
      })
      for (const id of retryIds) tempIds.add(id)
    }
  }

  const opacityTempIds = new Set(tempIds)
  let finalCandidate = tryExactOpacityTransfer({
    oldObj,
    currentObjWithTransform: transformCandidate,
    oldSuffix,
    newSuffix,
    oldObjectById,
    newObjectById,
    existingKeyframeIds: opacityTempIds,
  })

  if (!finalCandidate) {
    exactOpacityFailed = true
    finalCandidate = buildSampledOpacityObject({
      oldObj,
      baseTargetObj: transformCandidate,
      oldSuffix,
      newSuffix,
      oldObjectById,
      newObjectById,
      sampleGrid,
      existingKeyframeIds: opacityTempIds,
    })
  } else {
    const opCheck = measurePreservationDeviations({
      oldObject: oldObj,
      newObject: finalCandidate,
      oldParentChain: oldSuffix,
      newParentChain: newSuffix,
      oldObjectById,
      newObjectById,
      validationTimes,
      localBox,
    })
    if (opCheck.maxOpacityDeviation > EXACT_MAX_OPACITY_DEVIATION) {
      exactOpacityFailed = true
      const retryOpIds = new Set(tempIds)
      finalCandidate = buildSampledOpacityObject({
        oldObj,
        baseTargetObj: transformCandidate,
        oldSuffix,
        newSuffix,
        oldObjectById,
        newObjectById,
        sampleGrid,
        existingKeyframeIds: retryOpIds,
      })
      for (const id of retryOpIds) opacityTempIds.add(id)
    }
  }

  // Commit used keyframe IDs cleanly
  for (const id of opacityTempIds) {
    existingKeyframeIds.add(id)
  }

  const finalMetrics = measurePreservationDeviations({
    oldObject: oldObj,
    newObject: finalCandidate,
    oldParentChain,
    newParentChain,
    oldObjectById,
    newObjectById,
    validationTimes,
    localBox,
  })

  if (!exactTransformFailed && !exactOpacityFailed) {
    return {
      object: finalCandidate,
      outcome: {
        status: 'exact',
        maxVisualDeviationPx: finalMetrics.maxVisualDeviationPx,
        maxOpacityDeviation: finalMetrics.maxOpacityDeviation,
      },
    }
  }

  const sampledAspects: string[] = []
  if (exactTransformFailed) sampledAspects.push('coupled/animated transform')
  if (exactOpacityFailed) sampledAspects.push('animated opacity product')
  const reason = `Sampled keyframes (${sampleGrid.length} points) preserved ${sampledAspects.join(' and ')} across parent animation (max corner deviation ${finalMetrics.maxVisualDeviationPx.toFixed(3)} px, opacity diff ${finalMetrics.maxOpacityDeviation.toFixed(3)}%).`

  return {
    object: finalCandidate,
    outcome: {
      status: 'sampled',
      reason,
      maxVisualDeviationPx: finalMetrics.maxVisualDeviationPx,
      maxOpacityDeviation: finalMetrics.maxOpacityDeviation,
    },
  }
}

export function combinePreservationOutcomes(
  outcomes: readonly TransformPreservationOutcome[],
): TransformPreservationOutcome {
  if (outcomes.length === 0) {
    return {
      status: 'exact',
      maxVisualDeviationPx: 0,
      maxOpacityDeviation: 0,
    }
  }

  let maxVisualDeviationPx = 0
  let maxOpacityDeviation = 0
  let firstSampledReason: string | undefined

  for (const item of outcomes) {
    if (item.status === 'blocked') {
      return item
    }
    maxVisualDeviationPx = Math.max(maxVisualDeviationPx, item.maxVisualDeviationPx)
    maxOpacityDeviation = Math.max(maxOpacityDeviation, item.maxOpacityDeviation)
    if (item.status === 'sampled' && !firstSampledReason) {
      firstSampledReason = item.reason
    }
  }

  if (firstSampledReason !== undefined) {
    return {
      status: 'sampled',
      reason: `Sampled keyframes preserved animated parent behavior (max corner deviation ${maxVisualDeviationPx.toFixed(3)} px, opacity diff ${maxOpacityDeviation.toFixed(3)}%).`,
      maxVisualDeviationPx,
      maxOpacityDeviation,
    }
  }

  return {
    status: 'exact',
    maxVisualDeviationPx,
    maxOpacityDeviation,
  }
}
