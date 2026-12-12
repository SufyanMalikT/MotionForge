import { findKeyframeById } from '../engine/animation/keyframeOperations'
import { frameToSeconds, secondsToFrame } from '../engine/animation/time'
import { workspaceLayerToAnimationObject } from '../engine/animation/workspaceAdapter'
import type { AnimationGeometryProperties, PropertyTrackMap } from '../types/animation'
import type {
  LayerItem,
  SceneItem,
  SelectedKeyframeRef,
  WorkspaceState,
} from '../types/workspace'
import { findLayerById } from './layerTree'
import { workspaceReducer, type WorkspaceAction } from './workspaceReducer'

export const DEFAULT_HISTORY_LIMIT = 50

export interface WorkspaceHistorySnapshot {
  scenes: SceneItem[]
  activeSceneId: string
  selectedLayerId: string | null
  selectedLayerIds?: string[]
  selectedKeyframe: SelectedKeyframeRef | null
}

export interface WorkspaceHistoryTransaction {
  key: string
  baseline: WorkspaceHistorySnapshot
}

export interface WorkspaceHistoryState {
  past: WorkspaceHistorySnapshot[]
  present: WorkspaceState
  future: WorkspaceHistorySnapshot[]
  maxHistory: number
  transaction: WorkspaceHistoryTransaction | null
}

export type WorkspaceHistoryAction =
  | { type: 'WORKSPACE_ACTION'; action: WorkspaceAction }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'BEGIN_HISTORY_TRANSACTION'; key: string }
  | { type: 'COMMIT_HISTORY_TRANSACTION'; key?: string }
  | { type: 'CANCEL_HISTORY_TRANSACTION'; key?: string }

const HISTORY_TRACKED_ACTION_TYPES = new Set<WorkspaceAction['type']>([
  'CREATE_OBJECT',
  'RENAME_LAYER',
  'DUPLICATE_LAYER',
  'DELETE_LAYER',
  'REORDER_LAYER',
  'GROUP_LAYERS',
  'UNGROUP_LAYER',
  'TOGGLE_LAYER_VISIBLE',
  'TOGGLE_LAYER_LOCKED',
  'UPDATE_LAYER_TRANSFORM',
  'UPDATE_LAYER_APPEARANCE',
  'UPDATE_LAYER_TYPOGRAPHY',
  'UPDATE_LAYER_GEOMETRY',
  'EDIT_ANIMATABLE_PROPERTY',
  'EDIT_ANIMATABLE_PROPERTIES',
  'NUDGE_LAYERS',
  'UPSERT_KEYFRAME',
  'UPDATE_KEYFRAME',
  'DELETE_KEYFRAME',
])

const TRANSACTION_BREAKING_UI_ACTION_TYPES = new Set<WorkspaceAction['type']>([
  'SELECT_SCENE',
  'SELECT_LAYER',
  'SELECT_KEYFRAME',
])

const STRUCTURAL_BREAK_EDIT_ACTION_TYPES = new Set<WorkspaceAction['type']>([
  'CREATE_OBJECT',
  'RENAME_LAYER',
  'DUPLICATE_LAYER',
  'DELETE_LAYER',
  'REORDER_LAYER',
  'GROUP_LAYERS',
  'UNGROUP_LAYER',
  'TOGGLE_LAYER_VISIBLE',
  'TOGGLE_LAYER_LOCKED',
  'UPSERT_KEYFRAME',
  'DELETE_KEYFRAME',
])

export function isHistoryTrackedAction(action: WorkspaceAction): boolean {
  return HISTORY_TRACKED_ACTION_TYPES.has(action.type)
}

export function createInitialHistoryState(
  present: WorkspaceState,
  maxHistory = DEFAULT_HISTORY_LIMIT,
): WorkspaceHistoryState {
  const safeLimit = Math.max(1, Math.floor(maxHistory))
  return {
    past: [],
    present,
    future: [],
    maxHistory: safeLimit,
    transaction: null,
  }
}

export function snapshotFromWorkspaceState(state: WorkspaceState): WorkspaceHistorySnapshot {
  return {
    scenes: state.scenes,
    activeSceneId: state.activeSceneId,
    selectedLayerId: state.selectedLayerId,
    selectedLayerIds: state.selectedLayerIds
      ? [...state.selectedLayerIds]
      : state.selectedLayerId
        ? [state.selectedLayerId]
        : [],
    selectedKeyframe: state.selectedKeyframe,
  }
}

