import {
  ANIMATABLE_PROPERTIES,
  ANIMATION_OBJECT_TYPES,
  ANIMATION_SCHEMA_VERSION,
  COLOR_ANIMATABLE_PROPERTIES,
  TEXT_ONLY_ANIMATABLE_PROPERTIES,
  type AnimationDocument,
  type AnimationKeyframe,
  type AnimationObject,
  type AnimationScene,
} from '../../types/animation'
import { isEasingType } from './easing'
import { isSupportedHexColor } from './interpolation'
import { MAX_SKEW_X_DEG } from './stageTransform'

export interface AnimationValidationError {
  path: string
  code: string
  message: string
}

export interface AnimationValidationResult {
  valid: boolean
  errors: AnimationValidationError[]
}

const MAX_SUPPORTED_FPS = 240

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function pushError(
  errors: AnimationValidationError[],
  path: string,
  code: string,
  message: string,
): void {
  errors.push({ path, code, message })
}

function validateKeyframeTrack(
  errors: AnimationValidationError[],
  trackPath: string,
  property: string,
  keyframes: unknown,
  sceneDuration: number,
): void {
  if (!Array.isArray(keyframes)) {
    pushError(errors, trackPath, 'INVALID_TRACK', `Track for "${property}" must be an array.`)
    return
  }

  const isColorProp = (COLOR_ANIMATABLE_PROPERTIES as readonly string[]).includes(property)
  const seenKeyframeIds = new Set<string>()
  let previousTime: number | null = null

  keyframes.forEach((kf: unknown, index: number) => {
    const kfPath = `${trackPath}[${index}]`
    if (typeof kf !== 'object' || kf === null) {
      pushError(errors, kfPath, 'INVALID_KEYFRAME', 'Keyframe must be an object.')
      return
    }

    const candidate = kf as Partial<AnimationKeyframe>

    if (!isNonEmptyString(candidate.id)) {
      pushError(errors, `${kfPath}.id`, 'MISSING_KEYFRAME_ID', 'Keyframe id must be a non-empty string.')
    } else if (seenKeyframeIds.has(candidate.id)) {
      pushError(
        errors,
        `${kfPath}.id`,
        'DUPLICATE_KEYFRAME_ID',
        `Duplicate keyframe id "${candidate.id}" in track "${property}".`,
      )
    } else {
      seenKeyframeIds.add(candidate.id)
    }

    if (!isFiniteNumber(candidate.time) || candidate.time < 0) {
      pushError(
        errors,
        `${kfPath}.time`,
        'INVALID_KEYFRAME_TIME',
        'Keyframe time must be a non-negative finite number (seconds).',
      )
    } else {
      if (isFiniteNumber(sceneDuration) && sceneDuration > 0 && candidate.time > sceneDuration) {
        pushError(
          errors,
          `${kfPath}.time`,
          'KEYFRAME_OUT_OF_RANGE',
          `Keyframe time ${candidate.time}s exceeds scene duration ${sceneDuration}s.`,
        )
      }

      if (previousTime !== null) {
        if (candidate.time < previousTime) {
          pushError(
            errors,
            `${kfPath}.time`,
            'KEYFRAME_OUT_OF_ORDER',
            `Keyframe time ${candidate.time}s precedes previous keyframe time ${previousTime}s.`,
          )
        } else if (candidate.time === previousTime) {
          pushError(
            errors,
            `${kfPath}.time`,
            'DUPLICATE_KEYFRAME_TIME',
            `Duplicate keyframe time ${candidate.time}s in track "${property}".`,
          )
        }
      }
      previousTime = candidate.time
    }

    if (!isEasingType(candidate.easing)) {
      pushError(
        errors,
        `${kfPath}.easing`,
        'INVALID_EASING',
        `Unsupported easing "${String(candidate.easing)}".`,
      )
    }

    if (isColorProp) {
      if (!isSupportedHexColor(candidate.value)) {
        pushError(
          errors,
          `${kfPath}.value`,
          'INVALID_COLOR_VALUE',
          `Color property "${property}" requires a hex color (#RGB, #RRGGBB, or #RRGGBBAA).`,
        )
      }
    } else {
      if (!isFiniteNumber(candidate.value)) {
        pushError(
          errors,
          `${kfPath}.value`,
          'INVALID_NUMERIC_VALUE',
          `Numeric property "${property}" requires a finite number value.`,
        )
      } else {
        if (
          property === 'skewX' &&
          (candidate.value < -MAX_SKEW_X_DEG || candidate.value > MAX_SKEW_X_DEG)
        ) {
          pushError(
            errors,
            `${kfPath}.value`,
            'SKEW_OUT_OF_RANGE',
            `skewX keyframe value must be between -${MAX_SKEW_X_DEG} and ${MAX_SKEW_X_DEG} degrees.`,
          )
        }
        if (property === 'opacity' && (candidate.value < 0 || candidate.value > 100)) {
          pushError(
            errors,
            `${kfPath}.value`,
            'OPACITY_OUT_OF_RANGE',
            'Opacity keyframe value must be between 0 and 100.',
          )
        }
        if (property === 'strokeWidth' && candidate.value < 0) {
          pushError(
            errors,
            `${kfPath}.value`,
            'NEGATIVE_STROKE_WIDTH',
            'strokeWidth keyframe value cannot be negative.',
          )
        }
        if (property === 'fontSize' && candidate.value <= 0) {
          pushError(
            errors,
            `${kfPath}.value`,
            'INVALID_FONT_SIZE',
            'fontSize keyframe value must be greater than 0.',
          )
        }
      }
    }
  })
}

