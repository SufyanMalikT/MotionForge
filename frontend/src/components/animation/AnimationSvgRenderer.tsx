import type { ReactNode } from 'react'
import type {
  AnimationTextProperties,
  EvaluatedAnimationObject,
  EvaluatedAnimationScene,
} from '../../types/animation'

export interface AnimationSvgRendererProps {
  scene: EvaluatedAnimationScene
  width: number
  height: number
  background?: string
  selectedObjectId?: string | null
  nonSelectableObjectIds?: ReadonlySet<string>
  effectiveScale?: number
  showGrid?: boolean
  showSafeGuides?: boolean
  onSelectObject?: (objectId: string | null) => void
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

function getObjectTransformAttr(obj: EvaluatedAnimationObject): string {
  const { position, scale, rotation } = obj.properties
  const sx = scale.x / 100
  const sy = scale.y / 100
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

function computeSelectionBoxDimensions(
  obj: EvaluatedAnimationObject,
  childrenByParent: Map<string | null, EvaluatedAnimationObject[]>,
): { x: number; y: number; width: number; height: number } {
  const geom = obj.properties.geometry
  switch (obj.type) {
    case 'TEXT': {
      const text = obj.properties.text ?? DEFAULT_TEXT_PROPERTIES
      const boxW = Math.max(120, text.content.length * (text.fontSize * 0.56))
      const boxH = text.fontSize * 1.4
      const offsetX =
        text.align === 'left' ? 0 : text.align === 'right' ? -boxW : -boxW / 2
      return { x: offsetX, y: -boxH / 2, width: boxW, height: boxH }
    }
    case 'RECTANGLE': {
      const boxW = geom?.width ?? 160
      const boxH = geom?.height ?? 100
      return { x: -boxW / 2, y: -boxH / 2, width: boxW, height: boxH }
    }
    case 'CIRCLE': {
      const r = geom?.radius ?? 50
      return { x: -r, y: -r, width: r * 2, height: r * 2 }
    }
    case 'ELLIPSE': {
      const rx = geom?.rx ?? 80
      const ry = geom?.ry ?? 45
      return { x: -rx, y: -ry, width: rx * 2, height: ry * 2 }
    }
    case 'LINE': {
      const x1 = geom?.x1 ?? -80
      const y1 = geom?.y1 ?? 0
      const x2 = geom?.x2 ?? 80
      const y2 = geom?.y2 ?? 0
      const minX = Math.min(x1, x2) - 8
      const minY = Math.min(y1, y2) - 8
      const boxW = Math.max(16, Math.abs(x2 - x1) + 16)
      const boxH = Math.max(16, Math.abs(y2 - y1) + 16)
      return { x: minX, y: minY, width: boxW, height: boxH }
    }
    case 'GROUP': {
      const children = childrenByParent.get(obj.id) ?? []
      if (children.length === 0) {
        return { x: -120, y: -80, width: 240, height: 160 }
      }
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const child of children) {
        const childBox = computeSelectionBoxDimensions(child, childrenByParent)
        const cx = child.properties.position.x
        const cy = child.properties.position.y
        const sx = Math.abs(child.properties.scale.x) / 100
        const sy = Math.abs(child.properties.scale.y) / 100
        minX = Math.min(minX, cx + childBox.x * sx)
        minY = Math.min(minY, cy + childBox.y * sy)
        maxX = Math.max(maxX, cx + (childBox.x + childBox.width) * sx)
        maxY = Math.max(maxY, cy + (childBox.y + childBox.height) * sy)
      }
      if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
        return { x: -120, y: -80, width: 240, height: 160 }
      }
      return {
        x: minX - 10,
        y: minY - 10,
        width: Math.max(40, maxX - minX + 20),
        height: Math.max(40, maxY - minY + 20),
      }
    }
  }
}

