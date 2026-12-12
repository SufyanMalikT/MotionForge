// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkspaceLayout } from '../../../components/workspace/WorkspaceLayout'
import { StageViewport } from '../../../components/workspace/StageViewport'
import { WorkspaceProvider, useWorkspace } from '../../../state/workspaceContext'
import { initialWorkspaceState } from '../../../state/initialWorkspaceState'
import {
  groupLayersInSceneWithOutcome,
  reorderLayerInSceneWithOutcome,
  ungroupLayerInSceneWithOutcome,
} from '../../../state/layerOperations'
import { findLayerById, flattenLayersInOrder } from '../../../state/layerTree'
import {
  canRedoHistory,
  canUndoHistory,
  createInitialHistoryState,
  workspaceHistoryReducer,
  type WorkspaceHistoryState,
} from '../../../state/workspaceHistory'
import { getActiveScene, workspaceReducer, type WorkspaceAction } from '../../../state/workspaceReducer'
import type {
  AnimatableProperty,
  EasingType,
  EvaluatedAnimationObject,
  PropertyTrackMap,
} from '../../../types/animation'
import type { LayerItem, SceneItem, WorkspaceState } from '../../../types/workspace'
import { evaluateObjectAtTime } from '../evaluateAnimation'
import {
  applyMatrixToPoint,
  computeObjectLocalBounds,
  computeResizedTransform,
  getObjectWorldMatrix,
  multiplyMatrices2D,
  type StagePoint,
} from '../stageTransform'
import { buildTimelineSampleGrid, buildValidationTimestamps } from '../timelineReparenting'
import { workspaceSceneToAnimationScene } from '../workspaceAdapter'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function kf(id: string, time: number, value: number, easing: EasingType = 'LINEAR') {
  return { id, time, value, easing }
}

function makeGroupLayer(
  id: string,
  name: string,
  opts: {
    parentId?: string | null
    x?: number
    y?: number
    scaleX?: number
    scaleY?: number
    rotation?: number
    skewX?: number
    opacity?: number
    locked?: boolean
    visible?: boolean
    animatedProperties?: PropertyTrackMap
  } = {},
): LayerItem {
  return {
    id,
    name,
    kind: 'group',
    parentId: opts.parentId ?? null,
    visible: opts.visible ?? true,
    locked: opts.locked ?? false,
    expanded: true,
    timelineExpanded: false,
    trackColor: '#8d6e63',
    startFrame: 0,
    endFrame: 24,
    transform: {
      x: opts.x ?? 0,
      y: opts.y ?? 0,
      scaleX: opts.scaleX ?? 100,
      scaleY: opts.scaleY ?? 100,
      rotation: opts.rotation ?? 0,
      ...(opts.skewX !== undefined ? { skewX: opts.skewX } : {}),
      opacity: opts.opacity ?? 100,
    },
    appearance: {
      fillColor: '#00000000',
      strokeColor: '#566785',
      strokeWidth: 0,
    },
    keyframeTracks: [],
    animationObjectType: 'GROUP',
    animatedProperties: opts.animatedProperties ?? {},
  }
}

function makeRectLayer(
  id: string,
  name: string,
  opts: {
    parentId?: string | null
    x?: number
    y?: number
    scaleX?: number
    scaleY?: number
    rotation?: number
    skewX?: number
    opacity?: number
    width?: number
    height?: number
    fillColor?: string
    locked?: boolean
    visible?: boolean
    animatedProperties?: PropertyTrackMap
  } = {},
): LayerItem {
  return {
    id,
    name,
    kind: 'shape',
    parentId: opts.parentId ?? null,
    visible: opts.visible ?? true,
    locked: opts.locked ?? false,
    expanded: false,
    timelineExpanded: false,
    trackColor: '#4c8dff',
    startFrame: 0,
    endFrame: 24,
    transform: {
      x: opts.x ?? 0,
      y: opts.y ?? 0,
      scaleX: opts.scaleX ?? 100,
      scaleY: opts.scaleY ?? 100,
      rotation: opts.rotation ?? 0,
      ...(opts.skewX !== undefined ? { skewX: opts.skewX } : {}),
      opacity: opts.opacity ?? 100,
    },
    appearance: {
      fillColor: opts.fillColor ?? '#5c7cfa',
      strokeColor: '#ffffff',
      strokeWidth: 2,
    },
    geometry: {
      width: opts.width ?? 140,
      height: opts.height ?? 80,
    },
    keyframeTracks: [],
    animationObjectType: 'RECTANGLE',
    animatedProperties: opts.animatedProperties ?? {},
  }
}

function buildTestScene(layers: LayerItem[], durationFrames = 24, fps = 24): SceneItem {
  return {
    id: 'scene-stage2',
    name: 'Stage 2 Test Scene',
    durationFrames,
    fps,
    width: 1920,
    height: 1080,
    background: '#0f131b',
    layers,
  }
}

function buildTestState(scene: SceneItem, selectedLayerId: string | null = null): WorkspaceState {
  return {
    ...initialWorkspaceState,
    scenes: [scene],
    activeSceneId: scene.id,
    selectedLayerId,
    selectedLayerIds: selectedLayerId ? [selectedLayerId] : [],
    selectedKeyframe: null,
    currentTime: 0,
    currentFrame: 0,
    isPlaying: false,
    transformNotice: null,
  }
}

