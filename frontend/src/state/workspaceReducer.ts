import { frameToSeconds, secondsToFrame } from '../engine/animation/time'
import type {
  LayerAppearance,
  LayerItem,
  LayerTransform,
  LayerTypography,
  PreviewQuality,
  SceneItem,
  TopMenuId,
  WorkspaceLayoutPreset,
  WorkspaceState,
} from '../types/workspace'
import {
  findLayerById,
  flattenLayersInOrder,
  isLayerEffectivelyLocked,
  updateLayerById,
} from './layerTree'

export type WorkspaceAction =
  | { type: 'SELECT_SCENE'; sceneId: string }
  | { type: 'SELECT_LAYER'; layerId: string | null }
  | { type: 'TOGGLE_LAYER_VISIBLE'; layerId: string }
  | { type: 'TOGGLE_LAYER_LOCKED'; layerId: string }
  | { type: 'TOGGLE_LAYER_EXPANDED'; layerId: string }
  | { type: 'TOGGLE_TIMELINE_TRACK_EXPANDED'; layerId: string }
  | { type: 'UPDATE_LAYER_TRANSFORM'; layerId: string; patch: Partial<LayerTransform> }
  | { type: 'UPDATE_LAYER_APPEARANCE'; layerId: string; patch: Partial<LayerAppearance> }
  | { type: 'UPDATE_LAYER_TYPOGRAPHY'; layerId: string; patch: Partial<LayerTypography> }
  | { type: 'SET_CURRENT_FRAME'; frame: number }
  | { type: 'SET_CURRENT_TIME'; time: number }
  | { type: 'SYNC_PLAYBACK'; time: number; isPlaying: boolean }
  | { type: 'TICK_PLAYHEAD' }
  | { type: 'STEP_FRAME'; delta: number }
  | { type: 'TOGGLE_PLAYING' }
  | { type: 'STOP_PLAYBACK' }
  | { type: 'SET_PLAYING'; isPlaying: boolean }
  | { type: 'SET_TIMELINE_ZOOM'; zoom: number }
  | { type: 'SET_VIEWPORT_ZOOM'; zoom: number | 'fit' }
  | { type: 'TOGGLE_GRID' }
  | { type: 'TOGGLE_SAFE_GUIDES' }
  | { type: 'SET_PREVIEW_QUALITY'; quality: PreviewQuality }
  | { type: 'SET_LAYOUT_PRESET'; preset: WorkspaceLayoutPreset }
  | { type: 'TOGGLE_LEFT_PANEL' }
  | { type: 'TOGGLE_RIGHT_PANEL' }
  | { type: 'TOGGLE_TIMELINE_PANEL' }
  | { type: 'SET_ACTIVE_MENU'; menu: TopMenuId | null }

export function getActiveScene(state: WorkspaceState): SceneItem {
  return state.scenes.find((scene) => scene.id === state.activeSceneId) ?? state.scenes[0]
}

function updateActiveSceneLayer(
  state: WorkspaceState,
  layerId: string,
  updater: (layer: LayerItem) => LayerItem,
): SceneItem[] {
  let scenesChanged = false

  const nextScenes = state.scenes.map((scene) => {
    if (scene.id !== state.activeSceneId) {
      return scene
    }
    const nextLayers = updateLayerById(scene.layers, layerId, updater)
    if (nextLayers !== scene.layers) {
      scenesChanged = true
      return {
        ...scene,
        layers: nextLayers,
      }
    }
    return scene
  })

  return scenesChanged ? nextScenes : state.scenes
}

function clampFrame(frame: number, durationFrames: number): number {
  return Math.max(0, Math.min(durationFrames, Math.round(frame)))
}

function getSceneDurationSeconds(scene: SceneItem): number {
  return frameToSeconds(scene.durationFrames, Math.max(1, scene.fps))
}

function clampTime(time: number, durationSeconds: number): number {
  if (!Number.isFinite(time) || time <= 0) {
    return 0
  }
  if (time >= durationSeconds) {
    return durationSeconds
  }
  return time
}

