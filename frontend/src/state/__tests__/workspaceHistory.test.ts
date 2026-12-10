import { describe, expect, it } from 'vitest'
import { initialWorkspaceState } from '../initialWorkspaceState'
import { findLayerById } from '../layerTree'
import {
  DEFAULT_HISTORY_LIMIT,
  canRedoHistory,
  canUndoHistory,
  createInitialHistoryState,
  workspaceHistoryReducer,
  type WorkspaceHistoryState,
} from '../workspaceHistory'
import { getActiveScene } from '../workspaceReducer'

function applyEdit(
  state: WorkspaceHistoryState,
  action: Parameters<typeof workspaceHistoryReducer>[1] extends infer H
    ? H extends { type: 'WORKSPACE_ACTION'; action: infer A }
      ? A
      : never
    : never,
): WorkspaceHistoryState {
  return workspaceHistoryReducer(state, { type: 'WORKSPACE_ACTION', action })
}

describe('workspaceHistoryReducer', () => {
  it('starts with empty past/future history and default limit of 50', () => {
    const history = createInitialHistoryState(initialWorkspaceState)
    expect(history.past).toHaveLength(0)
    expect(history.future).toHaveLength(0)
    expect(history.maxHistory).toBe(DEFAULT_HISTORY_LIMIT)
    expect(history.maxHistory).toBe(50)
    expect(canUndoHistory(history)).toBe(false)
    expect(canRedoHistory(history)).toBe(false)
  })

  it('undoes and redoes property edits and clears redo history on new edit', () => {
    let history = createInitialHistoryState(initialWorkspaceState)
    history = applyEdit(history, { type: 'SELECT_SCENE', sceneId: 'scene-cpu-cycle' })
    expect(history.past).toHaveLength(0)

    // Edit 1
    history = applyEdit(history, {
      type: 'EDIT_ANIMATABLE_PROPERTY',
      layerId: 'cpu-stage-fetch',
      property: 'fill',
      value: '#112233',
    })
    expect(canUndoHistory(history)).toBe(true)
    expect(canRedoHistory(history)).toBe(false)
    expect(
      findLayerById(getActiveScene(history.present).layers, 'cpu-stage-fetch')?.appearance
        .fillColor,
    ).toBe('#112233')

    // Edit 2
    history = applyEdit(history, {
      type: 'EDIT_ANIMATABLE_PROPERTY',
      layerId: 'cpu-stage-fetch',
      property: 'opacity',
      value: 45,
    })
    expect(history.past).toHaveLength(2)

    // Undo Edit 2
    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(
      findLayerById(getActiveScene(history.present).layers, 'cpu-stage-fetch')?.transform.opacity,
    ).toBe(100)
    expect(canRedoHistory(history)).toBe(true)
    expect(history.future).toHaveLength(1)

    // Redo Edit 2
    history = workspaceHistoryReducer(history, { type: 'REDO' })
    expect(
      findLayerById(getActiveScene(history.present).layers, 'cpu-stage-fetch')?.transform.opacity,
    ).toBe(45)
    expect(canRedoHistory(history)).toBe(false)

    // Undo once then make a new edit -> clears redo history
    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(history.future).toHaveLength(1)
    history = applyEdit(history, {
      type: 'EDIT_ANIMATABLE_PROPERTY',
      layerId: 'cpu-stage-fetch',
      property: 'rotation',
      value: 25,
    })
    expect(history.future).toHaveLength(0)
    expect(canRedoHistory(history)).toBe(false)
  })

  it('enforces the history limit and discards oldest snapshots beyond maxHistory', () => {
    let history = createInitialHistoryState(initialWorkspaceState, 50)
    history = applyEdit(history, { type: 'SELECT_SCENE', sceneId: 'scene-cpu-cycle' })

    for (let i = 1; i <= 55; i += 1) {
      history = applyEdit(history, {
        type: 'EDIT_ANIMATABLE_PROPERTY',
        layerId: 'cpu-stage-fetch',
        property: 'position.x',
        value: 200 + i,
      })
    }

    expect(history.past).toHaveLength(50)
    expect(
      findLayerById(getActiveScene(history.present).layers, 'cpu-stage-fetch')?.transform.x,
    ).toBe(255)

    // Undoing 50 times stops at step 5 (205), since steps 0..4 fell off the 50-entry cap
    for (let i = 0; i < 50; i += 1) {
      history = workspaceHistoryReducer(history, { type: 'UNDO' })
    }
    expect(history.past).toHaveLength(0)
    expect(
      findLayerById(getActiveScene(history.present).layers, 'cpu-stage-fetch')?.transform.x,
    ).toBe(205)
  })

  it('ignores no-op actions, playback ticks, playhead scrubbing, zoom, and UI collapse toggles', () => {
    let history = createInitialHistoryState(initialWorkspaceState)
    history = applyEdit(history, { type: 'SELECT_SCENE', sceneId: 'scene-cpu-cycle' })

    // Locked layer edit -> no-op
    history = applyEdit(history, {
      type: 'EDIT_ANIMATABLE_PROPERTY',
      layerId: 'cpu-bg',
      property: 'opacity',
      value: 50,
    })
    expect(history.past).toHaveLength(0)

    // Same-value property edit -> no-op (no duplicate snapshot)
    const initialX =
      findLayerById(getActiveScene(history.present).layers, 'cpu-stage-fetch')?.transform.x ?? 0
    history = applyEdit(history, {
      type: 'EDIT_ANIMATABLE_PROPERTY',
      layerId: 'cpu-stage-fetch',
      property: 'position.x',
      value: initialX,
    })
    expect(history.past).toHaveLength(0)

    // Playback, ticks, scrubbing, zoom, panels, selection -> zero history entries
    history = applyEdit(history, { type: 'TOGGLE_PLAYING' })
    history = applyEdit(history, { type: 'SYNC_PLAYBACK', time: 1.5, isPlaying: true })
    history = applyEdit(history, { type: 'TICK_PLAYHEAD' })
    history = applyEdit(history, { type: 'TOGGLE_PLAYING' })
    history = applyEdit(history, { type: 'SET_CURRENT_FRAME', frame: 60 })
    history = applyEdit(history, { type: 'SET_CURRENT_TIME', time: 2.0 })
    history = applyEdit(history, { type: 'STEP_FRAME', delta: 1 })
    history = applyEdit(history, { type: 'SET_TIMELINE_ZOOM', zoom: 1.8 })
    history = applyEdit(history, { type: 'SET_VIEWPORT_ZOOM', zoom: 100 })
    history = applyEdit(history, { type: 'TOGGLE_LEFT_PANEL' })
    history = applyEdit(history, { type: 'TOGGLE_RIGHT_PANEL' })
    history = applyEdit(history, { type: 'TOGGLE_TIMELINE_PANEL' })
    history = applyEdit(history, { type: 'SELECT_LAYER', layerId: 'cpu-stage-fetch' })
    history = applyEdit(history, { type: 'TOGGLE_GRID' })
    history = applyEdit(history, { type: 'TOGGLE_SAFE_GUIDES' })
    expect(history.past).toHaveLength(0)
    expect(canUndoHistory(history)).toBe(false)
  })

  it('preserves playhead position across undo/redo without starting playback', () => {
    let history = createInitialHistoryState(initialWorkspaceState)
    history = applyEdit(history, { type: 'SELECT_SCENE', sceneId: 'scene-cpu-cycle' })
    history = applyEdit(history, { type: 'SET_CURRENT_TIME', time: 2.4 })
    history = applyEdit(history, {
      type: 'EDIT_ANIMATABLE_PROPERTY',
      layerId: 'cpu-stage-fetch',
      property: 'opacity',
      value: 30,
    })

    // Scrub playhead elsewhere while paused
    history = applyEdit(history, { type: 'SET_CURRENT_TIME', time: 4.0 })
    expect(history.present.isPlaying).toBe(false)

    // Undo restores opacity while keeping current playback time (4.0s) and paused state
    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(
      findLayerById(getActiveScene(history.present).layers, 'cpu-stage-fetch')?.transform.opacity,
    ).toBe(100)
    expect(history.present.currentTime).toBe(4.0)
    expect(history.present.isPlaying).toBe(false)

    // Redo preserves current time & paused state
    history = workspaceHistoryReducer(history, { type: 'REDO' })
    expect(
      findLayerById(getActiveScene(history.present).layers, 'cpu-stage-fetch')?.transform.opacity,
    ).toBe(30)
    expect(history.present.currentTime).toBe(4.0)
    expect(history.present.isPlaying).toBe(false)
  })

  it('reverses keyframe creation, update (value/time/easing), deletion, and keeps selection valid', () => {
    let history = createInitialHistoryState(initialWorkspaceState)
    history = applyEdit(history, { type: 'SELECT_SCENE', sceneId: 'scene-cpu-cycle' })

    // Create keyframe
    history = applyEdit(history, {
      type: 'UPSERT_KEYFRAME',
      layerId: 'cpu-instruction-indicator',
      property: 'position.x',
      time: 2.0,
      value: 740,
      easing: 'EASE_IN',
    })
    const createdKfId = history.present.selectedKeyframe?.keyframeId
    expect(createdKfId).toBeTruthy()
    expect(
      findLayerById(getActiveScene(history.present).layers, 'cpu-instruction-indicator')
        ?.animatedProperties?.['position.x'],
    ).toHaveLength(4)

    // Update keyframe value, timestamp, and easing
    history = applyEdit(history, {
      type: 'UPDATE_KEYFRAME',
      layerId: 'cpu-instruction-indicator',
      property: 'position.x',
      keyframeId: createdKfId!,
      patch: { time: 2.2, value: 820, easing: 'STEP' },
    })

    // Delete keyframe
    history = applyEdit(history, {
      type: 'DELETE_KEYFRAME',
      layerId: 'cpu-instruction-indicator',
      property: 'position.x',
      keyframeId: createdKfId!,
    })
    expect(history.present.selectedKeyframe).toBeNull()
    expect(
      findLayerById(getActiveScene(history.present).layers, 'cpu-instruction-indicator')
        ?.animatedProperties?.['position.x'],
    ).toHaveLength(3)

    // Undo deletion -> keyframe & selectedKeyframe restored with updated values
    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    const restoredTrack =
      findLayerById(getActiveScene(history.present).layers, 'cpu-instruction-indicator')
        ?.animatedProperties?.['position.x'] ?? []
    expect(restoredTrack).toHaveLength(4)
    expect(restoredTrack.find((k) => k.id === createdKfId)?.value).toBe(820)
    expect(restoredTrack.find((k) => k.id === createdKfId)?.time).toBe(2.2)
    expect(restoredTrack.find((k) => k.id === createdKfId)?.easing).toBe('STEP')
    expect(history.present.selectedKeyframe?.keyframeId).toBe(createdKfId)

    // Undo update -> reverts back to 2.0s / 740 / EASE_IN
    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    const beforeUpdateTrack =
      findLayerById(getActiveScene(history.present).layers, 'cpu-instruction-indicator')
        ?.animatedProperties?.['position.x'] ?? []
    expect(beforeUpdateTrack.find((k) => k.id === createdKfId)?.value).toBe(740)
    expect(beforeUpdateTrack.find((k) => k.id === createdKfId)?.time).toBe(2.0)
    expect(beforeUpdateTrack.find((k) => k.id === createdKfId)?.easing).toBe('EASE_IN')

    // Undo creation -> keyframe gone and selectedKeyframe is safely null (never dangling!)
    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(
      findLayerById(getActiveScene(history.present).layers, 'cpu-instruction-indicator')
        ?.animatedProperties?.['position.x'],
    ).toHaveLength(3)
    expect(history.present.selectedKeyframe).toBeNull()
  })

  it('reverses layer deletion and restores valid layer selection', () => {
    let history = createInitialHistoryState(initialWorkspaceState)
    history = applyEdit(history, { type: 'SELECT_SCENE', sceneId: 'scene-cpu-cycle' })
    history = applyEdit(history, {
      type: 'SELECT_KEYFRAME',
      selection: {
        layerId: 'cpu-instruction-indicator',
        property: 'position.x',
        keyframeId: 'kf-ind-x-1',
      },
    })

    // Delete layer
    history = applyEdit(history, {
      type: 'DELETE_LAYER',
      layerId: 'cpu-instruction-indicator',
    })
    expect(
      findLayerById(getActiveScene(history.present).layers, 'cpu-instruction-indicator'),
    ).toBeNull()
    expect(history.present.selectedLayerId).toBeNull()
    expect(history.present.selectedKeyframe).toBeNull()

    // Undo -> layer, layer selection, and keyframe selection restored cleanly
    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(
      findLayerById(getActiveScene(history.present).layers, 'cpu-instruction-indicator'),
    ).not.toBeNull()
    expect(history.present.selectedLayerId).toBe('cpu-instruction-indicator')
    expect(history.present.selectedKeyframe?.keyframeId).toBe('kf-ind-x-1')

    // Redo -> layer deleted again and selection stays null
    history = workspaceHistoryReducer(history, { type: 'REDO' })
    expect(
      findLayerById(getActiveScene(history.present).layers, 'cpu-instruction-indicator'),
    ).toBeNull()
    expect(history.present.selectedLayerId).toBeNull()
    expect(history.present.selectedKeyframe).toBeNull()
  })

  it('coalesces continuous transaction updates into a single history snapshot', () => {
    let history = createInitialHistoryState(initialWorkspaceState)
    history = applyEdit(history, { type: 'SELECT_SCENE', sceneId: 'scene-cpu-cycle' })

    history = workspaceHistoryReducer(history, {
      type: 'BEGIN_HISTORY_TRANSACTION',
      key: 'opacity-drag',
    })

    for (const val of [90, 75, 50, 25, 15]) {
      history = applyEdit(history, {
        type: 'EDIT_ANIMATABLE_PROPERTY',
        layerId: 'cpu-stage-fetch',
        property: 'opacity',
        value: val,
      })
    }

    // Immediate visual preview updated without pushing intermediate entries
    expect(
      findLayerById(getActiveScene(history.present).layers, 'cpu-stage-fetch')?.transform.opacity,
    ).toBe(15)
    expect(history.past).toHaveLength(0)

    history = workspaceHistoryReducer(history, {
      type: 'COMMIT_HISTORY_TRANSACTION',
      key: 'opacity-drag',
    })
    expect(history.past).toHaveLength(1)

    // Single Undo restores original value from before the gesture began (100)
    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(
      findLayerById(getActiveScene(history.present).layers, 'cpu-stage-fetch')?.transform.opacity,
    ).toBe(100)
  })
})
