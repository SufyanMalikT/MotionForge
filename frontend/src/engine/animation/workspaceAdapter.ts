import { flattenLayersInOrder } from '../../state/layerTree'
import type {
  AnimationGeometryProperties,
  AnimationObject,
  AnimationObjectType,
  AnimationScene,
  PropertyTrackMap,
} from '../../types/animation'
import type { KeyframeTrack, LayerItem, LayerKind, SceneItem } from '../../types/workspace'
import { isSupportedHexColor } from './interpolation'
import { frameToSeconds, getFrameCount, secondsToFrame } from './time'

export const ANIMATABLE_PROPERTY_LABELS: Record<string, string> = {
  'position.x': 'Position X',
  'position.y': 'Position Y',
  'scale.x': 'Scale X',
  'scale.y': 'Scale Y',
  rotation: 'Rotation',
  skewX: 'Skew X',
  opacity: 'Opacity',
  fill: 'Fill',
  stroke: 'Stroke',
  strokeWidth: 'Stroke Width',
  fontSize: 'Font Size',
  letterSpacing: 'Letter Spacing',
}

function toSafeHexColor(color: string | undefined, fallback = '#000000'): string {
  if (!color || color === 'none' || color === 'transparent') {
    return '#00000000'
  }
  const trimmed = color.trim()
  return isSupportedHexColor(trimmed) ? trimmed : fallback
}

function inferLayerKind(obj: AnimationObject): LayerKind {
  if (obj.type === 'TEXT') {
    return 'text'
  }
  if (obj.type === 'GROUP') {
    return 'group'
  }
  if (
    obj.type === 'RECTANGLE' &&
    (obj.id.toLowerCase().includes('background') || obj.name.toLowerCase() === 'background')
  ) {
    return 'backdrop'
  }
  return 'shape'
}

function inferTrackColor(kind: LayerKind, index: number): string {
  switch (kind) {
    case 'backdrop':
      return '#3f4b5e'
    case 'text':
      return '#5c7cfa'
    case 'group':
      return '#8d6e63'
    case 'shape':
      return index % 2 === 0 ? '#4c78a8' : '#3d9970'
  }
}

export function inferAnimationObjectType(layer: LayerItem): AnimationObjectType {
  if (layer.animationObjectType) {
    return layer.animationObjectType
  }
  switch (layer.kind) {
    case 'text':
      return 'TEXT'
    case 'group':
      return 'GROUP'
    case 'backdrop':
    case 'shape':
      return 'RECTANGLE'
  }
}

function inferGeometry(layer: LayerItem, scene: SceneItem): AnimationGeometryProperties | undefined {
  if (layer.geometry) {
    return { ...layer.geometry }
  }
  const objectType = inferAnimationObjectType(layer)
  switch (objectType) {
    case 'RECTANGLE':
      if (layer.kind === 'backdrop') {
        return {
          width: scene.width,
          height: scene.height,
          cornerRadius: 0,
        }
      }
      return {
        width: 320,
        height: 180,
        cornerRadius: layer.appearance.cornerRadius ?? 0,
      }
    case 'CIRCLE':
      return { radius: 48 }
    case 'ELLIPSE':
      return { rx: 120, ry: 60 }
    case 'LINE':
      return { x1: -120, y1: 0, x2: 120, y2: 0 }
    default:
      return undefined
  }
}

export function buildKeyframeTracksFromAnimatedProperties(
  objectId: string,
  animatedProperties: PropertyTrackMap | undefined,
  sceneFps: number,
): KeyframeTrack[] {
  if (!animatedProperties) {
    return []
  }
  const safeFps = Math.max(1, sceneFps)
  return Object.entries(animatedProperties)
    .filter(([, keyframes]) => Array.isArray(keyframes) && keyframes.length > 0)
    .map(([property, keyframes]) => ({
      id: `kf-${objectId}-${property}`,
      property,
      label: ANIMATABLE_PROPERTY_LABELS[property] ?? property,
      frames: (keyframes ?? []).map((kf) => secondsToFrame(kf.time, safeFps, 'round')),
    }))
}

export function animationObjectToWorkspaceLayer(
  obj: AnimationObject,
  sceneFps: number,
  durationFrames: number,
  index = 0,
): LayerItem {
  const kind = inferLayerKind(obj)
  const init = obj.initialProperties

  const keyframeTracks = buildKeyframeTracksFromAnimatedProperties(
    obj.id,
    obj.animatedProperties,
    sceneFps,
  )

  return {
    id: obj.id,
    name: obj.name,
    kind,
    parentId: obj.parentId ?? null,
    visible: init.visible ?? true,
    locked: init.locked ?? false,
    expanded: kind === 'group',
    timelineExpanded: keyframeTracks.length > 0,
    trackColor: inferTrackColor(kind, index),
    startFrame: 0,
    endFrame: durationFrames,
    transform: {
      x: init.position.x,
      y: init.position.y,
      scaleX: init.scale.x,
      scaleY: init.scale.y,
      rotation: init.rotation,
      ...(init.skewX !== undefined ? { skewX: init.skewX } : {}),
      opacity: init.opacity,
    },
    appearance: {
      fillColor: init.fill,
      strokeColor: init.stroke,
      strokeWidth: init.strokeWidth,
      ...(typeof init.geometry?.cornerRadius === 'number'
        ? { cornerRadius: init.geometry.cornerRadius }
        : {}),
    },
    ...(init.text ? { typography: { ...init.text } } : {}),
    keyframeTracks,
    animationObjectType: obj.type,
    ...(init.geometry ? { geometry: { ...init.geometry } } : {}),
    animatedProperties: obj.animatedProperties,
  }
}