function validateObject(
  errors: AnimationValidationError[],
  objectPath: string,
  obj: AnimationObject,
  sceneDuration: number,
  allObjectIds: Set<string>,
): void {
  if (!isNonEmptyString(obj.id)) {
    pushError(errors, `${objectPath}.id`, 'MISSING_OBJECT_ID', 'Object id must be a non-empty string.')
  }
  if (!isNonEmptyString(obj.name)) {
    pushError(errors, `${objectPath}.name`, 'MISSING_OBJECT_NAME', 'Object name must be a non-empty string.')
  }
  if (!(ANIMATION_OBJECT_TYPES as readonly string[]).includes(obj.type)) {
    pushError(
      errors,
      `${objectPath}.type`,
      'INVALID_OBJECT_TYPE',
      `Unsupported object type "${String(obj.type)}".`,
    )
  }

  if (obj.parentId !== undefined && obj.parentId !== null) {
    if (!isNonEmptyString(obj.parentId)) {
      pushError(
        errors,
        `${objectPath}.parentId`,
        'INVALID_PARENT_ID',
        'parentId must be a non-empty string or null.',
      )
    } else if (obj.parentId === obj.id) {
      pushError(
        errors,
        `${objectPath}.parentId`,
        'SELF_PARENT',
        `Object "${obj.id}" cannot reference itself as parentId.`,
      )
    } else if (!allObjectIds.has(obj.parentId)) {
      pushError(
        errors,
        `${objectPath}.parentId`,
        'MISSING_PARENT',
        `Parent object "${obj.parentId}" does not exist in this scene.`,
      )
    }
  }

  const init = obj.initialProperties
  const initPath = `${objectPath}.initialProperties`
  if (!init || typeof init !== 'object') {
    pushError(errors, initPath, 'MISSING_INITIAL_PROPERTIES', 'initialProperties is required.')
  } else {
    if (!init.position || !isFiniteNumber(init.position.x) || !isFiniteNumber(init.position.y)) {
      pushError(errors, `${initPath}.position`, 'INVALID_POSITION', 'Initial position x/y must be finite numbers.')
    }
    if (!init.scale || !isFiniteNumber(init.scale.x) || !isFiniteNumber(init.scale.y)) {
      pushError(errors, `${initPath}.scale`, 'INVALID_SCALE', 'Initial scale x/y must be finite numbers.')
    }
    if (!isFiniteNumber(init.rotation)) {
      pushError(errors, `${initPath}.rotation`, 'INVALID_ROTATION', 'Initial rotation must be finite.')
    }
    if (
      init.skewX !== undefined &&
      (!isFiniteNumber(init.skewX) ||
        init.skewX < -MAX_SKEW_X_DEG ||
        init.skewX > MAX_SKEW_X_DEG)
    ) {
      pushError(
        errors,
        `${initPath}.skewX`,
        'INVALID_SKEW',
        `Initial skewX must be finite and between -${MAX_SKEW_X_DEG} and ${MAX_SKEW_X_DEG} degrees.`,
      )
    }
    if (!isFiniteNumber(init.opacity) || init.opacity < 0 || init.opacity > 100) {
      pushError(errors, `${initPath}.opacity`, 'INVALID_OPACITY', 'Initial opacity must be between 0 and 100.')
    }
    if (!isSupportedHexColor(init.fill)) {
      pushError(errors, `${initPath}.fill`, 'INVALID_COLOR_VALUE', 'Initial fill must be a valid hex color.')
    }
    if (!isSupportedHexColor(init.stroke)) {
      pushError(errors, `${initPath}.stroke`, 'INVALID_COLOR_VALUE', 'Initial stroke must be a valid hex color.')
    }
    if (!isFiniteNumber(init.strokeWidth) || init.strokeWidth < 0) {
      pushError(errors, `${initPath}.strokeWidth`, 'INVALID_STROKE_WIDTH', 'Initial strokeWidth must be >= 0.')
    }

    if (obj.type === 'TEXT') {
      if (!init.text) {
        pushError(errors, `${initPath}.text`, 'MISSING_TEXT_PROPERTIES', 'TEXT objects require initialProperties.text.')
      } else {
        if (!isFiniteNumber(init.text.fontSize) || init.text.fontSize <= 0) {
          pushError(errors, `${initPath}.text.fontSize`, 'INVALID_FONT_SIZE', 'Text fontSize must be > 0.')
        }
        if (!isFiniteNumber(init.text.letterSpacing)) {
          pushError(
            errors,
            `${initPath}.text.letterSpacing`,
            'INVALID_LETTER_SPACING',
            'Text letterSpacing must be a finite number.',
          )
        }
      }
    }
  }

  const tracks = obj.animatedProperties
  const tracksPath = `${objectPath}.animatedProperties`
  if (!tracks || typeof tracks !== 'object') {
    pushError(errors, tracksPath, 'MISSING_ANIMATED_PROPERTIES', 'animatedProperties object is required.')
    return
  }

  for (const [property, keyframes] of Object.entries(tracks)) {
    if (keyframes === undefined) {
      continue
    }
    if (!(ANIMATABLE_PROPERTIES as readonly string[]).includes(property)) {
      pushError(
        errors,
        `${tracksPath}.${property}`,
        'UNSUPPORTED_PROPERTY',
        `Property "${property}" is not a supported animatable property.`,
      )
      continue
    }

    if (
      (TEXT_ONLY_ANIMATABLE_PROPERTIES as readonly string[]).includes(property) &&
      obj.type !== 'TEXT'
    ) {
      pushError(
        errors,
        `${tracksPath}.${property}`,
        'INVALID_TEXT_PROPERTY_TARGET',
        `Property "${property}" is only supported on TEXT objects, not "${obj.type}".`,
      )
      continue
    }

    validateKeyframeTrack(errors, `${tracksPath}.${property}`, property, keyframes, sceneDuration)
  }
}

