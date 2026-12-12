import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  RefObject,
} from 'react'
import {
  ROTATION_HANDLE_OFFSET_PX,
  SKEW_ZERO_EPSILON_DEG,
  applyMatrixToPoint,
  computeObjectLocalBounds,
  getObjectWorldMatrix,
  getVisibleResizeHandlesForObject,
  type StagePoint,
  type StageTransformHandle,
} from '../../engine/animation/stageTransform'
import type {
  AnimationTextProperties,
  EvaluatedAnimationObject,
  EvaluatedAnimationScene,
} from '../../types/animation'

export interface SelectionTransformCapabilities {
  canMoveX: boolean
  canMoveY: boolean
  canScaleX: boolean
  canScaleY: boolean
  canRotate: boolean
  canEditGeometry: boolean
}

export interface AnimationSvgRendererProps {
  scene: EvaluatedAnimationScene
  width: number
  height: number
  background?: string
  selectedObjectId?: string | null
  selectedObjectIds?: readonly string[]
  nonSelectableObjectIds?: ReadonlySet<string>
  effectiveScale?: number
  showGrid?: boolean
  showSafeGuides?: boolean
  svgRef?: RefObject<SVGSVGElement | null>
  activeHandle?: StageTransformHandle | null
  selectionCapabilities?: SelectionTransformCapabilities
  onSelectObject?: (objectId: string | null) => void
  onObjectClick?: (objectId: string, event: ReactMouseEvent<SVGGElement>) => void
  onObjectPointerDown?: (objectId: string, event: ReactPointerEvent<SVGGElement>) => void
  onBackgroundPointerDown?: (event: ReactPointerEvent<SVGSVGElement>) => void
  onBackgroundClick?: () => void
  onHandlePointerDown?: (
    objectId: string,
    handle: StageTransformHandle,
    event: ReactPointerEvent<SVGElement>,
  ) => void
  onStagePointerMove?: (event: ReactPointerEvent<SVGSVGElement>) => void
  onStagePointerUp?: (event: ReactPointerEvent<SVGSVGElement>) => void
  onStagePointerCancel?: (event: ReactPointerEvent<SVGSVGElement>) => void
  onStageLostPointerCapture?: (event: ReactPointerEvent<SVGSVGElement>) => void
  className?: string
  ariaLabel?: string
}

const DEFAULT_TEXT_PROPERTIES: AnimationTextProperties = {
  content: '',
  fontFamily: 'Segoe UI',
  fontSize: 32,
  fontWeight: 400,
  letterSpacing: 0,
  align: 'center',
}

const HANDLE_CURSOR_MAP: Record<StageTransformHandle, string> = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  rotate: 'grab',
  'line-start': 'move',
  'line-end': 'move',
}

function getObjectTransformAttr(obj: EvaluatedAnimationObject): string {
  const { position, scale, rotation, skewX = 0 } = obj.properties
  const sx = scale.x / 100
  const sy = scale.y / 100
  if (Math.abs(skewX) > SKEW_ZERO_EPSILON_DEG) {
    return `translate(${position.x} ${position.y}) rotate(${rotation}) skewX(${skewX}) scale(${sx} ${sy})`
  }
  return `translate(${position.x} ${position.y}) rotate(${rotation}) scale(${sx} ${sy})`
}

function normalizeUnitOpacity(opacityPercent: number): number {
  if (!Number.isFinite(opacityPercent)) {
    return 1
  }
  return Math.max(0, Math.min(100, opacityPercent)) / 100
}

function getTextAnchor(align: AnimationTextProperties['align']): 'start' | 'middle' | 'end' {
  switch (align) {
    case 'left':
      return 'start'
    case 'right':
      return 'end'
    case 'center':
    default:
      return 'middle'
  }
}

function getAccumulatedState(
  obj: EvaluatedAnimationObject,
  byId: ReadonlyMap<string, EvaluatedAnimationObject>,
): { effectivelyVisible: boolean; effectivelyLocked: boolean } {
  const visited = new Set<string>()
  let cursor: EvaluatedAnimationObject | undefined = obj
  let effectivelyVisible = true
  let effectivelyLocked = false

  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id)
    if (!cursor.properties.visible) {
      effectivelyVisible = false
    }
    if (cursor.properties.locked) {
      effectivelyLocked = true
    }
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined
  }

  return { effectivelyVisible, effectivelyLocked }
}

