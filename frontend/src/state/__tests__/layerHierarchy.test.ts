import { describe, expect, it } from 'vitest'
import { evaluateObjectAtTime } from '../../engine/animation/evaluateAnimation'
import { getObjectWorldMatrix } from '../../engine/animation/stageTransform'
import { workspaceSceneToAnimationScene } from '../../engine/animation/workspaceAdapter'
import type { EvaluatedAnimationObject } from '../../types/animation'
import type { LayerItem, WorkspaceState } from '../../types/workspace'
import { initialWorkspaceState } from '../initialWorkspaceState'
import {
  canReorderLayer,
  collectAllDescendantIds,
  isGroupLayer,
  normalizeLayersToCanonicalFlat,
} from '../layerOperations'
import { findLayerById, flattenLayersInOrder } from '../layerTree'
import {
  canRedoHistory,
  canUndoHistory,
  createInitialHistoryState,
  workspaceHistoryReducer,
  type WorkspaceHistoryState,
} from '../workspaceHistory'
import { getActiveScene, workspaceReducer, type WorkspaceAction } from '../workspaceReducer'

function applyHistoryAction(
  history: WorkspaceHistoryState,
  action: WorkspaceAction,
): WorkspaceHistoryState {
  return workspaceHistoryReducer(history, { type: 'WORKSPACE_ACTION', action })
}

function evaluateWorkspaceSceneWorld(state: WorkspaceState): Map<string, {
  obj: EvaluatedAnimationObject
  worldMatrix: readonly [number, number, number, number, number, number]
  effectiveOpacity: number
}> {
  const scene = getActiveScene(state)
  const animScene = workspaceSceneToAnimationScene(scene)
  const evalMap = new Map<string, EvaluatedAnimationObject>()
  for (const obj of animScene.objects) {
    evalMap.set(obj.id, evaluateObjectAtTime(obj, state.currentTime))
  }

  const result = new Map<
    string,
    {
      obj: EvaluatedAnimationObject
      worldMatrix: readonly [number, number, number, number, number, number]
      effectiveOpacity: number
    }
  >()

  for (const [id, evalObj] of evalMap.entries()) {
    let opacity = evalObj.properties.opacity / 100
    let cursorId = evalObj.parentId
    const visited = new Set<string>([id])
    while (cursorId && !visited.has(cursorId)) {
      visited.add(cursorId)
      const parent = evalMap.get(cursorId)
      if (!parent) break
      opacity *= parent.properties.opacity / 100
      cursorId = parent.parentId
    }
    result.set(id, {
      obj: evalObj,
      worldMatrix: getObjectWorldMatrix(evalObj, evalMap),
      effectiveOpacity: opacity * 100,
    })
  }
  return result
}

