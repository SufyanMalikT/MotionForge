import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { evaluateSceneAtTime } from '../../engine/animation/evaluateAnimation'
import {
  findKeyframeAtTime,
  getPropertyTrackKeyframes,
  hasAnimatedKeyframes,
} from '../../engine/animation/keyframeOperations'
import {
  IDENTITY_MATRIX_2D,
  applyMatrixToPoint,
  computeLineEndpointGeometry,
  computeObjectLocalBounds,
  computeResizedTransform,
  computeRotationAngleDegrees,
  createObjectLocalMatrix,
  getParentWorldMatrix,
  invertMatrix2D,
  roundToPrecision,
  screenToCompositionPoint,
  type AffineMatrix2D,
  type StageBox,
  type StagePoint,
  type StageTransformHandle,
} from '../../engine/animation/stageTransform'
import {
  workspaceLayerToAnimationObject,
  workspaceSceneToAnimationScene,
} from '../../engine/animation/workspaceAdapter'
import {
  findLayerById,
  flattenLayersInOrder,
  isLayerEffectivelyLocked,
} from '../../state/layerTree'
import { useWorkspace } from '../../state/workspaceContext'
import type {
  AnimatableProperty,
  AnimationGeometryProperties,
  AnimationObject,
  AnimationObjectType,
  EvaluatedAnimationObject,
  KeyframeValue,
} from '../../types/animation'
import {
  AnimationSvgRenderer,
  type SelectionTransformCapabilities,
} from '../animation/AnimationSvgRenderer'
import { FitViewIcon, GridIcon, SafeGuidesIcon } from './Icons'

const ZOOM_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'fit', label: 'Fit' },
  { value: '25', label: '25%' },
  { value: '50', label: '50%' },
  { value: '75', label: '75%' },
  { value: '100', label: '100%' },
  { value: '150', label: '150%' },
  { value: '200', label: '200%' },
]

export const STAGE_DRAG_THRESHOLD_PX = 4

interface ActiveStageGesture {
  pointerId: number
  txKey: string
  mode: 'move' | 'resize' | 'rotate' | 'line-endpoint'
  handle?: StageTransformHandle
  objectId: string
  objectType: AnimationObjectType
  startClient: StagePoint
  startPointerParent: StagePoint
  invParentWorldMatrix: AffineMatrix2D
  initialPosition: StagePoint
  initialScale: StagePoint
  initialRotation: number
  initialSkewX: number
  initialGeometry?: AnimationGeometryProperties
  invLineLocalMatrix: AffineMatrix2D
  localBox: StageBox
  canEditPosX: boolean
  canEditPosY: boolean
  canEditScaleX: boolean
  canEditScaleY: boolean
  canEditRotation: boolean
  hasStartedTransaction: boolean
  hasMoved: boolean
  pendingModifierSelect?: boolean
}

function isPropertyEditableAtTime(
  animObj: AnimationObject,
  property: AnimatableProperty,
  currentTime: number,
  effectivelyLocked: boolean,
): boolean {
  if (effectivelyLocked) {
    return false
  }
  if (!hasAnimatedKeyframes(animObj, property)) {
    return true
  }
  return findKeyframeAtTime(getPropertyTrackKeyframes(animObj, property), currentTime) !== null
}

function isPrimaryPointer(event: { pointerType: string; button: number }): boolean {
  return event.pointerType !== 'mouse' || event.button === 0
}