function areAnimatedPropertiesEqual(
  a: PropertyTrackMap | undefined,
  b: PropertyTrackMap | undefined,
): boolean {
  if (a === b) {
    return true
  }
  const keysA = a ? Object.keys(a) : []
  const keysB = b ? Object.keys(b) : []
  if (keysA.length !== keysB.length) {
    return false
  }
  for (const key of keysA) {
    const trackA = a?.[key as keyof PropertyTrackMap]
    const trackB = b?.[key as keyof PropertyTrackMap]
    if (trackA === trackB) {
      continue
    }
    if (!Array.isArray(trackA) || !Array.isArray(trackB) || trackA.length !== trackB.length) {
      return false
    }
    for (let i = 0; i < trackA.length; i += 1) {
      const kfA = trackA[i]
      const kfB = trackB[i]
      if (kfA === kfB) {
        continue
      }
      if (
        kfA.id !== kfB.id ||
        kfA.time !== kfB.time ||
        kfA.value !== kfB.value ||
        kfA.easing !== kfB.easing
      ) {
        return false
      }
    }
  }
  return true
}

function areGeometriesEqual(
  a: AnimationGeometryProperties | undefined,
  b: AnimationGeometryProperties | undefined,
): boolean {
  if (a === b) {
    return true
  }
  if (!a || !b) {
    return false
  }
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.radius === b.radius &&
    a.rx === b.rx &&
    a.ry === b.ry &&
    a.x1 === b.x1 &&
    a.y1 === b.y1 &&
    a.x2 === b.x2 &&
    a.y2 === b.y2 &&
    a.cornerRadius === b.cornerRadius
  )
}

function areLayerArraysEqual(a: LayerItem[] | undefined, b: LayerItem[] | undefined): boolean {
  if (a === b) {
    return true
  }
  if (!a || !b || a.length !== b.length) {
    return false
  }
  for (let i = 0; i < a.length; i += 1) {
    const la = a[i]
    const lb = b[i]
    if (la === lb) {
      continue
    }
    if (
      la.id !== lb.id ||
      la.name !== lb.name ||
      la.kind !== lb.kind ||
      la.parentId !== lb.parentId ||
      la.visible !== lb.visible ||
      la.locked !== lb.locked ||
      la.trackColor !== lb.trackColor ||
      la.startFrame !== lb.startFrame ||
      la.endFrame !== lb.endFrame ||
      la.animationObjectType !== lb.animationObjectType ||
      la.transform.x !== lb.transform.x ||
      la.transform.y !== lb.transform.y ||
      la.transform.scaleX !== lb.transform.scaleX ||
      la.transform.scaleY !== lb.transform.scaleY ||
      la.transform.rotation !== lb.transform.rotation ||
      (la.transform.skewX ?? 0) !== (lb.transform.skewX ?? 0) ||
      la.transform.opacity !== lb.transform.opacity ||
      la.appearance.fillColor !== lb.appearance.fillColor ||
      la.appearance.strokeColor !== lb.appearance.strokeColor ||
      la.appearance.strokeWidth !== lb.appearance.strokeWidth ||
      la.appearance.cornerRadius !== lb.appearance.cornerRadius ||
      la.typography?.content !== lb.typography?.content ||
      la.typography?.fontFamily !== lb.typography?.fontFamily ||
      la.typography?.fontSize !== lb.typography?.fontSize ||
      la.typography?.fontWeight !== lb.typography?.fontWeight ||
      la.typography?.letterSpacing !== lb.typography?.letterSpacing ||
      la.typography?.align !== lb.typography?.align ||
      !areGeometriesEqual(la.geometry, lb.geometry) ||
      !areAnimatedPropertiesEqual(la.animatedProperties, lb.animatedProperties) ||
      !areLayerArraysEqual(la.children, lb.children)
    ) {
      return false
    }
  }
  return true
}

export function hasMeaningfulSceneChange(prevScenes: SceneItem[], nextScenes: SceneItem[]): boolean {
  if (prevScenes === nextScenes) {
    return false
  }
  if (prevScenes.length !== nextScenes.length) {
    return true
  }
  for (let i = 0; i < prevScenes.length; i += 1) {
    const sa = prevScenes[i]
    const sb = nextScenes[i]
    if (sa === sb) {
      continue
    }
    if (
      sa.id !== sb.id ||
      sa.name !== sb.name ||
      sa.durationFrames !== sb.durationFrames ||
      sa.fps !== sb.fps ||
      sa.width !== sb.width ||
      sa.height !== sb.height ||
      sa.background !== sb.background ||
      !areLayerArraysEqual(sa.layers, sb.layers)
    ) {
      return true
    }
  }
  return false
}

export function isHistoryTransactionDirty(state: WorkspaceHistoryState): boolean {
  if (!state.transaction) {
    return false
  }
  return hasMeaningfulSceneChange(state.transaction.baseline.scenes, state.present.scenes)
}

export function canUndoHistory(state: WorkspaceHistoryState): boolean {
  return state.past.length > 0 || isHistoryTransactionDirty(state)
}