function createDeepHierarchyTestState(): WorkspaceState {
  const baseScene = initialWorkspaceState.scenes[0]
  return {
    ...initialWorkspaceState,
    activeSceneId: 'scene-hierarchy',
    selectedLayerId: 'box-a',
    selectedLayerIds: ['box-a'],
    selectedKeyframe: null,
    currentTime: 0.5,
    currentFrame: 15,
    scenes: [
      {
        ...baseScene,
        id: 'scene-hierarchy',
        name: 'Hierarchy Test Scene',
        layers: [
          {
            id: 'bg-locked',
            name: 'Locked Backdrop',
            kind: 'backdrop',
            parentId: null,
            visible: true,
            locked: true,
            expanded: false,
            timelineExpanded: false,
            trackColor: '#3f4b5e',
            startFrame: 0,
            endFrame: 150,
            animationObjectType: 'RECTANGLE',
            geometry: { width: 1920, height: 1080, cornerRadius: 0 },
            transform: { x: 960, y: 540, scaleX: 100, scaleY: 100, rotation: 0, opacity: 100 },
            appearance: { fillColor: '#131822', strokeColor: '#000', strokeWidth: 0 },
            keyframeTracks: [],
          },
          {
            id: 'outer-group',
            name: 'Outer Group',
            kind: 'group',
            parentId: null,
            visible: true,
            locked: false,
            expanded: true,
            timelineExpanded: false,
            trackColor: '#8d6e63',
            startFrame: 0,
            endFrame: 150,
            animationObjectType: 'GROUP',
            transform: { x: 500, y: 400, scaleX: 150, scaleY: 150, rotation: 30, opacity: 80 },
            appearance: { fillColor: '#00000000', strokeColor: '#566785', strokeWidth: 0 },
            keyframeTracks: [],
            children: [
              {
                id: 'inner-group',
                name: 'Inner Group',
                kind: 'group',
                parentId: 'outer-group',
                visible: true,
                locked: false,
                expanded: true,
                timelineExpanded: false,
                trackColor: '#8d6e63',
                startFrame: 0,
                endFrame: 150,
                animationObjectType: 'GROUP',
                transform: { x: 80, y: -40, scaleX: 100, scaleY: 100, rotation: 15, opacity: 50 },
                appearance: { fillColor: '#00000000', strokeColor: '#566785', strokeWidth: 0 },
                keyframeTracks: [],
                children: [
                  {
                    id: 'nested-leaf',
                    name: 'Nested Leaf',
                    kind: 'shape',
                    parentId: 'inner-group',
                    visible: true,
                    locked: false,
                    expanded: false,
                    timelineExpanded: true,
                    trackColor: '#4c78a8',
                    startFrame: 0,
                    endFrame: 150,
                    animationObjectType: 'RECTANGLE',
                    geometry: { width: 120, height: 80, cornerRadius: 8 },
                    transform: { x: 60, y: 20, scaleX: 100, scaleY: 100, rotation: 10, opacity: 90 },
                    appearance: { fillColor: '#4c78a8', strokeColor: '#fff', strokeWidth: 2 },
                    animatedProperties: {
                      'position.x': [
                        { id: 'kf-nl-x-0', time: 0, value: 40, easing: 'LINEAR' },
                        { id: 'kf-nl-x-1', time: 1, value: 80, easing: 'LINEAR' },
                      ],
                    },
                    keyframeTracks: [
                      { id: 'track-nl-x', property: 'position.x', label: 'Position X', frames: [0, 30] },
                    ],
                  },
                ],
              },
            ],
          },
          {
            id: 'box-a',
            name: 'Box A',
            kind: 'shape',
            parentId: null,
            visible: true,
            locked: false,
            expanded: false,
            timelineExpanded: true,
            trackColor: '#4c78a8',
            startFrame: 0,
            endFrame: 150,
            animationObjectType: 'RECTANGLE',
            geometry: { width: 160, height: 100, cornerRadius: 8 },
            transform: { x: 800, y: 500, scaleX: 100, scaleY: 100, rotation: 0, opacity: 60 },
            appearance: { fillColor: '#4c78a8', strokeColor: '#fff', strokeWidth: 2 },
            animatedProperties: {
              'position.x': [
                { id: 'kf-a-x-0', time: 0, value: 700, easing: 'LINEAR' },
                { id: 'kf-a-x-1', time: 1, value: 900, easing: 'EASE_OUT' },
              ],
            },
            keyframeTracks: [
              { id: 'track-a-x', property: 'position.x', label: 'Position X', frames: [0, 30] },
            ],
          },
          {
            id: 'box-b',
            name: 'Box B',
            kind: 'shape',
            parentId: null,
            visible: true,
            locked: false,
            expanded: false,
            timelineExpanded: false,
            trackColor: '#5c7cfa',
            startFrame: 0,
            endFrame: 150,
            animationObjectType: 'CIRCLE',
            geometry: { radius: 60 },
            transform: { x: 1100, y: 620, scaleX: 100, scaleY: 100, rotation: 0, opacity: 80 },
            appearance: { fillColor: '#5c7cfa', strokeColor: '#fff', strokeWidth: 2 },
            animatedProperties: {},
            keyframeTracks: [],
          },
        ],
      },
      {
        ...baseScene,
        id: 'scene-secondary',
        name: 'Secondary Scene',
        layers: [
          {
            id: 'sec-rect',
            name: 'Secondary Rect',
            kind: 'shape',
            parentId: null,
            visible: true,
            locked: false,
            expanded: false,
            timelineExpanded: false,
            trackColor: '#4c78a8',
            startFrame: 0,
            endFrame: 150,
            animationObjectType: 'RECTANGLE',
            geometry: { width: 200, height: 120, cornerRadius: 4 },
            transform: { x: 960, y: 540, scaleX: 100, scaleY: 100, rotation: 0, opacity: 100 },
            appearance: { fillColor: '#4c78a8', strokeColor: '#fff', strokeWidth: 2 },
            keyframeTracks: [],
          },
        ],
      },
    ],
  }
}

