import {
  ANIMATABLE_PROPERTIES,
  COLOR_ANIMATABLE_PROPERTIES,
  EASING_TYPES,
  NUMERIC_ANIMATABLE_PROPERTIES,
  TEXT_ONLY_ANIMATABLE_PROPERTIES,
  type AnimatableProperty,
  type AnimationKeyframe,
  type AnimationObject,
  type AnimationObjectType,
  type AnimationScene,
  type ColorAnimatableProperty,
  type EasingType,
  type EvaluatedAnimationObject,
  type KeyframeValue,
  type NumericAnimatableProperty,
  type PropertyTrackMap,
} from '../../types/animation'
import { isEasingType } from './easing'
import { isSupportedHexColor, normalizeHexColor } from './interpolation'
import { MAX_SKEW_X_DEG } from './stageTransform'

/**
 * Tolerance in seconds for matching timestamps while accounting for IEEE-754 noise.
 * 1e-4s (0.1ms) is < 1/40th of a frame at the maximum supported 240 fps.
 */
export const KEYFRAME_TIME_EPSILON = 1e-4

export type KeyframeOperationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string }

export function isAnimatableProperty(value: unknown): value is AnimatableProperty {
  return typeof value === 'string' && (ANIMATABLE_PROPERTIES as readonly string[]).includes(value)
}

export function isColorAnimatableProperty(
  property: AnimatableProperty,
): property is ColorAnimatableProperty {
  return (COLOR_ANIMATABLE_PROPERTIES as readonly string[]).includes(property)
}

export function isNumericAnimatableProperty(
  property: AnimatableProperty,
): property is NumericAnimatableProperty {
  return (NUMERIC_ANIMATABLE_PROPERTIES as readonly string[]).includes(property)
}

export function isTextOnlyProperty(property: AnimatableProperty): boolean {
  return (TEXT_ONLY_ANIMATABLE_PROPERTIES as readonly string[]).includes(property)
}

export function isPropertySupportedForObjectType(
  objectType: AnimationObjectType,
  property: AnimatableProperty,
): boolean {
  if (!isAnimatableProperty(property)) {
    return false
  }
  if (isTextOnlyProperty(property) && objectType !== 'TEXT') {
    return false
  }
  return true
}

export function getSupportedPropertiesForObjectType(
  objectType: AnimationObjectType,
): AnimatableProperty[] {
  return ANIMATABLE_PROPERTIES.filter((prop) =>
    isPropertySupportedForObjectType(objectType, prop),
  )
}

export function normalizeCanonicalTime(time: number): number {
  if (!Number.isFinite(time) || time <= 0) {
    return 0
  }
  const rounded = Number(time.toFixed(6))
  return rounded === 0 ? 0 : rounded
}

export function timesMatch(a: number, b: number, epsilon = KEYFRAME_TIME_EPSILON): boolean {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= epsilon
}

export function validateKeyframeTime(
  time: number,
  sceneDuration: number,
): KeyframeOperationResult<number> {
  if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) {
    return {
      ok: false,
      error: 'Keyframe timestamp must be a non-negative finite number (seconds).',
    }
  }
  if (!Number.isFinite(sceneDuration) || sceneDuration <= 0) {
    return {
      ok: false,
      error: 'Scene duration must be a positive finite number (seconds).',
    }
  }
  if (time > sceneDuration + KEYFRAME_TIME_EPSILON) {
    return {
      ok: false,
      error: `Keyframe time ${time.toFixed(3)}s exceeds scene duration ${sceneDuration.toFixed(3)}s.`,
    }
  }
  const clamped = Math.min(sceneDuration, normalizeCanonicalTime(time))
  return { ok: true, value: clamped }
}

