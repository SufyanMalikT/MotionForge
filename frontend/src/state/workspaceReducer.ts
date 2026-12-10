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
  | { type: 'TICK_PLAYHEAD' }
  | { type: 'STEP_FRAME'; delta: number }
  | { type: 'TOGGLE_PLAYING' }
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

export function workspaceReducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  const activeScene = getActiveScene(state)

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

    case 'SET_CURRENT_FRAME':
      return {
        ...state,
        currentFrame: clampFrame(action.frame, activeScene.durationFrames),
      }

    case 'TICK_PLAYHEAD': {
      if (!state.isPlaying) {
        return state
      }
      const nextFrame = state.currentFrame + 1
      return {
        ...state,
        currentFrame: nextFrame > activeScene.durationFrames ? 0 : nextFrame,
      }
    }

    case 'STEP_FRAME': {
      const nextFrame = clampFrame(state.currentFrame + action.delta, activeScene.durationFrames)
      return {
        ...state,
        isPlaying: false,
        currentFrame: nextFrame,
      }
    }

    case 'TOGGLE_PLAYING': {
      const resetToStart = !state.isPlaying && state.currentFrame >= activeScene.durationFrames
      return {
        ...state,
        isPlaying: !state.isPlaying,
        currentFrame: resetToStart ? 0 : state.currentFrame,
      }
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