function getAccumulatedTransformChain(
  obj: EvaluatedAnimationObject,
  byId: Map<string, EvaluatedAnimationObject>,
): { transform: string; effectivelyVisible: boolean } {
  const chain: EvaluatedAnimationObject[] = []
  const visited = new Set<string>()
  let cursor: EvaluatedAnimationObject | undefined = obj

  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id)
    chain.unshift(cursor)
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined
  }

  return {
    transform: chain.map(getObjectTransformAttr).join(' '),
    effectivelyVisible: chain.every((node) => node.properties.visible),
  }
}

export function AnimationSvgRenderer({
  scene,
  width,
  height,
  background = '#0f131b',
  selectedObjectId = null,
  nonSelectableObjectIds,
  effectiveScale = 1,
  showGrid = false,
  showSafeGuides = false,
  onSelectObject,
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

  const renderObjectGeometry = (obj: EvaluatedAnimationObject): ReactNode => {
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
        return (
          <line
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={props.stroke}
            strokeWidth={Number.isFinite(props.strokeWidth) ? props.strokeWidth : 2}
            strokeLinecap="round"
          />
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
  ): ReactNode => {
    if (!obj.properties.visible || visited.has(obj.id)) {
      return null
    }

    const nextVisited = new Set(visited)
    nextVisited.add(obj.id)

    const children = childrenByParent.get(obj.id) ?? []
    const isSelectable = Boolean(onSelectObject) && !nonSelectableObjectIds?.has(obj.id)

    return (
      <g
        key={obj.id}
        data-object-id={obj.id}
        data-object-type={obj.type}
        transform={getObjectTransformAttr(obj)}
        opacity={normalizeUnitOpacity(obj.properties.opacity)}
        style={isSelectable ? { cursor: 'pointer' } : undefined}
        onClick={
          isSelectable
            ? (event) => {
                event.stopPropagation()
                onSelectObject?.(obj.id)
              }
            : undefined
        }
      >
        {renderObjectGeometry(obj)}
        {children.map((child) => renderObjectNode(child, nextVisited))}
      </g>
    )
  }

  const renderSelectionBox = (): ReactNode => {
    if (!selectedObjectId || nonSelectableObjectIds?.has(selectedObjectId)) {
      return null
    }

    const selectedObj = byId.get(selectedObjectId)
    if (!selectedObj) {
      return null
    }

    const { transform, effectivelyVisible } = getAccumulatedTransformChain(selectedObj, byId)
    if (!effectivelyVisible) {
      return null
    }

    const box = computeSelectionBoxDimensions(selectedObj, childrenByParent)
    const strokeColor = selectedObj.properties.locked ? '#8b95a7' : '#6992f5'
    const handleSize = 8 / safeEffectiveScale

    return (
      <g data-role="selection-overlay" transform={transform} pointerEvents="none">
        <rect
          x={box.x}
          y={box.y}
          width={box.width}
          height={box.height}
          fill="none"
          stroke={strokeColor}
          strokeWidth={2 / safeEffectiveScale}
          strokeDasharray={`${6 / safeEffectiveScale} ${4 / safeEffectiveScale}`}
        />
        {[
          [box.x, box.y],
          [box.x + box.width, box.y],
          [box.x, box.y + box.height],
          [box.x + box.width, box.y + box.height],
        ].map(([cx, cy], index) => (
          <rect
            key={index}
            x={cx - handleSize / 2}
            y={cy - handleSize / 2}
            width={handleSize}
            height={handleSize}
            fill="#eef2fb"
            stroke={strokeColor}
            strokeWidth={1.5 / safeEffectiveScale}
          />
        ))}
      </g>
    )
  }

  const rootObjects = childrenByParent.get(null) ?? []

  return (
    <svg
      className={className}
      viewBox={`0 0 ${safeWidth} ${safeHeight}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={ariaLabel ?? `${scene.sceneId} composition preview`}
      onClick={
        onSelectObject
          ? () => {
              onSelectObject(null)
            }
          : undefined
      }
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

      {rootObjects.map((obj) => renderObjectNode(obj, new Set<string>()))}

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

      {renderSelectionBox()}
    </svg>
  )
}
