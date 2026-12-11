import { describe, expect, it } from 'vitest'
import { evaluateSceneAtTime } from '../../engine/animation/evaluateAnimation'
import {
  CREATABLE_OBJECT_TYPES,
  createLayerForObjectType,
} from '../../engine/animation/objectFactory'
import { validateAnimationDocument } from '../../engine/animation/validation'
import { workspaceSceneToAnimationScene } from '../../engine/animation/workspaceAdapter'
import { ANIMATION_SCHEMA_VERSION } from '../../types/animation'
import { initialWorkspaceState } from '../initialWorkspaceState'
import { findLayerById } from '../layerTree'
import {
  canRedoHistory,
  canUndoHistory,
  createInitialHistoryState,
  workspaceHistoryReducer,
} from '../workspaceHistory'
import { getActiveScene, workspaceReducer } from '../workspaceReducer'

describe('Phase 4A.1 Object creation factory, reducer, and Undo/Redo history', () => {
  it('creates valid, composition-centered layers for all 5 object types and passes animation document validation', () => {
    let state = initialWorkspaceState

    for (const objectType of CREATABLE_OBJECT_TYPES) {
      state = workspaceReducer(state, { type: 'CREATE_OBJECT', objectType })
    }

    const activeScene = getActiveScene(state)
    const createdLayers = activeScene.layers.slice(initialWorkspaceState.scenes[0].layers.length)
    expect(createdLayers).toHaveLength(5)

    const rectLayer = createdLayers[0]
    const circleLayer = createdLayers[1]
    const ellipseLayer = createdLayers[2]
    const lineLayer = createdLayers[3]
    const textLayer = createdLayers[4]

    expect(rectLayer.animationObjectType).toBe('RECTANGLE')
    expect(rectLayer.geometry).toEqual({ width: 240, height: 140, cornerRadius: 12 })
    expect(rectLayer.transform.x).toBe(960)
    expect(rectLayer.transform.y).toBe(540)

    expect(circleLayer.animationObjectType).toBe('CIRCLE')
    expect(circleLayer.geometry).toEqual({ radius: 80 })

    expect(ellipseLayer.animationObjectType).toBe('ELLIPSE')
    expect(ellipseLayer.geometry).toEqual({ rx: 120, ry: 70 })

    expect(lineLayer.animationObjectType).toBe('LINE')
    expect(lineLayer.geometry).toEqual({ x1: -120, y1: 0, x2: 120, y2: 0 })
    expect(lineLayer.appearance.strokeWidth).toBeGreaterThan(0)

    expect(textLayer.animationObjectType).toBe('TEXT')
    expect(textLayer.typography?.content).toBe('New Text')
    expect(textLayer.typography?.fontSize).toBe(56)

    // Last created object should be selected and stale keyframe cleared
    expect(state.selectedLayerId).toBe(textLayer.id)
    expect(state.selectedKeyframe).toBeNull()

    // Non-active scenes must remain untouched
    expect(state.scenes[1]).toBe(initialWorkspaceState.scenes[1])

    const animationScene = workspaceSceneToAnimationScene(activeScene)
    const validation = validateAnimationDocument({
      id: 'doc-creation-test',
      schemaVersion: ANIMATION_SCHEMA_VERSION,
      name: 'Creation Validation Test',
      width: activeScene.width,
      height: activeScene.height,
      background: activeScene.background ?? '#0f131b',
      scenes: [animationScene],
    })
    expect(validation.valid).toBe(true)
    expect(validation.errors).toEqual([])

    const evaluated = evaluateSceneAtTime(animationScene, 0)
    expect(evaluated.objects.map((obj) => obj.id)).toContain(rectLayer.id)
    expect(evaluated.objects.map((obj) => obj.id)).toContain(textLayer.id)
  })

  it('generates unique sequential IDs and names when objects are created repeatedly or after gaps', () => {
    const baseScene = initialWorkspaceState.scenes[0]
    const first = createLayerForObjectType('RECTANGLE', baseScene)
    expect(first.id).toBe('obj-rect-1')
    expect(first.name).toBe('Rectangle 1')

    const second = createLayerForObjectType('RECTANGLE', {
      ...baseScene,
      layers: [...baseScene.layers, first],
    })
    expect(second.id).toBe('obj-rect-2')
    expect(second.name).toBe('Rectangle 2')

    // Even if first is removed while second remains, ID/name generation must not collide with second
    const third = createLayerForObjectType('RECTANGLE', {
      ...baseScene,
      layers: [...baseScene.layers, second],
    })
    expect(third.id).toBe('obj-rect-1')
    expect(third.id).not.toBe(second.id)
    expect(third.name).not.toBe(second.name)
  })

  it('clears stale selectedKeyframe and selects the newly created object', () => {
    const stateWithSelectedKf = {
      ...initialWorkspaceState,
      selectedKeyframe: {
        layerId: 'layer-main-title',
        property: 'position.y' as const,
        keyframeId: 'kf-main-title-py-0',
      },
    }

    const next = workspaceReducer(stateWithSelectedKf, {
      type: 'CREATE_OBJECT',
      objectType: 'CIRCLE',
    })
    expect(next.selectedLayerId).toBe('obj-circle-1')
    expect(next.selectedKeyframe).toBeNull()
  })

  it('tracks CREATE_OBJECT in Undo/Redo history and restores exact object identity and valid selection', () => {
    let history = createInitialHistoryState(initialWorkspaceState)
    const initialLayerCount = getActiveScene(history.present).layers.length

    history = workspaceHistoryReducer(history, {
      type: 'WORKSPACE_ACTION',
      action: { type: 'CREATE_OBJECT', objectType: 'ELLIPSE' },
    })

    const createdId = history.present.selectedLayerId
    expect(createdId).toBe('obj-ellipse-1')
    expect(getActiveScene(history.present).layers).toHaveLength(initialLayerCount + 1)
    expect(canUndoHistory(history)).toBe(true)
    expect(canRedoHistory(history)).toBe(false)

    const createdSnapshotLayer = findLayerById(
      getActiveScene(history.present).layers,
      createdId!,
    )
    expect(createdSnapshotLayer).not.toBeNull()

    // Edit created object
    history = workspaceHistoryReducer(history, {
      type: 'WORKSPACE_ACTION',
      action: {
        type: 'EDIT_ANIMATABLE_PROPERTY',
        layerId: createdId!,
        property: 'position.x',
        value: 1200,
      },
    })
    expect(
      findLayerById(getActiveScene(history.present).layers, createdId!)?.transform.x,
    ).toBe(1200)

    // Undo edit
    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(
      findLayerById(getActiveScene(history.present).layers, createdId!)?.transform.x,
    ).toBe(960)

    // Undo creation
    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(getActiveScene(history.present).layers).toHaveLength(initialLayerCount)
    expect(findLayerById(getActiveScene(history.present).layers, createdId!)).toBeNull()
    expect(history.present.selectedLayerId).toBe(initialWorkspaceState.selectedLayerId)
    expect(canRedoHistory(history)).toBe(true)

    // Redo creation -> restores exact ID & properties and selects it
    history = workspaceHistoryReducer(history, { type: 'REDO' })
    const restoredLayer = findLayerById(getActiveScene(history.present).layers, createdId!)
    expect(restoredLayer).not.toBeNull()
    expect(restoredLayer?.id).toBe(createdSnapshotLayer?.id)
    expect(restoredLayer?.geometry).toEqual(createdSnapshotLayer?.geometry)
    expect(history.present.selectedLayerId).toBe(createdId)

    // Redo edit -> restores property modification
    history = workspaceHistoryReducer(history, { type: 'REDO' })
    expect(
      findLayerById(getActiveScene(history.present).layers, createdId!)?.transform.x,
    ).toBe(1200)
  })

  it('commits any active Inspector transaction before CREATE_OBJECT so Undo steps stay separate', () => {
    let history = createInitialHistoryState(initialWorkspaceState)
    const targetId = initialWorkspaceState.selectedLayerId!

    history = workspaceHistoryReducer(history, {
      type: 'BEGIN_HISTORY_TRANSACTION',
      key: 'opacity-drag',
    })
    history = workspaceHistoryReducer(history, {
      type: 'WORKSPACE_ACTION',
      action: {
        type: 'EDIT_ANIMATABLE_PROPERTY',
        layerId: targetId,
        property: 'opacity',
        value: 45,
      },
    })

    // Trigger CREATE_OBJECT while transaction is still open
    history = workspaceHistoryReducer(history, {
      type: 'WORKSPACE_ACTION',
      action: { type: 'CREATE_OBJECT', objectType: 'LINE' },
    })

    expect(history.transaction).toBeNull()
    expect(history.past).toHaveLength(2)
    expect(history.present.selectedLayerId).toBe('obj-line-1')

    // First Undo removes created line, preserves opacity 45
    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(findLayerById(getActiveScene(history.present).layers, 'obj-line-1')).toBeNull()
    expect(
      findLayerById(getActiveScene(history.present).layers, targetId)?.transform.opacity,
    ).toBe(45)

    // Second Undo reverts opacity 45 back to 100
    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(
      findLayerById(getActiveScene(history.present).layers, targetId)?.transform.opacity,
    ).toBe(100)
  })
})
