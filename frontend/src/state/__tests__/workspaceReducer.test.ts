import { describe, expect, it } from 'vitest'
import { initialWorkspaceState } from '../initialWorkspaceState'
import {
  findLayerById,
  getLockingAncestor,
  isLayerEffectivelyLocked,
  isLayerEffectivelyVisible,
} from '../layerTree'
import { formatTimecode } from '../workspaceContext'
import { getActiveScene, workspaceReducer } from '../workspaceReducer'
import type { LayerItem, WorkspaceState } from '../../types/workspace'

function createNestedTreeState(): WorkspaceState {
  const grandchildText: LayerItem = {
    id: 'nested-grandchild-text',
    name: 'Nested Caption',
    kind: 'text',
    parentId: 'nested-child-group',
    visible: true,
    locked: false,
    expanded: false,
    timelineExpanded: false,
    trackColor: '#5c7cfa',
    startFrame: 0,
    endFrame: 90,
    transform: { x: 100, y: 200, scaleX: 100, scaleY: 100, rotation: 0, opacity: 100 },
    appearance: { fillColor: '#ffffff', strokeColor: '#000000', strokeWidth: 0 },
    typography: {
      content: 'Nested Label',
      fontFamily: 'Segoe UI',
      fontSize: 32,
      fontWeight: 500,
      letterSpacing: 0,
      align: 'left',
    },
    keyframeTracks: [
      { id: 'kf-nested', property: 'opacity', label: 'Opacity', frames: [0, 30] },
    ],
  }

  const siblingShape: LayerItem = {
    id: 'nested-sibling-shape',
    name: 'Sibling Badge',
    kind: 'shape',
    parentId: 'nested-child-group',
    visible: false,
    locked: true,
    expanded: false,
    timelineExpanded: false,
    trackColor: '#3d9970',
    startFrame: 0,
    endFrame: 90,
    transform: { x: 50, y: 50, scaleX: 100, scaleY: 100, rotation: 0, opacity: 80 },
    appearance: { fillColor: '#223344', strokeColor: '#6699cc', strokeWidth: 2, cornerRadius: 8 },
    keyframeTracks: [],
  }

  const childGroup: LayerItem = {
    id: 'nested-child-group',
    name: 'Child Group',
    kind: 'group',
    parentId: 'nested-root-group',
    visible: true,
    locked: false,
    expanded: true,
    timelineExpanded: false,
    trackColor: '#8d6e63',
    startFrame: 0,
    endFrame: 90,
    transform: { x: 0, y: 0, scaleX: 100, scaleY: 100, rotation: 0, opacity: 100 },
    appearance: { fillColor: '#000000', strokeColor: '#000000', strokeWidth: 0 },
    keyframeTracks: [],
    children: [grandchildText, siblingShape],
  }

  const rootGroup: LayerItem = {
    id: 'nested-root-group',
    name: 'Root Group',
    kind: 'group',
    parentId: null,
    visible: true,
    locked: false,
    expanded: true,
    timelineExpanded: false,
    trackColor: '#4c78a8',
    startFrame: 0,
    endFrame: 90,
    transform: { x: 0, y: 0, scaleX: 100, scaleY: 100, rotation: 0, opacity: 100 },
    appearance: { fillColor: '#000000', strokeColor: '#000000', strokeWidth: 0 },
    keyframeTracks: [],
    children: [childGroup],
  }

  return {
    ...initialWorkspaceState,
    activeSceneId: 'nested-scene',
    selectedLayerId: 'nested-root-group',
    scenes: [
      {
        id: 'nested-scene',
        name: 'Nested Hierarchy Test',
        durationFrames: 90,
        fps: 24,
        width: 1920,
        height: 1080,
        layers: [rootGroup],
      },
    ],
  }
}