function validateParentCycles(
  errors: AnimationValidationError[],
  scenePath: string,
  objects: AnimationObject[],
): void {
  const byId = new Map<string, AnimationObject>()
  for (const obj of objects) {
    if (isNonEmptyString(obj.id) && !byId.has(obj.id)) {
      byId.set(obj.id, obj)
    }
  }

  objects.forEach((obj, index) => {
    if (!isNonEmptyString(obj.id) || !isNonEmptyString(obj.parentId)) {
      return
    }
    if (obj.parentId === obj.id) {
      return // already reported as SELF_PARENT
    }

    const visited = new Set<string>([obj.id])
    let cursor: string | null | undefined = obj.parentId
    while (cursor) {
      if (visited.has(cursor)) {
        pushError(
          errors,
          `${scenePath}.objects[${index}].parentId`,
          'CIRCULAR_PARENT_REFERENCE',
          `Circular parent relationship detected involving object "${obj.id}".`,
        )
        break
      }
      visited.add(cursor)
      cursor = byId.get(cursor)?.parentId
    }
  })
}

function validateScene(
  errors: AnimationValidationError[],
  scenePath: string,
  scene: AnimationScene,
): void {
  if (!isNonEmptyString(scene.id)) {
    pushError(errors, `${scenePath}.id`, 'MISSING_SCENE_ID', 'Scene id must be a non-empty string.')
  }
  if (!isNonEmptyString(scene.name)) {
    pushError(errors, `${scenePath}.name`, 'MISSING_SCENE_NAME', 'Scene name must be a non-empty string.')
  }
  if (!isFiniteNumber(scene.duration) || scene.duration <= 0) {
    pushError(
      errors,
      `${scenePath}.duration`,
      'INVALID_SCENE_DURATION',
      'Scene duration must be a positive finite number (seconds).',
    )
  }
  if (!isFiniteNumber(scene.fps) || scene.fps <= 0 || scene.fps > MAX_SUPPORTED_FPS) {
    pushError(
      errors,
      `${scenePath}.fps`,
      'INVALID_FPS',
      `Scene fps must be > 0 and <= ${MAX_SUPPORTED_FPS}.`,
    )
  }

  if (!Array.isArray(scene.objects)) {
    pushError(errors, `${scenePath}.objects`, 'INVALID_OBJECTS', 'Scene objects must be an array.')
    return
  }

  const objectIds = new Set<string>()
  const duplicateIds = new Set<string>()

  scene.objects.forEach((obj, objIndex) => {
    if (isNonEmptyString(obj.id)) {
      if (objectIds.has(obj.id)) {
        duplicateIds.add(obj.id)
        pushError(
          errors,
          `${scenePath}.objects[${objIndex}].id`,
          'DUPLICATE_OBJECT_ID',
          `Duplicate object id "${obj.id}" in scene "${scene.id}".`,
        )
      } else {
        objectIds.add(obj.id)
      }
    }
  })

  scene.objects.forEach((obj, objIndex) => {
    validateObject(
      errors,
      `${scenePath}.objects[${objIndex}]`,
      obj,
      scene.duration,
      objectIds,
    )
  })

  if (duplicateIds.size === 0) {
    validateParentCycles(errors, scenePath, scene.objects)
  } else {
    // Still check cycles across first-seen unique objects
    validateParentCycles(errors, scenePath, scene.objects)
  }
}