export function validatePropertyValue(
  objectType: AnimationObjectType,
  property: AnimatableProperty,
  value: unknown,
): KeyframeOperationResult<KeyframeValue> {
  if (!isPropertySupportedForObjectType(objectType, property)) {
    return {
      ok: false,
      error: `Property "${property}" is not supported on "${objectType}" objects.`,
    }
  }

  if (isColorAnimatableProperty(property)) {
    if (typeof value !== 'string' || !isSupportedHexColor(value.trim())) {
      return {
        ok: false,
        error: `Color property "${property}" requires a hex color (#RGB, #RRGGBB, or #RRGGBBAA).`,
      }
    }
    return { ok: true, value: normalizeHexColor(value.trim()) }
  }

  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return {
      ok: false,
      error: `Numeric property "${property}" requires a finite number.`,
    }
  }

  if (property === 'skewX' && (value < -MAX_SKEW_X_DEG || value > MAX_SKEW_X_DEG)) {
    return {
      ok: false,
      error: `Skew X must be between -${MAX_SKEW_X_DEG} and ${MAX_SKEW_X_DEG} degrees.`,
    }
  }
  if (property === 'opacity' && (value < 0 || value > 100)) {
    return { ok: false, error: 'Opacity must be between 0 and 100.' }
  }
  if (property === 'strokeWidth' && value < 0) {
    return { ok: false, error: 'Stroke width cannot be negative.' }
  }
  if (property === 'fontSize' && value <= 0) {
    return { ok: false, error: 'Font size must be greater than 0.' }
  }

  return { ok: true, value }
}

export function collectSceneKeyframeIds(scene: AnimationScene): Set<string> {
  const ids = new Set<string>()
  for (const obj of scene.objects) {
    collectObjectKeyframeIds(obj, ids)
  }
  return ids
}

export function collectObjectKeyframeIds(
  obj: AnimationObject,
  target = new Set<string>(),
): Set<string> {
  for (const track of Object.values(obj.animatedProperties)) {
    if (!Array.isArray(track)) {
      continue
    }
    for (const kf of track) {
      if (kf.id) {
        target.add(kf.id)
      }
    }
  }
  return target
}

export function generateUniqueKeyframeId(
  existingIds: ReadonlySet<string>,
  objectId: string,
  property: AnimatableProperty,
): string {
  const sanitizedProp = property.replace(/[^a-zA-Z0-9]+/g, '-')
  let counter = 1
  let candidate = `kf-${objectId}-${sanitizedProp}-${counter}`
  while (existingIds.has(candidate)) {
    counter += 1
    candidate = `kf-${objectId}-${sanitizedProp}-${counter}`
  }
  return candidate
}

export function getPropertyTrackKeyframes(
  object: AnimationObject,
  property: AnimatableProperty,
): AnimationKeyframe[] {
  const track = object.animatedProperties[property]
  return Array.isArray(track) ? (track as AnimationKeyframe[]) : []
}

export function hasAnimatedKeyframes(
  object: AnimationObject,
  property: AnimatableProperty,
): boolean {
  return getPropertyTrackKeyframes(object, property).length > 0
}

export function findKeyframeAtTime(
  keyframes: readonly AnimationKeyframe[],
  time: number,
  epsilon = KEYFRAME_TIME_EPSILON,
): AnimationKeyframe | null {
  for (const kf of keyframes) {
    if (timesMatch(kf.time, time, epsilon)) {
      return kf
    }
  }
  return null
}

export function findKeyframeById(
  object: AnimationObject,
  property: AnimatableProperty,
  keyframeId: string,
): AnimationKeyframe | null {
  const track = getPropertyTrackKeyframes(object, property)
  return track.find((kf) => kf.id === keyframeId) ?? null
}

export function getInitialPropertyValue(
  object: AnimationObject,
  property: AnimatableProperty,
): KeyframeValue {
  const init = object.initialProperties
  switch (property) {
    case 'position.x':
      return init.position.x
    case 'position.y':
      return init.position.y
    case 'scale.x':
      return init.scale.x
    case 'scale.y':
      return init.scale.y
    case 'rotation':
      return init.rotation
    case 'skewX':
      return init.skewX ?? 0
    case 'opacity':
      return init.opacity
    case 'strokeWidth':
      return init.strokeWidth
    case 'fill':
      return init.fill
    case 'stroke':
      return init.stroke
    case 'fontSize':
      return init.text?.fontSize ?? 32
    case 'letterSpacing':
      return init.text?.letterSpacing ?? 0
  }
}

