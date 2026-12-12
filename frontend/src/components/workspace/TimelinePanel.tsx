import { useMemo, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { timesMatch } from '../../engine/animation/keyframeOperations'
import { ANIMATABLE_PROPERTY_LABELS } from '../../engine/animation/workspaceAdapter'
import {
  findLayerById,
  getDirectChildren,
  getTopLevelLayers,
  isLayerEffectivelyLocked,
  isLayerEffectivelyVisible,
} from '../../state/layerTree'
import { formatTimecode, useWorkspace } from '../../state/workspaceContext'
import type { AnimatableProperty, AnimationKeyframe } from '../../types/animation'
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
  | { kind: 'layer'; layer: LayerItem; depth: number; hasTracks: boolean }
  | {
      kind: 'animated-property'
      layer: LayerItem
      property: AnimatableProperty
      label: string
      keyframes: AnimationKeyframe[]
      depth: number
    }
  | { kind: 'legacy-property'; layer: LayerItem; track: KeyframeTrack; depth: number }

function getLayerAnimatedEntries(
  layer: LayerItem,
): Array<{ property: AnimatableProperty; label: string; keyframes: AnimationKeyframe[] }> {
  if (!layer.animatedProperties) {
    return []
  }
  const entries: Array<{
    property: AnimatableProperty
    label: string
    keyframes: AnimationKeyframe[]
  }> = []

  for (const [prop, track] of Object.entries(layer.animatedProperties)) {
    if (Array.isArray(track) && track.length > 0) {
      entries.push({
        property: prop as AnimatableProperty,
        label: ANIMATABLE_PROPERTY_LABELS[prop] ?? prop,
        keyframes: track,
      })
    }
  }
  return entries
}

export function TimelinePanel() {
  const { state, dispatch, activeScene, selectedLayerIds } = useWorkspace()
  const rulerRef = useRef<HTMLDivElement>(null)
  const isScrubbingRef = useRef(false)

  const safeFps = Math.max(1, activeScene.fps)
  const pixelsPerFrame = 6 * state.timelineZoom
  const pixelsPerSecond = safeFps * pixelsPerFrame
  const totalTimelineWidth = Math.max(640, activeScene.durationFrames * pixelsPerFrame + 48)
  const playheadLeftPx = Number((state.currentTime * pixelsPerSecond).toFixed(4))

  const updateTimeFromClientX = (clientX: number, referenceEl: HTMLElement | null) => {
    if (!referenceEl) {
      return
    }
    const rect = referenceEl.getBoundingClientRect()
    const relativeX = Math.max(0, clientX - rect.left)
    const frame = Math.round(relativeX / pixelsPerFrame)
    dispatch({ type: 'SET_CURRENT_FRAME', frame })
  }

  const handleRulerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    isScrubbingRef.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    dispatch({ type: 'SET_PLAYING', isPlaying: false })
    updateTimeFromClientX(event.clientX, rulerRef.current)
  }

  const handleRulerPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isScrubbingRef.current) {
      return
    }
    updateTimeFromClientX(event.clientX, rulerRef.current)
  }

  const handleRulerPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (isScrubbingRef.current) {
      isScrubbingRef.current = false
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    }
  }

  const rows = useMemo<TimelineRow[]>(() => {
    const built: TimelineRow[] = []
    const appendLayerRows = (layer: LayerItem, depth: number) => {
      const animatedEntries = getLayerAnimatedEntries(layer)
      const hasAnimated = animatedEntries.length > 0
      const hasLegacy = !hasAnimated && layer.keyframeTracks.length > 0
      const hasTracks = hasAnimated || hasLegacy

      built.push({ kind: 'layer', layer, depth, hasTracks })

      if (layer.timelineExpanded) {
        if (hasAnimated) {
          for (const entry of animatedEntries) {
            built.push({
              kind: 'animated-property',
              layer,
              property: entry.property,
              label: entry.label,
              keyframes: entry.keyframes,
              depth,
            })
          }
        } else if (hasLegacy) {
          for (const track of layer.keyframeTracks) {
            built.push({ kind: 'legacy-property', layer, track, depth })
          }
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

    return built
  }, [activeScene.layers])

  const majorStep = state.timelineZoom >= 1.5 ? 15 : 30
  const minorStep = state.timelineZoom >= 1.5 ? 5 : 10
  const tickFrames = useMemo(() => {
    const ticks: number[] = []
    for (let f = 0; f <= activeScene.durationFrames; f += minorStep) {
      ticks.push(f)
    }
    return ticks
  }, [activeScene.durationFrames, minorStep])

  const canDeleteSelectedKeyframe = useMemo(() => {
    if (!state.selectedKeyframe) {
      return false
    }
    const target = findLayerById(activeScene.layers, state.selectedKeyframe.layerId)
    if (!target) {
      return false
    }
    return !isLayerEffectivelyLocked(activeScene.layers, target.id)
  }, [state.selectedKeyframe, activeScene.layers])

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
            {state.currentTime.toFixed(2)}s /{' '}
            {(activeScene.durationFrames / safeFps).toFixed(1)}s · {activeScene.fps} fps
          </span>
        </div>

        <div className="timeline-header-right">
          {state.selectedKeyframe && (
            <button
              type="button"
              className="danger-action-btn"
              disabled={!canDeleteSelectedKeyframe}
              aria-label="Delete selected keyframe"
              onClick={() => {
                if (!state.selectedKeyframe) {
                  return
                }
                dispatch({
                  type: 'DELETE_KEYFRAME',
                  layerId: state.selectedKeyframe.layerId,
                  property: state.selectedKeyframe.property,
                  keyframeId: state.selectedKeyframe.keyframeId,
                })
              }}
            >
              Delete Keyframe
            </button>
          )}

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
                const { layer, hasTracks } = row
                const isSelected =
                  selectedLayerIds.includes(layer.id) || state.selectedLayerId === layer.id
                return (
                  <div
                    key={`hdr-${layer.id}`}
                    className={`timeline-header-row ${isSelected ? 'is-selected' : ''}`}
                    data-layer-id={layer.id}
                    aria-selected={isSelected}
                    style={{ paddingLeft: `${8 + row.depth * 14}px` }}
                    onClick={(event) =>
                      dispatch({
                        type: 'SELECT_LAYER',
                        layerId: layer.id,
                        mode: event.shiftKey
                          ? 'range'
                          : event.ctrlKey || event.metaKey
                            ? 'toggle'
                            : 'replace',
                      })
                    }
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

              if (row.kind === 'animated-property') {
                return (
                  <div
                    key={`hdr-${row.layer.id}-${row.property}`}
                    className="timeline-property-row"
                    style={{ paddingLeft: `${34 + row.depth * 14}px` }}
                  >
                    <span className="property-track-label">{row.label}</span>
                    <span className="property-kf-count tabular-nums">
                      {row.keyframes.length} kf
                    </span>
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
                    event.preventDefault()
                    event.stopPropagation()
                    dispatch({ type: 'STEP_FRAME', delta: -1 })
                  } else if (event.key === 'ArrowRight') {
                    event.preventDefault()
                    event.stopPropagation()
                    dispatch({ type: 'STEP_FRAME', delta: 1 })
                  }
                }}
              >
                {tickFrames.map((frame) => {
                  const isMajor = frame % majorStep === 0
                  const secondsLabel = (frame / safeFps).toFixed(1).replace(/\.0$/, '')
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
                    const isSelected =
                      selectedLayerIds.includes(layer.id) || state.selectedLayerId === layer.id
                    const effectivelyVisible = isLayerEffectivelyVisible(
                      activeScene.layers,
                      layer.id,
                    )
                    return (
                      <div
                        key={`lane-${layer.id}`}
                        className={`timeline-lane-row ${isSelected ? 'is-selected' : ''}`}
                        data-layer-id={layer.id}
                        onClick={(event) =>
                          dispatch({
                            type: 'SELECT_LAYER',
                            layerId: layer.id,
                            mode: event.shiftKey
                              ? 'range'
                              : event.ctrlKey || event.metaKey
                                ? 'toggle'
                                : 'replace',
                          })
                        }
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

                  if (row.kind === 'animated-property') {
                    return (
                      <div
                        key={`lane-${row.layer.id}-${row.property}`}
                        className="timeline-lane-row is-property"
                        data-track-layer={row.layer.id}
                        data-track-property={row.property}
                        onClick={(event) => {
                          dispatch({ type: 'SELECT_KEYFRAME', selection: null })
                          dispatch({ type: 'SET_PLAYING', isPlaying: false })
                          updateTimeFromClientX(event.clientX, event.currentTarget)
                        }}
                      >
                        {row.keyframes.map((kf) => {
                          const isAtPlayhead = timesMatch(kf.time, state.currentTime)
                          const isSelectedKf =
                            state.selectedKeyframe?.layerId === row.layer.id &&
                            state.selectedKeyframe?.property === row.property &&
                            state.selectedKeyframe?.keyframeId === kf.id
                          const leftPx = Number((kf.time * pixelsPerSecond).toFixed(4))

                          return (
                            <button
                              key={kf.id}
                              type="button"
                              data-keyframe-id={kf.id}
                              aria-pressed={isSelectedKf}
                              className={`keyframe-diamond ${isAtPlayhead ? 'is-active' : ''} ${
                                isSelectedKf ? 'is-selected-kf' : ''
                              }`}
                              style={{ left: `${leftPx}px` }}
                              title={`${row.layer.name} · ${row.label} @ ${kf.time.toFixed(2)}s (${kf.easing})`}
                              aria-label={`${row.label} keyframe at ${kf.time.toFixed(2)}s`}
                              onClick={(event) => {
                                event.stopPropagation()
                                dispatch({ type: 'SET_PLAYING', isPlaying: false })
                                dispatch({ type: 'SET_CURRENT_TIME', time: kf.time })
                                dispatch({
                                  type: 'SELECT_KEYFRAME',
                                  selection: {
                                    layerId: row.layer.id,
                                    property: row.property,
                                    keyframeId: kf.id,
                                  },
                                })
                              }}
                              onKeyDown={(event) => {
                                if (event.key === 'Delete' || event.key === 'Backspace') {
                                  event.preventDefault()
                                  event.stopPropagation()
                                  dispatch({
                                    type: 'DELETE_KEYFRAME',
                                    layerId: row.layer.id,
                                    property: row.property,
                                    keyframeId: kf.id,
                                  })
                                }
                              }}
                            />
                          )
                        })}
                      </div>
                    )
                  }

                  return (
                    <div
                      key={`lane-${row.layer.id}-${row.track.id}`}
                      className="timeline-lane-row is-property"
                      onClick={(event) => {
                        dispatch({ type: 'SET_PLAYING', isPlaying: false })
                        updateTimeFromClientX(event.clientX, event.currentTarget)
                      }}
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
