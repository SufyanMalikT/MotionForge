import { describe, expect, it } from 'vitest'
import { evaluateSceneAtTime } from '../../engine/animation/evaluateAnimation'
import { workspaceSceneToAnimationScene } from '../../engine/animation/workspaceAdapter'
import { initialWorkspaceState } from '../initialWorkspaceState'
import { findLayerById } from '../layerTree'
import { getActiveScene, workspaceReducer } from '../workspaceReducer'

describe('workspaceReducer Phase 3C keyframe & property editing', () => {
  it('updates initial properties when no animation track exists on the property', () => {
    const cpuState = workspaceReducer(initialWorkspaceState, {
      type: 'SELECT_SCENE',
      sceneId: 'scene-cpu-cycle',
    })

    const edited = workspaceReducer(cpuState, {
      type: 'EDIT_ANIMATABLE_PROPERTY',
      layerId: 'cpu-stage-fetch',
      property: 'fill',
      value: '#224466',
    })

    const fetchLayer = findLayerById(getActiveScene(edited).layers, 'cpu-stage-fetch')
    expect(fetchLayer?.appearance.fillColor).toBe('#224466')

    const evaluated = evaluateSceneAtTime(
      workspaceSceneToAnimationScene(getActiveScene(edited)),
      1.5,
    )
    const evaluatedFetch = evaluated.objects.find((obj) => obj.id === 'cpu-stage-fetch')
    expect(evaluatedFetch?.properties.fill).toBe('#224466')
  })

  it('updates existing keyframe at playhead without modifying unrelated keyframes, and refuses silent edit when unkeyed on an animated track', () => {
    let state = workspaceReducer(initialWorkspaceState, {
      type: 'SELECT_SCENE',
      sceneId: 'scene-cpu-cycle',
    })
    // Move playhead to 2.0s (between 1.2s and 2.8s for cpu-instruction-indicator position.x)
    state = workspaceReducer(state, { type: 'SET_CURRENT_TIME', time: 2.0 })

    const attemptedSilentEdit = workspaceReducer(state, {
      type: 'EDIT_ANIMATABLE_PROPERTY',
      layerId: 'cpu-instruction-indicator',
      property: 'position.x',
      value: 777,
    })
    // Must not silently alter initialProperties or other keyframes when animated and unkeyed at 2.0s
    expect(attemptedSilentEdit).toBe(state)

    // Explicit keyframe action creates keyframe at 2.0s while preserving 1.2s, 2.8s, 4.5s
    const keyed = workspaceReducer(state, {
      type: 'UPSERT_KEYFRAME',
      layerId: 'cpu-instruction-indicator',
      property: 'position.x',
      time: 2.0,
      value: 777,
      easing: 'EASE_OUT',
    })
    const indicatorAfterKey = findLayerById(
      getActiveScene(keyed).layers,
      'cpu-instruction-indicator',
    )
    const xTrack = indicatorAfterKey?.animatedProperties?.['position.x'] ?? []
    expect(xTrack.map((kf) => kf.time)).toEqual([1.2, 2.0, 2.8, 4.5])
    expect(keyed.selectedKeyframe?.property).toBe('position.x')

    // Editing at 2.0s now updates that keyframe in-place, preserving its ID
    const createdId = keyed.selectedKeyframe?.keyframeId
    const editedAtKey = workspaceReducer(keyed, {
      type: 'EDIT_ANIMATABLE_PROPERTY',
      layerId: 'cpu-instruction-indicator',
      property: 'position.x',
      value: 810,
    })
    const updatedTrack =
      findLayerById(getActiveScene(editedAtKey).layers, 'cpu-instruction-indicator')
        ?.animatedProperties?.['position.x'] ?? []
    expect(updatedTrack).toHaveLength(4)
    expect(updatedTrack[1].id).toBe(createdId)
    expect(updatedTrack[1].value).toBe(810)
    expect(updatedTrack[0].value).toBe(460)
    expect(updatedTrack[2].value).toBe(960)
  })

  it('rejects invalid numeric/color edits and text-only properties on non-TEXT objects', () => {
    const cpuState = workspaceReducer(initialWorkspaceState, {
      type: 'SELECT_SCENE',
      sceneId: 'scene-cpu-cycle',
    })

    const badColor = workspaceReducer(cpuState, {
      type: 'EDIT_ANIMATABLE_PROPERTY',
      layerId: 'cpu-stage-fetch',
      property: 'fill',
      value: 'not-a-hex-color',
    })
    expect(badColor).toBe(cpuState)

    const badOpacity = workspaceReducer(cpuState, {
      type: 'EDIT_ANIMATABLE_PROPERTY',
      layerId: 'cpu-stage-fetch',
      property: 'opacity',
      value: 150,
    })
    expect(badOpacity).toBe(cpuState)

    const textPropOnRect = workspaceReducer(cpuState, {
      type: 'UPSERT_KEYFRAME',
      layerId: 'cpu-stage-fetch',
      property: 'fontSize',
      time: 1.0,
      value: 48,
    })
    expect(textPropOnRect).toBe(cpuState)
  })

  it('edits keyframe easing/value, deletes keyframes, and clears invalid selection on layer or keyframe deletion', () => {
    let state = workspaceReducer(initialWorkspaceState, {
      type: 'SELECT_SCENE',
      sceneId: 'scene-cpu-cycle',
    })

    state = workspaceReducer(state, {
      type: 'SELECT_KEYFRAME',
      selection: {
        layerId: 'cpu-instruction-indicator',
        property: 'position.x',
        keyframeId: 'kf-ind-x-1',
      },
    })
    expect(state.selectedLayerId).toBe('cpu-instruction-indicator')
    expect(state.selectedKeyframe?.keyframeId).toBe('kf-ind-x-1')

    // Update easing & value
    state = workspaceReducer(state, {
      type: 'UPDATE_KEYFRAME',
      layerId: 'cpu-instruction-indicator',
      property: 'position.x',
      keyframeId: 'kf-ind-x-1',
      patch: { easing: 'STEP', value: 1020 },
    })
    const kfTrack =
      findLayerById(getActiveScene(state).layers, 'cpu-instruction-indicator')
        ?.animatedProperties?.['position.x'] ?? []
    expect(kfTrack[1].easing).toBe('STEP')
    expect(kfTrack[1].value).toBe(1020)

    // Delete selected keyframe clears selectedKeyframe
    const deletedKfState = workspaceReducer(state, {
      type: 'DELETE_KEYFRAME',
      layerId: 'cpu-instruction-indicator',
      property: 'position.x',
      keyframeId: 'kf-ind-x-1',
    })
    expect(deletedKfState.selectedKeyframe).toBeNull()
    expect(
      findLayerById(getActiveScene(deletedKfState).layers, 'cpu-instruction-indicator')
        ?.animatedProperties?.['position.x'],
    ).toHaveLength(2)

    // Deleting the selected object clears both selectedLayerId and selectedKeyframe
    const deletedObjState = workspaceReducer(state, {
      type: 'DELETE_LAYER',
      layerId: 'cpu-instruction-indicator',
    })
    expect(deletedObjState.selectedLayerId).toBeNull()
    expect(deletedObjState.selectedKeyframe).toBeNull()
  })
})