describe('workspaceReducer & layerTree', () => {
  it('provides a valid initial workspace state', () => {
    expect(initialWorkspaceState.activeSceneId).toBe('scene-title-reveal')
    expect(initialWorkspaceState.selectedLayerId).toBe('layer-main-title')
    expect(initialWorkspaceState.isPlaying).toBe(false)
    expect(initialWorkspaceState.layoutPreset).toBe('standard')
    expect(initialWorkspaceState.scenes.length).toBeGreaterThanOrEqual(2)
  })

  it('switches scenes, resets playhead, stops playback, and selects first editable layer', () => {
    const playingState: WorkspaceState = {
      ...initialWorkspaceState,
      isPlaying: true,
      currentFrame: 48,
    }

    const next = workspaceReducer(playingState, {
      type: 'SELECT_SCENE',
      sceneId: 'scene-lower-third',
    })

    expect(next.activeSceneId).toBe('scene-lower-third')
    expect(next.currentFrame).toBe(0)
    expect(next.isPlaying).toBe(false)
    expect(next.selectedLayerId).toBe('lt-card')
  })

  it('ignores unknown scene IDs', () => {
    const next = workspaceReducer(initialWorkspaceState, {
      type: 'SELECT_SCENE',
      sceneId: 'does-not-exist',
    })
    expect(next).toBe(initialWorkspaceState)
  })

  it('selects top-level layers and clears selection', () => {
    const selected = workspaceReducer(initialWorkspaceState, {
      type: 'SELECT_LAYER',
      layerId: 'layer-shape-primary',
    })
    expect(selected.selectedLayerId).toBe('layer-shape-primary')

    const cleared = workspaceReducer(selected, {
      type: 'SELECT_LAYER',
      layerId: null,
    })
    expect(cleared.selectedLayerId).toBeNull()
  })

  it('selects deeply nested layers in children trees and parentId hierarchies', () => {
    const demoChildSelected = workspaceReducer(initialWorkspaceState, {
      type: 'SELECT_LAYER',
      layerId: 'layer-decor-orbit',
    })
    expect(demoChildSelected.selectedLayerId).toBe('layer-decor-orbit')

    const nestedState = createNestedTreeState()
    const nestedSelected = workspaceReducer(nestedState, {
      type: 'SELECT_LAYER',
      layerId: 'nested-grandchild-text',
    })
    expect(nestedSelected.selectedLayerId).toBe('nested-grandchild-text')
  })

  it('updates nested transform properties immutably without losing siblings', () => {
    const nestedState = createNestedTreeState()
    const originalRoot = nestedState.scenes[0].layers[0]
    const originalSibling = findLayerById(nestedState.scenes[0].layers, 'nested-sibling-shape')

    const updated = workspaceReducer(nestedState, {
      type: 'UPDATE_LAYER_TRANSFORM',
      layerId: 'nested-grandchild-text',
      patch: { x: 420, rotation: 15, opacity: 75 },
    })

    const updatedGrandchild = findLayerById(updated.scenes[0].layers, 'nested-grandchild-text')
    const updatedSibling = findLayerById(updated.scenes[0].layers, 'nested-sibling-shape')

    expect(updatedGrandchild?.transform.x).toBe(420)
    expect(updatedGrandchild?.transform.rotation).toBe(15)
    expect(updatedGrandchild?.transform.opacity).toBe(75)
    expect(updatedSibling).toBe(originalSibling)
    expect(originalRoot.children?.[0].children?.[0].transform.x).toBe(100)
  })

  it('updates nested appearance and typography properties immutably', () => {
    const nestedState = createNestedTreeState()

    const updatedAppearance = workspaceReducer(nestedState, {
      type: 'UPDATE_LAYER_APPEARANCE',
      layerId: 'nested-grandchild-text',
      patch: { fillColor: '#ffaa00', strokeColor: '#112233', strokeWidth: 2 },
    })

    const updated = workspaceReducer(updatedAppearance, {
      type: 'UPDATE_LAYER_TYPOGRAPHY',
      layerId: 'nested-grandchild-text',
      patch: { content: 'Updated Caption', fontSize: 48 },
    })

    const target = findLayerById(updated.scenes[0].layers, 'nested-grandchild-text')
    expect(target?.appearance.fillColor).toBe('#ffaa00')
    expect(target?.appearance.strokeWidth).toBe(2)
    expect(target?.typography?.content).toBe('Updated Caption')
    expect(target?.typography?.fontSize).toBe(48)
  })

  it('toggles layer visibility and enforces parent visibility without overwriting child flags', () => {
    const hiddenParentState = workspaceReducer(initialWorkspaceState, {
      type: 'TOGGLE_LAYER_VISIBLE',
      layerId: 'layer-decor-group',
    })

    const layers = getActiveScene(hiddenParentState).layers
    const parent = findLayerById(layers, 'layer-decor-group')
    const childOrbit = findLayerById(layers, 'layer-decor-orbit')

    expect(parent?.visible).toBe(false)
    expect(childOrbit?.visible).toBe(true)
    expect(isLayerEffectivelyVisible(layers, 'layer-decor-orbit')).toBe(false)

    // Showing parent restores childOrbit visibility, while keeping individually hidden nested siblings hidden
    const nestedState = createNestedTreeState()
    const nestedHiddenRoot = workspaceReducer(nestedState, {
      type: 'TOGGLE_LAYER_VISIBLE',
      layerId: 'nested-root-group',
    })
    expect(
      isLayerEffectivelyVisible(getActiveScene(nestedHiddenRoot).layers, 'nested-grandchild-text'),
    ).toBe(false)
    expect(
      isLayerEffectivelyVisible(getActiveScene(nestedHiddenRoot).layers, 'nested-sibling-shape'),
    ).toBe(false)

    const nestedShownRoot = workspaceReducer(nestedHiddenRoot, {
      type: 'TOGGLE_LAYER_VISIBLE',
      layerId: 'nested-root-group',
    })
    const restoredLayers = getActiveScene(nestedShownRoot).layers
    expect(isLayerEffectivelyVisible(restoredLayers, 'nested-grandchild-text')).toBe(true)
    expect(isLayerEffectivelyVisible(restoredLayers, 'nested-sibling-shape')).toBe(false)
    expect(findLayerById(restoredLayers, 'nested-sibling-shape')?.visible).toBe(false)
  })

  it('enforces parent locking on descendants while preserving child lock flags', () => {
    const lockedParentState = workspaceReducer(initialWorkspaceState, {
      type: 'TOGGLE_LAYER_LOCKED',
      layerId: 'layer-decor-group',
    })

    const lockedLayers = getActiveScene(lockedParentState).layers
    const childOrbit = findLayerById(lockedLayers, 'layer-decor-orbit')
    expect(childOrbit?.locked).toBe(false)
    expect(isLayerEffectivelyLocked(lockedLayers, 'layer-decor-orbit')).toBe(true)
    expect(getLockingAncestor(lockedLayers, 'layer-decor-orbit')?.id).toBe('layer-decor-group')

    // Editing descendant of locked parent must be rejected
    const attemptedEdit = workspaceReducer(lockedParentState, {
      type: 'UPDATE_LAYER_TRANSFORM',
      layerId: 'layer-decor-orbit',
      patch: { rotation: 90 },
    })
    expect(attemptedEdit).toBe(lockedParentState)

    // Deeply nested children tree: locking root locks grandchild, unlocking root restores grandchild
    // while keeping locked sibling locked
    const nestedState = createNestedTreeState()
    const lockedRoot = workspaceReducer(nestedState, {
      type: 'TOGGLE_LAYER_LOCKED',
      layerId: 'nested-root-group',
    })
    expect(
      isLayerEffectivelyLocked(getActiveScene(lockedRoot).layers, 'nested-grandchild-text'),
    ).toBe(true)
    expect(
      workspaceReducer(lockedRoot, {
        type: 'UPDATE_LAYER_APPEARANCE',
        layerId: 'nested-grandchild-text',
        patch: { fillColor: '#123456' },
      }),
    ).toBe(lockedRoot)

    const unlockedRoot = workspaceReducer(lockedRoot, {
      type: 'TOGGLE_LAYER_LOCKED',
      layerId: 'nested-root-group',
    })
    const unlockedLayers = getActiveScene(unlockedRoot).layers
    expect(isLayerEffectivelyLocked(unlockedLayers, 'nested-grandchild-text')).toBe(false)
    expect(isLayerEffectivelyLocked(unlockedLayers, 'nested-sibling-shape')).toBe(true)
    expect(findLayerById(unlockedLayers, 'nested-sibling-shape')?.locked).toBe(true)
  })

  it('toggles timeline track expansion and hierarchy expansion for nested layers', () => {
    const nestedState = createNestedTreeState()

    const toggledHierarchy = workspaceReducer(nestedState, {
      type: 'TOGGLE_LAYER_EXPANDED',
      layerId: 'nested-child-group',
    })
    expect(
      findLayerById(getActiveScene(toggledHierarchy).layers, 'nested-child-group')?.expanded,
    ).toBe(false)

    const toggledTimeline = workspaceReducer(nestedState, {
      type: 'TOGGLE_TIMELINE_TRACK_EXPANDED',
      layerId: 'nested-grandchild-text',
    })
    expect(
      findLayerById(getActiveScene(toggledTimeline).layers, 'nested-grandchild-text')
        ?.timelineExpanded,
    ).toBe(true)
  })

  it('scrubs, steps, and wraps playhead frames within active scene duration', () => {
    const scrubbed = workspaceReducer(initialWorkspaceState, {
      type: 'SET_CURRENT_FRAME',
      frame: 999,
    })
    expect(scrubbed.currentFrame).toBe(150)

    const clampedLow = workspaceReducer(scrubbed, {
      type: 'SET_CURRENT_FRAME',
      frame: -25,
    })
    expect(clampedLow.currentFrame).toBe(0)

    const stepped = workspaceReducer(
      { ...initialWorkspaceState, isPlaying: true, currentFrame: 10 },
      { type: 'STEP_FRAME', delta: 5 },
    )
    expect(stepped.currentFrame).toBe(15)
    expect(stepped.isPlaying).toBe(false)

    const atEndPlaying: WorkspaceState = {
      ...initialWorkspaceState,
      isPlaying: true,
      currentFrame: 150,
    }
    const wrapped = workspaceReducer(atEndPlaying, { type: 'TICK_PLAYHEAD' })
    expect(wrapped.currentFrame).toBe(0)
  })

  it('formats timecode consistently across frame rates', () => {
    expect(formatTimecode(0, 30)).toBe('00:00:00:00')
    expect(formatTimecode(36, 30)).toBe('00:00:01:06')
    expect(formatTimecode(1800, 30)).toBe('00:01:00:00')
    expect(formatTimecode(48, 24)).toBe('00:00:02:00')
  })

  it('updates timeline zoom and viewport zoom within expected bounds', () => {
    const zoomedIn = workspaceReducer(initialWorkspaceState, {
      type: 'SET_TIMELINE_ZOOM',
      zoom: 4,
    })
    expect(zoomedIn.timelineZoom).toBe(2.5)

    const zoomedOut = workspaceReducer(zoomedIn, {
      type: 'SET_TIMELINE_ZOOM',
      zoom: 0.1,
    })
    expect(zoomedOut.timelineZoom).toBe(0.5)

    const vpFixed = workspaceReducer(initialWorkspaceState, {
      type: 'SET_VIEWPORT_ZOOM',
      zoom: 100,
    })
    expect(vpFixed.viewportZoom).toBe(100)

    const vpFit = workspaceReducer(vpFixed, {
      type: 'SET_VIEWPORT_ZOOM',
      zoom: 'fit',
    })
    expect(vpFit.viewportZoom).toBe('fit')
  })

  it('toggles panels and applies workspace layout presets', () => {
    const leftCollapsed = workspaceReducer(initialWorkspaceState, { type: 'TOGGLE_LEFT_PANEL' })
    expect(leftCollapsed.leftPanelCollapsed).toBe(true)

    const rightCollapsed = workspaceReducer(leftCollapsed, { type: 'TOGGLE_RIGHT_PANEL' })
    expect(rightCollapsed.rightPanelCollapsed).toBe(true)

    const timelineCollapsed = workspaceReducer(rightCollapsed, { type: 'TOGGLE_TIMELINE_PANEL' })
    expect(timelineCollapsed.timelineCollapsed).toBe(true)

    const animationPreset = workspaceReducer(timelineCollapsed, {
      type: 'SET_LAYOUT_PRESET',
      preset: 'animation',
    })
    expect(animationPreset.layoutPreset).toBe('animation')
    expect(animationPreset.leftPanelCollapsed).toBe(false)
    expect(animationPreset.rightPanelCollapsed).toBe(true)
    expect(animationPreset.timelineCollapsed).toBe(false)

    const compactPreset = workspaceReducer(animationPreset, {
      type: 'SET_LAYOUT_PRESET',
      preset: 'compact',
    })
    expect(compactPreset.layoutPreset).toBe('compact')
    expect(compactPreset.leftPanelCollapsed).toBe(true)
    expect(compactPreset.rightPanelCollapsed).toBe(false)
    expect(compactPreset.timelineCollapsed).toBe(true)

    const standardPreset = workspaceReducer(compactPreset, {
      type: 'SET_LAYOUT_PRESET',
      preset: 'standard',
    })
    expect(standardPreset.layoutPreset).toBe('standard')
    expect(standardPreset.leftPanelCollapsed).toBe(false)
    expect(standardPreset.rightPanelCollapsed).toBe(false)
    expect(standardPreset.timelineCollapsed).toBe(false)
  })
})
