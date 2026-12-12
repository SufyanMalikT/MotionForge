import type {
  AnimatableProperty,
  AnimationGeometryProperties,
  AnimationObjectType,
  PropertyTrackMap,
} from './animation'

export type LayerKind = 'backdrop' | 'text' | 'shape' | 'group'

export type TextAlign = 'left' | 'center' | 'right'

export type PreviewQuality = 'full' | 'half' | 'quarter'

export type WorkspaceLayoutPreset = 'standard' | 'animation' | 'compact'

export type TopMenuId = 'file' | 'edit' | 'view' | 'add' | 'help'

export interface LayerTransform {
  x: number
  y: number
  scaleX: number
  scaleY: number
  rotation: number
  skewX?: number
  opacity: number
}

export interface LayerAppearance {
  fillColor: string
  strokeColor: string
  strokeWidth: number
  cornerRadius?: number
}

export interface LayerTypography {
  content: string
  fontFamily: string
  fontSize: number
  fontWeight: 400 | 500 | 600 | 700
  letterSpacing: number
  align: TextAlign
}

export interface KeyframeTrack {
  id: string
  property: string
  label: string
  frames: number[]
}

export interface SelectedKeyframeRef {
  layerId: string
  property: AnimatableProperty
  keyframeId: string
}

export interface LayerItem {
  id: string
  name: string
  kind: LayerKind
  parentId: string | null
  visible: boolean
  locked: boolean
  expanded: boolean
  timelineExpanded: boolean
  trackColor: string
  startFrame: number
  endFrame: number
  transform: LayerTransform
  appearance: LayerAppearance
  typography?: LayerTypography
  keyframeTracks: KeyframeTrack[]
  children?: LayerItem[]
  animationObjectType?: AnimationObjectType
  geometry?: AnimationGeometryProperties
  animatedProperties?: PropertyTrackMap
}

export interface SceneItem {
  id: string
  name: string
  durationFrames: number
  fps: number
  width: number
  height: number
  background?: string
  layers: LayerItem[]
}

export interface WorkspaceTransformNotice {
  id: number
  operation: 'reorder' | 'group' | 'ungroup'
  status: 'sampled' | 'blocked'
  reason: string
  maxVisualDeviationPx?: number
  maxOpacityDeviation?: number
}

export interface WorkspaceState {
  scenes: SceneItem[]
  activeSceneId: string
  selectedLayerId: string | null
  selectedLayerIds: string[]
  selectedKeyframe: SelectedKeyframeRef | null
  currentTime: number
  currentFrame: number
  isPlaying: boolean
  timelineZoom: number
  viewportZoom: number | 'fit'
  showGrid: boolean
  showSafeGuides: boolean
  previewQuality: PreviewQuality
  layoutPreset: WorkspaceLayoutPreset
  leftPanelCollapsed: boolean
  rightPanelCollapsed: boolean
  timelineCollapsed: boolean
  isNarrowViewport: boolean
  activeMenu: TopMenuId | null
  transformNotice?: WorkspaceTransformNotice | null
}