export function workspaceReducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  const activeScene = getActiveScene(state)
  const safeFps = Math.max(1, activeScene.fps)

  switch (action.type) {
    case 'SELECT_SCENE': {
      const nextScene = state.scenes.find((s) => s.id === action.sceneId)
      if (!nextScene) {
        return state
      }
      const allLayers = flattenLayersInOrder(nextScene.layers)
      const firstEditableLayer =
        allLayers.find((layer) => !isLayerEffectivelyLocked(nextScene.layers, layer.id)) ??
        allLayers[0] ??
        null
      return {
        ...state,
        activeSceneId: nextScene.id,
        selectedLayerId: firstEditableLayer ? firstEditableLayer.id : null,
        currentTime: 0,
        currentFrame: 0,
        isPlaying: false,
      }
    }

    case 'SELECT_LAYER': {
      if (action.layerId === null) {
        return {
          ...state,
          selectedLayerId: null,
        }
      }
      const exists = findLayerById(activeScene.layers, action.layerId)
      if (!exists) {
        return state
      }
      return {
        ...state,
        selectedLayerId: exists.id,
      }
    }

    case 'TOGGLE_LAYER_VISIBLE':
      return {
        ...state,
        scenes: updateActiveSceneLayer(state, action.layerId, (layer) => ({
          ...layer,
          visible: !layer.visible,
        })),
      }

    case 'TOGGLE_LAYER_LOCKED':
      return {
        ...state,
        scenes: updateActiveSceneLayer(state, action.layerId, (layer) => ({
          ...layer,
          locked: !layer.locked,
        })),
      }

    case 'TOGGLE_LAYER_EXPANDED':
      return {
        ...state,
        scenes: updateActiveSceneLayer(state, action.layerId, (layer) => ({
          ...layer,
          expanded: !layer.expanded,
        })),
      }

    case 'TOGGLE_TIMELINE_TRACK_EXPANDED':
      return {
        ...state,
        scenes: updateActiveSceneLayer(state, action.layerId, (layer) => ({
          ...layer,
          timelineExpanded: !layer.timelineExpanded,
        })),
      }

    case 'UPDATE_LAYER_TRANSFORM': {
      if (isLayerEffectivelyLocked(activeScene.layers, action.layerId)) {
        return state
      }
      return {
        ...state,
        scenes: updateActiveSceneLayer(state, action.layerId, (layer) => ({
          ...layer,
          transform: {
            ...layer.transform,
            ...action.patch,
          },
        })),
      }
    }

    case 'UPDATE_LAYER_APPEARANCE': {
      if (isLayerEffectivelyLocked(activeScene.layers, action.layerId)) {
        return state
      }
      return {
        ...state,
        scenes: updateActiveSceneLayer(state, action.layerId, (layer) => ({
          ...layer,
          appearance: {
            ...layer.appearance,
            ...action.patch,
          },
        })),
      }
    }

    case 'UPDATE_LAYER_TYPOGRAPHY': {
      if (isLayerEffectivelyLocked(activeScene.layers, action.layerId)) {
        return state
      }
      return {
        ...state,
        scenes: updateActiveSceneLayer(state, action.layerId, (layer) => {
          if (!layer.typography) {
            return layer
          }
          return {
            ...layer,
            typography: {
              ...layer.typography,
              ...action.patch,
            },
          }
        }),
      }
    }

    case 'SET_CURRENT_FRAME': {
      const nextFrame = clampFrame(action.frame, activeScene.durationFrames)
      return {
        ...state,
        currentFrame: nextFrame,
        currentTime: frameToSeconds(nextFrame, safeFps),
      }
    }

    case 'SET_CURRENT_TIME': {
      const clampedTime = clampTime(action.time, getSceneDurationSeconds(activeScene))
      return {
        ...state,
        currentTime: clampedTime,
        currentFrame: secondsToFrame(clampedTime, safeFps, 'round'),
      }
    }

    case 'SYNC_PLAYBACK': {
      const clampedTime = clampTime(action.time, getSceneDurationSeconds(activeScene))
      const nextFrame = secondsToFrame(clampedTime, safeFps, 'round')
      if (
        Math.abs(state.currentTime - clampedTime) < 1e-10 &&
        state.currentFrame === nextFrame &&
        state.isPlaying === action.isPlaying
      ) {
        return state
      }
      return {
        ...state,
        currentTime: clampedTime,
        currentFrame: nextFrame,
        isPlaying: action.isPlaying,
      }
    }

    case 'TICK_PLAYHEAD': {
      if (!state.isPlaying) {
        return state
      }
      const nextFrame = state.currentFrame + 1
      const resolvedFrame = nextFrame > activeScene.durationFrames ? 0 : nextFrame
      return {
        ...state,
        currentFrame: resolvedFrame,
        currentTime: frameToSeconds(resolvedFrame, safeFps),
      }
    }

    case 'STEP_FRAME': {
      const nextFrame = clampFrame(state.currentFrame + action.delta, activeScene.durationFrames)
      return {
        ...state,
        isPlaying: false,
        currentFrame: nextFrame,
        currentTime: frameToSeconds(nextFrame, safeFps),
      }
    }

    case 'TOGGLE_PLAYING': {
      const sceneDuration = getSceneDurationSeconds(activeScene)
      const resetToStart =
        !state.isPlaying &&
        (state.currentFrame >= activeScene.durationFrames || state.currentTime >= sceneDuration)
      return {
        ...state,
        isPlaying: !state.isPlaying,
        currentFrame: resetToStart ? 0 : state.currentFrame,
        currentTime: resetToStart ? 0 : state.currentTime,
      }
    }

    case 'STOP_PLAYBACK':
      return {
        ...state,
        isPlaying: false,
        currentFrame: 0,
        currentTime: 0,
      }

    case 'SET_PLAYING':
      return {
        ...state,
        isPlaying: action.isPlaying,
      }

    case 'SET_TIMELINE_ZOOM':
      return {
        ...state,
        timelineZoom: Math.max(0.5, Math.min(2.5, Number(action.zoom.toFixed(2)))),
      }

    case 'SET_VIEWPORT_ZOOM':
      return {
        ...state,
        viewportZoom: action.zoom,
      }

    case 'TOGGLE_GRID':
      return {
        ...state,
        showGrid: !state.showGrid,
      }

    case 'TOGGLE_SAFE_GUIDES':
      return {
        ...state,
        showSafeGuides: !state.showSafeGuides,
      }

    case 'SET_PREVIEW_QUALITY':
      return {
        ...state,
        previewQuality: action.quality,
      }

    case 'SET_LAYOUT_PRESET': {
      if (action.preset === 'animation') {
        return {
          ...state,
          layoutPreset: action.preset,
          leftPanelCollapsed: false,
          rightPanelCollapsed: true,
          timelineCollapsed: false,
        }
      }
      if (action.preset === 'compact') {
        return {
          ...state,
          layoutPreset: action.preset,
          leftPanelCollapsed: true,
          rightPanelCollapsed: false,
          timelineCollapsed: true,
        }
      }
      return {
        ...state,
        layoutPreset: action.preset,
        leftPanelCollapsed: false,
        rightPanelCollapsed: false,
        timelineCollapsed: false,
      }
    }

    case 'TOGGLE_LEFT_PANEL':
      return {
        ...state,
        leftPanelCollapsed: !state.leftPanelCollapsed,
      }

    case 'TOGGLE_RIGHT_PANEL':
      return {
        ...state,
        rightPanelCollapsed: !state.rightPanelCollapsed,
      }

    case 'TOGGLE_TIMELINE_PANEL':
      return {
        ...state,
        timelineCollapsed: !state.timelineCollapsed,
      }

    case 'SET_ACTIVE_MENU':
      return {
        ...state,
        activeMenu: action.menu,
      }

    default:
      return state
  }
}