export function animationSceneToWorkspaceScene(
  scene: AnimationScene,
  options?: {
    width?: number
    height?: number
    background?: string
    displayName?: string
  },
): SceneItem {
  const durationFrames = getFrameCount(scene.duration, scene.fps)
  return {
    id: scene.id,
    name: options?.displayName ?? scene.name,
    durationFrames,
    fps: scene.fps,
    width: options?.width ?? 1920,
    height: options?.height ?? 1080,
    ...(options?.background ? { background: options.background } : {}),
    layers: scene.objects.map((obj, index) =>
      animationObjectToWorkspaceLayer(obj, scene.fps, durationFrames, index),
    ),
  }
}

export function workspaceLayerToAnimationObject(
  layer: LayerItem,
  scene: SceneItem,
): AnimationObject {
  const objectType = inferAnimationObjectType(layer)
  const geometry = inferGeometry(layer, scene)

  if (
    geometry &&
    objectType === 'RECTANGLE' &&
    typeof layer.appearance.cornerRadius === 'number'
  ) {
    geometry.cornerRadius = layer.appearance.cornerRadius
  }

  return {
    id: layer.id,
    name: layer.name,
    type: objectType,
    parentId: layer.parentId ?? null,
    initialProperties: {
      position: {
        x: layer.transform.x,
        y: layer.transform.y,
      },
      scale: {
        x: layer.transform.scaleX,
        y: layer.transform.scaleY,
      },
      rotation: layer.transform.rotation,
      ...(layer.transform.skewX !== undefined ? { skewX: layer.transform.skewX } : {}),
      opacity: Math.max(0, Math.min(100, layer.transform.opacity)),
      fill: toSafeHexColor(layer.appearance.fillColor, '#00000000'),
      stroke: toSafeHexColor(layer.appearance.strokeColor, '#000000'),
      strokeWidth: Math.max(0, layer.appearance.strokeWidth),
      visible: layer.visible,
      locked: layer.locked,
      ...(geometry ? { geometry } : {}),
      ...(objectType === 'TEXT'
        ? {
            text: layer.typography
              ? { ...layer.typography }
              : {
                  content: layer.name,
                  fontFamily: 'Segoe UI',
                  fontSize: 48,
                  fontWeight: 600,
                  letterSpacing: 0,
                  align: 'center',
                },
          }
        : {}),
    },
    animatedProperties: layer.animatedProperties ?? {},
  }
}

export function applyAnimationObjectToWorkspaceLayer(
  layer: LayerItem,
  animObject: AnimationObject,
  sceneFps: number,
  options?: { expandTimelineIfAnimated?: boolean },
): LayerItem {
  const init = animObject.initialProperties
  const nextTracks = buildKeyframeTracksFromAnimatedProperties(
    layer.id,
    animObject.animatedProperties,
    sceneFps,
  )
  const hadAnimatedTracks = Boolean(
    layer.animatedProperties && Object.keys(layer.animatedProperties).length > 0,
  )
  const hasAnimatedTracks = nextTracks.length > 0

  return {
    ...layer,
    animationObjectType: animObject.type,
    transform: {
      x: init.position.x,
      y: init.position.y,
      scaleX: init.scale.x,
      scaleY: init.scale.y,
      rotation: init.rotation,
      ...(init.skewX !== undefined ? { skewX: init.skewX } : {}),
      opacity: init.opacity,
    },
    appearance: {
      ...layer.appearance,
      fillColor: init.fill,
      strokeColor: init.stroke,
      strokeWidth: init.strokeWidth,
    },
    ...(init.text ? { typography: { ...init.text } } : {}),
    animatedProperties: animObject.animatedProperties,
    keyframeTracks: nextTracks,
    timelineExpanded:
      options?.expandTimelineIfAnimated && !hadAnimatedTracks && hasAnimatedTracks
        ? true
        : layer.timelineExpanded,
  }
}

export function collectSceneLayerKeyframeIds(scene: SceneItem): Set<string> {
  const ids = new Set<string>()
  for (const layer of flattenLayersInOrder(scene.layers)) {
    if (!layer.animatedProperties) {
      continue
    }
    for (const track of Object.values(layer.animatedProperties)) {
      if (!Array.isArray(track)) {
        continue
      }
      for (const kf of track) {
        if (kf.id) {
          ids.add(kf.id)
        }
      }
    }
  }
  return ids
}

export function workspaceSceneToAnimationScene(scene: SceneItem): AnimationScene {
  const safeFps = Math.max(1, scene.fps)
  const duration = Math.max(frameToSeconds(1, safeFps), frameToSeconds(scene.durationFrames, safeFps))
  const flattenedLayers = flattenLayersInOrder(scene.layers)

  return {
    id: scene.id,
    name: scene.name,
    duration,
    fps: safeFps,
    objects: flattenedLayers.map((layer) => workspaceLayerToAnimationObject(layer, scene)),
  }
}