describe('Phase 4A.4 Layer Reordering, Grouping & Hierarchy', () => {
  it('normalizes hybrid nested-children and flat parentId trees into canonical DFS pre-order', () => {
    const state = createDeepHierarchyTestState()
    const normalized = normalizeLayersToCanonicalFlat(getActiveScene(state).layers)

    expect(normalized.map((l) => l.id)).toEqual([
      'bg-locked',
      'outer-group',
      'inner-group',
      'nested-leaf',
      'box-a',
      'box-b',
    ])
    expect(normalized.every((l) => l.children === undefined)).toBe(true)
    expect(normalized.find((l) => l.id === 'inner-group')?.parentId).toBe('outer-group')
    expect(normalized.find((l) => l.id === 'nested-leaf')?.parentId).toBe('inner-group')
    expect(collectAllDescendantIds(normalized, 'outer-group')).toEqual(
      new Set(['inner-group', 'nested-leaf']),
    )
    expect(isGroupLayer(normalized.find((l) => l.id === 'outer-group')!)).toBe(true)
  })

  it('reorders layers before/after and inside groups while syncing animation scene paint order and preserving IDs/keyframes', () => {
    const start = createDeepHierarchyTestState()

    // Move Box B before Box A at root
    const reorderedRoot = workspaceReducer(start, {
      type: 'REORDER_LAYER',
      sourceLayerId: 'box-b',
      targetLayerId: 'box-a',
      position: 'before',
    })
    const rootOrder = getActiveScene(reorderedRoot).layers.map((l) => l.id)
    expect(rootOrder).toEqual([
      'bg-locked',
      'outer-group',
      'inner-group',
      'nested-leaf',
      'box-b',
      'box-a',
    ])
    expect(
      workspaceSceneToAnimationScene(getActiveScene(reorderedRoot)).objects.map((o) => o.id),
    ).toEqual(rootOrder)

    // Move Box A inside Outer Group -> preserves visual world transform & keyframes!
    const beforeMoveWorld = evaluateWorkspaceSceneWorld(reorderedRoot).get('box-a')!
    const movedInside = workspaceReducer(reorderedRoot, {
      type: 'REORDER_LAYER',
      sourceLayerId: 'box-a',
      targetLayerId: 'outer-group',
      position: 'inside',
    })
    const movedLayer = findLayerById(getActiveScene(movedInside).layers, 'box-a')!
    expect(movedLayer.id).toBe('box-a')
    expect(movedLayer.parentId).toBe('outer-group')
    expect(movedLayer.animatedProperties?.['position.x']).toHaveLength(2)

    const afterMoveWorld = evaluateWorkspaceSceneWorld(movedInside).get('box-a')!
    for (let i = 0; i < 6; i += 1) {
      expect(afterMoveWorld.worldMatrix[i]).toBeCloseTo(beforeMoveWorld.worldMatrix[i], 1)
    }
    expect(afterMoveWorld.effectiveOpacity).toBeCloseTo(beforeMoveWorld.effectiveOpacity, 1)

    // Move Box A back out to root after Outer Group
    const movedOut = workspaceReducer(movedInside, {
      type: 'REORDER_LAYER',
      sourceLayerId: 'box-a',
      targetLayerId: 'outer-group',
      position: 'after',
    })
    const outLayer = findLayerById(getActiveScene(movedOut).layers, 'box-a')!
    expect(outLayer.parentId).toBeNull()
    const afterOutWorld = evaluateWorkspaceSceneWorld(movedOut).get('box-a')!
    for (let i = 0; i < 6; i += 1) {
      expect(afterOutWorld.worldMatrix[i]).toBeCloseTo(beforeMoveWorld.worldMatrix[i], 0)
    }
  })

  it('rejects self-drops, ancestor-into-descendant cycles, locked drops, non-group inside drops, and no-op drops', () => {
    const start = createDeepHierarchyTestState()
    const layers = getActiveScene(start).layers

    // Self drop
    expect(canReorderLayer(layers, 'outer-group', 'outer-group', 'before')).toBe(false)
    // Ancestor into direct child / grandchild
    expect(canReorderLayer(layers, 'outer-group', 'inner-group', 'inside')).toBe(false)
    expect(canReorderLayer(layers, 'outer-group', 'nested-leaf', 'before')).toBe(false)
    // Locked layer cannot be dragged
    expect(canReorderLayer(layers, 'bg-locked', 'box-a', 'after')).toBe(false)
    // Cannot drop inside non-group
    expect(canReorderLayer(layers, 'box-a', 'box-b', 'inside')).toBe(false)
    // Locked group cannot accept inside drops
    const lockedOuter = workspaceReducer(start, {
      type: 'TOGGLE_LAYER_LOCKED',
      layerId: 'outer-group',
    })
    expect(
      canReorderLayer(getActiveScene(lockedOuter).layers, 'box-a', 'outer-group', 'inside'),
    ).toBe(false)
    // Locked parent also blocks dropping beside its child
    expect(
      canReorderLayer(getActiveScene(lockedOuter).layers, 'box-a', 'inner-group', 'after'),
    ).toBe(false)

    // Invalid action returns exact same state reference
    expect(
      workspaceReducer(start, {
        type: 'REORDER_LAYER',
        sourceLayerId: 'outer-group',
        targetLayerId: 'nested-leaf',
        position: 'after',
      }),
    ).toBe(start)

    // No-op drop (already normalized flat layer dropped directly in its exact same slot)
    const canonicalStart = {
      ...start,
      scenes: start.scenes.map((scene) =>
        scene.id === 'scene-hierarchy'
          ? { ...scene, layers: normalizeLayersToCanonicalFlat(scene.layers) }
          : scene,
      ),
    }
    expect(
      workspaceReducer(canonicalStart, {
        type: 'REORDER_LAYER',
        sourceLayerId: 'box-b',
        targetLayerId: 'box-a',
        position: 'after',
      }),
    ).toBe(canonicalStart)
  })

  it('groups single and multi-selected layers, preserves world transforms & keyframes, supports duplicating grouped subtrees, and skips locked/backdrop items', () => {
    const start = createDeepHierarchyTestState()
    const beforeWorldA = evaluateWorkspaceSceneWorld(start).get('box-a')!
    const beforeWorldB = evaluateWorkspaceSceneWorld(start).get('box-b')!

    // Include locked backdrop in request: locked/backdrop must be ignored safely
    const grouped = workspaceReducer(start, {
      type: 'GROUP_LAYERS',
      layerIds: ['bg-locked', 'box-a', 'box-b'],
    })

    const groupId = grouped.selectedLayerId!
    const scene = getActiveScene(grouped)
    const groupLayer = findLayerById(scene.layers, groupId)!
    expect(groupLayer.kind).toBe('group')
    expect(groupLayer.animationObjectType).toBe('GROUP')
    expect(groupLayer.name).toBe('Group 1')
    expect(groupLayer.parentId).toBeNull()
    expect(grouped.selectedLayerIds).toEqual([groupId])

    // Background remained ungrouped at root
    expect(findLayerById(scene.layers, 'bg-locked')!.parentId).toBeNull()

    // Children point to new group and preserve IDs + keyframes
    const childA = findLayerById(scene.layers, 'box-a')!
    const childB = findLayerById(scene.layers, 'box-b')!
    expect(childA.parentId).toBe(groupId)
    expect(childB.parentId).toBe(groupId)
    expect(childA.animatedProperties?.['position.x']).toHaveLength(2)

    // Group center = average of Box A (x=800 at t=0.5, y=500) and Box B (1100, 620) = (950, 560)
    expect(groupLayer.transform.x).toBe(950)
    expect(groupLayer.transform.y).toBe(560)
    // Children local coordinates shifted by (-950, -560) so world matrices remain identical!
    const afterWorldA = evaluateWorkspaceSceneWorld(grouped).get('box-a')!
    const afterWorldB = evaluateWorkspaceSceneWorld(grouped).get('box-b')!
    for (let i = 0; i < 6; i += 1) {
      expect(afterWorldA.worldMatrix[i]).toBeCloseTo(beforeWorldA.worldMatrix[i], 3)
      expect(afterWorldB.worldMatrix[i]).toBeCloseTo(beforeWorldB.worldMatrix[i], 3)
    }

    // Duplicating the newly created group duplicates the group + all children cleanly
    const duplicated = workspaceReducer(grouped, {
      type: 'DUPLICATE_LAYER',
      layerId: groupId,
    })
    const dupGroupId = duplicated.selectedLayerId!
    expect(dupGroupId).not.toBe(groupId)
    const dupScene = getActiveScene(duplicated)
    expect(dupScene.layers.filter((l) => l.parentId === dupGroupId)).toHaveLength(2)
  })

  it('ungroups nested rotated/scaled/translucent groups while preserving child IDs, keyframes, stacking slot, and visual world transforms', () => {
    const start = createDeepHierarchyTestState()
    const beforeLeafWorld = evaluateWorkspaceSceneWorld(start).get('nested-leaf')!
    const beforeInnerWorld = evaluateWorkspaceSceneWorld(start).get('inner-group')!

    // Lock-protected: locked group cannot be ungrouped
    const lockedOuter = workspaceReducer(start, {
      type: 'TOGGLE_LAYER_LOCKED',
      layerId: 'outer-group',
    })
    expect(
      workspaceReducer(lockedOuter, { type: 'UNGROUP_LAYER', layerId: 'outer-group' }),
    ).toBe(lockedOuter)

    // Ungroup Inner Group (moves Nested Leaf into Outer Group at Inner Group's slot)
    const ungroupedInner = workspaceReducer(start, {
      type: 'UNGROUP_LAYER',
      layerId: 'inner-group',
    })
    const sceneAfterInner = getActiveScene(ungroupedInner)
    expect(findLayerById(sceneAfterInner.layers, 'inner-group')).toBeNull()
    const promotedLeaf = findLayerById(sceneAfterInner.layers, 'nested-leaf')!
    expect(promotedLeaf.parentId).toBe('outer-group')
    expect(promotedLeaf.animatedProperties?.['position.x']).toHaveLength(2)
    expect(ungroupedInner.selectedLayerIds).toEqual(['nested-leaf'])

    const afterLeafWorld = evaluateWorkspaceSceneWorld(ungroupedInner).get('nested-leaf')!
    for (let i = 0; i < 6; i += 1) {
      expect(afterLeafWorld.worldMatrix[i]).toBeCloseTo(beforeLeafWorld.worldMatrix[i], 1)
    }
    expect(afterLeafWorld.effectiveOpacity).toBeCloseTo(beforeLeafWorld.effectiveOpacity, 1)

    // Check Inner Group before -> Ungroup Outer Group to root -> Inner Group stays parentless with intact world transform
    const ungroupedOuter = workspaceReducer(start, {
      type: 'UNGROUP_LAYER',
      layerId: 'outer-group',
    })
    const promotedInner = findLayerById(getActiveScene(ungroupedOuter).layers, 'inner-group')!
    expect(promotedInner.parentId).toBeNull()
    const afterInnerWorld = evaluateWorkspaceSceneWorld(ungroupedOuter).get('inner-group')!
    for (let i = 0; i < 6; i += 1) {
      expect(afterInnerWorld.worldMatrix[i]).toBeCloseTo(beforeInnerWorld.worldMatrix[i], 1)
    }
    expect(afterInnerWorld.effectiveOpacity).toBeCloseTo(beforeInnerWorld.effectiveOpacity, 1)

    // Verify scene switching preserves hierarchy in scene-hierarchy
    const switchedAway = workspaceReducer(ungroupedOuter, {
      type: 'SELECT_SCENE',
      sceneId: 'scene-secondary',
    })
    const switchedBack = workspaceReducer(switchedAway, {
      type: 'SELECT_SCENE',
      sceneId: 'scene-hierarchy',
    })
    expect(findLayerById(getActiveScene(switchedBack).layers, 'inner-group')?.parentId).toBeNull()
    expect(
      findLayerById(getActiveScene(switchedBack).layers, 'nested-leaf')?.parentId,
    ).toBe('inner-group')
  })

  it('integrates Reorder, Group, and Ungroup with Phase 3D Undo/Redo and avoids history entries on invalid drops', () => {
    let history = createInitialHistoryState(createDeepHierarchyTestState())
    expect(canUndoHistory(history)).toBe(false)

    // Invalid drop creates zero history steps
    history = applyHistoryAction(history, {
      type: 'REORDER_LAYER',
      sourceLayerId: 'outer-group',
      targetLayerId: 'nested-leaf',
      position: 'inside',
    })
    expect(canUndoHistory(history)).toBe(false)

    // 1. Reorder -> Undo -> Redo
    history = applyHistoryAction(history, {
      type: 'REORDER_LAYER',
      sourceLayerId: 'box-b',
      targetLayerId: 'box-a',
      position: 'before',
    })
    expect(canUndoHistory(history)).toBe(true)
    expect(getActiveScene(history.present).layers.map((l) => l.id).slice(-2)).toEqual([
      'box-b',
      'box-a',
    ])

    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(
      flattenLayersInOrder(getActiveScene(history.present).layers).map((l: LayerItem) => l.id).slice(-2),
    ).toEqual(['box-a', 'box-b'])
    expect(canRedoHistory(history)).toBe(true)

    history = workspaceHistoryReducer(history, { type: 'REDO' })
    expect(getActiveScene(history.present).layers.map((l) => l.id).slice(-2)).toEqual([
      'box-b',
      'box-a',
    ])

    // 2. Group -> Undo -> Redo
    history = applyHistoryAction(history, {
      type: 'GROUP_LAYERS',
      layerIds: ['box-a', 'box-b'],
    })
    const createdGroupId = history.present.selectedLayerId!
    expect(findLayerById(getActiveScene(history.present).layers, createdGroupId)).not.toBeNull()
    expect(findLayerById(getActiveScene(history.present).layers, 'box-a')?.parentId).toBe(
      createdGroupId,
    )

    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(findLayerById(getActiveScene(history.present).layers, createdGroupId)).toBeNull()
    expect(findLayerById(getActiveScene(history.present).layers, 'box-a')?.parentId).toBeNull()

    history = workspaceHistoryReducer(history, { type: 'REDO' })
    expect(findLayerById(getActiveScene(history.present).layers, createdGroupId)).not.toBeNull()
    expect(findLayerById(getActiveScene(history.present).layers, 'box-a')?.parentId).toBe(
      createdGroupId,
    )

    // 3. Ungroup -> Undo -> Redo
    history = applyHistoryAction(history, {
      type: 'UNGROUP_LAYER',
      layerId: createdGroupId,
    })
    expect(findLayerById(getActiveScene(history.present).layers, createdGroupId)).toBeNull()
    expect(findLayerById(getActiveScene(history.present).layers, 'box-a')?.parentId).toBeNull()

    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(findLayerById(getActiveScene(history.present).layers, createdGroupId)).not.toBeNull()
    expect(history.present.selectedLayerId).toBe(createdGroupId)

    history = workspaceHistoryReducer(history, { type: 'REDO' })
    expect(findLayerById(getActiveScene(history.present).layers, createdGroupId)).toBeNull()
    expect(history.present.selectedLayerIds).toEqual(['box-b', 'box-a'])
  })
})
