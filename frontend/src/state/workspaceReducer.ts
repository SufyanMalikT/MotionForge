import {
  deleteKeyframeById,
  findKeyframeAtTime,
  findKeyframeById,
  getPropertyTrackKeyframes,
  hasAnimatedKeyframes,
  setObjectInitialProperty,
  updateKeyframeById,
  upsertKeyframe,
} from '../engine/animation/keyframeOperations'
import { frameToSeconds, secondsToFrame } from '../engine/animation/time'
import {
  CREATABLE_OBJECT_TYPES,
  createLayerForObjectType,
  type CreatableObjectType,
} from '../engine/animation/objectFactory'
import {
  applyAnimationObjectToWorkspaceLayer,
  collectSceneLayerKeyframeIds,
  workspaceLayerToAnimationObject,
} from '../engine/animation/workspaceAdapter'
import type {
  AnimatableProperty,
  AnimationGeometryProperties,
  EasingType,
  KeyframeValue,
} from '../types/animation'
import type {
  LayerAppearance,
  LayerItem,
  LayerTransform,
  LayerTypography,
  PreviewQuality,
  SceneItem,
  SelectedKeyframeRef,
  TopMenuId,
  WorkspaceLayoutPreset,
  WorkspaceState,
  WorkspaceTransformNotice,
} from '../types/workspace'
import {
  duplicateLayerInScene,
  groupLayersInSceneWithOutcome,
  nudgeLayersInScene,
  renameLayerInTree,
  reorderLayerInSceneWithOutcome,
  ungroupLayerInSceneWithOutcome,
  type LayerDropPosition,
} from './layerOperations'
import {
  findLayerById,
  flattenLayersInOrder,
  isLayerEffectivelyLocked,
  removeLayerById,
  updateLayerById,
} from './layerTree'