export function getEvaluatedPropertyValue(
  evaluated: EvaluatedAnimationObject,
  property: AnimatableProperty,
): KeyframeValue {
  const props = evaluated.properties
  switch (property) {
    case 'position.x':
      return props.position.x
    case 'position.y':
      return props.position.y
    case 'scale.x':
      return props.scale.x
    case 'scale.y':
      return props.scale.y
    case 'rotation':
      return props.rotation
    case 'skewX':
      return props.skewX ?? 0
    case 'opacity':
      return props.opacity
    case 'strokeWidth':
      return props.strokeWidth
    case 'fill':
      return props.fill
    case 'stroke':
      return props.stroke
    case 'fontSize':
      return props.text?.fontSize ?? 32
    case 'letterSpacing':
      return props.text?.letterSpacing ?? 0
  }
}

export function setObjectInitialProperty(
  object: AnimationObject,
  property: AnimatableProperty,
  rawValue: KeyframeValue,
): KeyframeOperationResult<AnimationObject> {
  const valueCheck = validatePropertyValue(object.type, property, rawValue)
  if (!valueCheck.ok) {
    return valueCheck
  }

  const value = valueCheck.value
  const init = object.initialProperties
  let nextInit = { ...init }

  switch (property) {
    case 'position.x':
      nextInit = { ...init, position: { ...init.position, x: value as number } }
      break
    case 'position.y':
      nextInit = { ...init, position: { ...init.position, y: value as number } }
      break
    case 'scale.x':
      nextInit = { ...init, scale: { ...init.scale, x: value as number } }
      break
    case 'scale.y':
      nextInit = { ...init, scale: { ...init.scale, y: value as number } }
      break
    case 'rotation':
      nextInit = { ...init, rotation: value as number }
      break
    case 'skewX':
      nextInit = { ...init, skewX: value as number }
      break
    case 'opacity':
      nextInit = { ...init, opacity: value as number }
      break
    case 'strokeWidth':
      nextInit = { ...init, strokeWidth: value as number }
      break
    case 'fill':
      nextInit = { ...init, fill: value as string }
      break
    case 'stroke':
      nextInit = { ...init, stroke: value as string }
      break
    case 'fontSize':
      if (!init.text) {
        return { ok: false, error: 'TEXT objects require text properties.' }
      }
      nextInit = { ...init, text: { ...init.text, fontSize: value as number } }
      break
    case 'letterSpacing':
      if (!init.text) {
        return { ok: false, error: 'TEXT objects require text properties.' }
      }
      nextInit = { ...init, text: { ...init.text, letterSpacing: value as number } }
      break
  }

  return {
    ok: true,
    value: {
      ...object,
      initialProperties: nextInit,
    },
  }
}

function setTrackOnObject(
  object: AnimationObject,
  property: AnimatableProperty,
  track: AnimationKeyframe[],
): AnimationObject {
  const nextTracks: PropertyTrackMap = { ...object.animatedProperties }
  if (track.length === 0) {
    delete nextTracks[property]
  } else {
    const sorted = [...track].sort((a, b) => a.time - b.time)
    if (isColorAnimatableProperty(property)) {
      nextTracks[property] = sorted as AnimationKeyframe<string>[]
    } else {
      nextTracks[property] = sorted as AnimationKeyframe<number>[]
    }
  }
  return {
    ...object,
    animatedProperties: nextTracks,
  }
}

export interface UpsertKeyframeInput {
  object: AnimationObject
  property: AnimatableProperty
  time: number
  value: KeyframeValue
  easing?: EasingType
  sceneDuration: number
  existingIds?: ReadonlySet<string>
}

export interface UpsertKeyframeSuccess {
  object: AnimationObject
  keyframe: AnimationKeyframe
  created: boolean
}

