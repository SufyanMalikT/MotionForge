import { describe, expect, it } from 'vitest'
import { initialWorkspaceState } from '../initialWorkspaceState'
import { DUPLICATE_POSITION_OFFSET } from '../layerOperations'
import { findLayerById, flattenLayersInOrder } from '../layerTree'
import {
  canRedoHistory,
  canUndoHistory,
  createInitialHistoryState,
  workspaceHistoryReducer,
  type WorkspaceHistoryState,
} from '../workspaceHistory'
import { getActiveScene, workspaceReducer, type WorkspaceAction } from '../workspaceReducer'
import type { WorkspaceState } from '../../types/workspace'

function applyHistoryAction(
  history: WorkspaceHistoryState,
  action: WorkspaceAction,
): WorkspaceHistoryState {
  return workspaceHistoryReducer(history, { type: 'WORKSPACE_ACTION', action })
}

function createNestedChildrenSceneState(): WorkspaceState {
  const baseScene = initialWorkspaceState.scenes[0]
  return {
    ...initialWorkspaceState,
    activeSceneId: 'scene-nested',
    selectedLayerId: 'group-parent',
    selectedKeyframe: null,
    scenes: [
      {
        ...baseScene,
        id: 'scene-nested',
        name: 'Nested Tree Scene',
        layers: [
          {
            id: 'group-parent',
            name: 'Hero Group',
            kind: 'group',
            parentId: null,
            visible: true,
            locked: false,
            expanded: true,
            timelineExpanded: false,
            trackColor: '#8d6e63',
            startFrame: 0,
            endFrame: 150,
            transform: {
              x: 400,
              y: 300,
              scaleX: 100,
              scaleY: 100,
              rotation: 0,
              opacity: 100,
            },
            appearance: {
              fillColor: '#00000000',
              strokeColor: '#000000',
              strokeWidth: 0,
            },
            keyframeTracks: [],
            animationObjectType: 'GROUP',
            children: [
              {
                id: 'child-box',
                name: 'Inner Box',
                kind: 'shape',
                parentId: 'group-parent',
                visible: true,
                locked: false,
                expanded: false,
                timelineExpanded: true,
                trackColor: '#4c78a8',
                startFrame: 0,
                endFrame: 150,
                transform: {
                  x: 80,
                  y: 40,
                  scaleX: 100,
                  scaleY: 100,
                  rotation: 0,
                  opacity: 100,
                },
                appearance: {
                  fillColor: '#3b5bdb',
                  strokeColor: '#8aa5ff',
                  strokeWidth: 2,
                  cornerRadius: 8,
                },
                geometry: { width: 140, height: 90, cornerRadius: 8 },
                animationObjectType: 'RECTANGLE',
                animatedProperties: {
                  opacity: [
                    { id: 'kf-child-op-1', time: 0, value: 0, easing: 'LINEAR' },
                    { id: 'kf-child-op-2', time: 1, value: 100, easing: 'EASE_OUT' },
                  ],
                },
                keyframeTracks: [
                  {
                    id: 'kf-child-box-opacity',
                    property: 'opacity',
                    label: 'Opacity',
                    frames: [0, 30],
                  },
                ],
              },
            ],
          },
          {
            id: 'unrelated-text',
            name: 'Caption',
            kind: 'text',
            parentId: null,
            visible: true,
            locked: false,
            expanded: false,
            timelineExpanded: false,
            trackColor: '#5c7cfa',
            startFrame: 0,
            endFrame: 150,
            transform: {
              x: 960,
              y: 800,
              scaleX: 100,
              scaleY: 100,
              rotation: 0,
              opacity: 100,
            },
            appearance: {
              fillColor: '#ffffff',
              strokeColor: '#000000',
              strokeWidth: 0,
            },
            typography: {
              content: 'Stay intact',
              fontFamily: 'Segoe UI',
              fontSize: 36,
              fontWeight: 500,
              letterSpacing: 0,
              align: 'center',
            },
            animationObjectType: 'TEXT',
            keyframeTracks: [],
            animatedProperties: {},
          },
        ],
      },
    ],
  }
}