export function canRedoHistory(state: WorkspaceHistoryState): boolean {
  return state.future.length > 0
}

function pushPastSnapshot(
  past: WorkspaceHistorySnapshot[],
  snapshot: WorkspaceHistorySnapshot,
  maxHistory: number,
): WorkspaceHistorySnapshot[] {
  const appended = [...past, snapshot]
  if (appended.length <= maxHistory) {
    return appended
  }
  return appended.slice(appended.length - maxHistory)
}

function flushTransaction(state: WorkspaceHistoryState): WorkspaceHistoryState {
  if (!state.transaction) {
    return state
  }
  const hasChange = hasMeaningfulSceneChange(
    state.transaction.baseline.scenes,
    state.present.scenes,
  )
  if (!hasChange) {
    return {
      ...state,
      transaction: null,
    }
  }
  return {
    ...state,
    past: pushPastSnapshot(state.past, state.transaction.baseline, state.maxHistory),
    future: [],
    transaction: null,
  }
}

function restoreSnapshotIntoPresent(
  currentPresent: WorkspaceState,
  target: WorkspaceHistorySnapshot,
): WorkspaceState {
  const restoredScene =
    target.scenes.find((s) => s.id === target.activeSceneId) ??
    target.scenes.find((s) => s.id === currentPresent.activeSceneId) ??
    target.scenes[0]

  const safeActiveSceneId = restoredScene ? restoredScene.id : currentPresent.activeSceneId

  let nextSelectedKeyframe: SelectedKeyframeRef | null = null
  if (restoredScene && target.selectedKeyframe) {
    const kfLayer = findLayerById(restoredScene.layers, target.selectedKeyframe.layerId)
    if (kfLayer) {
      const animObj = workspaceLayerToAnimationObject(kfLayer, restoredScene)
      const existingKf = findKeyframeById(
        animObj,
        target.selectedKeyframe.property,
        target.selectedKeyframe.keyframeId,
      )
      if (existingKf) {
        nextSelectedKeyframe = { ...target.selectedKeyframe }
      }
    }
  }

  let nextSelectedLayerId: string | null = null
  let nextSelectedLayerIds: string[] = []
  if (restoredScene) {
    const rawTargetIds =
      target.selectedLayerIds ?? (target.selectedLayerId ? [target.selectedLayerId] : [])
    nextSelectedLayerIds = rawTargetIds.filter(
      (id) => findLayerById(restoredScene.layers, id) !== null,
    )

    if (nextSelectedKeyframe) {
      nextSelectedLayerId = nextSelectedKeyframe.layerId
      if (!nextSelectedLayerIds.includes(nextSelectedKeyframe.layerId)) {
        nextSelectedLayerIds = [nextSelectedKeyframe.layerId]
      }
    } else if (
      target.selectedLayerId &&
      findLayerById(restoredScene.layers, target.selectedLayerId)
    ) {
      nextSelectedLayerId = target.selectedLayerId
      if (!nextSelectedLayerIds.includes(target.selectedLayerId)) {
        nextSelectedLayerIds = [target.selectedLayerId, ...nextSelectedLayerIds]
      }
    } else if (nextSelectedLayerIds.length > 0) {
      nextSelectedLayerId = nextSelectedLayerIds[0]
    }
  }

  const safeFps = restoredScene ? Math.max(1, restoredScene.fps) : 30
  const maxDurationSeconds = restoredScene
    ? frameToSeconds(restoredScene.durationFrames, safeFps)
    : currentPresent.currentTime
  const clampedTime = Math.max(0, Math.min(currentPresent.currentTime, maxDurationSeconds))
  const clampedFrame = restoredScene
    ? Math.max(
        0,
        Math.min(restoredScene.durationFrames, secondsToFrame(clampedTime, safeFps, 'round')),
      )
    : currentPresent.currentFrame

  const sceneChanged = safeActiveSceneId !== currentPresent.activeSceneId

  return {
    ...currentPresent,
    scenes: target.scenes,
    activeSceneId: safeActiveSceneId,
    selectedLayerId: nextSelectedLayerId,
    selectedLayerIds: nextSelectedLayerIds,
    selectedKeyframe: nextSelectedKeyframe,
    currentTime: clampedTime,
    currentFrame: clampedFrame,
    isPlaying: sceneChanged ? false : currentPresent.isPlaying,
    ...(currentPresent.transformNotice ? { transformNotice: null } : {}),
  }
}