export type WorkspaceAction =
  | { type: 'SELECT_SCENE'; sceneId: string }
  | {
      type: 'SELECT_LAYER'
      layerId: string | null
      mode?: 'replace' | 'toggle' | 'range'
      visibleOrderIds?: string[]
    }
  | { type: 'SELECT_KEYFRAME'; selection: SelectedKeyframeRef | null }
  | { type: 'CREATE_OBJECT'; objectType: CreatableObjectType }
  | { type: 'RENAME_LAYER'; layerId: string; name: string }
  | { type: 'DUPLICATE_LAYER'; layerId: string }
  | { type: 'DELETE_LAYER'; layerId: string }
  | {
      type: 'REORDER_LAYER'
      sourceLayerId: string
      targetLayerId: string
      position: LayerDropPosition
    }
  | { type: 'GROUP_LAYERS'; layerIds?: string[]; groupName?: string }
  | { type: 'UNGROUP_LAYER'; layerId: string }
  | { type: 'TOGGLE_LAYER_VISIBLE'; layerId: string }
  | { type: 'TOGGLE_LAYER_LOCKED'; layerId: string }
  | { type: 'TOGGLE_LAYER_EXPANDED'; layerId: string }
  | { type: 'TOGGLE_TIMELINE_TRACK_EXPANDED'; layerId: string }
  | { type: 'UPDATE_LAYER_TRANSFORM'; layerId: string; patch: Partial<LayerTransform> }
  | { type: 'UPDATE_LAYER_APPEARANCE'; layerId: string; patch: Partial<LayerAppearance> }
  | { type: 'UPDATE_LAYER_TYPOGRAPHY'; layerId: string; patch: Partial<LayerTypography> }
  | {
      type: 'EDIT_ANIMATABLE_PROPERTY'
      layerId: string
      property: AnimatableProperty
      value: KeyframeValue
    }
  | {
      type: 'EDIT_ANIMATABLE_PROPERTIES'
      layerId: string
      edits: Array<{ property: AnimatableProperty; value: KeyframeValue }>
    }
  | {
      type: 'UPDATE_LAYER_GEOMETRY'
      layerId: string
      patch: Partial<AnimationGeometryProperties>
    }
  | {
      type: 'NUDGE_LAYERS'
      layerIds?: string[]
      dx: number
      dy: number
    }
  | {
      type: 'UPSERT_KEYFRAME'
      layerId: string
      property: AnimatableProperty
      time: number
      value: KeyframeValue
      easing?: EasingType
      selectKeyframe?: boolean
    }
  | {
      type: 'UPDATE_KEYFRAME'
      layerId: string
      property: AnimatableProperty
      keyframeId: string
      patch: {
        time?: number
        value?: KeyframeValue
        easing?: EasingType
      }
    }
  | {
      type: 'DELETE_KEYFRAME'
      layerId: string
      property: AnimatableProperty
      keyframeId: string
    }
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
  | {
      type: 'SET_NARROW_VIEWPORT'
      isNarrow: boolean
      restorePanels?: {
        leftPanelCollapsed: boolean
        rightPanelCollapsed: boolean
      }
    }
  | { type: 'SET_ACTIVE_MENU'; menu: TopMenuId | null }
  | { type: 'DISMISS_TRANSFORM_NOTICE' }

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
  const sceneDuration = getSceneDurationSeconds(activeScene)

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
        selectedLayerIds: firstEditableLayer ? [firstEditableLayer.id] : [],
        selectedKeyframe: null,
        currentTime: 0,
        currentFrame: 0,
        isPlaying: false,
        ...(state.transformNotice ? { transformNotice: null } : {}),
      }
    }

    case 'SELECT_LAYER': {
      if (action.layerId === null) {
        return {
          ...state,
          selectedLayerId: null,
          selectedLayerIds: [],
          selectedKeyframe: null,
        }
      }
      const exists = findLayerById(activeScene.layers, action.layerId)
      if (!exists) {
        return state
      }

      const prevIds =
        state.selectedLayerIds ?? (state.selectedLayerId ? [state.selectedLayerId] : [])
      const mode = action.mode ?? 'replace'

      let nextIds: string[]
      let nextPrimaryId: string | null

      if (mode === 'toggle') {
        if (prevIds.includes(exists.id)) {
          nextIds = prevIds.filter((id) => id !== exists.id)
          nextPrimaryId =
            state.selectedLayerId === exists.id
              ? (nextIds[nextIds.length - 1] ?? null)
              : state.selectedLayerId
        } else {
          nextIds = [...prevIds, exists.id]
          nextPrimaryId = exists.id
        }
      } else if (mode === 'range' && state.selectedLayerId) {
        const orderIds =
          action.visibleOrderIds ??
          flattenLayersInOrder(activeScene.layers).map((layer) => layer.id)
        const anchorIndex = orderIds.indexOf(state.selectedLayerId)
        const targetIndex = orderIds.indexOf(exists.id)
        if (anchorIndex !== -1 && targetIndex !== -1) {
          const start = Math.min(anchorIndex, targetIndex)
          const end = Math.max(anchorIndex, targetIndex)
          nextIds = orderIds.slice(start, end + 1)
          nextPrimaryId = exists.id
        } else {
          nextIds = [exists.id]
          nextPrimaryId = exists.id
        }
      } else {
        nextIds = [exists.id]
        nextPrimaryId = exists.id
      }

      const keepKeyframe =
        nextPrimaryId !== null &&
        state.selectedKeyframe &&
        state.selectedKeyframe.layerId === nextPrimaryId
          ? state.selectedKeyframe
          : null

      const sameList =
        prevIds.length === nextIds.length &&
        prevIds.every((id, index) => id === nextIds[index])
      if (
        state.selectedLayerId === nextPrimaryId &&
        sameList &&
        state.selectedKeyframe === keepKeyframe
      ) {
        return state
      }

      return {
        ...state,
        selectedLayerId: nextPrimaryId,
        selectedLayerIds: nextIds,
        selectedKeyframe: keepKeyframe,
      }
    }

    case 'SELECT_KEYFRAME': {
      if (action.selection === null) {
        return {
          ...state,
          selectedKeyframe: null,
        }
      }
      const targetLayer = findLayerById(activeScene.layers, action.selection.layerId)
      if (!targetLayer) {
        return state
      }
      const animObj = workspaceLayerToAnimationObject(targetLayer, activeScene)
      const kf = findKeyframeById(
        animObj,
        action.selection.property,
        action.selection.keyframeId,
      )
      if (!kf) {
        return state
      }
      return {
        ...state,
        selectedLayerId: targetLayer.id,
        selectedLayerIds: [targetLayer.id],
        selectedKeyframe: { ...action.selection },
      }
    }

    case 'CREATE_OBJECT': {
      if (!(CREATABLE_OBJECT_TYPES as readonly string[]).includes(action.objectType)) {
        return state
      }
      const newLayer = createLayerForObjectType(action.objectType, activeScene)
      const nextScenes = state.scenes.map((scene) =>
        scene.id === activeScene.id
          ? {
              ...scene,
              layers: [...scene.layers, newLayer],
            }
          : scene,
      )
      return {
        ...state,
        scenes: nextScenes,
        selectedLayerId: newLayer.id,
        selectedLayerIds: [newLayer.id],
        selectedKeyframe: null,
        activeMenu: null,
      }
    }

    case 'RENAME_LAYER': {
      const nextLayers = renameLayerInTree(activeScene.layers, action.layerId, action.name)
      if (nextLayers === activeScene.layers) {
        return state
      }
      return {
        ...state,
        scenes: state.scenes.map((scene) =>
          scene.id === activeScene.id ? { ...scene, layers: nextLayers } : scene,
        ),
      }
    }

    case 'DUPLICATE_LAYER': {
      const result = duplicateLayerInScene(activeScene, action.layerId)
      if (!result) {
        return state
      }
      return {
        ...state,
        scenes: state.scenes.map((scene) =>
          scene.id === activeScene.id ? { ...scene, layers: result.layers } : scene,
        ),
        selectedLayerId: result.duplicatedLayerId,
        selectedLayerIds: [result.duplicatedLayerId],
        selectedKeyframe: null,
        activeMenu: null,
      }
    }

    case 'DELETE_LAYER': {
      const targetLayer = findLayerById(activeScene.layers, action.layerId)
      if (!targetLayer || isLayerEffectivelyLocked(activeScene.layers, action.layerId)) {
        return state
      }
      const nextLayers = removeLayerById(activeScene.layers, action.layerId)
      if (nextLayers === activeScene.layers) {
        return state
      }
      const nextScenes = state.scenes.map((scene) =>
        scene.id === activeScene.id ? { ...scene, layers: nextLayers } : scene,
      )
      const prevIds =
        state.selectedLayerIds ?? (state.selectedLayerId ? [state.selectedLayerId] : [])
      const nextSelectedLayerIds = prevIds.filter(
        (id) => findLayerById(nextLayers, id) !== null,
      )
      const nextSelectedLayerId =
        state.selectedLayerId && findLayerById(nextLayers, state.selectedLayerId)
          ? state.selectedLayerId
          : (nextSelectedLayerIds[0] ?? null)
      const nextSelectedKeyframe =
        state.selectedKeyframe && findLayerById(nextLayers, state.selectedKeyframe.layerId)
          ? state.selectedKeyframe
          : null

      return {
        ...state,
        scenes: nextScenes,
        selectedLayerId: nextSelectedLayerId,
        selectedLayerIds: nextSelectedLayerIds,
        selectedKeyframe: nextSelectedKeyframe,
        activeMenu: null,
      }
    }

    case 'REORDER_LAYER': {
      const { layers: nextLayers, outcome } = reorderLayerInSceneWithOutcome(
        activeScene,
        action.sourceLayerId,
        action.targetLayerId,
        action.position,
        state.currentTime,
      )
      if (!nextLayers) {
        if (outcome.blockCode === 'singular-parent' || outcome.blockCode === 'locked-child') {
          return {
            ...state,
            transformNotice: {
              id: (state.transformNotice?.id ?? 0) + 1,
              operation: 'reorder',
              status: 'blocked',
              reason: outcome.reason ?? 'Reorder blocked to preserve transform.',
            },
          }
        }
        return state
      }
      const nextNotice: WorkspaceTransformNotice | null =
        outcome.status === 'sampled'
          ? {
              id: (state.transformNotice?.id ?? 0) + 1,
              operation: 'reorder',
              status: 'sampled',
              reason:
                outcome.reason ??
                'Preserved animated parent transform using timeline keyframe sampling.',
              maxVisualDeviationPx: outcome.maxVisualDeviationPx,
              maxOpacityDeviation: outcome.maxOpacityDeviation,
            }
          : null
      return {
        ...state,
        scenes: state.scenes.map((scene) =>
          scene.id === activeScene.id ? { ...scene, layers: nextLayers } : scene,
        ),
        ...(nextNotice !== null
          ? { transformNotice: nextNotice }
          : state.transformNotice
            ? { transformNotice: null }
            : {}),
      }
    }

    case 'GROUP_LAYERS': {
      const candidateIds =
        action.layerIds ??
        (state.selectedLayerIds && state.selectedLayerIds.length > 0
          ? state.selectedLayerIds
          : state.selectedLayerId
            ? [state.selectedLayerId]
            : [])
      const { result, outcome } = groupLayersInSceneWithOutcome(
        activeScene,
        candidateIds,
        state.currentTime,
        action.groupName,
      )
      if (!result) {
        if (outcome.blockCode === 'singular-parent' || outcome.blockCode === 'locked-child') {
          return {
            ...state,
            transformNotice: {
              id: (state.transformNotice?.id ?? 0) + 1,
              operation: 'group',
              status: 'blocked',
              reason: outcome.reason ?? 'Grouping blocked to preserve transform.',
            },
          }
        }
        return state
      }
      const nextNotice: WorkspaceTransformNotice | null =
        outcome.status === 'sampled'
          ? {
              id: (state.transformNotice?.id ?? 0) + 1,
              operation: 'group',
              status: 'sampled',
              reason:
                outcome.reason ??
                'Preserved animated parent transform using timeline keyframe sampling.',
              maxVisualDeviationPx: outcome.maxVisualDeviationPx,
              maxOpacityDeviation: outcome.maxOpacityDeviation,
            }
          : null
      return {
        ...state,
        scenes: state.scenes.map((scene) =>
          scene.id === activeScene.id ? { ...scene, layers: result.layers } : scene,
        ),
        selectedLayerId: result.groupLayerId,
        selectedLayerIds: [result.groupLayerId],
        selectedKeyframe: null,
        activeMenu: null,
        ...(nextNotice !== null
          ? { transformNotice: nextNotice }
          : state.transformNotice
            ? { transformNotice: null }
            : {}),
      }
    }

    case 'UNGROUP_LAYER': {
      const { result, outcome } = ungroupLayerInSceneWithOutcome(
        activeScene,
        action.layerId,
        state.currentTime,
      )
      if (!result) {
        if (outcome.blockCode === 'singular-parent' || outcome.blockCode === 'locked-child') {
          return {
            ...state,
            transformNotice: {
              id: (state.transformNotice?.id ?? 0) + 1,
              operation: 'ungroup',
              status: 'blocked',
              reason: outcome.reason ?? 'Ungrouping blocked to preserve transform.',
            },
          }
        }
        return state
      }
      const nextNotice: WorkspaceTransformNotice | null =
        outcome.status === 'sampled'
          ? {
              id: (state.transformNotice?.id ?? 0) + 1,
              operation: 'ungroup',
              status: 'sampled',
              reason:
                outcome.reason ??
                'Preserved animated group transform using timeline keyframe sampling.',
              maxVisualDeviationPx: outcome.maxVisualDeviationPx,
              maxOpacityDeviation: outcome.maxOpacityDeviation,
            }
          : null
      return {
        ...state,
        scenes: state.scenes.map((scene) =>
          scene.id === activeScene.id ? { ...scene, layers: result.layers } : scene,
        ),
        selectedLayerId: result.promotedLayerIds[0] ?? null,
        selectedLayerIds: result.promotedLayerIds,
        selectedKeyframe: null,
        activeMenu: null,
        ...(nextNotice !== null
          ? { transformNotice: nextNotice }
          : state.transformNotice
            ? { transformNotice: null }
            : {}),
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

    case 'EDIT_ANIMATABLE_PROPERTY': {
      const targetLayer = findLayerById(activeScene.layers, action.layerId)
      if (!targetLayer || isLayerEffectivelyLocked(activeScene.layers, action.layerId)) {
        return state
      }
      const animObj = workspaceLayerToAnimationObject(targetLayer, activeScene)
      let nextAnimObj = animObj

      if (hasAnimatedKeyframes(animObj, action.property)) {
        const track = getPropertyTrackKeyframes(animObj, action.property)
        const existingAtPlayhead = findKeyframeAtTime(track, state.currentTime)
        if (!existingAtPlayhead) {
          return state
        }
        const upsertResult = upsertKeyframe({
          object: animObj,
          property: action.property,
          time: existingAtPlayhead.time,
          value: action.value,
          sceneDuration,
        })
        if (!upsertResult.ok) {
          return state
        }
        nextAnimObj = upsertResult.value.object
      } else {
        const initResult = setObjectInitialProperty(animObj, action.property, action.value)
        if (!initResult.ok) {
          return state
        }
        nextAnimObj = initResult.value
      }

      return {
        ...state,
        scenes: updateActiveSceneLayer(state, action.layerId, (layer) =>
          applyAnimationObjectToWorkspaceLayer(layer, nextAnimObj, safeFps),
        ),
      }
    }

    case 'EDIT_ANIMATABLE_PROPERTIES': {
      const targetLayer = findLayerById(activeScene.layers, action.layerId)
      if (
        !targetLayer ||
        action.edits.length === 0 ||
        isLayerEffectivelyLocked(activeScene.layers, action.layerId)
      ) {
        return state
      }
      const animObj = workspaceLayerToAnimationObject(targetLayer, activeScene)
      let nextAnimObj = animObj
      let anyApplied = false

      for (const edit of action.edits) {
        if (hasAnimatedKeyframes(nextAnimObj, edit.property)) {
          const track = getPropertyTrackKeyframes(nextAnimObj, edit.property)
          const existingAtPlayhead = findKeyframeAtTime(track, state.currentTime)
          if (!existingAtPlayhead) {
            continue
          }
          const upsertResult = upsertKeyframe({
            object: nextAnimObj,
            property: edit.property,
            time: existingAtPlayhead.time,
            value: edit.value,
            sceneDuration,
          })
          if (!upsertResult.ok) {
            continue
          }
          nextAnimObj = upsertResult.value.object
          anyApplied = true
        } else {
          const initResult = setObjectInitialProperty(nextAnimObj, edit.property, edit.value)
          if (!initResult.ok) {
            continue
          }
          nextAnimObj = initResult.value
          anyApplied = true
        }
      }

      if (!anyApplied) {
        return state
      }

      return {
        ...state,
        scenes: updateActiveSceneLayer(state, action.layerId, (layer) =>
          applyAnimationObjectToWorkspaceLayer(layer, nextAnimObj, safeFps),
        ),
      }
    }

    case 'UPDATE_LAYER_GEOMETRY': {
      if (isLayerEffectivelyLocked(activeScene.layers, action.layerId)) {
        return state
      }
      return {
        ...state,
        scenes: updateActiveSceneLayer(state, action.layerId, (layer) => ({
          ...layer,
          geometry: {
            ...layer.geometry,
            ...action.patch,
          },
        })),
      }
    }

    case 'NUDGE_LAYERS': {
      const candidateIds =
        action.layerIds ??
        (state.selectedLayerIds && state.selectedLayerIds.length > 0
          ? state.selectedLayerIds
          : state.selectedLayerId
            ? [state.selectedLayerId]
            : [])
      const nextLayers = nudgeLayersInScene(
        activeScene,
        candidateIds,
        action.dx,
        action.dy,
        state.currentTime,
      )
      if (nextLayers === activeScene.layers) {
        return state
      }
      return {
        ...state,
        scenes: state.scenes.map((scene) =>
          scene.id === activeScene.id ? { ...scene, layers: nextLayers } : scene,
        ),
      }
    }

    case 'UPSERT_KEYFRAME': {
      const targetLayer = findLayerById(activeScene.layers, action.layerId)
      if (!targetLayer || isLayerEffectivelyLocked(activeScene.layers, action.layerId)) {
        return state
      }
      const animObj = workspaceLayerToAnimationObject(targetLayer, activeScene)
      const existingIds = collectSceneLayerKeyframeIds(activeScene)
      const result = upsertKeyframe({
        object: animObj,
        property: action.property,
        time: action.time,
        value: action.value,
        easing: action.easing,
        sceneDuration,
        existingIds,
      })
      if (!result.ok) {
        return state
      }

      const nextSelectedKeyframe: SelectedKeyframeRef | null =
        action.selectKeyframe === false
          ? state.selectedKeyframe
          : {
              layerId: action.layerId,
              property: action.property,
              keyframeId: result.value.keyframe.id,
            }

      const nextSelectedLayerId =
        action.selectKeyframe === false ? state.selectedLayerId : action.layerId
      return {
        ...state,
        scenes: updateActiveSceneLayer(state, action.layerId, (layer) =>
          applyAnimationObjectToWorkspaceLayer(layer, result.value.object, safeFps, {
            expandTimelineIfAnimated: true,
          }),
        ),
        selectedLayerId: nextSelectedLayerId,
        selectedLayerIds:
          action.selectKeyframe === false
            ? (state.selectedLayerIds ?? (state.selectedLayerId ? [state.selectedLayerId] : []))
            : [action.layerId],
        selectedKeyframe: nextSelectedKeyframe,
      }
    }

    case 'UPDATE_KEYFRAME': {
      const targetLayer = findLayerById(activeScene.layers, action.layerId)
      if (!targetLayer || isLayerEffectivelyLocked(activeScene.layers, action.layerId)) {
        return state
      }
      const animObj = workspaceLayerToAnimationObject(targetLayer, activeScene)
      const result = updateKeyframeById({
        object: animObj,
        property: action.property,
        keyframeId: action.keyframeId,
        patch: action.patch,
        sceneDuration,
      })
      if (!result.ok) {
        return state
      }
      return {
        ...state,
        scenes: updateActiveSceneLayer(state, action.layerId, (layer) =>
          applyAnimationObjectToWorkspaceLayer(layer, result.value.object, safeFps),
        ),
      }
    }

    case 'DELETE_KEYFRAME': {
      const targetLayer = findLayerById(activeScene.layers, action.layerId)
      if (!targetLayer || isLayerEffectivelyLocked(activeScene.layers, action.layerId)) {
        return state
      }
      const animObj = workspaceLayerToAnimationObject(targetLayer, activeScene)
      const result = deleteKeyframeById({
        object: animObj,
        property: action.property,
        keyframeId: action.keyframeId,
      })
      if (!result.ok) {
        return state
      }

      const clearSelected =
        state.selectedKeyframe &&
        state.selectedKeyframe.layerId === action.layerId &&
        state.selectedKeyframe.property === action.property &&
        state.selectedKeyframe.keyframeId === action.keyframeId

      return {
        ...state,
        scenes: updateActiveSceneLayer(state, action.layerId, (layer) =>
          applyAnimationObjectToWorkspaceLayer(layer, result.value, safeFps),
        ),
        selectedKeyframe: clearSelected ? null : state.selectedKeyframe,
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
        leftPanelCollapsed: state.isNarrowViewport ? true : false,
        rightPanelCollapsed: false,
        timelineCollapsed: false,
      }
    }

    case 'TOGGLE_LEFT_PANEL': {
      const nextLeftCollapsed = !state.leftPanelCollapsed
      if (state.isNarrowViewport && !nextLeftCollapsed) {
        return {
          ...state,
          leftPanelCollapsed: false,
          rightPanelCollapsed: true,
        }
      }
      return {
        ...state,
        leftPanelCollapsed: nextLeftCollapsed,
      }
    }

    case 'TOGGLE_RIGHT_PANEL': {
      const nextRightCollapsed = !state.rightPanelCollapsed
      if (state.isNarrowViewport && !nextRightCollapsed) {
        return {
          ...state,
          rightPanelCollapsed: false,
          leftPanelCollapsed: true,
        }
      }
      return {
        ...state,
        rightPanelCollapsed: nextRightCollapsed,
      }
    }

    case 'TOGGLE_TIMELINE_PANEL':
      return {
        ...state,
        timelineCollapsed: !state.timelineCollapsed,
      }

    case 'SET_NARROW_VIEWPORT': {
      if (action.isNarrow) {
        if (!state.leftPanelCollapsed && !state.rightPanelCollapsed) {
          return {
            ...state,
            isNarrowViewport: true,
            leftPanelCollapsed: true,
            rightPanelCollapsed: false,
          }
        }
        return state.isNarrowViewport ? state : { ...state, isNarrowViewport: true }
      }

      if (action.restorePanels) {
        return {
          ...state,
          isNarrowViewport: false,
          leftPanelCollapsed: action.restorePanels.leftPanelCollapsed,
          rightPanelCollapsed: action.restorePanels.rightPanelCollapsed,
        }
      }

      return state.isNarrowViewport ? { ...state, isNarrowViewport: false } : state
    }

    case 'SET_ACTIVE_MENU':
      return {
        ...state,
        activeMenu: action.menu,
      }

    case 'DISMISS_TRANSFORM_NOTICE':
      if (!state.transformNotice) {
        return state
      }
      return {
        ...state,
        transformNotice: null,
      }

    default:
      return state
  }
}
