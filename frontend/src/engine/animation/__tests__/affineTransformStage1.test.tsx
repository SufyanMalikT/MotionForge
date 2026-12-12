// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AnimationSvgRenderer } from '../../../components/animation/AnimationSvgRenderer'
import { initialWorkspaceState } from '../../../state/initialWorkspaceState'
import { findLayerById } from '../../../state/layerTree'
import {
  canUndoHistory,
  createInitialHistoryState,
  workspaceHistoryReducer,
} from '../../../state/workspaceHistory'
import { getActiveScene, workspaceReducer } from '../../../state/workspaceReducer'
import { ANIMATION_SCHEMA_VERSION, type EvaluatedAnimationObject } from '../../../types/animation'
import type { WorkspaceState } from '../../../types/workspace'
import { evaluateObjectAtTime, evaluateSceneAtTime } from '../evaluateAnimation'
import { cpuInstructionCycleDocument } from '../examples/cpuInstructionCycle'
import { upsertKeyframe, validatePropertyValue } from '../keyframeOperations'
import {
  MAX_SKEW_X_DEG,
  applyMatrixToPoint,
  composeAffineMatrix2D,
  computeObjectLocalBounds,
  createObjectLocalMatrix,
  decomposeAffineMatrix2D,
  getObjectWorldMatrix,
  multiplyMatrices2D,
  type AffineMatrix2D,
} from '../stageTransform'
import { validateAnimationDocument } from '../validation'
import {
  animationSceneToWorkspaceScene,
  workspaceSceneToAnimationScene,
} from '../workspaceAdapter'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function createSeededRng(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (1664525 * state + 1013904223) >>> 0
    return state / 0x100000000
  }
}

function expectMatricesClose(actual: AffineMatrix2D, expected: AffineMatrix2D, digits = 8) {
  for (let i = 0; i < 6; i += 1) {
    expect(Number.isFinite(actual[i])).toBe(true)
    expect(actual[i]).toBeCloseTo(expected[i], digits)
  }
}