function applyHistory(history: WorkspaceHistoryState, action: WorkspaceAction): WorkspaceHistoryState {
  return workspaceHistoryReducer(history, { type: 'WORKSPACE_ACTION', action })
}

function snapshotWorldAndOpacity(
  scene: SceneItem,
  layerId: string,
  time: number,
): { corners: StagePoint[]; effectiveOpacity: number; evaluated: EvaluatedAnimationObject } {
  const animScene = workspaceSceneToAnimationScene(scene)
  const evalMap = new Map<string, EvaluatedAnimationObject>()
  const childrenByParent = new Map<string | null, EvaluatedAnimationObject[]>()

  for (const obj of animScene.objects) {
    const ev = evaluateObjectAtTime(obj, time)
    evalMap.set(obj.id, ev)
    const pKey = ev.parentId ?? null
    const bucket = childrenByParent.get(pKey)
    if (bucket) {
      bucket.push(ev)
    } else {
      childrenByParent.set(pKey, [ev])
    }
  }

  const target = evalMap.get(layerId)!
  const box = computeObjectLocalBounds(target, childrenByParent)
  const world = getObjectWorldMatrix(target, evalMap)
  const corners = [
    applyMatrixToPoint(world, { x: box.x, y: box.y }),
    applyMatrixToPoint(world, { x: box.x + box.width, y: box.y }),
    applyMatrixToPoint(world, { x: box.x + box.width, y: box.y + box.height }),
    applyMatrixToPoint(world, { x: box.x, y: box.y + box.height }),
  ]

  let opacityFactor = Math.max(0, Math.min(100, target.properties.opacity)) / 100
  let cursor = target.parentId
  const visited = new Set<string>([target.id])
  while (cursor && !visited.has(cursor)) {
    visited.add(cursor)
    const p = evalMap.get(cursor)
    if (!p) break
    opacityFactor *= Math.max(0, Math.min(100, p.properties.opacity)) / 100
    cursor = p.parentId
  }

  return {
    corners,
    effectiveOpacity: opacityFactor * 100,
    evaluated: target,
  }
}

function compareScenesAcrossTimeline(
  beforeScene: SceneItem,
  afterScene: SceneItem,
  layerId: string,
  extraTimes: readonly number[] = [],
): { maxFrameCornerErrorPx: number; maxMidpointCornerErrorPx: number; maxOpacityError: number } {
  const fps = Math.max(1, beforeScene.fps)
  const durationSec = beforeScene.durationFrames / fps
  const grid = buildTimelineSampleGrid(beforeScene.durationFrames, fps, durationSec, extraTimes)
  const midpointTimes = buildValidationTimestamps(grid).filter((t) => !grid.includes(t))

  let maxFrameCornerErrorPx = 0
  let maxMidpointCornerErrorPx = 0
  let maxOpacityError = 0

  for (const t of grid) {
    const before = snapshotWorldAndOpacity(beforeScene, layerId, t)
    const after = snapshotWorldAndOpacity(afterScene, layerId, t)
    for (let i = 0; i < 4; i += 1) {
      const dist = Math.hypot(
        after.corners[i].x - before.corners[i].x,
        after.corners[i].y - before.corners[i].y,
      )
      maxFrameCornerErrorPx = Math.max(maxFrameCornerErrorPx, dist)
    }
    maxOpacityError = Math.max(
      maxOpacityError,
      Math.abs(after.effectiveOpacity - before.effectiveOpacity),
    )
  }

  for (const t of midpointTimes) {
    const before = snapshotWorldAndOpacity(beforeScene, layerId, t)
    const after = snapshotWorldAndOpacity(afterScene, layerId, t)
    for (let i = 0; i < 4; i += 1) {
      const dist = Math.hypot(
        after.corners[i].x - before.corners[i].x,
        after.corners[i].y - before.corners[i].y,
      )
      maxMidpointCornerErrorPx = Math.max(maxMidpointCornerErrorPx, dist)
    }
    maxOpacityError = Math.max(
      maxOpacityError,
      Math.abs(after.effectiveOpacity - before.effectiveOpacity),
    )
  }

  return { maxFrameCornerErrorPx, maxMidpointCornerErrorPx, maxOpacityError }
}

function createPointerEvent(
  type: string,
  opts: { clientX?: number; clientY?: number; pointerId?: number; shiftKey?: boolean } = {},
): Event {
  const EventCtor = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent
  const evt = new EventCtor(type, {
    bubbles: true,
    cancelable: true,
    clientX: opts.clientX ?? 0,
    clientY: opts.clientY ?? 0,
    button: 0,
    shiftKey: opts.shiftKey ?? false,
  })
  Object.defineProperty(evt, 'pointerId', { value: opts.pointerId ?? 1 })
  Object.defineProperty(evt, 'pointerType', { value: 'mouse' })
  return evt
}

function mockSvgRect(svg: SVGSVGElement, rect = { left: 0, top: 0, width: 1920, height: 1080 }) {
  vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
    ...rect,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    x: rect.left,
    y: rect.top,
    toJSON: () => rect,
  } as DOMRect)
}