describe('Phase 4A.3 Layer management reducer & history', () => {
  it('renames a layer cleanly, trims whitespace, rejects empty names, and preserves ID and animation data', () => {
    const cpuState = workspaceReducer(initialWorkspaceState, {
      type: 'SELECT_SCENE',
      sceneId: 'scene-cpu-cycle',
    })
    const beforeLayer = findLayerById(
      getActiveScene(cpuState).layers,
      'cpu-instruction-indicator',
    )!
    const beforeKeyframes = beforeLayer.animatedProperties?.['position.x']

    const renamed = workspaceReducer(cpuState, {
      type: 'RENAME_LAYER',
      layerId: 'cpu-instruction-indicator',
      name: '  Cycle Marker  ',
    })
    const afterLayer = findLayerById(
      getActiveScene(renamed).layers,
      'cpu-instruction-indicator',
    )!
    expect(afterLayer.id).toBe('cpu-instruction-indicator')
    expect(afterLayer.name).toBe('Cycle Marker')
    expect(afterLayer.animatedProperties?.['position.x']).toBe(beforeKeyframes)
    expect(afterLayer.appearance).toEqual(beforeLayer.appearance)

    // Empty or whitespace-only name is rejected without mutating state
    const emptyRejected = workspaceReducer(renamed, {
      type: 'RENAME_LAYER',
      layerId: 'cpu-instruction-indicator',
      name: '   ',
    })
    expect(emptyRejected).toBe(renamed)
    expect(
      findLayerById(getActiveScene(emptyRejected).layers, 'cpu-instruction-indicator')?.name,
    ).toBe('Cycle Marker')
  })

  it('duplicates an animated layer with unique IDs, independent deep-copied keyframes, and +24 offset', () => {
    const startState = workspaceReducer(initialWorkspaceState, {
      type: 'CREATE_OBJECT',
      objectType: 'RECTANGLE',
    })
    const originalId = startState.selectedLayerId!

    // Add animated keyframes to position.x and opacity on the original object
    let animatedState = workspaceReducer(startState, {
      type: 'UPSERT_KEYFRAME',
      layerId: originalId,
      property: 'position.x',
      time: 0,
      value: 960,
    })
    animatedState = workspaceReducer(animatedState, {
      type: 'UPSERT_KEYFRAME',
      layerId: originalId,
      property: 'position.x',
      time: 1,
      value: 1100,
    })
    animatedState = workspaceReducer(animatedState, {
      type: 'UPSERT_KEYFRAME',
      layerId: originalId,
      property: 'opacity',
      time: 0.5,
      value: 75,
    })

    const originalLayer = findLayerById(getActiveScene(animatedState).layers, originalId)!
    const duplicatedState = workspaceReducer(animatedState, {
      type: 'DUPLICATE_LAYER',
      layerId: originalId,
    })

    const dupId = duplicatedState.selectedLayerId!
    expect(dupId).not.toBe(originalId)
    expect(duplicatedState.selectedKeyframe).toBeNull()

    const scene = getActiveScene(duplicatedState)
    const dupLayer = findLayerById(scene.layers, dupId)!
    expect(dupLayer.name).toBe(`${originalLayer.name} Copy`)
    expect(dupLayer.animationObjectType).toBe('RECTANGLE')
    expect(dupLayer.transform.x).toBe(originalLayer.transform.x + DUPLICATE_POSITION_OFFSET)
    expect(dupLayer.transform.y).toBe(originalLayer.transform.y + DUPLICATE_POSITION_OFFSET)
    expect(dupLayer.geometry).toEqual(originalLayer.geometry)
    expect(dupLayer.geometry).not.toBe(originalLayer.geometry)

    // Keyframes must have unique IDs and offset position.x values
    const origPosTrack = originalLayer.animatedProperties!['position.x']!
    const dupPosTrack = dupLayer.animatedProperties!['position.x']!
    expect(dupPosTrack).toHaveLength(2)
    expect(dupPosTrack[0].id).not.toBe(origPosTrack[0].id)
    expect(dupPosTrack[1].id).not.toBe(origPosTrack[1].id)
    expect(dupPosTrack[0].value).toBe(960 + DUPLICATE_POSITION_OFFSET)
    expect(dupPosTrack[1].value).toBe(1100 + DUPLICATE_POSITION_OFFSET)
    expect(dupLayer.keyframeTracks.every((track) => track.id.includes(dupId))).toBe(true)

    // All scene layer IDs and keyframe IDs are globally unique
    const allIds = flattenLayersInOrder(scene.layers).map((l) => l.id)
    expect(new Set(allIds).size).toBe(allIds.length)
    const allKfIds = scene.layers.flatMap((layer) =>
      Object.values(layer.animatedProperties ?? {}).flatMap((t) =>
        Array.isArray(t) ? t.map((k) => k.id) : [],
      ),
    )
    expect(new Set(allKfIds).size).toBe(allKfIds.length)

    // Mutating duplicate's keyframe leaves original completely untouched
    const editedDup = workspaceReducer(duplicatedState, {
      type: 'UPDATE_KEYFRAME',
      layerId: dupId,
      property: 'opacity',
      keyframeId: dupLayer.animatedProperties!.opacity![0].id,
      patch: { value: 25 },
    })
    expect(
      findLayerById(getActiveScene(editedDup).layers, originalId)!.animatedProperties!.opacity![0]
        .value,
    ).toBe(75)
    expect(
      findLayerById(getActiveScene(editedDup).layers, dupId)!.animatedProperties!.opacity![0].value,
    ).toBe(25)

    // Duplicating original a second time produces a distinct "Copy 2"
    const secondDup = workspaceReducer(editedDup, {
      type: 'DUPLICATE_LAYER',
      layerId: originalId,
    })
    const secondLayer = findLayerById(
      getActiveScene(secondDup).layers,
      secondDup.selectedLayerId!,
    )!
    expect(secondLayer.id).not.toBe(dupId)
    expect(secondLayer.name).toBe(`${originalLayer.name} Copy 2`)
  })

  it('duplicates nested parent/child structures in both flat parentId groups and children trees', () => {
    // 1. Flat parentId group in Title Reveal (layer-decor-group + children)
    const flatDup = workspaceReducer(initialWorkspaceState, {
      type: 'DUPLICATE_LAYER',
      layerId: 'layer-decor-group',
    })
    const flatScene = getActiveScene(flatDup)
    const dupGroupId = flatDup.selectedLayerId!
    const dupGroup = findLayerById(flatScene.layers, dupGroupId)!
    expect(dupGroup.name).toBe('Decorative Elements Copy')
    expect(dupGroup.transform.x).toBe(
      findLayerById(flatScene.layers, 'layer-decor-group')!.transform.x +
        DUPLICATE_POSITION_OFFSET,
    )

    const clonedFlatChildren = flatScene.layers.filter((l) => l.parentId === dupGroupId)
    expect(clonedFlatChildren).toHaveLength(2)
    expect(clonedFlatChildren.map((c) => c.name)).toEqual(['Orbit Ring', 'Accent Rule'])
    // Child local offsets inside the duplicated group stay unchanged relative to group origin
    const origOrbit = findLayerById(flatScene.layers, 'layer-decor-orbit')!
    expect(clonedFlatChildren[0].transform.x).toBe(origOrbit.transform.x)

    // 2. Recursive children tree
    const treeState = createNestedChildrenSceneState()
    const treeDup = workspaceReducer(treeState, {
      type: 'DUPLICATE_LAYER',
      layerId: 'group-parent',
    })
    const treeScene = getActiveScene(treeDup)
    const dupTreeParent = findLayerById(treeScene.layers, treeDup.selectedLayerId!)!
    expect(dupTreeParent.name).toBe('Hero Group Copy')
    expect(dupTreeParent.children).toHaveLength(1)
    const dupTreeChild = dupTreeParent.children![0]
    expect(dupTreeChild.id).not.toBe('child-box')
    expect(dupTreeChild.parentId).toBe(dupTreeParent.id)
    expect(dupTreeChild.animatedProperties!.opacity![0].id).not.toBe('kf-child-op-1')
  })

  it('deletes nested objects safely, preserves unrelated layers, and blocks deleting locked layers', () => {
    // Locked backdrop in initialWorkspaceState cannot be deleted
    const lockedAttempt = workspaceReducer(initialWorkspaceState, {
      type: 'DELETE_LAYER',
      layerId: 'layer-background',
    })
    expect(lockedAttempt).toBe(initialWorkspaceState)
    expect(findLayerById(getActiveScene(lockedAttempt).layers, 'layer-background')).not.toBeNull()

    // Lock parent in nested tree -> child becomes effectively locked and cannot be deleted
    const treeState = createNestedChildrenSceneState()
    const lockedTree = workspaceReducer(treeState, {
      type: 'TOGGLE_LAYER_LOCKED',
      layerId: 'group-parent',
    })
    const deleteLockedChildAttempt = workspaceReducer(lockedTree, {
      type: 'DELETE_LAYER',
      layerId: 'child-box',
    })
    expect(deleteLockedChildAttempt).toBe(lockedTree)

    // Select child and delete unlocked parent -> parent + child removed, selection cleared, unrelated preserved
    const selectedChildState = workspaceReducer(treeState, {
      type: 'SELECT_KEYFRAME',
      selection: {
        layerId: 'child-box',
        property: 'opacity',
        keyframeId: 'kf-child-op-1',
      },
    })
    const afterDeleteParent = workspaceReducer(selectedChildState, {
      type: 'DELETE_LAYER',
      layerId: 'group-parent',
    })
    const remainingLayers = getActiveScene(afterDeleteParent).layers
    expect(findLayerById(remainingLayers, 'group-parent')).toBeNull()
    expect(findLayerById(remainingLayers, 'child-box')).toBeNull()
    expect(findLayerById(remainingLayers, 'unrelated-text')).not.toBeNull()
    expect(afterDeleteParent.selectedLayerId).toBeNull()
    expect(afterDeleteParent.selectedKeyframe).toBeNull()
  })

  it('integrates rename, duplicate, and delete cleanly with Phase 3D Undo/Redo history', () => {
    let history = createInitialHistoryState(initialWorkspaceState)
    expect(canUndoHistory(history)).toBe(false)

    // Empty rename creates no history step
    history = applyHistoryAction(history, {
      type: 'RENAME_LAYER',
      layerId: 'layer-main-title',
      name: '   ',
    })
    expect(canUndoHistory(history)).toBe(false)

    // Locked delete creates no history step
    history = applyHistoryAction(history, {
      type: 'DELETE_LAYER',
      layerId: 'layer-background',
    })
    expect(canUndoHistory(history)).toBe(false)

    // 1. Rename -> Undo -> Redo
    history = applyHistoryAction(history, {
      type: 'RENAME_LAYER',
      layerId: 'layer-main-title',
      name: 'Title Banner',
    })
    expect(canUndoHistory(history)).toBe(true)
    expect(findLayerById(getActiveScene(history.present).layers, 'layer-main-title')?.name).toBe(
      'Title Banner',
    )

    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(findLayerById(getActiveScene(history.present).layers, 'layer-main-title')?.name).toBe(
      'Main Title',
    )
    expect(canRedoHistory(history)).toBe(true)

    history = workspaceHistoryReducer(history, { type: 'REDO' })
    expect(findLayerById(getActiveScene(history.present).layers, 'layer-main-title')?.name).toBe(
      'Title Banner',
    )

    // 2. Duplicate -> Undo -> Redo
    history = applyHistoryAction(history, {
      type: 'DUPLICATE_LAYER',
      layerId: 'layer-main-title',
    })
    const dupId = history.present.selectedLayerId!
    expect(dupId).not.toBe('layer-main-title')
    expect(findLayerById(getActiveScene(history.present).layers, dupId)?.name).toBe(
      'Title Banner Copy',
    )

    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(findLayerById(getActiveScene(history.present).layers, dupId)).toBeNull()
    expect(history.present.selectedLayerId).toBe('layer-main-title')

    history = workspaceHistoryReducer(history, { type: 'REDO' })
    expect(findLayerById(getActiveScene(history.present).layers, dupId)).not.toBeNull()
    expect(history.present.selectedLayerId).toBe(dupId)

    // 3. Delete -> Undo -> Redo
    history = applyHistoryAction(history, {
      type: 'DELETE_LAYER',
      layerId: dupId,
    })
    expect(findLayerById(getActiveScene(history.present).layers, dupId)).toBeNull()
    expect(history.present.selectedLayerId).toBeNull()

    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(findLayerById(getActiveScene(history.present).layers, dupId)).not.toBeNull()
    expect(history.present.selectedLayerId).toBe(dupId)

    history = workspaceHistoryReducer(history, { type: 'REDO' })
    expect(findLayerById(getActiveScene(history.present).layers, dupId)).toBeNull()
    expect(history.present.selectedLayerId).toBeNull()
  })
})