describe('Phase 4B.1 Stage 1 — Affine Transform Engine', () => {
  describe('matrix composition & QR decomposition round-trip', () => {
    it('preserves all 6 affine components for deterministic transforms matching T·R·SkewX·S', () => {
      const cases = [
        { x: 0, y: 0, scaleX: 100, scaleY: 100, rotation: 0, skewX: 0 },
        { x: 960, y: 540, scaleX: 150, scaleY: 75, rotation: 35, skewX: 22.5 },
        { x: -320, y: 410, scaleX: 240, scaleY: 40, rotation: -127.5, skewX: -41.25 },
        { x: 100, y: 200, scaleX: 80, scaleY: 120, rotation: 90, skewX: 0 },
        { x: 50, y: 75, scaleX: 100, scaleY: 100, rotation: 180, skewX: 65 },
        { x: 12, y: -34, scaleX: 10, scaleY: 300, rotation: 15, skewX: 85 },
      ]

      for (const transform of cases) {
        const composed = composeAffineMatrix2D(transform)
        const decomposed = decomposeAffineMatrix2D(composed)
        const recomposed = composeAffineMatrix2D(decomposed)
        expectMatricesClose(recomposed, composed, 9)
        expect(decomposed.x).toBeCloseTo(transform.x, 9)
        expect(decomposed.y).toBeCloseTo(transform.y, 9)
      }
    })

    it('preserves all 6 affine components across 150 seeded random transforms', () => {
      const rand = createSeededRng(0x4b1a2026)

      for (let i = 0; i < 150; i += 1) {
        const signX = rand() < 0.35 ? -1 : 1
        const signY = rand() < 0.35 ? -1 : 1
        const transform = {
          x: (rand() - 0.5) * 4000,
          y: (rand() - 0.5) * 4000,
          scaleX: signX * (5 + rand() * 350),
          scaleY: signY * (5 + rand() * 350),
          rotation: (rand() - 0.5) * 360,
          skewX: (rand() - 0.5) * 150, // [-75, +75]
        }

        const composed = composeAffineMatrix2D(transform)
        const decomposed = decomposeAffineMatrix2D(composed)
        const recomposed = composeAffineMatrix2D(decomposed)

        expectMatricesClose(recomposed, composed, 7)
      }
    })

    it('handles negative scale and mirror transforms cleanly', () => {
      const mirrorCases = [
        { x: 400, y: 300, scaleX: -100, scaleY: 100, rotation: 0, skewX: 0 },
        { x: 400, y: 300, scaleX: 100, scaleY: -100, rotation: 0, skewX: 0 },
        { x: 400, y: 300, scaleX: -125, scaleY: 80, rotation: 28, skewX: 19 },
        { x: 400, y: 300, scaleX: 125, scaleY: -80, rotation: -42, skewX: -33 },
        { x: 400, y: 300, scaleX: -150, scaleY: -90, rotation: 60, skewX: 12 },
      ]

      for (const transform of mirrorCases) {
        const composed = composeAffineMatrix2D(transform)
        const decomposed = decomposeAffineMatrix2D(composed)
        const recomposed = composeAffineMatrix2D(decomposed)
        expectMatricesClose(recomposed, composed, 8)
        expect(Math.sign(recomposed[0] * recomposed[3] - recomposed[1] * recomposed[2])).toBe(
          Math.sign(transform.scaleX * transform.scaleY),
        )
      }
    })

    it('handles singular, rank-deficient, near-singular, and non-finite matrices without NaN or Infinity', () => {
      const degenerateMatrices: AffineMatrix2D[] = [
        [0, 0, 0, 0, 120, 240],
        [1.5, 0.5, 0, 0, 10, 20],
        [0, 0, -2, 1, 10, 20],
        [2, 1, 4, 2, 50, 60], // collinear columns -> det = 0
        [1, 0, 3, 1e-12, 70, 80], // near-singular below AFFINE_MATRIX_EPSILON
        [1, 0, 10, 1e-8, 70, 80], // extreme shear clamped safely
        [1e-12, 0, 0, 1e-12, 15, 25], // both columns below tolerance
        [Number.NaN, 0, 0, 1, 30, 40],
        [Number.POSITIVE_INFINITY, 1, 2, 3, Number.NaN, 50],
      ]

      for (const m of degenerateMatrices) {
        const decomposed = decomposeAffineMatrix2D(m)
        const values = [
          decomposed.x,
          decomposed.y,
          decomposed.scaleX,
          decomposed.scaleY,
          decomposed.rotation,
          decomposed.skewX,
        ]
        for (const v of values) {
          expect(Number.isFinite(v)).toBe(true)
        }
        expect(Math.abs(decomposed.skewX)).toBeLessThanOrEqual(MAX_SKEW_X_DEG)

        const recomposed = composeAffineMatrix2D(decomposed)
        for (const entry of recomposed) {
          expect(Number.isFinite(entry)).toBe(true)
        }
      }

      // Collapsed X with non-zero Y column should still reconstruct col2 exactly
      const collapsedX: AffineMatrix2D = [0, 0, 2, 0, 10, 20]
      expectMatricesClose(composeAffineMatrix2D(decomposeAffineMatrix2D(collapsedX)), collapsedX, 8)
    })
  })

  describe('non-uniform parent scale + rotated child stress tests', () => {
    it('preserves exact world matrix via skewX when reparenting rotated layers across non-uniformly scaled groups', () => {
      const baseScene = initialWorkspaceState.scenes[0]
      let state: WorkspaceState = {
        ...initialWorkspaceState,
        activeSceneId: 'scene-stress',
        selectedLayerId: 'rotated-child',
        selectedLayerIds: ['rotated-child'],
        currentTime: 0,
        currentFrame: 0,
        scenes: [
          {
            ...baseScene,
            id: 'scene-stress',
            layers: [
              {
                id: 'skew-parent-group',
                name: 'Non-Uniform Parent',
                kind: 'group' as const,
                parentId: null,
                visible: true,
                locked: false,
                expanded: true,
                timelineExpanded: false,
                trackColor: '#8d6e63',
                startFrame: 0,
                endFrame: 150,
                animationObjectType: 'GROUP' as const,
                transform: {
                  x: 960,
                  y: 540,
                  scaleX: 250,
                  scaleY: 60,
                  rotation: 18,
                  opacity: 100,
                },
                appearance: { fillColor: '#00000000', strokeColor: '#fff', strokeWidth: 0 },
                keyframeTracks: [],
              },
              {
                id: 'rotated-child',
                name: 'Rotated Child',
                kind: 'shape' as const,
                parentId: null,
                visible: true,
                locked: false,
                expanded: false,
                timelineExpanded: false,
                trackColor: '#4c78a8',
                startFrame: 0,
                endFrame: 150,
                animationObjectType: 'RECTANGLE' as const,
                geometry: { width: 180, height: 100, cornerRadius: 0 },
                transform: {
                  x: 1120,
                  y: 480,
                  scaleX: 120,
                  scaleY: 90,
                  rotation: 42,
                  opacity: 100,
                },
                appearance: { fillColor: '#4c78a8', strokeColor: '#fff', strokeWidth: 2 },
                keyframeTracks: [],
              },
            ],
          },
        ],
      }

      const evalBefore = evaluateSceneAtTime(
        workspaceSceneToAnimationScene(getActiveScene(state)),
        0,
      )
      const beforeById = new Map(evalBefore.objects.map((o) => [o.id, o]))
      const worldBefore = getObjectWorldMatrix(beforeById.get('rotated-child')!, beforeById)

      // Move rotated child inside non-uniformly scaled parent group -> must introduce skewX to preserve world matrix
      state = workspaceReducer(state, {
        type: 'REORDER_LAYER',
        sourceLayerId: 'rotated-child',
        targetLayerId: 'skew-parent-group',
        position: 'inside',
      })

      const reparentedLayer = findLayerById(getActiveScene(state).layers, 'rotated-child')!
      expect(reparentedLayer.parentId).toBe('skew-parent-group')
      expect(Math.abs(reparentedLayer.transform.skewX ?? 0)).toBeGreaterThan(1)

      const evalInside = evaluateSceneAtTime(
        workspaceSceneToAnimationScene(getActiveScene(state)),
        0,
      )
      const insideById = new Map(evalInside.objects.map((o) => [o.id, o]))
      const worldInside = getObjectWorldMatrix(insideById.get('rotated-child')!, insideById)
      expectMatricesClose(worldInside, worldBefore, 1)

      // Ungrouping preserves exact world matrix back at root with skewX canceled cleanly
      state = workspaceReducer(state, {
        type: 'UNGROUP_LAYER',
        layerId: 'skew-parent-group',
      })
      const ungroupedLayer = findLayerById(getActiveScene(state).layers, 'rotated-child')!
      expect(ungroupedLayer.parentId).toBeNull()
      expect(Math.abs(ungroupedLayer.transform.skewX ?? 0)).toBeLessThan(0.1)

      const evalAfterUngroup = evaluateSceneAtTime(
        workspaceSceneToAnimationScene(getActiveScene(state)),
        0,
      )
      const afterById = new Map(evalAfterUngroup.objects.map((o) => [o.id, o]))
      const worldAfterUngroup = getObjectWorldMatrix(afterById.get('rotated-child')!, afterById)
      expectMatricesClose(worldAfterUngroup, worldBefore, 1)
    })
  })

  describe('SVG transform rendering', () => {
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
    })

    it('omits skewX() when zero or undefined and emits T·R·SkewX·S order when non-zero', () => {
      act(() => {
        root.render(
          <AnimationSvgRenderer
            scene={{
              sceneId: 'svg-skew-test',
              time: 0,
              frame: 0,
              fps: 30,
              duration: 2,
              objects: [
                {
                  id: 'zero-skew-rect',
                  name: 'Zero Skew',
                  type: 'RECTANGLE',
                  parentId: null,
                  properties: {
                    position: { x: 200, y: 150 },
                    scale: { x: 150, y: 50 },
                    rotation: 25,
                    opacity: 100,
                    fill: '#1b2434',
                    stroke: '#5c7cfa',
                    strokeWidth: 2,
                    visible: true,
                    locked: false,
                    geometry: { width: 160, height: 100 },
                  },
                },
                {
                  id: 'skewed-rect',
                  name: 'Skewed Rect',
                  type: 'RECTANGLE',
                  parentId: null,
                  properties: {
                    position: { x: 600, y: 400 },
                    scale: { x: 120, y: 80 },
                    rotation: 15,
                    skewX: -20,
                    opacity: 100,
                    fill: '#3d9970',
                    stroke: '#ffffff',
                    strokeWidth: 2,
                    visible: true,
                    locked: false,
                    geometry: { width: 200, height: 100 },
                  },
                },
              ],
            }}
            width={1920}
            height={1080}
            selectedObjectId="skewed-rect"
          />,
        )
      })

      const zeroSkewEl = container.querySelector('g[data-object-id="zero-skew-rect"]')
      expect(zeroSkewEl?.getAttribute('transform')).toBe('translate(200 150) rotate(25) scale(1.5 0.5)')

      const skewedEl = container.querySelector('g[data-object-id="skewed-rect"]')
      expect(skewedEl?.getAttribute('transform')).toBe(
        'translate(600 400) rotate(15) skewX(-20) scale(1.2 0.8)',
      )

      // Selection overlay polygon matches exact world matrix corners with skewX
      const polygon = container.querySelector('g[data-role="selection-overlay"] polygon')
      const points = polygon?.getAttribute('points') ?? ''
      const m = composeAffineMatrix2D({
        x: 600,
        y: 400,
        scaleX: 120,
        scaleY: 80,
        rotation: 15,
        skewX: -20,
      })
      const nw = applyMatrixToPoint(m, { x: -100, y: -50 })
      const se = applyMatrixToPoint(m, { x: 100, y: 50 })
      expect(points).toContain(`${nw.x},${nw.y}`)
      expect(points).toContain(`${se.x},${se.y}`)
    })
  })

  describe('GROUP local bounds with rotated and skewed children', () => {
    it('computes GROUP local bounds covering all transformed corners of rotated, skewed, and negative-scaled children', () => {
      const groupObj: EvaluatedAnimationObject = {
        id: 'g1',
        name: 'Group',
        type: 'GROUP',
        parentId: null,
        properties: {
          position: { x: 960, y: 540 },
          scale: { x: 100, y: 100 },
          rotation: 0,
          skewX: 0,
          opacity: 100,
          fill: '#00000000',
          stroke: '#000000',
          strokeWidth: 0,
          visible: true,
          locked: false,
        },
      }
      const rotatedChild: EvaluatedAnimationObject = {
        id: 'c1',
        name: 'Rotated Narrow Bar',
        type: 'RECTANGLE',
        parentId: 'g1',
        properties: {
          position: { x: 0, y: 0 },
          scale: { x: 100, y: 100 },
          rotation: 90,
          skewX: 30,
          opacity: 100,
          fill: '#ffffff',
          stroke: '#000000',
          strokeWidth: 0,
          visible: true,
          locked: false,
          geometry: { width: 200, height: 20 },
        },
      }
      const flippedLeftText: EvaluatedAnimationObject = {
        id: 'c2',
        name: 'Flipped Left Text',
        type: 'TEXT',
        parentId: 'g1',
        properties: {
          position: { x: 100, y: 0 },
          scale: { x: -100, y: 100 },
          rotation: 0,
          skewX: 0,
          opacity: 100,
          fill: '#ffffff',
          stroke: '#000000',
          strokeWidth: 0,
          visible: true,
          locked: false,
          text: {
            content: 'AB',
            fontFamily: 'Segoe UI',
            fontSize: 40,
            fontWeight: 400,
            letterSpacing: 0,
            align: 'left',
          },
        },
      }

      const childrenMap = new Map<string | null, EvaluatedAnimationObject[]>([
        ['g1', [rotatedChild, flippedLeftText]],
      ])
      const groupBox = computeObjectLocalBounds(groupObj, childrenMap)

      // Rotated 90° + skewed 30° rectangle (200x20) has height extending ±100 in Y!
      // Verify every transformed child corner fits inside groupBox (minus the 10px padding)
      const c1Mat = createObjectLocalMatrix(rotatedChild)
      const c1Corners = [
        applyMatrixToPoint(c1Mat, { x: -100, y: -10 }),
        applyMatrixToPoint(c1Mat, { x: 100, y: -10 }),
        applyMatrixToPoint(c1Mat, { x: 100, y: 10 }),
        applyMatrixToPoint(c1Mat, { x: -100, y: 10 }),
      ]
      for (const pt of c1Corners) {
        expect(pt.x).toBeGreaterThanOrEqual(groupBox.x)
        expect(pt.x).toBeLessThanOrEqual(groupBox.x + groupBox.width)
        expect(pt.y).toBeGreaterThanOrEqual(groupBox.y)
        expect(pt.y).toBeLessThanOrEqual(groupBox.y + groupBox.height)
      }

      // Flipped left-aligned text at x=100 extends leftward into [-20, 100]
      expect(groupBox.x).toBeLessThanOrEqual(-20 - 10 + 1e-6)
    })
  })

  describe('Backward compatibility, skewX keyframes, and Undo/Redo history equality', () => {
    it('evaluates missing skewX as 0 and validates existing schemaVersion=1 documents unchanged', () => {
      expect(cpuInstructionCycleDocument.schemaVersion).toBe(ANIMATION_SCHEMA_VERSION)
      expect(validateAnimationDocument(cpuInstructionCycleDocument)).toEqual({
        valid: true,
        errors: [],
      })

      const evalCpu = evaluateSceneAtTime(cpuInstructionCycleDocument.scenes[0], 1.5)
      for (const obj of evalCpu.objects) {
        expect(obj.properties.skewX).toBe(0)
      }

      // Initial workspace state adapts without adding spurious skewX values
      const wsAnim = workspaceSceneToAnimationScene(initialWorkspaceState.scenes[0])
      expect(wsAnim.objects.every((o) => o.initialProperties.skewX === undefined)).toBe(true)

      const roundTrippedWs = animationSceneToWorkspaceScene(wsAnim)
      expect(roundTrippedWs.layers.every((l) => l.transform.skewX === undefined)).toBe(true)
    })

    it('supports skewX animation keyframes, range validation, and treats undefined and 0 skewX equivalently in history', () => {
      expect(validatePropertyValue('RECTANGLE', 'skewX', 25)).toEqual({ ok: true, value: 25 })
      expect(validatePropertyValue('RECTANGLE', 'skewX', -MAX_SKEW_X_DEG)).toEqual({
        ok: true,
        value: -MAX_SKEW_X_DEG,
      })
      expect(validatePropertyValue('RECTANGLE', 'skewX', 90).ok).toBe(false)
      expect(validatePropertyValue('RECTANGLE', 'skewX', -95).ok).toBe(false)

      const baseObj = structuredClone(cpuInstructionCycleDocument.scenes[0].objects[2])
      const k1 = upsertKeyframe({
        object: baseObj,
        property: 'skewX',
        time: 0,
        value: -10,
        easing: 'LINEAR',
        sceneDuration: 6,
      })
      expect(k1.ok).toBe(true)
      if (!k1.ok) return

      const k2 = upsertKeyframe({
        object: k1.value.object,
        property: 'skewX',
        time: 2,
        value: 30,
        easing: 'LINEAR',
        sceneDuration: 6,
      })
      expect(k2.ok).toBe(true)
      if (!k2.ok) return

      expect(evaluateObjectAtTime(k2.value.object, 1).properties.skewX).toBeCloseTo(10, 6)

      const docWithSkew = structuredClone(cpuInstructionCycleDocument)
      docWithSkew.scenes[0].objects[2] = k2.value.object
      expect(validateAnimationDocument(docWithSkew).valid).toBe(true)

      // History equality: setting skewX from undefined -> 0 must not push a no-op undo entry
      let history = createInitialHistoryState(initialWorkspaceState)
      history = workspaceHistoryReducer(history, {
        type: 'WORKSPACE_ACTION',
        action: {
          type: 'EDIT_ANIMATABLE_PROPERTY',
          layerId: 'layer-shape-primary',
          property: 'skewX',
          value: 0,
        },
      })
      expect(canUndoHistory(history)).toBe(false)

      // Setting skewX to 24 records a clean undo/redo history step
      history = workspaceHistoryReducer(history, {
        type: 'WORKSPACE_ACTION',
        action: {
          type: 'EDIT_ANIMATABLE_PROPERTY',
          layerId: 'layer-shape-primary',
          property: 'skewX',
          value: 24,
        },
      })
      expect(canUndoHistory(history)).toBe(true)
      expect(
        findLayerById(getActiveScene(history.present).layers, 'layer-shape-primary')?.transform
          .skewX,
      ).toBe(24)

      history = workspaceHistoryReducer(history, { type: 'UNDO' })
      expect(
        findLayerById(getActiveScene(history.present).layers, 'layer-shape-primary')?.transform
          .skewX ?? 0,
      ).toBe(0)

      history = workspaceHistoryReducer(history, { type: 'REDO' })
      expect(
        findLayerById(getActiveScene(history.present).layers, 'layer-shape-primary')?.transform
          .skewX,
      ).toBe(24)

      // Fresh edit from undefined -> 24 -> UNDO restores undefined cleanly
      let directHistory = createInitialHistoryState(initialWorkspaceState)
      directHistory = workspaceHistoryReducer(directHistory, {
        type: 'WORKSPACE_ACTION',
        action: {
          type: 'EDIT_ANIMATABLE_PROPERTY',
          layerId: 'layer-shape-primary',
          property: 'skewX',
          value: 24,
        },
      })
      directHistory = workspaceHistoryReducer(directHistory, { type: 'UNDO' })
      expect(
        findLayerById(getActiveScene(directHistory.present).layers, 'layer-shape-primary')
          ?.transform.skewX,
      ).toBeUndefined()
    })
  })
})