describe('Phase 4B.1 Stage 2 — Lossless Reparenting & Animated Ungrouping', () => {
  it('1. ungroups a static group using Mode A (exact), preserving original keyframes and easings', () => {
    const group = makeGroupLayer('grp-1', 'Static Group', {
      x: 500,
      y: 300,
      rotation: 30,
      scaleX: 120,
      scaleY: 120,
    })
    const child = makeRectLayer('rect-1', 'Animated Child', {
      parentId: 'grp-1',
      x: 50,
      y: -20,
      animatedProperties: {
        'position.x': [kf('kf-x0', 0, 50, 'EASE_IN_OUT'), kf('kf-x1', 1, 150, 'EASE_OUT')],
        rotation: [kf('kf-r0', 0, 10, 'EASE_IN'), kf('kf-r1', 1, 55, 'LINEAR')],
        fill: [
          { id: 'kf-fill-0', time: 0, value: '#ff0000', easing: 'LINEAR' },
          { id: 'kf-fill-1', time: 1, value: '#00ff00', easing: 'LINEAR' },
        ] as unknown as PropertyTrackMap['fill'],
      },
    })
    const scene = buildTestScene([group, child])

    const res = ungroupLayerInSceneWithOutcome(scene, 'grp-1', 0)
    expect(res.outcome.status).toBe('exact')
    expect(res.result).not.toBeNull()

    const promoted = findLayerById(res.result!.layers, 'rect-1')!
    expect(promoted.parentId).toBeNull()
    expect(promoted.animatedProperties?.['position.x']).toHaveLength(2)
    expect(promoted.animatedProperties?.rotation?.[0].id).toBe('kf-r0')
    expect(promoted.animatedProperties?.rotation?.[0].easing).toBe('EASE_IN')
    expect(promoted.animatedProperties?.fill).toHaveLength(2)

    const afterScene: SceneItem = { ...scene, layers: res.result!.layers }
    const dev = compareScenesAcrossTimeline(scene, afterScene, 'rect-1')
    expect(dev.maxFrameCornerErrorPx).toBeLessThan(0.01)
    expect(dev.maxMidpointCornerErrorPx).toBeLessThan(0.01)
  })

  it('2. ungroups an animated translation group into a static child using Mode A (exact)', () => {
    const group = makeGroupLayer('grp-move', 'Translating Group', {
      x: 200,
      y: 100,
      rotation: 20,
      animatedProperties: {
        'position.x': [kf('gx0', 0, 200, 'EASE_IN_OUT'), kf('gx1', 1, 800, 'EASE_IN_OUT')],
        'position.y': [kf('gy0', 0, 100, 'EASE_OUT'), kf('gy1', 1, 450, 'EASE_OUT')],
      },
    })
    const child = makeRectLayer('rect-static', 'Child Box', {
      parentId: 'grp-move',
      x: 60,
      y: -30,
      rotation: 15,
    })
    const scene = buildTestScene([group, child])

    const res = ungroupLayerInSceneWithOutcome(scene, 'grp-move', 0.5)
    expect(res.outcome.status).toBe('exact')
    expect(res.result).not.toBeNull()

    const promoted = findLayerById(res.result!.layers, 'rect-static')!
    expect(promoted.animatedProperties?.['position.x']).toHaveLength(2)
    expect(promoted.animatedProperties?.['position.x']?.[0].easing).toBe('EASE_IN_OUT')
    expect(promoted.animatedProperties?.['position.y']?.[0].easing).toBe('EASE_OUT')

    const dev = compareScenesAcrossTimeline(scene, { ...scene, layers: res.result!.layers }, 'rect-static')
    expect(dev.maxFrameCornerErrorPx).toBeLessThan(0.01)
    expect(dev.maxMidpointCornerErrorPx).toBeLessThan(0.01)
  })

  it('3 & 11 & 12. ungroups rotating + non-uniformly scaling animated groups accurately at every integer frame and midpoint', () => {
    const group = makeGroupLayer('grp-rot-scale', 'Spinning Squashing Group', {
      x: 960,
      y: 540,
      scaleX: 100,
      scaleY: 100,
      rotation: 0,
      animatedProperties: {
        'position.x': [kf('gx0', 0, 800, 'EASE_IN_OUT'), kf('gx1', 1, 1200, 'LINEAR')],
        rotation: [kf('gr0', 0, 0, 'EASE_IN_OUT'), kf('gr1', 1, 135, 'LINEAR')],
        'scale.x': [kf('gsx0', 0, 80, 'EASE_OUT'), kf('gsx1', 1, 180, 'LINEAR')],
        'scale.y': [kf('gsy0', 0, 140, 'EASE_IN'), kf('gsy1', 1, 60, 'LINEAR')],
      },
    })
    const child = makeRectLayer('rect-offset', 'Offset Child', {
      parentId: 'grp-rot-scale',
      x: 110,
      y: -65,
      scaleX: 110,
      scaleY: 90,
      rotation: 25,
    })
    const scene = buildTestScene([group, child], 24, 24)

    const res = ungroupLayerInSceneWithOutcome(scene, 'grp-rot-scale', 0)
    expect(res.outcome.status).toBe('sampled')
    expect(res.result).not.toBeNull()

    const promoted = findLayerById(res.result!.layers, 'rect-offset')!
    // Non-uniform animated parent scale induces animated skewX on rotated child!
    expect(promoted.animatedProperties?.skewX?.length ?? 0).toBeGreaterThan(2)

    const afterScene: SceneItem = { ...scene, layers: res.result!.layers }
    const dev = compareScenesAcrossTimeline(scene, afterScene, 'rect-offset')
    expect(dev.maxFrameCornerErrorPx).toBeLessThan(0.05)
    expect(dev.maxMidpointCornerErrorPx).toBeLessThan(5.0)
    expect(res.outcome.maxVisualDeviationPx).toBeCloseTo(
      Math.max(dev.maxFrameCornerErrorPx, dev.maxMidpointCornerErrorPx),
      1,
    )
  })

  it('4. preserves animated group opacity cleanly across exact (static child) and sampled (animated child)', () => {
    const groupStaticChild = makeGroupLayer('grp-op-1', 'Fading Group 1', {
      opacity: 100,
      animatedProperties: {
        opacity: [kf('go0', 0, 100, 'EASE_IN_OUT'), kf('go1', 1, 20, 'LINEAR')],
      },
    })
    const staticChild = makeRectLayer('c-static-op', 'Static Op Child', {
      parentId: 'grp-op-1',
      opacity: 80,
    })
    const animChild = makeRectLayer('c-anim-op', 'Anim Op Child', {
      parentId: 'grp-op-1',
      opacity: 40,
      animatedProperties: {
        opacity: [kf('co0', 0, 40, 'EASE_OUT'), kf('co1', 1, 100, 'LINEAR')],
      },
    })
    const scene = buildTestScene([groupStaticChild, staticChild, animChild])
    const res = ungroupLayerInSceneWithOutcome(scene, 'grp-op-1', 0)
    expect(res.outcome.status).toBe('sampled') // animChild triggers sampled overall
    expect(res.result).not.toBeNull()

    const afterScene: SceneItem = { ...scene, layers: res.result!.layers }
    const devStatic = compareScenesAcrossTimeline(scene, afterScene, 'c-static-op')
    const devAnim = compareScenesAcrossTimeline(scene, afterScene, 'c-anim-op')
    expect(devStatic.maxOpacityError).toBeLessThan(0.05)
    expect(devAnim.maxOpacityError).toBeLessThan(0.5)
  })

  it('5 & 6. preserves independently animated children with mixed easings and mismatched keyframe timestamps', () => {
    const group = makeGroupLayer('grp-mixed', 'Mixed Timing Group', {
      x: 400,
      y: 400,
      animatedProperties: {
        rotation: [kf('mr0', 0, 0, 'EASE_IN'), kf('mr1', 0.7, 95, 'STEP'), kf('mr2', 1, 130, 'LINEAR')],
        'scale.x': [kf('ms0', 0, 100, 'EASE_OUT'), kf('ms1', 1, 175, 'LINEAR')],
      },
    })
    const child = makeRectLayer('c-mixed', 'Mixed Child', {
      parentId: 'grp-mixed',
      x: 90,
      y: 40,
      rotation: -15,
      animatedProperties: {
        'position.x': [kf('cx0', 0, 90, 'EASE_IN_OUT'), kf('cx1', 0.55, 180, 'EASE_IN'), kf('cx2', 1, 40, 'LINEAR')],
        rotation: [kf('cr0', 0, -15, 'EASE_OUT'), kf('cr1', 1, 45, 'LINEAR')],
        opacity: [kf('cop0', 0, 90, 'STEP'), kf('cop1', 0.55, 50, 'LINEAR')],
      },
    })
    const scene = buildTestScene([group, child], 24, 24)
    const res = ungroupLayerInSceneWithOutcome(scene, 'grp-mixed', 0.25)
    expect(res.outcome.status).toBe('sampled')
    expect(res.result).not.toBeNull()

    const afterScene: SceneItem = { ...scene, layers: res.result!.layers }
    const dev = compareScenesAcrossTimeline(scene, afterScene, 'c-mixed', [0.55, 0.7])
    expect(dev.maxFrameCornerErrorPx).toBeLessThan(0.05)
    expect(dev.maxOpacityError).toBeLessThan(0.05)
  })

  it('7. preserves nested animated groups when ungrouping inner or outer sequentially', () => {
    const outer = makeGroupLayer('grp-outer', 'Outer Animated', {
      x: 900,
      y: 500,
      animatedProperties: {
        'position.x': [kf('ox0', 0, 900, 'LINEAR'), kf('ox1', 1, 1100, 'LINEAR')],
        rotation: [kf('or0', 0, 0, 'EASE_IN_OUT'), kf('or1', 1, 60, 'LINEAR')],
      },
    })
    const inner = makeGroupLayer('grp-inner', 'Inner Animated', {
      parentId: 'grp-outer',
      x: 120,
      y: -50,
      animatedProperties: {
        'scale.x': [kf('isx0', 0, 100, 'EASE_OUT'), kf('isx1', 1, 150, 'LINEAR')],
        rotation: [kf('ir0', 0, 10, 'LINEAR'), kf('ir1', 1, -70, 'LINEAR')],
      },
    })
    const grandChild = makeRectLayer('grandchild', 'Grandchild', {
      parentId: 'grp-inner',
      x: 60,
      y: 30,
      animatedProperties: {
        'position.y': [kf('gy0', 0, 30, 'EASE_IN'), kf('gy1', 1, -40, 'LINEAR')],
      },
    })

    const initialScene = buildTestScene([outer, inner, grandChild], 24, 24)

    // Step A: ungroup outer -> inner becomes top-level while retaining grandchild world trajectory
    const resOuter = ungroupLayerInSceneWithOutcome(initialScene, 'grp-outer', 0)
    expect(resOuter.result).not.toBeNull()
    const midScene: SceneItem = { ...initialScene, layers: resOuter.result!.layers }
    const devGrandMid = compareScenesAcrossTimeline(initialScene, midScene, 'grandchild')
    expect(devGrandMid.maxFrameCornerErrorPx).toBeLessThan(0.05)

    // Step B: ungroup inner -> grandchild becomes top-level retaining same world trajectory
    const resInner = ungroupLayerInSceneWithOutcome(midScene, 'grp-inner', 0)
    expect(resInner.result).not.toBeNull()
    const finalScene: SceneItem = { ...midScene, layers: resInner.result!.layers }
    const devGrandFinal = compareScenesAcrossTimeline(initialScene, finalScene, 'grandchild')
    expect(devGrandFinal.maxFrameCornerErrorPx).toBeLessThan(0.05)
    expect(devGrandFinal.maxMidpointCornerErrorPx).toBeLessThan(2.5)
  })

  it('8. reparents objects across differing animated parents (REORDER_LAYER & GROUP_LAYERS)', () => {
    const parentA = makeGroupLayer('grp-a', 'Animated Parent A', {
      x: 300,
      y: 250,
      animatedProperties: {
        'position.x': [kf('ax0', 0, 300, 'LINEAR'), kf('ax1', 1, 600, 'LINEAR')],
        rotation: [kf('ar0', 0, 0, 'LINEAR'), kf('ar1', 1, 90, 'LINEAR')],
      },
    })
    const mover = makeRectLayer('mover', 'Mover Rect', {
      parentId: 'grp-a',
      x: 80,
      y: 20,
      animatedProperties: {
        opacity: [kf('mop0', 0, 100, 'LINEAR'), kf('mop1', 1, 50, 'LINEAR')],
      },
    })
    const parentB = makeGroupLayer('grp-b', 'Animated Parent B', {
      x: 1000,
      y: 700,
      animatedProperties: {
        'position.y': [kf('by0', 0, 700, 'EASE_IN_OUT'), kf('by1', 1, 350, 'LINEAR')],
        'scale.x': [kf('bsx0', 0, 100, 'LINEAR'), kf('bsx1', 1, 160, 'LINEAR')],
        rotation: [kf('br0', 0, -20, 'LINEAR'), kf('br1', 1, 40, 'LINEAR')],
      },
    })
    const scene = buildTestScene([parentA, mover, parentB], 24, 24)

    const reorderRes = reorderLayerInSceneWithOutcome(scene, 'mover', 'grp-b', 'inside', 0)
    expect(reorderRes.outcome.status).toBe('sampled')
    expect(reorderRes.layers).not.toBeNull()
    const reorderedScene: SceneItem = { ...scene, layers: reorderRes.layers! }
    expect(findLayerById(reorderedScene.layers, 'mover')?.parentId).toBe('grp-b')

    const devReorder = compareScenesAcrossTimeline(scene, reorderedScene, 'mover')
    expect(devReorder.maxFrameCornerErrorPx).toBeLessThan(0.05)
    expect(devReorder.maxOpacityError).toBeLessThan(0.05)

    // Group mover inside grp-b -> new Group sits inside grp-b cleanly preserving timeline
    const siblingB = makeRectLayer('sib-b', 'Sibling B', {
      parentId: 'grp-b',
      x: -50,
      y: 40,
    })
    const sceneWithSib: SceneItem = {
      ...reorderedScene,
      layers: [...reorderedScene.layers, siblingB],
    }
    const groupRes = groupLayersInSceneWithOutcome(sceneWithSib, ['mover', 'sib-b'], 0, 'Inner Wrap')
    expect(groupRes.result).not.toBeNull()
    const groupedScene: SceneItem = { ...sceneWithSib, layers: groupRes.result!.layers }
    const devGroupMover = compareScenesAcrossTimeline(sceneWithSib, groupedScene, 'mover')
    const devGroupSib = compareScenesAcrossTimeline(sceneWithSib, groupedScene, 'sib-b')
    expect(devGroupMover.maxFrameCornerErrorPx).toBeLessThan(0.05)
    expect(devGroupSib.maxFrameCornerErrorPx).toBeLessThan(0.05)
  })

  it('9 & 13. blocks singular animated parent transforms safely with zero mutations and zero history entries', () => {
    const singularGroup = makeGroupLayer('grp-singular', 'Collapsing Group', {
      x: 500,
      y: 400,
      scaleX: 100,
      animatedProperties: {
        // Passes cleanly through 0 at frame 12 (t = 0.5)
        'scale.x': [kf('ssx0', 0, 100, 'LINEAR'), kf('ssx1', 0.5, 0, 'LINEAR'), kf('ssx2', 1, 100, 'LINEAR')],
      },
    })
    const child = makeRectLayer('child-safe', 'Protected Child', {
      parentId: 'grp-singular',
      x: 40,
      y: 20,
    })
    const scene = buildTestScene([singularGroup, child], 24, 24)
    const startState = buildTestState(scene, 'grp-singular')
    const history0 = createInitialHistoryState(startState)

    const history1 = applyHistory(history0, { type: 'UNGROUP_LAYER', layerId: 'grp-singular' })
    expect(history1.past).toHaveLength(0)
    expect(canUndoHistory(history1)).toBe(false)
    expect(getActiveScene(history1.present)).toBe(scene)
    expect(history1.present.transformNotice?.status).toBe('blocked')
    expect(history1.present.transformNotice?.operation).toBe('ungroup')
    expect(history1.present.transformNotice?.reason.toLowerCase()).toContain('singular')

    const nextDismissed = workspaceReducer(history1.present, { type: 'DISMISS_TRANSFORM_NOTICE' })
    expect(nextDismissed.transformNotice).toBeNull()
  })

  it('10. unwraps continuous rotations across ±180° / 360° without flip discontinuities at midpoints', () => {
    const spinningGroup = makeGroupLayer('grp-spin', 'Full Spin Group', {
      x: 960,
      y: 540,
      rotation: 0,
      animatedProperties: {
        // Spins 0° -> 380° (crosses +180° and +360°)
        rotation: [kf('spin0', 0, 0, 'LINEAR'), kf('spin1', 1, 380, 'LINEAR')],
      },
    })
    const offsetChild = makeRectLayer('spin-child', 'Spinning Child', {
      parentId: 'grp-spin',
      x: 140,
      y: 0,
      rotation: 10,
    })
    const scene = buildTestScene([spinningGroup, offsetChild], 24, 24)
    const res = ungroupLayerInSceneWithOutcome(scene, 'grp-spin', 0)
    expect(res.outcome.status).toBe('sampled')
    expect(res.result).not.toBeNull()

    const promoted = findLayerById(res.result!.layers, 'spin-child')!
    const rotTrack = promoted.animatedProperties?.rotation ?? []
    expect(rotTrack.length).toBeGreaterThan(20)
    // Angle must monotonically increase up past 360° instead of jumping -180 <-> +180
    for (let i = 1; i < rotTrack.length; i += 1) {
      const stepDelta = (rotTrack[i].value as number) - (rotTrack[i - 1].value as number)
      expect(stepDelta).toBeGreaterThan(0)
      expect(stepDelta).toBeLessThan(40)
    }
    expect(rotTrack[rotTrack.length - 1].value).toBeGreaterThan(360)

    const afterScene: SceneItem = { ...scene, layers: res.result!.layers }
    const dev = compareScenesAcrossTimeline(scene, afterScene, 'spin-child')
    expect(dev.maxFrameCornerErrorPx).toBeLessThan(0.05)
    expect(dev.maxMidpointCornerErrorPx).toBeLessThan(2.0)
  })

  it('13. supports Undo/Redo on sampled ungrouping and clears stale notice on Undo/Redo', () => {
    const group = makeGroupLayer('grp-hist', 'History Rotating Group', {
      x: 700,
      y: 400,
      animatedProperties: {
        rotation: [kf('hr0', 0, 0, 'EASE_IN_OUT'), kf('hr1', 1, 110, 'LINEAR')],
        'scale.x': [kf('hsx0', 0, 100, 'LINEAR'), kf('hsx1', 1, 150, 'LINEAR')],
      },
    })
    const child = makeRectLayer('child-hist', 'History Child', {
      parentId: 'grp-hist',
      x: 75,
      y: -35,
    })
    const scene = buildTestScene([group, child], 24, 24)
    const startState = buildTestState(scene, 'grp-hist')
    const h0 = createInitialHistoryState(startState)

    const h1 = applyHistory(h0, { type: 'UNGROUP_LAYER', layerId: 'grp-hist' })
    expect(h1.past).toHaveLength(1)
    expect(canUndoHistory(h1)).toBe(true)
    expect(h1.present.transformNotice?.status).toBe('sampled')
    expect(findLayerById(getActiveScene(h1.present).layers, 'grp-hist')).toBeNull()

    const hUndone = workspaceHistoryReducer(h1, { type: 'UNDO' })
    expect(canRedoHistory(hUndone)).toBe(true)
    expect(hUndone.present.transformNotice ?? null).toBeNull()
    expect(findLayerById(getActiveScene(hUndone.present).layers, 'grp-hist')).not.toBeNull()
    expect(findLayerById(getActiveScene(hUndone.present).layers, 'child-hist')?.parentId).toBe(
      'grp-hist',
    )

    const hRedone = workspaceHistoryReducer(hUndone, { type: 'REDO' })
    expect(findLayerById(getActiveScene(hRedone.present).layers, 'grp-hist')).toBeNull()
    const devRedo = compareScenesAcrossTimeline(scene, getActiveScene(hRedone.present), 'child-hist')
    expect(devRedo.maxFrameCornerErrorPx).toBeLessThan(0.05)
  })

  it('14. protects locked groups and unlocked groups containing locked children cleanly', () => {
    const unlockedGroupWithLockedChild = makeGroupLayer('grp-has-locked-child', 'Container', {
      x: 400,
      y: 300,
    })
    const lockedChild = makeRectLayer('locked-kid', 'Locked Kid', {
      parentId: 'grp-has-locked-child',
      locked: true,
      x: 50,
      y: 10,
    })
    const unlockedChild = makeRectLayer('unlocked-kid', 'Unlocked Kid', {
      parentId: 'grp-has-locked-child',
      x: -50,
      y: 10,
    })
    const scene = buildTestScene([unlockedGroupWithLockedChild, lockedChild, unlockedChild])
    const startState = buildTestState(scene, 'grp-has-locked-child')
    const h0 = createInitialHistoryState(startState)

    const outcomeRes = ungroupLayerInSceneWithOutcome(scene, 'grp-has-locked-child', 0)
    expect(outcomeRes.result).toBeNull()
    expect(outcomeRes.outcome.status).toBe('blocked')
    expect(outcomeRes.outcome.blockCode).toBe('locked-child')

    const hBlocked = applyHistory(h0, { type: 'UNGROUP_LAYER', layerId: 'grp-has-locked-child' })
    expect(hBlocked.past).toHaveLength(0)
    expect(getActiveScene(hBlocked.present)).toBe(scene)
    expect(hBlocked.present.transformNotice?.status).toBe('blocked')
    expect(hBlocked.present.transformNotice?.operation).toBe('ungroup')
  })

  it('15a. computeResizedTransform pins opposite anchor & matches pointer accurately for skewed, rotated, and mirrored objects', () => {
    const localBox = { x: -80, y: -50, width: 160, height: 100 }
    const initPos = { x: 600, y: 400 }
    const initScale = { x: -120, y: 80 }
    const rotationDeg = 28
    const skewXDeg = 32

    // Compute world/parent position of 'nw' anchor and desired new 'se' cursor target
    const evalFake: EvaluatedAnimationObject = {
      id: 'test',
      name: 'test',
      type: 'RECTANGLE',
      parentId: null,
      properties: {
        position: initPos,
        scale: initScale,
        rotation: rotationDeg,
        skewX: skewXDeg,
        opacity: 100,
        fill: '#ffffff',
        stroke: '#ffffff',
        strokeWidth: 1,
        visible: true,
        locked: false,
        geometry: { width: 160, height: 100 },
      },
    }
    const initMat = multiplyMatrices2D(
      [1, 0, 0, 1, 0, 0],
      [
        Math.cos((rotationDeg * Math.PI) / 180) * (initScale.x / 100),
        Math.sin((rotationDeg * Math.PI) / 180) * (initScale.x / 100),
        (initScale.y / 100) *
          (Math.cos((rotationDeg * Math.PI) / 180) * Math.tan((skewXDeg * Math.PI) / 180) -
            Math.sin((rotationDeg * Math.PI) / 180)),
        (initScale.y / 100) *
          (Math.sin((rotationDeg * Math.PI) / 180) * Math.tan((skewXDeg * Math.PI) / 180) +
            Math.cos((rotationDeg * Math.PI) / 180)),
        initPos.x,
        initPos.y,
      ],
    )
    const nwAnchorBefore = applyMatrixToPoint(initMat, { x: localBox.x, y: localBox.y })
    const seBefore = applyMatrixToPoint(initMat, {
      x: localBox.x + localBox.width,
      y: localBox.y + localBox.height,
    })

    // Pull 'se' outward along vector from 'nw' by factor 1.5
    const desiredPointer: StagePoint = {
      x: nwAnchorBefore.x + (seBefore.x - nwAnchorBefore.x) * 1.5,
      y: nwAnchorBefore.y + (seBefore.y - nwAnchorBefore.y) * 1.5,
    }

    const resized = computeResizedTransform({
      handle: 'se',
      objectType: evalFake.type,
      localBox,
      initialPosition: initPos,
      initialScale: initScale,
      rotationDeg,
      skewXDeg,
      pointerParent: desiredPointer,
      proportionalModifier: false,
      canEditScaleX: true,
      canEditScaleY: true,
      canEditPositionX: true,
      canEditPositionY: true,
    })

    expect(resized.scale.x).toBeCloseTo(-180, 1)
    expect(resized.scale.y).toBeCloseTo(120, 1)

    // Verify anchor remained pinned and SE handle moved directly onto desiredPointer
    const rotRad = (rotationDeg * Math.PI) / 180
    const tanSkew = Math.tan((skewXDeg * Math.PI) / 180)
    const sx = resized.scale.x / 100
    const sy = resized.scale.y / 100
    const afterMat = [
      Math.cos(rotRad) * sx,
      Math.sin(rotRad) * sx,
      sy * (Math.cos(rotRad) * tanSkew - Math.sin(rotRad)),
      sy * (Math.sin(rotRad) * tanSkew + Math.cos(rotRad)),
      resized.position.x,
      resized.position.y,
    ] as const
    const nwAnchorAfter = applyMatrixToPoint(afterMat, { x: localBox.x, y: localBox.y })
    const seAfter = applyMatrixToPoint(afterMat, {
      x: localBox.x + localBox.width,
      y: localBox.y + localBox.height,
    })

    expect(Math.hypot(nwAnchorAfter.x - nwAnchorBefore.x, nwAnchorAfter.y - nwAnchorBefore.y)).toBeLessThan(0.5)
    expect(Math.hypot(seAfter.x - desiredPointer.x, seAfter.y - desiredPointer.y)).toBeLessThan(0.5)
  })
})

