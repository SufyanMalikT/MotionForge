import { describe, expect, it } from 'vitest'
import { initialWorkspaceState } from '../../../state/initialWorkspaceState'
import { findLayerById } from '../../../state/layerTree'
import {
  canRedoHistory,
  canUndoHistory,
  createInitialHistoryState,
  workspaceHistoryReducer,
} from '../../../state/workspaceHistory'
import { getActiveScene } from '../../../state/workspaceReducer'
import {
  MIN_LINE_LENGTH_PX,
  MIN_VISUAL_SIZE_PX,
  applyMatrixToPoint,
  computeLineEndpointGeometry,
  computeResizedTransform,
  computeRotationAngleDegrees,
  getParentWorldMatrix,
  invertMatrix2D,
  screenToCompositionPoint,
} from '../stageTransform'
import { evaluateSceneAtTime } from '../evaluateAnimation'
import { workspaceSceneToAnimationScene } from '../workspaceAdapter'

describe('Phase 4A.2 Stage transform math and history transactions', () => {
  it('converts screen coordinates to composition coordinates across zoom, offset, and letterboxing', () => {
    // 50% zoom: 1920x1080 rendered inside 960x540 at (100, 60)
    const halfZoom = screenToCompositionPoint(
      580,
      330,
      { left: 100, top: 60, width: 960, height: 540 },
      1920,
      1080,
    )
    expect(halfZoom.x).toBeCloseTo(960, 5)
    expect(halfZoom.y).toBeCloseTo(540, 5)

    // 150% zoom: 1920x1080 rendered inside 2880x1620 at (-200, -100)
    const zoomed = screenToCompositionPoint(
      1240,
      710,
      { left: -200, top: -100, width: 2880, height: 1620 },
      1920,
      1080,
    )
    expect(zoomed.x).toBeCloseTo(960, 5)
    expect(zoomed.y).toBeCloseTo(540, 5)

    // Letterboxed container (preserveAspectRatio="xMidYMid meet"): 1200x600 hosting 16:9 (1066.67x600 centered at offsetX=66.67)
    const letterboxed = screenToCompositionPoint(
      600,
      300,
      { left: 0, top: 0, width: 1200, height: 600 },
      1920,
      1080,
    )
    expect(letterboxed.x).toBeCloseTo(960, 4)
    expect(letterboxed.y).toBeCloseTo(540, 4)
  })

  it('transforms composition points cleanly into grouped child parent space', () => {
    const animScene = workspaceSceneToAnimationScene(initialWorkspaceState.scenes[0])
    const evaluated = evaluateSceneAtTime(animScene, 1.2)
    const byId = new Map(evaluated.objects.map((o) => [o.id, o]))
    const orbit = byId.get('layer-decor-orbit')
    expect(orbit).toBeDefined()

    const parentMatrix = getParentWorldMatrix(orbit!, byId)
    const invParent = invertMatrix2D(parentMatrix)
    expect(invParent).not.toBeNull()

    // Orbit Ring's parent is layer-decor-group positioned at (960, 540)
    const parentPt = applyMatrixToPoint(invParent!, { x: 1060, y: 440 })
    expect(parentPt.x).toBeCloseTo(100, 4)
    expect(parentPt.y).toBeCloseTo(-100, 4)
  })

  it('computes anchored resizing, proportional Shift resizing, CIRCLE uniform constraint, minimum dimensions, and animated-axis locks', () => {
    const baseBox = { x: -120, y: -70, width: 240, height: 140 }

    // Drag East edge +60px -> West edge remains pinned at 840, center shifts +30 to 990, width becomes 300 (125%)
    const eastResize = computeResizedTransform({
      handle: 'e',
      objectType: 'RECTANGLE',
      localBox: baseBox,
      initialPosition: { x: 960, y: 540 },
      initialScale: { x: 100, y: 100 },
      rotationDeg: 0,
      pointerParent: { x: 1140, y: 540 },
      proportionalModifier: false,
      canEditScaleX: true,
      canEditScaleY: true,
      canEditPositionX: true,
      canEditPositionY: true,
    })
    expect(eastResize.scale.x).toBeCloseTo(125, 1)
    expect(eastResize.scale.y).toBeCloseTo(100, 1)
    expect(eastResize.position.x).toBeCloseTo(990, 1)
    expect(eastResize.position.y).toBeCloseTo(540, 1)

    // Shift proportional corner resize preserves aspect ratio (240 / 140)
    const proportionalResize = computeResizedTransform({
      handle: 'se',
      objectType: 'RECTANGLE',
      localBox: baseBox,
      initialPosition: { x: 960, y: 540 },
      initialScale: { x: 100, y: 100 },
      rotationDeg: 0,
      pointerParent: { x: 1320, y: 630 },
      proportionalModifier: true,
      canEditScaleX: true,
      canEditScaleY: true,
      canEditPositionX: true,
      canEditPositionY: true,
    })
    expect(proportionalResize.scale.x).toBeCloseTo(proportionalResize.scale.y, 1)

    // Minimum size clamp prevents negative or tiny zero-size collapse
    const clampedResize = computeResizedTransform({
      handle: 'se',
      objectType: 'RECTANGLE',
      localBox: baseBox,
      initialPosition: { x: 960, y: 540 },
      initialScale: { x: 100, y: 100 },
      rotationDeg: 0,
      pointerParent: { x: 700, y: 300 },
      proportionalModifier: false,
      canEditScaleX: true,
      canEditScaleY: true,
      canEditPositionX: true,
      canEditPositionY: true,
    })
    expect((clampedResize.scale.x / 100) * baseBox.width).toBeGreaterThanOrEqual(MIN_VISUAL_SIZE_PX - 0.2)
    expect((clampedResize.scale.y / 100) * baseBox.height).toBeGreaterThanOrEqual(MIN_VISUAL_SIZE_PX - 0.2)

    // CIRCLE stays strictly uniform even without Shift
    const circleResize = computeResizedTransform({
      handle: 'ne',
      objectType: 'CIRCLE',
      localBox: { x: -80, y: -80, width: 160, height: 160 },
      initialPosition: { x: 960, y: 540 },
      initialScale: { x: 100, y: 100 },
      rotationDeg: 0,
      pointerParent: { x: 1120, y: 430 },
      proportionalModifier: false,
      canEditScaleX: true,
      canEditScaleY: true,
      canEditPositionX: true,
      canEditPositionY: true,
    })
    expect(circleResize.scale.x).toBe(circleResize.scale.y)

    // Animated position lock scales symmetrically around center without moving position
    const lockedPosResize = computeResizedTransform({
      handle: 'e',
      objectType: 'RECTANGLE',
      localBox: baseBox,
      initialPosition: { x: 960, y: 540 },
      initialScale: { x: 100, y: 100 },
      rotationDeg: 0,
      pointerParent: { x: 1110, y: 540 },
      proportionalModifier: false,
      canEditScaleX: true,
      canEditScaleY: true,
      canEditPositionX: false,
      canEditPositionY: false,
    })
    expect(lockedPosResize.position).toEqual({ x: 960, y: 540 })
    expect(lockedPosResize.scale.x).toBeCloseTo(125, 1)
  })

  it('computes smooth rotation and 15-degree Shift snapping', () => {
    const smooth = computeRotationAngleDegrees(
      { x: 960, y: 540 },
      { x: 1060, y: 540 },
      { x: 960, y: 440 },
      0,
      false,
    )
    expect(smooth).toBeCloseTo(90, 1)

    const snapped = computeRotationAngleDegrees(
      { x: 960, y: 540 },
      { x: 1030, y: 460 },
      { x: 960, y: 440 },
      0,
      true,
    )
    expect(snapped % 15).toBe(0)
  })

  it('computes LINE endpoint coordinates, minimum line length, and 45-degree snapping', () => {
    const movedEnd = computeLineEndpointGeometry({
      handle: 'line-end',
      initialGeometry: { x1: -120, y1: 0, x2: 120, y2: 0 },
      pointerLocal: { x: 180, y: 50 },
      snapAngle: false,
    })
    expect(movedEnd).toEqual({ x1: -120, y1: 0, x2: 180, y2: 50 })

    // Minimum length clamp
    const tinyLine = computeLineEndpointGeometry({
      handle: 'line-end',
      initialGeometry: { x1: 0, y1: 0, x2: 100, y2: 0 },
      pointerLocal: { x: 2, y: 0 },
      snapAngle: false,
    })
    expect(Math.hypot((tinyLine.x2 ?? 0) - (tinyLine.x1 ?? 0), (tinyLine.y2 ?? 0) - (tinyLine.y1 ?? 0))).toBeGreaterThanOrEqual(
      MIN_LINE_LENGTH_PX - 0.1,
    )

    // Shift 45° snap
    const snappedLine = computeLineEndpointGeometry({
      handle: 'line-end',
      initialGeometry: { x1: 0, y1: 0, x2: 100, y2: 0 },
      pointerLocal: { x: 100, y: 95 },
      snapAngle: true,
    })
    expect(snappedLine.x2).toBeCloseTo(snappedLine.y2!, 0)
  })

  it('creates one history entry per stage transaction and restores baseline on CANCEL_HISTORY_TRANSACTION', () => {
    let history = createInitialHistoryState(initialWorkspaceState)
    history = workspaceHistoryReducer(history, {
      type: 'WORKSPACE_ACTION',
      action: { type: 'CREATE_OBJECT', objectType: 'LINE' },
    })
    const lineId = history.present.selectedLayerId!

    // Complete geometry transaction produces exactly 1 additional history step
    history = workspaceHistoryReducer(history, {
      type: 'BEGIN_HISTORY_TRANSACTION',
      key: 'line-drag',
    })
    history = workspaceHistoryReducer(history, {
      type: 'WORKSPACE_ACTION',
      action: { type: 'UPDATE_LAYER_GEOMETRY', layerId: lineId, patch: { x2: 150, y2: 20 } },
    })
    history = workspaceHistoryReducer(history, {
      type: 'WORKSPACE_ACTION',
      action: { type: 'UPDATE_LAYER_GEOMETRY', layerId: lineId, patch: { x2: 210, y2: 60 } },
    })
    history = workspaceHistoryReducer(history, {
      type: 'COMMIT_HISTORY_TRANSACTION',
      key: 'line-drag',
    })

    expect(history.past).toHaveLength(2)
    expect(findLayerById(getActiveScene(history.present).layers, lineId)?.geometry?.x2).toBe(210)

    // Undo reverts whole gesture
    history = workspaceHistoryReducer(history, { type: 'UNDO' })
    expect(findLayerById(getActiveScene(history.present).layers, lineId)?.geometry?.x2).toBe(120)
    expect(canRedoHistory(history)).toBe(true)

    // Redo restores final gesture endpoint
    history = workspaceHistoryReducer(history, { type: 'REDO' })
    expect(findLayerById(getActiveScene(history.present).layers, lineId)?.geometry?.x2).toBe(210)

    // Cancelled transaction restores baseline and leaves past/future unchanged
    const pastLenBeforeCancel = history.past.length
    history = workspaceHistoryReducer(history, {
      type: 'BEGIN_HISTORY_TRANSACTION',
      key: 'move-cancel',
    })
    history = workspaceHistoryReducer(history, {
      type: 'WORKSPACE_ACTION',
      action: {
        type: 'EDIT_ANIMATABLE_PROPERTIES',
        layerId: lineId,
        edits: [
          { property: 'position.x', value: 1400 },
          { property: 'position.y', value: 800 },
        ],
      },
    })
    expect(findLayerById(getActiveScene(history.present).layers, lineId)?.transform.x).toBe(1400)

    history = workspaceHistoryReducer(history, {
      type: 'CANCEL_HISTORY_TRANSACTION',
      key: 'move-cancel',
    })
    expect(findLayerById(getActiveScene(history.present).layers, lineId)?.transform.x).toBe(960)
    expect(findLayerById(getActiveScene(history.present).layers, lineId)?.transform.y).toBe(540)
    expect(history.past).toHaveLength(pastLenBeforeCancel)
    expect(canUndoHistory(history)).toBe(true)
  })
})
