import { useEffect, useMemo, useRef, useState } from 'react'
import { evaluateSceneAtTime } from '../../engine/animation/evaluateAnimation'
import { workspaceSceneToAnimationScene } from '../../engine/animation/workspaceAdapter'
import { flattenLayersInOrder } from '../../state/layerTree'
import { useWorkspace } from '../../state/workspaceContext'
import { AnimationSvgRenderer } from '../animation/AnimationSvgRenderer'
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
  const { state, dispatch, activeScene } = useWorkspace()
  const canvasHostRef = useRef<HTMLDivElement>(null)
  const [fitScale, setFitScale] = useState(0.45)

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

  const backdropObjectIds = useMemo(() => {
    const ids = new Set<string>()
    for (const layer of flattenLayersInOrder(activeScene.layers)) {
      if (layer.kind === 'backdrop') {
        ids.add(layer.id)
      }
    }
    return ids
  }, [activeScene.layers])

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
            aspectRatio: `${activeScene.width} / ${activeScene.height}`,
          }}
        >
          <AnimationSvgRenderer
            scene={evaluatedScene}
            width={activeScene.width}
            height={activeScene.height}
            background={activeScene.background ?? '#0f131b'}
            selectedObjectId={state.selectedLayerId}
            nonSelectableObjectIds={backdropObjectIds}
            effectiveScale={effectiveScale}
            showGrid={state.showGrid}
            showSafeGuides={state.showSafeGuides}
            onSelectObject={(layerId) => dispatch({ type: 'SELECT_LAYER', layerId })}
            ariaLabel={`${activeScene.name} composition preview`}
          />
        </div>
      </div>
    </section>
  )
}