export function validateAnimationDocument(document: AnimationDocument): AnimationValidationResult {
  const errors: AnimationValidationError[] = []

  if (!document || typeof document !== 'object') {
    pushError(errors, '', 'INVALID_DOCUMENT', 'Animation document must be an object.')
    return { valid: false, errors }
  }

  if (!isNonEmptyString(document.id)) {
    pushError(errors, 'id', 'MISSING_DOCUMENT_ID', 'Document id must be a non-empty string.')
  }
  if (!isNonEmptyString(document.name)) {
    pushError(errors, 'name', 'MISSING_DOCUMENT_NAME', 'Document name must be a non-empty string.')
  }
  if (document.schemaVersion !== ANIMATION_SCHEMA_VERSION) {
    pushError(
      errors,
      'schemaVersion',
      'INVALID_SCHEMA_VERSION',
      `Unsupported schemaVersion "${String(document.schemaVersion)}". Expected ${ANIMATION_SCHEMA_VERSION}.`,
    )
  }
  if (!isFiniteNumber(document.width) || document.width <= 0) {
    pushError(errors, 'width', 'INVALID_DIMENSIONS', 'Document width must be a positive finite number.')
  }
  if (!isFiniteNumber(document.height) || document.height <= 0) {
    pushError(errors, 'height', 'INVALID_DIMENSIONS', 'Document height must be a positive finite number.')
  }
  if (!isSupportedHexColor(document.background)) {
    pushError(
      errors,
      'background',
      'INVALID_BACKGROUND_COLOR',
      'Document background must be a supported hex color (#RGB, #RRGGBB, or #RRGGBBAA).',
    )
  }

  if (!Array.isArray(document.scenes) || document.scenes.length === 0) {
    pushError(errors, 'scenes', 'EMPTY_SCENES', 'Document must contain at least one scene.')
    return { valid: false, errors }
  }

  const sceneIds = new Set<string>()
  document.scenes.forEach((scene, index) => {
    const scenePath = `scenes[${index}]`
    if (isNonEmptyString(scene.id)) {
      if (sceneIds.has(scene.id)) {
        pushError(
          errors,
          `${scenePath}.id`,
          'DUPLICATE_SCENE_ID',
          `Duplicate scene id "${scene.id}".`,
        )
      } else {
        sceneIds.add(scene.id)
      }
    }
    validateScene(errors, scenePath, scene)
  })

  return {
    valid: errors.length === 0,
    errors,
  }
}
