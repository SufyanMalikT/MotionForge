export const ANIMATION_SCHEMA_VERSION = 1 as const

export const EASING_TYPES = [
  'LINEAR',
  'EASE_IN',
  'EASE_OUT',
  'EASE_IN_OUT',
  'STEP',
] as const

export type EasingType = (typeof EASING_TYPES)[number]

export const ANIMATION_OBJECT_TYPES = [
  'TEXT',
  'RECTANGLE',
  'CIRCLE',
  'ELLIPSE',
  'LINE',
  'GROUP',
] as const

export type AnimationObjectType = (typeof ANIMATION_OBJECT_TYPES)[number]

export const NUMERIC_ANIMATABLE_PROPERTIES = [
  'position.x',
  'position.y',
  'scale.x',
  'scale.y',
  'rotation',
  'skewX',
  'opacity',
  'strokeWidth',
  'fontSize',
  'letterSpacing',
] as const

export type NumericAnimatableProperty = (typeof NUMERIC_ANIMATABLE_PROPERTIES)[number]

export const COLOR_ANIMATABLE_PROPERTIES = ['fill', 'stroke'] as const

export type ColorAnimatableProperty = (typeof COLOR_ANIMATABLE_PROPERTIES)[number]

export const TEXT_ONLY_ANIMATABLE_PROPERTIES = ['fontSize', 'letterSpacing'] as const

export type TextOnlyAnimatableProperty = (typeof TEXT_ONLY_ANIMATABLE_PROPERTIES)[number]

export const ANIMATABLE_PROPERTIES = [
  ...NUMERIC_ANIMATABLE_PROPERTIES,
  ...COLOR_ANIMATABLE_PROPERTIES,
] as const

export type AnimatableProperty = NumericAnimatableProperty | ColorAnimatableProperty

export type KeyframeValue = number | string

export interface AnimationVector2 {
  x: number
  y: number
}

export interface AnimationTextProperties {
  content: string
  fontFamily: string
  fontSize: number
  fontWeight: 400 | 500 | 600 | 700
  letterSpacing: number
  align: 'left' | 'center' | 'right'
}

export interface AnimationGeometryProperties {
  width?: number
  height?: number
  radius?: number
  rx?: number
  ry?: number
  x1?: number
  y1?: number
  x2?: number
  y2?: number
  cornerRadius?: number
}

export interface AnimationObjectInitialProperties {
  position: AnimationVector2
  scale: AnimationVector2
  rotation: number
  skewX?: number
  opacity: number
  fill: string
  stroke: string
  strokeWidth: number
  visible?: boolean
  locked?: boolean
  geometry?: AnimationGeometryProperties
  text?: AnimationTextProperties
}

export interface AnimationKeyframe<TValue extends KeyframeValue = KeyframeValue> {
  id: string
  time: number
  value: TValue
  easing: EasingType
}

export type PropertyTrackMap = {
  [K in NumericAnimatableProperty]?: AnimationKeyframe<number>[]
} & {
  [K in ColorAnimatableProperty]?: AnimationKeyframe<string>[]
}

export interface AnimationObject {
  id: string
  name: string
  type: AnimationObjectType
  parentId?: string | null
  initialProperties: AnimationObjectInitialProperties
  animatedProperties: PropertyTrackMap
}

export interface AnimationScene {
  id: string
  name: string
  duration: number
  fps: number
  objects: AnimationObject[]
}

export interface AnimationDocument {
  id: string
  schemaVersion: number
  name: string
  width: number
  height: number
  background: string
  scenes: AnimationScene[]
}

export interface EvaluatedObjectProperties {
  position: AnimationVector2
  scale: AnimationVector2
  rotation: number
  skewX?: number
  opacity: number
  fill: string
  stroke: string
  strokeWidth: number
  visible: boolean
  locked: boolean
  geometry?: AnimationGeometryProperties
  text?: AnimationTextProperties
}

export interface EvaluatedAnimationObject {
  id: string
  name: string
  type: AnimationObjectType
  parentId: string | null
  properties: EvaluatedObjectProperties
}

export interface EvaluatedAnimationScene {
  sceneId: string
  time: number
  frame: number
  fps: number
  duration: number
  objects: EvaluatedAnimationObject[]
}