export function StageViewport() {
  const {
    state,
    dispatch,
    activeScene,
    selectedLayerIds,
    beginHistoryTransaction,
    commitHistoryTransaction,
    cancelHistoryTransaction,
  } = useWorkspace()
  const canvasHostRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const activeGestureRef = useRef<ActiveStageGesture | null>(null)
  const suppressNextClickRef = useRef(false)
  const modifierHandledObjectIdRef = useRef<string | null>(null)
  const gestureSeqRef = useRef(0)

  const [fitScale, setFitScale] = useState(0.45)
  const [activeHandle, setActiveHandle] = useState<StageTransformHandle | null>(null)

  useEffect(() => {
    const host = canvasHostRef.current
    if (!host) {
      return
    }

    const computeScale = () => {
      const padding = host.clientWidth < 480 || host.clientHeight < 280 ? 24 : 48
      const availableWidth = Math.max(80, host.clientWidth - padding)
      const availableHeight = Math.max(45, host.clientHeight - padding)
      const scaleX = availableWidth / activeScene.width
      const scaleY = availableHeight / activeScene.height
      setFitScale(Math.max(0.05, Math.min(scaleX, scaleY)))
    }

    computeScale()

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', computeScale)
      return () => window.removeEventListener('resize', computeScale)
    }

    const observer = new ResizeObserver(computeScale)
    observer.observe(host)
    return () => observer.disconnect()
  }, [activeScene.width, activeScene.height])

  const effectiveScale =
    state.viewportZoom === 'fit' ? fitScale : state.viewportZoom / 100
  const displayedZoomPercent = Math.round(effectiveScale * 100)

  const frameWidth = activeScene.width * effectiveScale
  const frameHeight = activeScene.height * effectiveScale

  const animationScene = useMemo(
    () => workspaceSceneToAnimationScene(activeScene),
    [activeScene],
  )

  const evaluatedScene = useMemo(
    () => evaluateSceneAtTime(animationScene, state.currentTime),
    [animationScene, state.currentTime],
  )

  const evaluatedObjectsById = useMemo(() => {
    const map = new Map<string, EvaluatedAnimationObject>()
    for (const obj of evaluatedScene.objects) {
      map.set(obj.id, obj)
    }
    return map
  }, [evaluatedScene.objects])

  const evaluatedChildrenByParent = useMemo(() => {
    const map = new Map<string | null, EvaluatedAnimationObject[]>()
    for (const obj of evaluatedScene.objects) {
      const parentKey =
        obj.parentId && evaluatedObjectsById.has(obj.parentId) ? obj.parentId : null
      const list = map.get(parentKey)
      if (list) {
        list.push(obj)
      } else {
        map.set(parentKey, [obj])
      }
    }
    return map
  }, [evaluatedScene.objects, evaluatedObjectsById])

  const backdropObjectIds = useMemo(() => {
    const ids = new Set<string>()
    for (const layer of flattenLayersInOrder(activeScene.layers)) {
      if (layer.kind === 'backdrop') {
        ids.add(layer.id)
      }
    }
    return ids
  }, [activeScene.layers])

  const selectionCapabilities = useMemo<SelectionTransformCapabilities | undefined>(() => {
    if (!state.selectedLayerId) {
      return undefined
    }
    const layer = findLayerById(activeScene.layers, state.selectedLayerId)
    if (!layer) {
      return undefined
    }
    const evaluatedObj = evaluatedObjectsById.get(layer.id)
    const parentWorldMatrix = evaluatedObj
      ? getParentWorldMatrix(evaluatedObj, evaluatedObjectsById)
      : IDENTITY_MATRIX_2D
    const isParentSingular = invertMatrix2D(parentWorldMatrix) === null
    const isObjectScaleDegenerate = evaluatedObj
      ? Math.abs(evaluatedObj.properties.scale.x) <= 1e-3 ||
        Math.abs(evaluatedObj.properties.scale.y) <= 1e-3
      : false

    const animObj = workspaceLayerToAnimationObject(layer, activeScene)
    const effectivelyLocked = isLayerEffectivelyLocked(activeScene.layers, layer.id)
    return {
      canMoveX:
        !isParentSingular &&
        isPropertyEditableAtTime(
          animObj,
          'position.x',
          state.currentTime,
          effectivelyLocked,
        ),
      canMoveY:
        !isParentSingular &&
        isPropertyEditableAtTime(
          animObj,
          'position.y',
          state.currentTime,
          effectivelyLocked,
        ),
      canScaleX:
        !isParentSingular &&
        !isObjectScaleDegenerate &&
        isPropertyEditableAtTime(
          animObj,
          'scale.x',
          state.currentTime,
          effectivelyLocked,
        ),
      canScaleY:
        !isParentSingular &&
        !isObjectScaleDegenerate &&
        isPropertyEditableAtTime(
          animObj,
          'scale.y',
          state.currentTime,
          effectivelyLocked,
        ),
      canRotate:
        !isParentSingular &&
        isPropertyEditableAtTime(
          animObj,
          'rotation',
          state.currentTime,
          effectivelyLocked,
        ),
      canEditGeometry: !effectivelyLocked && !isParentSingular && !isObjectScaleDegenerate,
    }
  }, [activeScene, evaluatedObjectsById, state.selectedLayerId, state.currentTime])

  const releasePointerCaptureSafe = useCallback((pointerId: number) => {
    const svg = svgRef.current
    if (!svg) {
      return
    }
    try {
      if (typeof svg.hasPointerCapture === 'function' && svg.hasPointerCapture(pointerId)) {
        svg.releasePointerCapture(pointerId)
      } else if (typeof svg.releasePointerCapture === 'function') {
        svg.releasePointerCapture(pointerId)
      }
    } catch {
      // Ignore synthetic/jsdom pointer capture cleanup failures
    }
  }, [])

  const finishGesture = useCallback(
    (pointerId?: number) => {
      const gesture = activeGestureRef.current
      if (!gesture) {
        return
      }
      if (pointerId !== undefined && gesture.pointerId !== pointerId) {
        return
      }
      activeGestureRef.current = null
      setActiveHandle(null)
      releasePointerCaptureSafe(gesture.pointerId)

      if (!gesture.hasMoved && gesture.pendingModifierSelect) {
        modifierHandledObjectIdRef.current = gesture.objectId
        dispatch({ type: 'SELECT_LAYER', layerId: gesture.objectId, mode: 'toggle' })
      }

      if (gesture.hasStartedTransaction) {
        commitHistoryTransaction(gesture.txKey)
      }
    },
    [commitHistoryTransaction, dispatch, releasePointerCaptureSafe],
  )

  const cancelGesture = useCallback(
    (pointerId?: number) => {
      const gesture = activeGestureRef.current
      if (!gesture) {
        return
      }
      if (pointerId !== undefined && gesture.pointerId !== pointerId) {
        return
      }
      activeGestureRef.current = null
      setActiveHandle(null)
      suppressNextClickRef.current = false
      modifierHandledObjectIdRef.current = null
      releasePointerCaptureSafe(gesture.pointerId)
      if (gesture.hasStartedTransaction) {
        cancelHistoryTransaction(gesture.txKey)
      }
    },
    [cancelHistoryTransaction, releasePointerCaptureSafe],
  )

  useEffect(() => {
    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && activeGestureRef.current) {
        event.preventDefault()
        cancelGesture()
      }
    }
    const handleWindowPointerUp = (event: PointerEvent) => {
      finishGesture(event.pointerId)
    }
    const handleWindowPointerCancel = (event: PointerEvent) => {
      cancelGesture(event.pointerId)
    }

    window.addEventListener('keydown', handleWindowKeyDown, true)
    window.addEventListener('pointerup', handleWindowPointerUp)
    window.addEventListener('pointercancel', handleWindowPointerCancel)
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown, true)
      window.removeEventListener('pointerup', handleWindowPointerUp)
      window.removeEventListener('pointercancel', handleWindowPointerCancel)
      if (activeGestureRef.current) {
        cancelGesture()
      }
    }
  }, [cancelGesture, finishGesture])

  const getCompositionPointFromEvent = useCallback(
    (clientX: number, clientY: number): StagePoint => {
      const svg = svgRef.current
      if (!svg) {
        return { x: 0, y: 0 }
      }
      const rect = svg.getBoundingClientRect()
      return screenToCompositionPoint(
        clientX,
        clientY,
        rect,
        activeScene.width,
        activeScene.height,
      )
    },
    [activeScene.width, activeScene.height],
  )

  const buildGestureBaseline = useCallback(
    (
      objectId: string,
      mode: ActiveStageGesture['mode'],
      pointerId: number,
      clientX: number,
      clientY: number,
      handle?: StageTransformHandle,
    ): ActiveStageGesture | null => {
      const layer = findLayerById(activeScene.layers, objectId)
      const evaluatedObj = evaluatedObjectsById.get(objectId)
      if (!layer || !evaluatedObj) {
        return null
      }
      if (
        backdropObjectIds.has(objectId) ||
        isLayerEffectivelyLocked(activeScene.layers, objectId) ||
        !evaluatedObj.properties.visible
      ) {
        return null
      }

      const animObj = workspaceLayerToAnimationObject(layer, activeScene)
      const canEditPosX = isPropertyEditableAtTime(
        animObj,
        'position.x',
        state.currentTime,
        false,
      )
      const canEditPosY = isPropertyEditableAtTime(
        animObj,
        'position.y',
        state.currentTime,
        false,
      )
      const canEditScaleX = isPropertyEditableAtTime(
        animObj,
        'scale.x',
        state.currentTime,
        false,
      )
      const canEditScaleY = isPropertyEditableAtTime(
        animObj,
        'scale.y',
        state.currentTime,
        false,
      )
      const canEditRotation = isPropertyEditableAtTime(
        animObj,
        'rotation',
        state.currentTime,
        false,
      )

      const startComp = getCompositionPointFromEvent(clientX, clientY)
      const parentWorldMatrix = getParentWorldMatrix(evaluatedObj, evaluatedObjectsById)
      const invParentWorldMatrix = invertMatrix2D(parentWorldMatrix)
      if (!invParentWorldMatrix) {
        return null
      }

      const lineLocalMatrix = createObjectLocalMatrix(evaluatedObj)
      const invLineLocalMatrix = invertMatrix2D(lineLocalMatrix)
      const hasDegenerateObjectScale =
        Math.abs(evaluatedObj.properties.scale.x) <= 1e-3 ||
        Math.abs(evaluatedObj.properties.scale.y) <= 1e-3
      if (
        (mode === 'resize' || mode === 'line-endpoint') &&
        (hasDegenerateObjectScale || (mode === 'line-endpoint' && !invLineLocalMatrix))
      ) {
        return null
      }

      const startPointerParent = applyMatrixToPoint(invParentWorldMatrix, startComp)
      const localBox = computeObjectLocalBounds(evaluatedObj, evaluatedChildrenByParent)

      gestureSeqRef.current += 1
      return {
        pointerId,
        txKey: `stage-${mode}-${objectId}-${gestureSeqRef.current}`,
        mode,
        handle,
        objectId,
        objectType: evaluatedObj.type,
        startClient: { x: clientX, y: clientY },
        startPointerParent,
        invParentWorldMatrix,
        initialPosition: { ...evaluatedObj.properties.position },
        initialScale: { ...evaluatedObj.properties.scale },
        initialRotation: evaluatedObj.properties.rotation,
        initialSkewX: evaluatedObj.properties.skewX ?? 0,
        initialGeometry: evaluatedObj.properties.geometry
          ? { ...evaluatedObj.properties.geometry }
          : undefined,
        invLineLocalMatrix: invLineLocalMatrix ?? IDENTITY_MATRIX_2D,
        localBox,
        canEditPosX,
        canEditPosY,
        canEditScaleX,
        canEditScaleY,
        canEditRotation,
        hasStartedTransaction: false,
        hasMoved: false,
      }
    },
    [
      activeScene,
      backdropObjectIds,
      evaluatedChildrenByParent,
      evaluatedObjectsById,
      getCompositionPointFromEvent,
      state.currentTime,
    ],
  )

  const capturePointerSafe = useCallback((pointerId: number) => {
    const svg = svgRef.current
    if (!svg || typeof svg.setPointerCapture !== 'function') {
      return
    }
    try {
      svg.setPointerCapture(pointerId)
    } catch {
      // Ignore synthetic/jsdom pointer capture errors
    }
  }, [])

  const handleObjectPointerDown = useCallback(
    (objectId: string, event: ReactPointerEvent<SVGGElement>) => {
      if (!isPrimaryPointer(event)) {
        return
      }
      event.stopPropagation()
      event.preventDefault()

      if (backdropObjectIds.has(objectId) || isLayerEffectivelyLocked(activeScene.layers, objectId)) {
        return
      }

      modifierHandledObjectIdRef.current = null
      const hasMultiModifier = event.ctrlKey || event.metaKey || event.shiftKey

      if (!hasMultiModifier) {
        const isAlreadySoleSelection =
          state.selectedLayerId === objectId &&
          selectedLayerIds.length === 1 &&
          selectedLayerIds[0] === objectId
        if (!isAlreadySoleSelection) {
          dispatch({ type: 'SELECT_LAYER', layerId: objectId, mode: 'replace' })
        }
      }

      // Guard the subsequent click event so minor pointer jitter or target shift never triggers background deselection.
      suppressNextClickRef.current = true

      const baseline = buildGestureBaseline(
        objectId,
        'move',
        event.pointerId,
        event.clientX,
        event.clientY,
      )
      if (!baseline) {
        return
      }

      if (hasMultiModifier) {
        baseline.pendingModifierSelect = true
      }

      activeGestureRef.current = baseline
    },
    [
      activeScene.layers,
      backdropObjectIds,
      buildGestureBaseline,
      dispatch,
      selectedLayerIds,
      state.selectedLayerId,
    ],
  )

  const handleHandlePointerDown = useCallback(
    (
      objectId: string,
      handle: StageTransformHandle,
      event: ReactPointerEvent<SVGElement>,
    ) => {
      if (!isPrimaryPointer(event)) {
        return
      }
      event.stopPropagation()
      event.preventDefault()

      modifierHandledObjectIdRef.current = null
      suppressNextClickRef.current = true

      const mode: ActiveStageGesture['mode'] =
        handle === 'rotate'
          ? 'rotate'
          : handle === 'line-start' || handle === 'line-end'
            ? 'line-endpoint'
            : 'resize'

      const baseline = buildGestureBaseline(
        objectId,
        mode,
        event.pointerId,
        event.clientX,
        event.clientY,
        handle,
      )
      if (!baseline) {
        return
      }

      if (mode === 'rotate' && !baseline.canEditRotation) {
        return
      }
      if (mode === 'resize') {
        if (baseline.objectType === 'CIRCLE' && (!baseline.canEditScaleX || !baseline.canEditScaleY)) {
          return
        }
        if ((handle === 'e' || handle === 'w') && !baseline.canEditScaleX) {
          return
        }
        if ((handle === 'n' || handle === 's') && !baseline.canEditScaleY) {
          return
        }
        if (!baseline.canEditScaleX && !baseline.canEditScaleY) {
          return
        }
      }

      activeGestureRef.current = baseline
      setActiveHandle(handle)
    },
    [buildGestureBaseline],
  )

  const handleStagePointerMove = useCallback(
    (event: ReactPointerEvent<SVGSVGElement>) => {
      const gesture = activeGestureRef.current
      if (!gesture || gesture.pointerId !== event.pointerId) {
        return
      }

      const clientDist = Math.hypot(
        event.clientX - gesture.startClient.x,
        event.clientY - gesture.startClient.y,
      )
      if (!gesture.hasMoved) {
        if (clientDist < STAGE_DRAG_THRESHOLD_PX) {
          return
        }
        gesture.hasMoved = true
        capturePointerSafe(gesture.pointerId)
      }

      if (!gesture.hasStartedTransaction) {
        if (
          gesture.pendingModifierSelect &&
          (state.selectedLayerId !== gesture.objectId || selectedLayerIds.length !== 1)
        ) {
          dispatch({ type: 'SELECT_LAYER', layerId: gesture.objectId, mode: 'replace' })
        }
        if (state.isPlaying) {
          dispatch({ type: 'SET_PLAYING', isPlaying: false })
        }
        beginHistoryTransaction(gesture.txKey)
        gesture.hasStartedTransaction = true
        suppressNextClickRef.current = true
      }

      const compPoint = getCompositionPointFromEvent(event.clientX, event.clientY)
      const pointerParent = applyMatrixToPoint(gesture.invParentWorldMatrix, compPoint)

      if (gesture.mode === 'move') {
        const dx = pointerParent.x - gesture.startPointerParent.x
        const dy = pointerParent.y - gesture.startPointerParent.y
        const edits: Array<{ property: AnimatableProperty; value: KeyframeValue }> = []

        if (gesture.canEditPosX) {
          edits.push({
            property: 'position.x',
            value: roundToPrecision(gesture.initialPosition.x + dx, 1),
          })
        }
        if (gesture.canEditPosY) {
          edits.push({
            property: 'position.y',
            value: roundToPrecision(gesture.initialPosition.y + dy, 1),
          })
        }

        if (edits.length > 0) {
          dispatch({
            type: 'EDIT_ANIMATABLE_PROPERTIES',
            layerId: gesture.objectId,
            edits,
          })
        }
        return
      }

      if (gesture.mode === 'rotate') {
        if (!gesture.canEditRotation) {
          return
        }
        const nextRotation = computeRotationAngleDegrees(
          gesture.initialPosition,
          pointerParent,
          gesture.startPointerParent,
          gesture.initialRotation,
          event.shiftKey,
        )
        dispatch({
          type: 'EDIT_ANIMATABLE_PROPERTIES',
          layerId: gesture.objectId,
          edits: [{ property: 'rotation', value: nextRotation }],
        })
        return
      }

      if (gesture.mode === 'line-endpoint') {
        const lineHandle =
          gesture.handle === 'line-start' ? 'line-start' : 'line-end'
        const pointerLocal = applyMatrixToPoint(gesture.invLineLocalMatrix, pointerParent)
        const nextGeom = computeLineEndpointGeometry({
          handle: lineHandle,
          initialGeometry: gesture.initialGeometry ?? { x1: -80, y1: 0, x2: 80, y2: 0 },
          pointerLocal,
          snapAngle: event.shiftKey,
        })
        dispatch({
          type: 'UPDATE_LAYER_GEOMETRY',
          layerId: gesture.objectId,
          patch: {
            x1: nextGeom.x1,
            y1: nextGeom.y1,
            x2: nextGeom.x2,
            y2: nextGeom.y2,
          },
        })
        return
      }

      if (
        gesture.mode === 'resize' &&
        gesture.handle &&
        gesture.handle !== 'rotate' &&
        gesture.handle !== 'line-start' &&
        gesture.handle !== 'line-end'
      ) {
        const resized = computeResizedTransform({
          handle: gesture.handle,
          objectType: gesture.objectType,
          localBox: gesture.localBox,
          initialPosition: gesture.initialPosition,
          initialScale: gesture.initialScale,
          rotationDeg: gesture.initialRotation,
          skewXDeg: gesture.initialSkewX,
          pointerParent,
          proportionalModifier: event.shiftKey,
          canEditScaleX: gesture.canEditScaleX,
          canEditScaleY: gesture.canEditScaleY,
          canEditPositionX: gesture.canEditPosX,
          canEditPositionY: gesture.canEditPosY,
        })

        const edits: Array<{ property: AnimatableProperty; value: KeyframeValue }> = []
        if (gesture.canEditScaleX) {
          edits.push({ property: 'scale.x', value: resized.scale.x })
        }
        if (gesture.canEditScaleY) {
          edits.push({ property: 'scale.y', value: resized.scale.y })
        }
        if (gesture.canEditPosX && gesture.canEditPosY) {
          edits.push({ property: 'position.x', value: resized.position.x })
          edits.push({ property: 'position.y', value: resized.position.y })
        }

        if (edits.length > 0) {
          dispatch({
            type: 'EDIT_ANIMATABLE_PROPERTIES',
            layerId: gesture.objectId,
            edits,
          })
        }
      }
    },
    [
      beginHistoryTransaction,
      capturePointerSafe,
      dispatch,
      getCompositionPointFromEvent,
      selectedLayerIds.length,
      state.isPlaying,
      state.selectedLayerId,
    ],
  )

  const handleStagePointerUp = useCallback(
    (event: ReactPointerEvent<SVGSVGElement>) => {
      finishGesture(event.pointerId)
    },
    [finishGesture],
  )

  const handleStagePointerCancel = useCallback(
    (event: ReactPointerEvent<SVGSVGElement>) => {
      cancelGesture(event.pointerId)
    },
    [cancelGesture],
  )

  const handleStageLostPointerCapture = useCallback(
    (event: ReactPointerEvent<SVGSVGElement>) => {
      finishGesture(event.pointerId)
    },
    [finishGesture],
  )

  const handleBackgroundPointerDown = useCallback(() => {
    suppressNextClickRef.current = false
    modifierHandledObjectIdRef.current = null
  }, [])

  const handleBackgroundClick = useCallback(() => {
    modifierHandledObjectIdRef.current = null
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false
      return
    }
    dispatch({ type: 'SELECT_LAYER', layerId: null })
  }, [dispatch])

  return (
    <section className="stage-viewport" aria-label="Composition Viewport">
      <div className="viewport-bar">
        <div className="viewport-meta">
          <span className="viewport-title">{activeScene.name}</span>
          <span className="viewport-specs tabular-nums">
            {activeScene.width} × {activeScene.height} · {activeScene.fps} fps · Quality:{' '}
            {state.previewQuality}
          </span>
        </div>

        <div className="viewport-controls">
          <button
            type="button"
            className={`icon-btn ${state.showGrid ? 'is-active' : ''}`}
            aria-label="Toggle alignment grid"
            title="Toggle composition grid"
            onClick={() => dispatch({ type: 'TOGGLE_GRID' })}
          >
            <GridIcon />
          </button>
          <button
            type="button"
            className={`icon-btn ${state.showSafeGuides ? 'is-active' : ''}`}
            aria-label="Toggle safe guides"
            title="Toggle title and action safe guides"
            onClick={() => dispatch({ type: 'TOGGLE_SAFE_GUIDES' })}
          >
            <SafeGuidesIcon />
          </button>

          <div className="toolbar-divider" aria-hidden="true" />

          <select
            className="studio-select tabular-nums"
            aria-label="Composition zoom percentage"
            value={String(state.viewportZoom)}
            onChange={(event) => {
              const raw = event.target.value
              dispatch({
                type: 'SET_VIEWPORT_ZOOM',
                zoom: raw === 'fit' ? 'fit' : Number(raw),
              })
            }}
          >
            {ZOOM_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.value === 'fit' ? `Fit (${displayedZoomPercent}%)` : opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            className={`toolbar-btn ${state.viewportZoom === 'fit' ? 'is-active' : ''}`}
            title="Fit 16:9 composition to viewport"
            onClick={() => dispatch({ type: 'SET_VIEWPORT_ZOOM', zoom: 'fit' })}
          >
            <FitViewIcon size={12} />
            <span>Fit</span>
          </button>
        </div>
      </div>

      {state.transformNotice && (
        <div
          className={`stage-transform-notice is-${state.transformNotice.status}`}
          data-role="transform-notice"
          data-status={state.transformNotice.status}
          data-operation={state.transformNotice.operation}
          role="status"
        >
          <span className="stage-transform-notice-text">
            {state.transformNotice.reason}
            {state.transformNotice.status === 'sampled' &&
            typeof state.transformNotice.maxVisualDeviationPx === 'number'
              ? ` (max Δ ${state.transformNotice.maxVisualDeviationPx.toFixed(2)}px)`
              : ''}
          </span>
          <button
            type="button"
            className="tiny-icon-btn stage-transform-notice-close"
            aria-label="Dismiss transform notice"
            title="Dismiss notice"
            onClick={() => dispatch({ type: 'DISMISS_TRANSFORM_NOTICE' })}
          >
            ×
          </button>
        </div>
      )}

      <div
        className="viewport-canvas-host"
        ref={canvasHostRef}
        onPointerDown={handleBackgroundPointerDown}
        onClick={handleBackgroundClick}
      >
        <div
          className="composition-frame"
          style={{
            width: `${frameWidth}px`,
            height: `${frameHeight}px`,
            aspectRatio: `${activeScene.width} / ${activeScene.height}`,
          }}
        >
          <AnimationSvgRenderer
            svgRef={svgRef}
            scene={evaluatedScene}
            width={activeScene.width}
            height={activeScene.height}
            background={activeScene.background ?? '#0f131b'}
            selectedObjectId={state.selectedLayerId}
            selectedObjectIds={selectedLayerIds}
            nonSelectableObjectIds={backdropObjectIds}
            effectiveScale={effectiveScale}
            showGrid={state.showGrid}
            showSafeGuides={state.showSafeGuides}
            activeHandle={activeHandle}
            selectionCapabilities={selectionCapabilities}
            onObjectClick={(layerId, event) => {
              suppressNextClickRef.current = false
              if (modifierHandledObjectIdRef.current === layerId) {
                modifierHandledObjectIdRef.current = null
                return
              }
              modifierHandledObjectIdRef.current = null
              const hasMultiModifier = event.ctrlKey || event.metaKey || event.shiftKey
              dispatch({
                type: 'SELECT_LAYER',
                layerId,
                mode: hasMultiModifier ? 'toggle' : 'replace',
              })
            }}
            onObjectPointerDown={handleObjectPointerDown}
            onBackgroundPointerDown={handleBackgroundPointerDown}
            onBackgroundClick={handleBackgroundClick}
            onHandlePointerDown={handleHandlePointerDown}
            onStagePointerMove={handleStagePointerMove}
            onStagePointerUp={handleStagePointerUp}
            onStagePointerCancel={handleStagePointerCancel}
            onStageLostPointerCapture={handleStageLostPointerCapture}
            ariaLabel={`${activeScene.name} composition preview`}
          />
        </div>
      </div>
    </section>
  )
}