function getHandleLocalCoordinates(
  handle: Exclude<StageTransformHandle, 'rotate' | 'line-start' | 'line-end'>,
  box: { x: number; y: number; width: number; height: number },
): StagePoint {
  const left = box.x
  const cx = box.x + box.width / 2
  const right = box.x + box.width
  const top = box.y
  const cy = box.y + box.height / 2
  const bottom = box.y + box.height

  switch (handle) {
    case 'nw':
      return { x: left, y: top }
    case 'n':
      return { x: cx, y: top }
    case 'ne':
      return { x: right, y: top }
    case 'e':
      return { x: right, y: cy }
    case 'se':
      return { x: right, y: bottom }
    case 's':
      return { x: cx, y: bottom }
    case 'sw':
      return { x: left, y: bottom }
    case 'w':
      return { x: left, y: cy }
  }
}

export function AnimationSvgRenderer({
  scene,
  width,
  height,
  background = '#0f131b',
  selectedObjectId = null,
  selectedObjectIds = [],
  nonSelectableObjectIds,
  effectiveScale = 1,
  showGrid = false,
  showSafeGuides = false,
  svgRef,
  activeHandle = null,
  selectionCapabilities,
  onSelectObject,
  onObjectClick,
  onObjectPointerDown,
  onBackgroundPointerDown,
  onBackgroundClick,
  onHandlePointerDown,
  onStagePointerMove,
  onStagePointerUp,
  onStagePointerCancel,
  onStageLostPointerCapture,
  className = 'composition-svg',
  ariaLabel,
}: AnimationSvgRendererProps) {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 1920
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 1080
  const safeEffectiveScale =
    Number.isFinite(effectiveScale) && effectiveScale > 0 ? effectiveScale : 1

  const byId = new Map<string, EvaluatedAnimationObject>()
  for (const obj of scene.objects) {
    byId.set(obj.id, obj)
  }

  const childrenByParent = new Map<string | null, EvaluatedAnimationObject[]>()
  for (const obj of scene.objects) {
    const parentKey = obj.parentId && byId.has(obj.parentId) ? obj.parentId : null
    const siblings = childrenByParent.get(parentKey)
    if (siblings) {
      siblings.push(obj)
    } else {
      childrenByParent.set(parentKey, [obj])
    }
  }

  const renderObjectGeometry = (
    obj: EvaluatedAnimationObject,
    isSelectable: boolean,
  ): ReactNode => {
    const props = obj.properties
    const geom = props.geometry

    switch (obj.type) {
      case 'RECTANGLE': {
        const rectW = geom?.width ?? 160
        const rectH = geom?.height ?? 100
        const rx = geom?.cornerRadius ?? 0
        return (
          <rect
            x={-rectW / 2}
            y={-rectH / 2}
            width={rectW}
            height={rectH}
            rx={rx}
            fill={props.fill}
            stroke={props.stroke}
            strokeWidth={props.strokeWidth}
          />
        )
      }

      case 'CIRCLE': {
        const radius = geom?.radius ?? 50
        return (
          <circle
            cx={0}
            cy={0}
            r={radius}
            fill={props.fill}
            stroke={props.stroke}
            strokeWidth={props.strokeWidth}
          />
        )
      }

      case 'ELLIPSE': {
        const rx = geom?.rx ?? 80
        const ry = geom?.ry ?? 45
        return (
          <ellipse
            cx={0}
            cy={0}
            rx={rx}
            ry={ry}
            fill={props.fill}
            stroke={props.stroke}
            strokeWidth={props.strokeWidth}
          />
        )
      }

      case 'LINE': {
        const x1 = geom?.x1 ?? -80
        const y1 = geom?.y1 ?? 0
        const x2 = geom?.x2 ?? 80
        const y2 = geom?.y2 ?? 0
        const visibleStrokeWidth = Number.isFinite(props.strokeWidth) ? props.strokeWidth : 2
        return (
          <>
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={props.stroke}
              strokeWidth={visibleStrokeWidth}
              strokeLinecap="round"
            />
            {isSelectable && (
              <line
                data-role="hit-target"
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="transparent"
                strokeWidth={Math.max(16, visibleStrokeWidth + 12)}
                strokeLinecap="round"
                pointerEvents="stroke"
              />
            )}
          </>
        )
      }

      case 'TEXT': {
        const text = props.text ?? DEFAULT_TEXT_PROPERTIES
        return (
          <text
            x={0}
            y={0}
            textAnchor={getTextAnchor(text.align)}
            dominantBaseline="central"
            fill={props.fill}
            stroke={props.strokeWidth > 0 ? props.stroke : 'none'}
            strokeWidth={props.strokeWidth}
            fontFamily={text.fontFamily}
            fontSize={text.fontSize}
            fontWeight={text.fontWeight}
            letterSpacing={text.letterSpacing}
          >
            {text.content}
          </text>
        )
      }

      case 'GROUP':
        return null
    }
  }

  const renderObjectNode = (
    obj: EvaluatedAnimationObject,
    visited: Set<string>,
    ancestorLocked: boolean,
  ): ReactNode => {
    if (!obj.properties.visible || visited.has(obj.id)) {
      return null
    }

    const nextVisited = new Set(visited)
    nextVisited.add(obj.id)

    const children = childrenByParent.get(obj.id) ?? []
    const effectivelyLocked = ancestorLocked || obj.properties.locked
    const isBlockedFromStageSelection =
      Boolean(nonSelectableObjectIds?.has(obj.id)) || effectivelyLocked
    const isSelectable =
      !isBlockedFromStageSelection &&
      Boolean(onObjectClick || onSelectObject || onObjectPointerDown)

    return (
      <g
        key={obj.id}
        data-object-id={obj.id}
        data-object-type={obj.type}
        data-locked={effectivelyLocked ? 'true' : undefined}
        transform={getObjectTransformAttr(obj)}
        opacity={normalizeUnitOpacity(obj.properties.opacity)}
        pointerEvents={isBlockedFromStageSelection ? 'none' : undefined}
        style={
          isSelectable
            ? { cursor: onObjectPointerDown ? 'move' : 'pointer' }
            : undefined
        }
        onPointerDown={
          isSelectable && onObjectPointerDown
            ? (event) => {
                onObjectPointerDown(obj.id, event)
              }
            : undefined
        }
        onClick={
          isSelectable && (onObjectClick || onSelectObject)
            ? (event) => {
                event.stopPropagation()
                if (onObjectClick) {
                  onObjectClick(obj.id, event)
                } else if (onSelectObject) {
                  onSelectObject(obj.id)
                }
              }
            : undefined
        }
      >
        {renderObjectGeometry(obj, isSelectable)}
        {children.map((child) => renderObjectNode(child, nextVisited, effectivelyLocked))}
      </g>
    )
  }

  const isHandleEnabled = (
    handle: StageTransformHandle,
    objectType: EvaluatedAnimationObject['type'],
  ): boolean => {
    if (!selectionCapabilities) {
      return true
    }
    if (handle === 'rotate') {
      return selectionCapabilities.canRotate
    }
    if (handle === 'line-start' || handle === 'line-end') {
      return selectionCapabilities.canEditGeometry
    }
    if (objectType === 'CIRCLE') {
      return selectionCapabilities.canScaleX && selectionCapabilities.canScaleY
    }
    if (handle === 'e' || handle === 'w') {
      return selectionCapabilities.canScaleX
    }
    if (handle === 'n' || handle === 's') {
      return selectionCapabilities.canScaleY
    }
    return selectionCapabilities.canScaleX || selectionCapabilities.canScaleY
  }

  const renderSelectionBox = (): ReactNode => {
    if (!selectedObjectId || nonSelectableObjectIds?.has(selectedObjectId)) {
      return null
    }

    const selectedObj = byId.get(selectedObjectId)
    if (!selectedObj) {
      return null
    }

    const { effectivelyVisible, effectivelyLocked } = getAccumulatedState(selectedObj, byId)
    if (!effectivelyVisible) {
      return null
    }

    const worldMatrix = getObjectWorldMatrix(selectedObj, byId)
    const strokeColor = effectivelyLocked ? '#8b95a7' : '#6992f5'
    const strokeWidth = 2 / safeEffectiveScale
    const dashPattern = `${6 / safeEffectiveScale} ${4 / safeEffectiveScale}`
    const handleSize = 8 / safeEffectiveScale
    const handleRadius = 4.5 / safeEffectiveScale
    const handleStrokeWidth = 1.5 / safeEffectiveScale

    if (selectedObj.type === 'LINE') {
      const geom = selectedObj.properties.geometry
      const p1 = applyMatrixToPoint(worldMatrix, {
        x: geom?.x1 ?? -80,
        y: geom?.y1 ?? 0,
      })
      const p2 = applyMatrixToPoint(worldMatrix, {
        x: geom?.x2 ?? 80,
        y: geom?.y2 ?? 0,
      })

      return (
        <g
          data-role="selection-overlay"
          data-locked={effectivelyLocked ? 'true' : undefined}
          pointerEvents="none"
        >
          <line
            x1={p1.x}
            y1={p1.y}
            x2={p2.x}
            y2={p2.y}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeDasharray={dashPattern}
          />
          {!effectivelyLocked &&
            (['line-start', 'line-end'] as const).map((handle) => {
              const pt = handle === 'line-start' ? p1 : p2
              const enabled = isHandleEnabled(handle, selectedObj.type)
              const isActive = activeHandle === handle
              return (
                <circle
                  key={handle}
                  data-handle={handle}
                  data-disabled={!enabled ? 'true' : undefined}
                  cx={pt.x}
                  cy={pt.y}
                  r={handleRadius * 1.2}
                  fill={isActive ? '#6992f5' : '#eef2fb'}
                  stroke={isActive ? '#ffffff' : strokeColor}
                  strokeWidth={handleStrokeWidth}
                  opacity={enabled ? 1 : 0.45}
                  pointerEvents="all"
                  style={{ cursor: enabled ? HANDLE_CURSOR_MAP[handle] : 'not-allowed' }}
                  onPointerDown={
                    onHandlePointerDown
                      ? (event) => onHandlePointerDown(selectedObj.id, handle, event)
                      : undefined
                  }
                />
              )
            })}
        </g>
      )
    }

    const box = computeObjectLocalBounds(selectedObj, childrenByParent)
    const nw = applyMatrixToPoint(worldMatrix, { x: box.x, y: box.y })
    const ne = applyMatrixToPoint(worldMatrix, { x: box.x + box.width, y: box.y })
    const se = applyMatrixToPoint(worldMatrix, {
      x: box.x + box.width,
      y: box.y + box.height,
    })
    const sw = applyMatrixToPoint(worldMatrix, { x: box.x, y: box.y + box.height })
    const center = applyMatrixToPoint(worldMatrix, {
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
    })
    const topMid = applyMatrixToPoint(worldMatrix, {
      x: box.x + box.width / 2,
      y: box.y,
    })

    const upVecX = topMid.x - center.x
    const upVecY = topMid.y - center.y
    const upLen = Math.hypot(upVecX, upVecY)
    const unitUpX = upLen > 1e-4 ? upVecX / upLen : 0
    const unitUpY = upLen > 1e-4 ? upVecY / upLen : -1
    const rotOffset = ROTATION_HANDLE_OFFSET_PX / safeEffectiveScale
    const rotHandlePos: StagePoint = {
      x: topMid.x + unitUpX * rotOffset,
      y: topMid.y + unitUpY * rotOffset,
    }

    const resizeHandles = getVisibleResizeHandlesForObject(selectedObj.type).filter(
      (handle): handle is Exclude<StageTransformHandle, 'rotate' | 'line-start' | 'line-end'> =>
        handle !== 'rotate' && handle !== 'line-start' && handle !== 'line-end',
    )
    const rotateEnabled = isHandleEnabled('rotate', selectedObj.type)

    return (
      <g
        data-role="selection-overlay"
        data-locked={effectivelyLocked ? 'true' : undefined}
        pointerEvents="none"
      >
        <polygon
          points={`${nw.x},${nw.y} ${ne.x},${ne.y} ${se.x},${se.y} ${sw.x},${sw.y}`}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeDasharray={dashPattern}
        />

        {!effectivelyLocked && (
          <>
            <line
              x1={topMid.x}
              y1={topMid.y}
              x2={rotHandlePos.x}
              y2={rotHandlePos.y}
              stroke={strokeColor}
              strokeWidth={handleStrokeWidth}
              opacity={rotateEnabled ? 0.9 : 0.4}
            />
            <circle
              data-handle="rotate"
              data-disabled={!rotateEnabled ? 'true' : undefined}
              cx={rotHandlePos.x}
              cy={rotHandlePos.y}
              r={handleRadius}
              fill={activeHandle === 'rotate' ? '#6992f5' : '#eef2fb'}
              stroke={activeHandle === 'rotate' ? '#ffffff' : strokeColor}
              strokeWidth={handleStrokeWidth}
              opacity={rotateEnabled ? 1 : 0.45}
              pointerEvents="all"
              style={{ cursor: rotateEnabled ? HANDLE_CURSOR_MAP.rotate : 'not-allowed' }}
              onPointerDown={
                onHandlePointerDown
                  ? (event) => onHandlePointerDown(selectedObj.id, 'rotate', event)
                  : undefined
              }
            />

            {resizeHandles.map((handle) => {
              const localPt = getHandleLocalCoordinates(handle, box)
              const pt = applyMatrixToPoint(worldMatrix, localPt)
              const enabled = isHandleEnabled(handle, selectedObj.type)
              const isActive = activeHandle === handle
              return (
                <rect
                  key={handle}
                  data-handle={handle}
                  data-disabled={!enabled ? 'true' : undefined}
                  x={pt.x - handleSize / 2}
                  y={pt.y - handleSize / 2}
                  width={handleSize}
                  height={handleSize}
                  fill={isActive ? '#6992f5' : '#eef2fb'}
                  stroke={isActive ? '#ffffff' : strokeColor}
                  strokeWidth={handleStrokeWidth}
                  opacity={enabled ? 1 : 0.45}
                  pointerEvents="all"
                  style={{ cursor: enabled ? HANDLE_CURSOR_MAP[handle] : 'not-allowed' }}
                  onPointerDown={
                    onHandlePointerDown
                      ? (event) => onHandlePointerDown(selectedObj.id, handle, event)
                      : undefined
                  }
                />
              )
            })}
          </>
        )}
      </g>
    )
  }

  const renderMultiSelectionOverlays = (): ReactNode => {
    const secondaryIds = selectedObjectIds.filter(
      (id) => id !== selectedObjectId && !nonSelectableObjectIds?.has(id),
    )
    if (secondaryIds.length === 0) {
      return null
    }

    const strokeWidth = 1.5 / safeEffectiveScale
    const dashPattern = `${4 / safeEffectiveScale} ${4 / safeEffectiveScale}`
    const cornerSize = 5 / safeEffectiveScale
    const renderedOutlines: ReactNode[] = []

    for (const id of secondaryIds) {
      const obj = byId.get(id)
      if (!obj) {
        continue
      }
      const { effectivelyVisible, effectivelyLocked } = getAccumulatedState(obj, byId)
      if (!effectivelyVisible) {
        continue
      }

      const worldMatrix = getObjectWorldMatrix(obj, byId)
      const strokeColor = effectivelyLocked ? '#8b95a7' : '#8dafff'

      if (obj.type === 'LINE') {
        const geom = obj.properties.geometry
        const p1 = applyMatrixToPoint(worldMatrix, {
          x: geom?.x1 ?? -80,
          y: geom?.y1 ?? 0,
        })
        const p2 = applyMatrixToPoint(worldMatrix, {
          x: geom?.x2 ?? 80,
          y: geom?.y2 ?? 0,
        })

        renderedOutlines.push(
          <g
            key={id}
            data-role="multi-selection-outline"
            data-selection-target-id={id}
            data-locked={effectivelyLocked ? 'true' : undefined}
            pointerEvents="none"
          >
            <line
              x1={p1.x}
              y1={p1.y}
              x2={p2.x}
              y2={p2.y}
              stroke={strokeColor}
              strokeWidth={strokeWidth}
              strokeDasharray={dashPattern}
              opacity={0.9}
            />
            <circle cx={p1.x} cy={p1.y} r={cornerSize * 0.6} fill={strokeColor} opacity={0.9} />
            <circle cx={p2.x} cy={p2.y} r={cornerSize * 0.6} fill={strokeColor} opacity={0.9} />
          </g>,
        )
        continue
      }

      const box = computeObjectLocalBounds(obj, childrenByParent)
      const corners = [
        applyMatrixToPoint(worldMatrix, { x: box.x, y: box.y }),
        applyMatrixToPoint(worldMatrix, { x: box.x + box.width, y: box.y }),
        applyMatrixToPoint(worldMatrix, { x: box.x + box.width, y: box.y + box.height }),
        applyMatrixToPoint(worldMatrix, { x: box.x, y: box.y + box.height }),
      ]

      renderedOutlines.push(
        <g
          key={id}
          data-role="multi-selection-outline"
          data-selection-target-id={id}
          data-locked={effectivelyLocked ? 'true' : undefined}
          pointerEvents="none"
        >
          <polygon
            points={corners.map((pt) => `${pt.x},${pt.y}`).join(' ')}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeDasharray={dashPattern}
            opacity={0.9}
          />
          {corners.map((pt, idx) => (
            <rect
              key={idx}
              x={pt.x - cornerSize / 2}
              y={pt.y - cornerSize / 2}
              width={cornerSize}
              height={cornerSize}
              fill={strokeColor}
              opacity={0.9}
            />
          ))}
        </g>,
      )
    }

    if (renderedOutlines.length === 0) {
      return null
    }

    return (
      <g data-role="multi-selection-overlays" pointerEvents="none">
        {renderedOutlines}
      </g>
    )
  }

  const rootObjects = childrenByParent.get(null) ?? []

  return (
    <svg
      ref={svgRef}
      className={className}
      viewBox={`0 0 ${safeWidth} ${safeHeight}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={ariaLabel ?? `${scene.sceneId} composition preview`}
      onPointerDown={onBackgroundPointerDown}
      onPointerMove={onStagePointerMove}
      onPointerUp={onStagePointerUp}
      onPointerCancel={onStagePointerCancel}
      onLostPointerCapture={onStageLostPointerCapture}
      onClick={(event) => {
        if (onBackgroundClick) {
          event.stopPropagation()
          onBackgroundClick()
          return
        }
        if (onSelectObject) {
          onSelectObject(null)
        }
      }}
    >
      <defs>
        <pattern id="mf-grid-pattern" width="120" height="120" patternUnits="userSpaceOnUse">
          <path
            d="M 120 0 L 0 0 0 120"
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.05"
            strokeWidth="1"
          />
        </pattern>
      </defs>

      <rect
        data-role="scene-background"
        x={0}
        y={0}
        width={safeWidth}
        height={safeHeight}
        fill={background}
      />

      {rootObjects.map((obj) => renderObjectNode(obj, new Set<string>(), false))}

      {showGrid && (
        <g data-role="viewport-grid" pointerEvents="none">
          <rect x={0} y={0} width={safeWidth} height={safeHeight} fill="url(#mf-grid-pattern)" />
          <line
            x1={safeWidth / 2}
            y1={0}
            x2={safeWidth / 2}
            y2={safeHeight}
            stroke="#6992f5"
            strokeOpacity="0.18"
            strokeWidth="1.5"
          />
          <line
            x1={0}
            y1={safeHeight / 2}
            x2={safeWidth}
            y2={safeHeight / 2}
            stroke="#6992f5"
            strokeOpacity="0.18"
            strokeWidth="1.5"
          />
        </g>
      )}

      {showSafeGuides && (
        <g data-role="safe-guides" pointerEvents="none">
          <rect
            x={safeWidth * 0.05}
            y={safeHeight * 0.05}
            width={safeWidth * 0.9}
            height={safeHeight * 0.9}
            fill="none"
            stroke="#f59f00"
            strokeOpacity="0.45"
            strokeWidth="2"
            strokeDasharray="8 6"
          />
          <rect
            x={safeWidth * 0.1}
            y={safeHeight * 0.1}
            width={safeWidth * 0.8}
            height={safeHeight * 0.8}
            fill="none"
            stroke="#51cf66"
            strokeOpacity="0.4"
            strokeWidth="2"
            strokeDasharray="6 6"
          />
        </g>
      )}

      {renderMultiSelectionOverlays()}
      {renderSelectionBox()}
    </svg>
  )
}
