import type {
  AnimationDocument,
  AnimationKeyframe,
  AnimationObject,
  AnimationScene,
  EvaluatedAnimationObject,
  EvaluatedAnimationScene,
  EvaluatedObjectProperties,
} from '../../types/animation'
import { interpolateColor, interpolateNumber, normalizeHexColor } from './interpolation'
import { secondsToFrame } from './time'

function assertValidTime(time: number): void {
  if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) {
    throw new RangeError(`Evaluation time must be a non-negative finite number. Received: ${String(time)}`)
  }
}

function assertSortedKeyframes<T extends number | string>(
  keyframes: readonly AnimationKeyframe<T>[],
  propertyName: string,
): void {
  for (let i = 1; i < keyframes.length; i += 1) {
    if (keyframes[i].time <= keyframes[i - 1].time) {
      throw new Error(
        `Keyframes for "${propertyName}" must be strictly increasing in time. Found ${keyframes[i].time}s after ${keyframes[i - 1].time}s.`,
      )
    }
  }
}

export function evaluateNumericTrack(
  keyframes: readonly AnimationKeyframe<number>[] | undefined,
  initialValue: number,
  time: number,
  propertyName = 'numeric',
): number {
  assertValidTime(time)

  if (!keyframes || keyframes.length === 0) {
    return initialValue
  }

  assertSortedKeyframes(keyframes, propertyName)

  const first = keyframes[0]
  if (time <= first.time) {
    return first.value
  }

  const last = keyframes[keyframes.length - 1]
  if (time >= last.time) {
    return last.value
  }

  for (let i = 0; i < keyframes.length - 1; i += 1) {
    const start = keyframes[i]
    const end = keyframes[i + 1]

    if (time === start.time) {
      return start.value
    }
    if (time === end.time) {
      return end.value
    }
    if (time > start.time && time < end.time) {
      const span = end.time - start.time
      const localT = (time - start.time) / span
      return interpolateNumber(start.value, end.value, localT, start.easing)
    }
  }

  return last.value
}

export function evaluateColorTrack(
  keyframes: readonly AnimationKeyframe<string>[] | undefined,
  initialColor: string,
  time: number,
  propertyName = 'color',
): string {
  assertValidTime(time)

  if (!keyframes || keyframes.length === 0) {
    return normalizeHexColor(initialColor)
  }

  assertSortedKeyframes(keyframes, propertyName)

  const first = keyframes[0]
  if (time <= first.time) {
    return normalizeHexColor(first.value)
  }

  const last = keyframes[keyframes.length - 1]
  if (time >= last.time) {
    return normalizeHexColor(last.value)
  }

  for (let i = 0; i < keyframes.length - 1; i += 1) {
    const start = keyframes[i]
    const end = keyframes[i + 1]

    if (time === start.time) {
      return normalizeHexColor(start.value)
    }
    if (time === end.time) {
      return normalizeHexColor(end.value)
    }
    if (time > start.time && time < end.time) {
      const span = end.time - start.time
      const localT = (time - start.time) / span
      return interpolateColor(start.value, end.value, localT, start.easing)
    }
  }

  return normalizeHexColor(last.value)
}

export function evaluateObjectAtTime(
  object: AnimationObject,
  time: number,
): EvaluatedAnimationObject {
  assertValidTime(time)

  const init = object.initialProperties
  const tracks = object.animatedProperties

  const properties: EvaluatedObjectProperties = {
    position: {
      x: evaluateNumericTrack(tracks['position.x'], init.position.x, time, 'position.x'),
      y: evaluateNumericTrack(tracks['position.y'], init.position.y, time, 'position.y'),
    },
    scale: {
      x: evaluateNumericTrack(tracks['scale.x'], init.scale.x, time, 'scale.x'),
      y: evaluateNumericTrack(tracks['scale.y'], init.scale.y, time, 'scale.y'),
    },
    rotation: evaluateNumericTrack(tracks.rotation, init.rotation, time, 'rotation'),
    skewX: evaluateNumericTrack(tracks.skewX, init.skewX ?? 0, time, 'skewX'),
    opacity: evaluateNumericTrack(tracks.opacity, init.opacity, time, 'opacity'),
    fill: evaluateColorTrack(tracks.fill, init.fill, time, 'fill'),
    stroke: evaluateColorTrack(tracks.stroke, init.stroke, time, 'stroke'),
    strokeWidth: evaluateNumericTrack(tracks.strokeWidth, init.strokeWidth, time, 'strokeWidth'),
    visible: init.visible ?? true,
    locked: init.locked ?? false,
    ...(init.geometry ? { geometry: { ...init.geometry } } : {}),
    ...(init.text
      ? {
          text: {
            ...init.text,
            fontSize: evaluateNumericTrack(tracks.fontSize, init.text.fontSize, time, 'fontSize'),
            letterSpacing: evaluateNumericTrack(
              tracks.letterSpacing,
              init.text.letterSpacing,
              time,
              'letterSpacing',
            ),
          },
        }
      : {}),
  }

  return {
    id: object.id,
    name: object.name,
    type: object.type,
    parentId: object.parentId ?? null,
    properties,
  }
}

export function evaluateSceneAtTime(
  scene: AnimationScene,
  time: number,
): EvaluatedAnimationScene {
  assertValidTime(time)

  const clampedTime = Math.min(time, scene.duration)

  return {
    sceneId: scene.id,
    time: clampedTime,
    frame: secondsToFrame(clampedTime, scene.fps, 'round'),
    fps: scene.fps,
    duration: scene.duration,
    objects: scene.objects.map((obj) => evaluateObjectAtTime(obj, clampedTime)),
  }
}

export function evaluateDocumentScene(
  document: AnimationDocument,
  sceneId: string,
  time: number,
): EvaluatedAnimationScene {
  const scene = document.scenes.find((candidate) => candidate.id === sceneId)
  if (!scene) {
    throw new Error(`Scene "${sceneId}" was not found in document "${document.id}".`)
  }
  return evaluateSceneAtTime(scene, time)
}