export function upsertKeyframe(
  input: UpsertKeyframeInput,
): KeyframeOperationResult<UpsertKeyframeSuccess> {
  const timeCheck = validateKeyframeTime(input.time, input.sceneDuration)
  if (!timeCheck.ok) {
    return timeCheck
  }

  const valueCheck = validatePropertyValue(input.object.type, input.property, input.value)
  if (!valueCheck.ok) {
    return valueCheck
  }

  if (input.easing !== undefined && !isEasingType(input.easing)) {
    return {
      ok: false,
      error: `Unsupported easing type "${String(input.easing)}". Expected one of: ${EASING_TYPES.join(', ')}.`,
    }
  }

  const track = getPropertyTrackKeyframes(input.object, input.property)
  const existing = findKeyframeAtTime(track, timeCheck.value)

  if (existing) {
    const updatedKeyframe: AnimationKeyframe = {
      ...existing,
      value: valueCheck.value,
      easing: input.easing ?? existing.easing,
    }
    const nextTrack = track.map((kf) => (kf.id === existing.id ? updatedKeyframe : kf))
    return {
      ok: true,
      value: {
        object: setTrackOnObject(input.object, input.property, nextTrack),
        keyframe: updatedKeyframe,
        created: false,
      },
    }
  }

  const idPool = input.existingIds ?? collectObjectKeyframeIds(input.object)
  const newKeyframe: AnimationKeyframe = {
    id: generateUniqueKeyframeId(idPool, input.object.id, input.property),
    time: timeCheck.value,
    value: valueCheck.value,
    easing: input.easing ?? 'LINEAR',
  }

  const nextTrack = [...track, newKeyframe]
  return {
    ok: true,
    value: {
      object: setTrackOnObject(input.object, input.property, nextTrack),
      keyframe: newKeyframe,
      created: true,
    },
  }
}

export interface UpdateKeyframeInput {
  object: AnimationObject
  property: AnimatableProperty
  keyframeId: string
  patch: {
    time?: number
    value?: KeyframeValue
    easing?: EasingType
  }
  sceneDuration: number
}

export function updateKeyframeById(
  input: UpdateKeyframeInput,
): KeyframeOperationResult<{ object: AnimationObject; keyframe: AnimationKeyframe }> {
  const track = getPropertyTrackKeyframes(input.object, input.property)
  const target = track.find((kf) => kf.id === input.keyframeId)
  if (!target) {
    return {
      ok: false,
      error: `Keyframe "${input.keyframeId}" was not found on "${input.property}".`,
    }
  }

  let nextTime = target.time
  if (input.patch.time !== undefined) {
    const timeCheck = validateKeyframeTime(input.patch.time, input.sceneDuration)
    if (!timeCheck.ok) {
      return timeCheck
    }
    const colliding = track.find(
      (kf) => kf.id !== target.id && timesMatch(kf.time, timeCheck.value),
    )
    if (colliding) {
      return {
        ok: false,
        error: `Another keyframe ("${colliding.id}") already exists at ${timeCheck.value}s.`,
      }
    }
    nextTime = timeCheck.value
  }

  let nextValue = target.value
  if (input.patch.value !== undefined) {
    const valueCheck = validatePropertyValue(
      input.object.type,
      input.property,
      input.patch.value,
    )
    if (!valueCheck.ok) {
      return valueCheck
    }
    nextValue = valueCheck.value
  }

  let nextEasing = target.easing
  if (input.patch.easing !== undefined) {
    if (!isEasingType(input.patch.easing)) {
      return {
        ok: false,
        error: `Unsupported easing type "${String(input.patch.easing)}".`,
      }
    }
    nextEasing = input.patch.easing
  }

  const updatedKeyframe: AnimationKeyframe = {
    ...target,
    time: nextTime,
    value: nextValue,
    easing: nextEasing,
  }
  const nextTrack = track.map((kf) => (kf.id === target.id ? updatedKeyframe : kf))

  return {
    ok: true,
    value: {
      object: setTrackOnObject(input.object, input.property, nextTrack),
      keyframe: updatedKeyframe,
    },
  }
}

export function deleteKeyframeById(input: {
  object: AnimationObject
  property: AnimatableProperty
  keyframeId: string
}): KeyframeOperationResult<AnimationObject> {
  const track = getPropertyTrackKeyframes(input.object, input.property)
  const exists = track.some((kf) => kf.id === input.keyframeId)
  if (!exists) {
    return {
      ok: false,
      error: `Keyframe "${input.keyframeId}" was not found on "${input.property}".`,
    }
  }
  const nextTrack = track.filter((kf) => kf.id !== input.keyframeId)
  return {
    ok: true,
    value: setTrackOnObject(input.object, input.property, nextTrack),
  }
}