export function workspaceHistoryReducer(
  state: WorkspaceHistoryState,
  historyAction: WorkspaceHistoryAction,
): WorkspaceHistoryState {
  switch (historyAction.type) {
    case 'BEGIN_HISTORY_TRANSACTION': {
      if (state.transaction) {
        if (state.transaction.key === historyAction.key) {
          return state
        }
        const flushed = flushTransaction(state)
        return {
          ...flushed,
          transaction: {
            key: historyAction.key,
            baseline: snapshotFromWorkspaceState(flushed.present),
          },
        }
      }
      return {
        ...state,
        transaction: {
          key: historyAction.key,
          baseline: snapshotFromWorkspaceState(state.present),
        },
      }
    }

    case 'COMMIT_HISTORY_TRANSACTION': {
      if (!state.transaction) {
        return state
      }
      if (
        historyAction.key !== undefined &&
        state.transaction.key !== historyAction.key
      ) {
        return state
      }
      return flushTransaction(state)
    }

    case 'CANCEL_HISTORY_TRANSACTION': {
      if (!state.transaction) {
        return state
      }
      if (
        historyAction.key !== undefined &&
        state.transaction.key !== historyAction.key
      ) {
        return state
      }
      return {
        ...state,
        present: restoreSnapshotIntoPresent(state.present, state.transaction.baseline),
        transaction: null,
      }
    }

    case 'UNDO': {
      const prepared = state.transaction ? flushTransaction(state) : state
      if (prepared.past.length === 0) {
        return prepared
      }
      const previous = prepared.past[prepared.past.length - 1]
      const nextPast = prepared.past.slice(0, -1)
      const currentSnapshot = snapshotFromWorkspaceState(prepared.present)
      const nextFuture = [currentSnapshot, ...prepared.future].slice(0, prepared.maxHistory)

      return {
        ...prepared,
        past: nextPast,
        present: restoreSnapshotIntoPresent(prepared.present, previous),
        future: nextFuture,
        transaction: null,
      }
    }

    case 'REDO': {
      const prepared = state.transaction ? flushTransaction(state) : state
      if (prepared.future.length === 0) {
        return prepared
      }
      const next = prepared.future[0]
      const nextFuture = prepared.future.slice(1)
      const currentSnapshot = snapshotFromWorkspaceState(prepared.present)

      return {
        ...prepared,
        past: pushPastSnapshot(prepared.past, currentSnapshot, prepared.maxHistory),
        present: restoreSnapshotIntoPresent(prepared.present, next),
        future: nextFuture,
        transaction: null,
      }
    }

    case 'WORKSPACE_ACTION': {
      const { action } = historyAction

      // Excluded transient/UI/playback actions never alter past/future snapshots.
      if (!isHistoryTrackedAction(action)) {
        const prepared =
          state.transaction && TRANSACTION_BREAKING_UI_ACTION_TYPES.has(action.type)
            ? flushTransaction(state)
            : state
        const nextPresent = workspaceReducer(prepared.present, action)
        if (nextPresent === prepared.present) {
          return prepared
        }
        return {
          ...prepared,
          present: nextPresent,
        }
      }

      // If an input transaction is active and the user triggers a structural edit
      // (such as clicking + Key, deleting a keyframe, toggling visibility/lock, or deleting a layer),
      // commit the pending input transaction first so each logical edit remains distinct.
      if (state.transaction && STRUCTURAL_BREAK_EDIT_ACTION_TYPES.has(action.type)) {
        const flushed = flushTransaction(state)
        const nextPresent = workspaceReducer(flushed.present, action)
        if (nextPresent === flushed.present) {
          return flushed
        }
        if (!hasMeaningfulSceneChange(flushed.present.scenes, nextPresent.scenes)) {
          return {
            ...flushed,
            present: nextPresent,
          }
        }
        return {
          ...flushed,
          past: pushPastSnapshot(
            flushed.past,
            snapshotFromWorkspaceState(flushed.present),
            flushed.maxHistory,
          ),
          present: nextPresent,
          future: [],
        }
      }

      // Active continuous transaction: apply immediate visual updates to present
      // without pushing intermediate history steps until transaction commits.
      if (state.transaction) {
        const nextPresent = workspaceReducer(state.present, action)
        if (nextPresent === state.present) {
          return state
        }
        const dirtyFromBaseline = hasMeaningfulSceneChange(
          state.transaction.baseline.scenes,
          nextPresent.scenes,
        )
        return {
          ...state,
          present: nextPresent,
          future: dirtyFromBaseline ? [] : state.future,
        }
      }

      // Standalone tracked edit
      const nextPresent = workspaceReducer(state.present, action)
      if (nextPresent === state.present) {
        return state
      }
      if (!hasMeaningfulSceneChange(state.present.scenes, nextPresent.scenes)) {
        return {
          ...state,
          present: nextPresent,
        }
      }

      return {
        ...state,
        past: pushPastSnapshot(
          state.past,
          snapshotFromWorkspaceState(state.present),
          state.maxHistory,
        ),
        present: nextPresent,
        future: [],
      }
    }
  }
}
