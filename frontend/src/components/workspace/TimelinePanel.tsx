import { useRef, type PointerEvent as ReactPointerEvent } from 'react'
import {
  getDirectChildren,
  getTopLevelLayers,
  isLayerEffectivelyVisible,
} from '../../state/layerTree'
import { formatTimecode, useWorkspace } from '../../state/workspaceContext'
import type { KeyframeTrack, LayerItem } from '../../types/workspace'
import {
  ChevronIcon,
  LayerKindIcon,
  PauseIcon,
  PlayIcon,
  SkipBackIcon,
  SkipForwardIcon,
  StepBackIcon,
  StepForwardIcon,
  StopIcon,
} from './Icons'

type TimelineRow =
  | { kind: 'layer'; layer: LayerItem; depth: number }
  | { kind: 'property'; layer: LayerItem; track: KeyframeTrack; depth: number }

export function TimelinePanel() {
  const { state, dispatch, activeScene } = useWorkspace()
  const rulerRef = useRef<HTMLDivElement>(null)
  const isScrubbingRef = useRef(false)

  const pixelsPerFrame = 6 * state.timelineZoom
  const totalTimelineWidth = Math.max(640, activeScene.durationFrames * pixelsPerFrame + 48)
  const playheadLeftPx = state.currentTime * Math.max(1, activeScene.fps) * pixelsPerFrame

  const updateFrameFromClientX = (clientX: number) => {
    const ruler = rulerRef.current
    if (!ruler) {
      return
    }
    const rect = ruler.getBoundingClientRect()
    const relativeX = Math.max(0, clientX - rect.left)
    const frame = Math.round(relativeX / pixelsPerFrame)
    dispatch({ type: 'SET_CURRENT_FRAME', frame })
  }

  const handleRulerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    isScrubbingRef.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    dispatch({ type: 'SET_PLAYING', isPlaying: false })
    updateFrameFromClientX(event.clientX)
  }

  const handleRulerPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isScrubbingRef.current) {
      return
    }
    updateFrameFromClientX(event.clientX)
  }

  const handleRulerPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (isScrubbingRef.current) {
      isScrubbingRef.current = false
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    }
  }

  if (state.timelineCollapsed) {
    return (
      <section className="timeline-panel is-collapsed" aria-label="Timeline (collapsed)">
        <div className="timeline-header">
          <div className="timeline-header-left">
            <span className="panel-title">Timeline</span>
            <span className="timeline-timecode tabular-nums">
              {formatTimecode(state.currentFrame, activeScene.fps)} · Frame {state.currentFrame}
            </span>
          </div>
          <button
            type="button"
            className="compact-action-btn"
            onClick={() => dispatch({ type: 'TOGGLE_TIMELINE_PANEL' })}
          >
            Expand Timeline
          </button>
        </div>
      </section>
    )
  }

  const rows: TimelineRow[] = []
  const appendLayerRows = (layer: LayerItem, depth: number) => {
    rows.push({ kind: 'layer', layer, depth })
    if (layer.timelineExpanded && layer.keyframeTracks.length > 0) {
      for (const track of layer.keyframeTracks) {
        rows.push({ kind: 'property', layer, track, depth })
      }
    }
    const children = getDirectChildren(activeScene.layers, layer.id)
    if (children.length > 0 && layer.expanded) {
      for (const child of children) {
        appendLayerRows(child, depth + 1)
      }
    }
  }
  for (const topLayer of getTopLevelLayers(activeScene.layers)) {
    appendLayerRows(topLayer, 0)
  }

  const majorStep = state.timelineZoom >= 1.5 ? 15 : 30
  const minorStep = state.timelineZoom >= 1.5 ? 5 : 10
  const tickFrames: number[] = []
  for (let f = 0; f <= activeScene.durationFrames; f += minorStep) {
    tickFrames.push(f)
  }

  return (
    <section className="timeline-panel" aria-label="Timeline">
      <div className="timeline-header">
        <div className="timeline-header-left">
          <span className="panel-title">Timeline</span>

          <div className="transport-cluster" aria-label="Timeline playback controls">
            <button
              type="button"
              className="tiny-icon-btn"
              aria-label="Jump to start"
              title="Jump to frame 0"
              onClick={() => dispatch({ type: 'SET_CURRENT_FRAME', frame: 0 })}
            >
              <SkipBackIcon size={13} />
            </button>
            <button
              type="button"
              className="tiny-icon-btn"
              aria-label="Step back 1 frame"
              onClick={() => dispatch({ type: 'STEP_FRAME', delta: -1 })}
            >
              <StepBackIcon size={13} />
            </button>
            <button
              type="button"
              className={`tiny-icon-btn play-btn ${state.isPlaying ? 'is-playing' : ''}`}
              aria-label={state.isPlaying ? 'Pause' : 'Play'}
              onClick={() => dispatch({ type: 'TOGGLE_PLAYING' })}
            >
              {state.isPlaying ? <PauseIcon size={13} /> : <PlayIcon size={13} />}
            </button>
            <button
              type="button"
              className="tiny-icon-btn"
              aria-label="Stop"
              title="Stop playback and reset to start"
              onClick={() => dispatch({ type: 'STOP_PLAYBACK' })}
            >
              <StopIcon size={13} />
            </button>
            <button
              type="button"
              className="tiny-icon-btn"
              aria-label="Step forward 1 frame"
              onClick={() => dispatch({ type: 'STEP_FRAME', delta: 1 })}
            >
              <StepForwardIcon size={13} />
            </button>
            <button
              type="button"
              className="tiny-icon-btn"
              aria-label="Jump to end"
              title="Jump to end frame"
              onClick={() =>
                dispatch({ type: 'SET_CURRENT_FRAME', frame: activeScene.durationFrames })
              }
            >
              <SkipForwardIcon size={13} />
            </button>
          </div>

          <span className="timeline-timecode tabular-nums">
            {formatTimecode(state.currentFrame, activeScene.fps)}
          </span>
          <span className="timeline-frame-meta tabular-nums">
            Frame {state.currentFrame} / {activeScene.durationFrames} ·{' '}
            {state.currentTime.toFixed(2)}s / {(activeScene.durationFrames / activeScene.fps).toFixed(1)}s ·{' '}
            {activeScene.fps} fps
          </span>
        </div>

        <div className="timeline-header-right">
          <div className="timeline-zoom-group" aria-label="Timeline zoom">
            <button
              type="button"
              className="tiny-icon-btn"
              aria-label="Zoom out timeline"
              title="Zoom out timeline"
              onClick={() =>
                dispatch({ type: 'SET_TIMELINE_ZOOM', zoom: state.timelineZoom - 0.25 })
              }
            >
              −
            </button>
            <input
              type="range"
              min={0.5}
              max={2.5}
              step={0.1}
              className="studio-range timeline-zoom-slider"
              aria-label="Timeline zoom level"
              value={state.timelineZoom}
              onChange={(event) =>
                dispatch({ type: 'SET_TIMELINE_ZOOM', zoom: Number(event.target.value) })
              }
            />
            <button
              type="button"
              className="tiny-icon-btn"
              aria-label="Zoom in timeline"
              title="Zoom in timeline"
              onClick={() =>
                dispatch({ type: 'SET_TIMELINE_ZOOM', zoom: state.timelineZoom + 0.25 })
              }
            >
              +
            </button>
            <span className="timeline-zoom-readout tabular-nums">
              {Math.round(state.timelineZoom * 100)}%
            </span>
          </div>

          <button
            type="button"
            className="tiny-icon-btn"
            aria-label="Collapse Timeline panel"
            title="Collapse Timeline"
            onClick={() => dispatch({ type: 'TOGGLE_TIMELINE_PANEL' })}
          >
            <ChevronIcon expanded={true} />
          </button>
        </div>
      </div>

      <div className="timeline-body">
        <div className="timeline-split">
          <div className="timeline-track-headers">
            <div className="timeline-corner-cell">Layer / Property</div>
            {rows.map((row) => {
              if (row.kind === 'layer') {
                const { layer } = row
                const hasTracks = layer.keyframeTracks.length > 0
                const isSelected = state.selectedLayerId === layer.id
                return (
                  <div
                    key={`hdr-${layer.id}`}
                    className={`timeline-header-row ${isSelected ? 'is-selected' : ''}`}
                    style={{ paddingLeft: `${8 + row.depth * 14}px` }}
                    onClick={() => dispatch({ type: 'SELECT_LAYER', layerId: layer.id })}
                  >
                    <span className="track-disclosure-slot">
                      {hasTracks ? (
                        <button
                          type="button"
                          className="tiny-icon-btn"
                          aria-label={
                            layer.timelineExpanded
                              ? `Collapse ${layer.name} tracks`
                              : `Expand ${layer.name} tracks`
                          }
                          onClick={(event) => {
                            event.stopPropagation()
                            dispatch({
                              type: 'TOGGLE_TIMELINE_TRACK_EXPANDED',
                              layerId: layer.id,
                            })
                          }}
                        >
                          <ChevronIcon expanded={layer.timelineExpanded} />
                        </button>
                      ) : null}
                    </span>
                    <span
                      className="track-color-swatch"
                      style={{ backgroundColor: layer.trackColor }}
                    />
                    <LayerKindIcon kind={layer.kind} size={12} />
                    <span className="track-header-label">{layer.name}</span>
                  </div>
                )
              }

              return (
                <div
                  key={`hdr-${row.layer.id}-${row.track.id}`}
                  className="timeline-property-row"
                  style={{ paddingLeft: `${34 + row.depth * 14}px` }}
                >
                  <span className="property-track-label">{row.track.label}</span>
                  <span className="property-kf-count tabular-nums">
                    {row.track.frames.length} kf
                  </span>
                </div>
              )
            })}
          </div>

          <div className="timeline-lanes-scroll">
            <div className="timeline-lanes-canvas" style={{ width: `${totalTimelineWidth}px` }}>
              <div
                ref={rulerRef}
                className="timeline-ruler"
                role="slider"
                aria-label="Timeline playhead scrubber"
                aria-valuemin={0}
                aria-valuemax={activeScene.durationFrames}
                aria-valuenow={state.currentFrame}
                tabIndex={0}
                onPointerDown={handleRulerPointerDown}
                onPointerMove={handleRulerPointerMove}
                onPointerUp={handleRulerPointerUp}
                onPointerCancel={handleRulerPointerUp}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowLeft') {
                    dispatch({ type: 'STEP_FRAME', delta: -1 })
                  } else if (event.key === 'ArrowRight') {
                    dispatch({ type: 'STEP_FRAME', delta: 1 })
                  }
                }}
              >
                {tickFrames.map((frame) => {
                  const isMajor = frame % majorStep === 0
                  const secondsLabel = (frame / activeScene.fps).toFixed(1).replace(/\.0$/, '')
                  return (
                    <div
                      key={frame}
                      className={`ruler-tick ${isMajor ? 'is-major' : ''}`}
                      style={{ left: `${frame * pixelsPerFrame}px` }}
                    >
                      {isMajor && (
                        <span className="ruler-label tabular-nums">
                          {frame}f ({secondsLabel}s)
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>

              <div className="timeline-rows-container">
                {rows.map((row) => {
                  if (row.kind === 'layer') {
                    const { layer } = row
                    const barLeft = layer.startFrame * pixelsPerFrame
                    const barWidth = Math.max(12, (layer.endFrame - layer.startFrame) * pixelsPerFrame)
                    const isSelected = state.selectedLayerId === layer.id
                    const effectivelyVisible = isLayerEffectivelyVisible(
                      activeScene.layers,
                      layer.id,
                    )
                    return (
                      <div
                        key={`lane-${layer.id}`}
                        className={`timeline-lane-row ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => dispatch({ type: 'SELECT_LAYER', layerId: layer.id })}
                      >
                        <div
                          className={`timeline-duration-bar ${!effectivelyVisible ? 'is-dimmed' : ''}`}
                          style={{
                            left: `${barLeft}px`,
                            width: `${barWidth}px`,
                            borderColor: layer.trackColor,
                            backgroundColor: `${layer.trackColor}33`,
                          }}
                        >
                          <span className="duration-bar-label">{layer.name}</span>
                        </div>
                      </div>
                    )
                  }

                  return (
                    <div
                      key={`lane-${row.layer.id}-${row.track.id}`}
                      className="timeline-lane-row is-property"
                    >
                      {row.track.frames.map((frame) => {
                        const isAtPlayhead = frame === state.currentFrame
                        return (
                          <button
                            key={frame}
                            type="button"
                            className={`keyframe-diamond ${isAtPlayhead ? 'is-active' : ''}`}
                            style={{ left: `${frame * pixelsPerFrame}px` }}
                            title={`${row.layer.name} · ${row.track.label} @ frame ${frame}`}
                            aria-label={`${row.track.label} keyframe at frame ${frame}`}
                            onClick={(event) => {
                              event.stopPropagation()
                              dispatch({ type: 'SET_PLAYING', isPlaying: false })
                              dispatch({ type: 'SET_CURRENT_FRAME', frame })
                            }}
                          />
                        )
                      })}
                    </div>
                  )
                })}
              </div>

              <div
                className="timeline-playhead"
                style={{ left: `${playheadLeftPx}px` }}
                aria-hidden="true"
              >
                <div className="playhead-cap" />
                <div className="playhead-line" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