describe('Phase 4B.1 Stage 2 — Stage UI Safety & Transform Notice Integration', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
    vi.restoreAllMocks()
  })

  it('15b. disables resize/rotate/move handles when parent is singular or child scale is zero, and surfaces dismissible notice', async () => {
    const singularParent = makeGroupLayer('grp-sing-ui', 'Singular Parent', {
      x: 960,
      y: 540,
      scaleX: 0,
      scaleY: 100,
    })
    const zeroChild = makeRectLayer('rect-sing-child', 'Inside Singular', {
      parentId: 'grp-sing-ui',
      x: 50,
      y: 20,
    })
    const standaloneZero = makeRectLayer('rect-zero-scale', 'Zero Scale Rect', {
      x: 400,
      y: 400,
      scaleX: 0,
      scaleY: 100,
    })

    const scene = buildTestScene([singularParent, zeroChild, standaloneZero], 24, 24)
    const initialTestState = buildTestState(scene, 'rect-sing-child')

    let dispatchHandle: ((a: WorkspaceAction) => void) | null = null
    function Harness() {
      const ctx = useWorkspace()
      dispatchHandle = ctx.dispatch
      return (
        <div>
          <StageViewport />
          <span data-testid="layer-count">{flattenLayersInOrder(ctx.activeScene.layers).length}</span>
          <span data-testid="selected-x">{findLayerById(ctx.activeScene.layers, 'rect-sing-child')?.transform.x}</span>
        </div>
      )
    }

    await act(async () => {
      root.render(
        <WorkspaceProvider initialState={initialTestState}>
          <Harness />
        </WorkspaceProvider>,
      )
      await Promise.resolve()
    })

    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg)

    // Inside singular parent: ALL handles disabled & pointer drag does not corrupt coordinates
    const seHandleSing = container.querySelector('[data-handle="se"]')!
    const rotHandleSing = container.querySelector('[data-handle="rotate"]')!
    expect(seHandleSing.getAttribute('data-disabled')).toBe('true')
    expect(rotHandleSing.getAttribute('data-disabled')).toBe('true')

    const rectGroup = container.querySelector('g[data-object-id="rect-sing-child"]')!
    act(() => {
      rectGroup.dispatchEvent(createPointerEvent('pointerdown', { clientX: 960, clientY: 540 }))
      svg.dispatchEvent(createPointerEvent('pointermove', { clientX: 1100, clientY: 640 }))
      svg.dispatchEvent(createPointerEvent('pointerup', { clientX: 1100, clientY: 640 }))
    })
    expect(container.querySelector('[data-testid="selected-x"]')?.textContent).toBe('50')

    // Zero-scale standalone object: resize handles disabled, rotate handle enabled
    act(() => {
      dispatchHandle!({ type: 'SELECT_LAYER', layerId: 'rect-zero-scale', mode: 'replace' })
    })
    expect(container.querySelector('[data-handle="se"]')?.getAttribute('data-disabled')).toBe('true')
    expect(container.querySelector('[data-handle="rotate"]')?.getAttribute('data-disabled')).toBeNull()

    // Blocked singular ungroup surfaces non-blocking notice banner & dismisses cleanly
    act(() => {
      dispatchHandle!({ type: 'UNGROUP_LAYER', layerId: 'grp-sing-ui' })
    })
    const notice = container.querySelector('[data-role="transform-notice"]')
    expect(notice).not.toBeNull()
    expect(notice?.getAttribute('data-status')).toBe('blocked')

    const closeBtn = container.querySelector<HTMLButtonElement>('.stage-transform-notice-close')!
    act(() => {
      closeBtn.click()
    })
    expect(container.querySelector('[data-role="transform-notice"]')).toBeNull()
  })

  it('15c. supports WorkspaceLayout smoke render and skewed handle drag inside skewed parent', async () => {
    const skewedChild = makeRectLayer('skewed-child', 'Skewed Child', {
      x: 960,
      y: 540,
      width: 200,
      height: 100,
      rotation: 0,
      skewX: 30,
    })
    const skewScene = buildTestScene([skewedChild], 24, 24)
    const skewState = buildTestState(skewScene, 'skewed-child')

    let latestScale = { x: 100, y: 100 }
    function SkewHarness() {
      const ctx = useWorkspace()
      const layer = findLayerById(ctx.activeScene.layers, 'skewed-child')
      if (layer) {
        latestScale = { x: layer.transform.scaleX, y: layer.transform.scaleY }
      }
      return <StageViewport />
    }

    await act(async () => {
      root.render(
        <WorkspaceProvider initialState={skewState}>
          <SkewHarness />
        </WorkspaceProvider>,
      )
      await Promise.resolve()
    })

    const svg = container.querySelector<SVGSVGElement>('svg.composition-svg')!
    mockSvgRect(svg)

    // With skewX=30°, width=200, height=100, center=(960, 540):
    // 'se' local=(100, 50) -> world=(960 + 100 + 50*tan(30°), 590) = (1088.87, 590)
    // 'nw' anchor local=(-100, -50) -> world=(960 - 100 - 50*tan(30°), 490) = (831.13, 490)
    // Doubling SE vector relative to NW moves pointer to (831.13 + 2*(1088.87-831.13), 490 + 2*100) = (1346.6, 690)
    const seHandle = container.querySelector('[data-handle="se"]')!
    expect(seHandle.getAttribute('data-disabled')).toBeNull()
    act(() => {
      seHandle.dispatchEvent(createPointerEvent('pointerdown', { clientX: 1088.87, clientY: 590 }))
      svg.dispatchEvent(createPointerEvent('pointermove', { clientX: 1346.6, clientY: 690 }))
      svg.dispatchEvent(createPointerEvent('pointerup', { clientX: 1346.6, clientY: 690 }))
    })

    expect(latestScale.x).toBeCloseTo(200, 0)
    expect(latestScale.y).toBeCloseTo(200, 0)

    await act(async () => {
      root.render(<WorkspaceLayout />)
      await Promise.resolve()
    })
    expect(container.querySelector('svg.composition-svg')).not.toBeNull()
  })
})
