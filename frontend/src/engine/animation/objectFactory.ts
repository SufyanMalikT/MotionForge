import { flattenLayersInOrder } from '../../state/layerTree'
import type {
  AnimationGeometryProperties,
  AnimationTextProperties,
} from '../../types/animation'
import type {
  LayerAppearance,
  LayerItem,
  LayerKind,
  SceneItem,
} from '../../types/workspace'

export const CREATABLE_OBJECT_TYPES = [
  'RECTANGLE',
  'CIRCLE',
  'ELLIPSE',
  'LINE',
  'TEXT',
] as const

export type CreatableObjectType = (typeof CREATABLE_OBJECT_TYPES)[number]

export interface CreatableObjectDescriptor {
  type: CreatableObjectType
  label: string
  idPrefix: string
  tooltip: string
}

export const CREATABLE_OBJECT_METADATA: Record<
  CreatableObjectType,
  CreatableObjectDescriptor
> = {
  RECTANGLE: {
    type: 'RECTANGLE',
    label: 'Rectangle',
    idPrefix: 'rect',
    tooltip: 'Create a rectangle shape centered in the composition',
  },
  CIRCLE: {
    type: 'CIRCLE',
    label: 'Circle',
    idPrefix: 'circle',
    tooltip: 'Create a circle shape centered in the composition',
  },
  ELLIPSE: {
    type: 'ELLIPSE',
    label: 'Ellipse',
    idPrefix: 'ellipse',
    tooltip: 'Create an ellipse shape centered in the composition',
  },
  LINE: {
    type: 'LINE',
    label: 'Line',
    idPrefix: 'line',
    tooltip: 'Create a horizontal line segment centered in the composition',
  },
  TEXT: {
    type: 'TEXT',
    label: 'Text',
    idPrefix: 'text',
    tooltip: 'Create a text layer centered in the composition',
  },
}

interface ObjectPresetDefaults {
  kind: LayerKind
  trackColor: string
  appearance: LayerAppearance
  geometry?: AnimationGeometryProperties
  typography?: AnimationTextProperties
}

function getPresetDefaults(objectType: CreatableObjectType): ObjectPresetDefaults {
  switch (objectType) {
    case 'RECTANGLE':
      return {
        kind: 'shape',
        trackColor: '#4c78a8',
        appearance: {
          fillColor: '#3b5bdb',
          strokeColor: '#8aa5ff',
          strokeWidth: 2,
          cornerRadius: 12,
        },
        geometry: {
          width: 240,
          height: 140,
          cornerRadius: 12,
        },
      }

    case 'CIRCLE':
      return {
        kind: 'shape',
        trackColor: '#3d9970',
        appearance: {
          fillColor: '#2f9e44',
          strokeColor: '#8ce99a',
          strokeWidth: 2,
        },
        geometry: {
          radius: 80,
        },
      }

    case 'ELLIPSE':
      return {
        kind: 'shape',
        trackColor: '#7048e8',
        appearance: {
          fillColor: '#7048e8',
          strokeColor: '#b197fc',
          strokeWidth: 2,
        },
        geometry: {
          rx: 120,
          ry: 70,
        },
      }

    case 'LINE':
      return {
        kind: 'shape',
        trackColor: '#e09f3e',
        appearance: {
          fillColor: '#00000000',
          strokeColor: '#6992f5',
          strokeWidth: 4,
        },
        geometry: {
          x1: -120,
          y1: 0,
          x2: 120,
          y2: 0,
        },
      }

    case 'TEXT':
      return {
        kind: 'text',
        trackColor: '#5c7cfa',
        appearance: {
          fillColor: '#eef2fb',
          strokeColor: '#000000',
          strokeWidth: 0,
        },
        typography: {
          content: 'New Text',
          fontFamily: 'Segoe UI',
          fontSize: 56,
          fontWeight: 600,
          letterSpacing: 0,
          align: 'center',
        },
      }
  }
}

export function generateUniqueLayerId(
  existingLayers: LayerItem[],
  objectType: CreatableObjectType,
): string {
  const existingIds = new Set(
    flattenLayersInOrder(existingLayers).map((layer) => layer.id),
  )
  const prefix = CREATABLE_OBJECT_METADATA[objectType].idPrefix
  let index = 1
  while (existingIds.has(`obj-${prefix}-${index}`)) {
    index += 1
  }
  return `obj-${prefix}-${index}`
}

export function generateUniqueLayerName(
  existingLayers: LayerItem[],
  objectType: CreatableObjectType,
): string {
  const existingNames = new Set(
    flattenLayersInOrder(existingLayers).map((layer) => layer.name.toLowerCase()),
  )
  const baseLabel = CREATABLE_OBJECT_METADATA[objectType].label
  let index = 1
  while (existingNames.has(`${baseLabel} ${index}`.toLowerCase())) {
    index += 1
  }
  return `${baseLabel} ${index}`
}

export function createLayerForObjectType(
  objectType: CreatableObjectType,
  scene: Pick<SceneItem, 'width' | 'height' | 'durationFrames' | 'layers'>,
): LayerItem {
  const id = generateUniqueLayerId(scene.layers, objectType)
  const name = generateUniqueLayerName(scene.layers, objectType)
  const preset = getPresetDefaults(objectType)
  const safeWidth = Number.isFinite(scene.width) && scene.width > 0 ? scene.width : 1920
  const safeHeight = Number.isFinite(scene.height) && scene.height > 0 ? scene.height : 1080
  const safeDuration =
    Number.isFinite(scene.durationFrames) && scene.durationFrames > 0
      ? Math.round(scene.durationFrames)
      : 150

  return {
    id,
    name,
    kind: preset.kind,
    parentId: null,
    visible: true,
    locked: false,
    expanded: false,
    timelineExpanded: false,
    trackColor: preset.trackColor,
    startFrame: 0,
    endFrame: safeDuration,
    transform: {
      x: Math.round(safeWidth / 2),
      y: Math.round(safeHeight / 2),
      scaleX: 100,
      scaleY: 100,
      rotation: 0,
      opacity: 100,
    },
    appearance: { ...preset.appearance },
    ...(preset.typography ? { typography: { ...preset.typography } } : {}),
    keyframeTracks: [],
    animationObjectType: objectType,
    ...(preset.geometry ? { geometry: { ...preset.geometry } } : {}),
    animatedProperties: {},
  }
}
