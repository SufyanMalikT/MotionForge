import { useEffect, useRef, useState } from 'react'
import { useWorkspace } from '../../state/workspaceContext'
import type { LayerItem } from '../../types/workspace'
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

export function StageViewport() {
  const { state, dispatch, activeScene, selectedLayer } = useWorkspace()
  const canvasHostRef = useRef<HTMLDivElement>(null)
  const [fitScale, setFitScale] = useState(0.45)

  useEffect(() => {
    const host = canvasHostRef.current
    if (!host) {
      return
    }

    const computeScale = () => {
      const padding = 48
      const availableWidth = Math.max(160, host.clientWidth - padding)
      const availableHeight = Math.max(90, host.clientHeight - padding)
      const scaleX = availableWidth / activeScene.width
      const scaleY = availableHeight / activeScene.height
      setFitScale(Math.max(0.1, Math.min(scaleX, scaleY)))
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

  const layerById = new Map(activeScene.layers.map((layer) => [layer.id, layer]))

  const isLayerEffectivelyVisible = (layer: LayerItem): boolean => {
    if (!layer.visible) {
      return false
    }
    if (layer.parentId) {
      const parent = layerById.get(layer.parentId)
      return parent ? isLayerEffectivelyVisible(parent) : true
    }
    return true
  }

  const getLayerTransformAttr = (layer: LayerItem) => {
    const sx = layer.transform.scaleX / 100
    const sy = layer.transform.scaleY / 100
    return `translate(${layer.transform.x} ${layer.transform.y}) rotate(${layer.transform.rotation}) scale(${sx} ${sy})`
  }

  const renderLayerGraphic = (layer: LayerItem) => {
    if (!isLayerEffectivelyVisible(layer)) {
      return null
    }

    const parentGroup = layer.parentId ? layerById.get(layer.parentId) : null
    const parentOpacity = parentGroup ? parentGroup.transform.opacity / 100 : 1
    const opacity = (layer.transform.opacity / 100) * parentOpacity

    if (layer.kind === 'backdrop') {
      return (
        <g key={layer.id} opacity={opacity}>
          <rect
            x={0}
            y={0}
            width={activeScene.width}
            height={activeScene.height}
            fill={layer.appearance.fillColor}
          />
          <rect
            x={0}
            y={0}
            width={activeScene.width}
            height={activeScene.height}
            fill="url(#mf-stage-glow)"
          />
        </g>
      )
    }

    if (layer.id === 'layer-shape-primary' || layer.id === 'lt-card') {
      const rectW = layer.id === 'lt-card' ? 680 : 320
      const rectH = layer.id === 'lt-card' ? 300 : 180
      const rx = layer.appearance.cornerRadius ?? 16
      return (
        <g
          key={layer.id}
          transform={getLayerTransformAttr(layer)}
          opacity={opacity}
          style={{ cursor: 'pointer' }}
          onClick={(event) => {
            event.stopPropagation()
            dispatch({ type: 'SELECT_LAYER', layerId: layer.id })
          }}
        >
          <rect
            x={-rectW / 2}
            y={-rectH / 2}
            width={rectW}
            height={rectH}
            rx={rx}
            fill={layer.appearance.fillColor}
            stroke={layer.appearance.strokeColor}
            strokeWidth={layer.appearance.strokeWidth}
          />
          {layer.id === 'layer-shape-primary' && (
            <>
              <polygon
                points="0,-54 48,28 -48,28"
                fill="none"
                stroke={layer.appearance.strokeColor}
                strokeWidth={Math.max(1.5, layer.appearance.strokeWidth)}
                opacity={0.75}
              />
              <circle cx={0} cy={-4} r={14} fill={layer.appearance.strokeColor} opacity={0.85} />
            </>
          )}
        </g>
      )
    }

    if (layer.id === 'layer-decor-group') {
      return (
        <g
          key={layer.id}
          transform={getLayerTransformAttr(layer)}
          opacity={opacity}
          style={{ cursor: 'pointer' }}
          onClick={(event) => {
            event.stopPropagation()
            dispatch({ type: 'SELECT_LAYER', layerId: layer.id })
          }}
        >
          <path
            d="M -780 -420 H -720 M -780 -420 V -360 M 780 -420 H 720 M 780 -420 V -360 M -780 420 H -720 M -780 420 V 360 M 780 420 H 720 M 780 420 V 360"
            fill="none"
            stroke={layer.appearance.strokeColor}
            strokeWidth={Math.max(1, layer.appearance.strokeWidth)}
            strokeLinecap="round"
          />
        </g>
      )
    }

    if (layer.id === 'layer-decor-orbit') {
      return (
        <g
          key={layer.id}
          transform={getLayerTransformAttr(layer)}
          opacity={opacity}
          style={{ cursor: 'pointer' }}
          onClick={(event) => {
            event.stopPropagation()
            dispatch({ type: 'SELECT_LAYER', layerId: layer.id })
          }}
        >
          <ellipse
            cx={0}
            cy={0}
            rx={290}
            ry={110}
            fill={layer.appearance.fillColor === 'none' ? 'none' : layer.appearance.fillColor}
            stroke={layer.appearance.strokeColor}
            strokeWidth={Math.max(1, layer.appearance.strokeWidth)}
            strokeDasharray="10 8"
          />
        </g>
      )
    }

    if (layer.id === 'layer-decor-accent') {
      return (
        <g
          key={layer.id}
          transform={getLayerTransformAttr(layer)}
          opacity={opacity}
          style={{ cursor: 'pointer' }}
          onClick={(event) => {
            event.stopPropagation()
            dispatch({ type: 'SELECT_LAYER', layerId: layer.id })
          }}
        >
          <rect
            x={-180}
            y={-2}
            width={360}
            height={4}
            rx={layer.appearance.cornerRadius ?? 2}
            fill={layer.appearance.fillColor}
            stroke={layer.appearance.strokeColor}
            strokeWidth={layer.appearance.strokeWidth}
          />
        </g>
      )
    }

    if (layer.kind === 'text' && layer.typography) {
      const textAnchor =
        layer.typography.align === 'left'
          ? 'start'
          : layer.typography.align === 'right'
            ? 'end'
            : 'middle'

      return (
        <g
          key={layer.id}
          transform={getLayerTransformAttr(layer)}
          opacity={opacity}
          style={{ cursor: 'pointer' }}
          onClick={(event) => {
            event.stopPropagation()
            dispatch({ type: 'SELECT_LAYER', layerId: layer.id })
          }}
        >
          <text
            x={0}
            y={0}
            textAnchor={textAnchor}
            dominantBaseline="central"
            fill={layer.appearance.fillColor}
            stroke={layer.appearance.strokeWidth > 0 ? layer.appearance.strokeColor : 'none'}
            strokeWidth={layer.appearance.strokeWidth}
            fontFamily={layer.typography.fontFamily}
            fontSize={layer.typography.fontSize}
            fontWeight={layer.typography.fontWeight}
            letterSpacing={layer.typography.letterSpacing}
          >
            {layer.typography.content}
          </text>
        </g>
      )
    }

    return null
  }

  const renderSelectionBox = () => {
    if (!selectedLayer || !isLayerEffectivelyVisible(selectedLayer) || selectedLayer.kind === 'backdrop') {
      return null
    }

    let boxW = 360
    let boxH = 140
    if (selectedLayer.kind === 'text' && selectedLayer.typography) {
      boxW = Math.max(220, selectedLayer.typography.content.length * (selectedLayer.typography.fontSize * 0.56))
      boxH = selectedLayer.typography.fontSize * 1.4
    } else if (selectedLayer.id === 'layer-decor-group') {
      boxW = 1580
      boxH = 860
    } else if (selectedLayer.id === 'layer-decor-orbit') {
      boxW = 590
      boxH = 230
    } else if (selectedLayer.id === 'layer-decor-accent') {
      boxW = 380
      boxH = 28
    } else if (selectedLayer.id === 'lt-card') {
      boxW = 680
      boxH = 300
    }

    const offsetX =
      selectedLayer.kind === 'text' && selectedLayer.typography?.align === 'left'
        ? 0
        : selectedLayer.kind === 'text' && selectedLayer.typography?.align === 'right'
          ? -boxW
          : -boxW / 2

    return (
      <g transform={getLayerTransformAttr(selectedLayer)} pointerEvents="none">
        <rect
          x={offsetX}
          y={-boxH / 2}
          width={boxW}
          height={boxH}
          fill="none"
          stroke={selectedLayer.locked ? '#8b95a7' : '#6992f5'}
          strokeWidth={2 / effectiveScale}
          strokeDasharray={`${6 / effectiveScale} ${4 / effectiveScale}`}
        />
        {[
          [offsetX, -boxH / 2],
          [offsetX + boxW, -boxH / 2],
          [offsetX, boxH / 2],
          [offsetX + boxW, boxH / 2],
        ].map(([cx, cy], index) => {
          const handleSize = 8 / effectiveScale
          return (
            <rect
              key={index}
              x={cx - handleSize / 2}
              y={cy - handleSize / 2}
              width={handleSize}
              height={handleSize}
              fill="#eef2fb"
              stroke={selectedLayer.locked ? '#8b95a7' : '#6992f5'}
              strokeWidth={1.5 / effectiveScale}
            />
          )
        })}
      </g>
    )
  }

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

      <div
        className="viewport-canvas-host"
        ref={canvasHostRef}
        onClick={() => dispatch({ type: 'SELECT_LAYER', layerId: null })}
      >
        <div
          className="composition-frame"
          style={{
            width: `${frameWidth}px`,
            height: `${frameHeight}px`,
          }}
        >
          <svg
            className="composition-svg"
            viewBox={`0 0 ${activeScene.width} ${activeScene.height}`}
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label={`${activeScene.name} composition preview`}
          >
            <defs>
              <radialGradient id="mf-stage-glow" cx="50%" cy="42%" r="60%">
                <stop offset="0%" stopColor="#253452" stopOpacity="0.48" />
                <stop offset="100%" stopColor="#0f131b" stopOpacity="0" />
              </radialGradient>
              <pattern id="mf-grid-pattern" width="120" height="120" patternUnits="userSpaceOnUse">
                <path d="M 120 0 L 0 0 0 120" fill="none" stroke="#ffffff" strokeOpacity="0.05" strokeWidth="1" />
              </pattern>
            </defs>

            {activeScene.layers.map((layer) => renderLayerGraphic(layer))}

            {state.showGrid && (
              <g pointerEvents="none">
                <rect
                  x={0}
                  y={0}
                  width={activeScene.width}
                  height={activeScene.height}
                  fill="url(#mf-grid-pattern)"
                />
                <line
                  x1={activeScene.width / 2}
                  y1={0}
                  x2={activeScene.width / 2}
                  y2={activeScene.height}
                  stroke="#6992f5"
                  strokeOpacity="0.18"
                  strokeWidth="1.5"
                />
                <line
                  x1={0}
                  y1={activeScene.height / 2}
                  x2={activeScene.width}
                  y2={activeScene.height / 2}
                  stroke="#6992f5"
                  strokeOpacity="0.18"
                  strokeWidth="1.5"
                />
              </g>
            )}

            {state.showSafeGuides && (
              <g pointerEvents="none">
                <rect
                  x={96}
                  y={54}
                  width={1728}
                  height={972}
                  fill="none"
                  stroke="#f59f00"
                  strokeOpacity="0.45"
                  strokeWidth="2"
                  strokeDasharray="8 6"
                />
                <rect
                  x={192}
                  y={108}
                  width={1536}
                  height={864}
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
        </div>
      </div>
    </section>
  )
}
