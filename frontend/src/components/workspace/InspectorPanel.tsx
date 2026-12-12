import { useEffect, useMemo, useRef, useState } from 'react'
import { evaluateObjectAtTime } from '../../engine/animation/evaluateAnimation'
import {
  findKeyframeAtTime,
  findKeyframeById,
  getEvaluatedPropertyValue,
  getPropertyTrackKeyframes,
  hasAnimatedKeyframes,
  validatePropertyValue,
} from '../../engine/animation/keyframeOperations'
import { frameToSeconds, secondsToFrame } from '../../engine/animation/time'
import {
  ANIMATABLE_PROPERTY_LABELS,
  workspaceLayerToAnimationObject,
} from '../../engine/animation/workspaceAdapter'
import {
  findLayerById,
  getLockingAncestor,
  isLayerEffectivelyLocked,
} from '../../state/layerTree'
import { useWorkspace } from '../../state/workspaceContext'
import {
  EASING_TYPES,
  type AnimatableProperty,
  type EasingType,
} from '../../types/animation'
import type { TextAlign } from '../../types/workspace'
import { ChevronIcon, LayerKindIcon, LockIcon } from './Icons'

const LOCAL_FONT_FAMILIES = ['Segoe UI', 'Cascadia Mono', 'Consolas', 'Georgia', 'Arial']

function toColorPickerHex(hex: string): string {
  const trimmed = hex.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed
  }
  if (/^#[0-9a-fA-F]{8}$/.test(trimmed)) {
    return trimmed.slice(0, 7)
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`
  }
  return '#000000'
}

function formatSecondsShort(time: number): string {
  return `${time.toFixed(3).replace(/\.?0+$/, '')}s`
}

export function InspectorPanel() {
  const {
    state,
    dispatch,
    activeScene,
    selectedLayer,
    selectedLayerIds,
    beginHistoryTransaction,
    commitHistoryTransaction,
  } = useWorkspace()
  const [validationError, setValidationError] = useState<string | null>(null)
  const [fillDraft, setFillDraft] = useState<string | null>(null)
  const [strokeDraft, setStrokeDraft] = useState<string | null>(null)
  const [kfColorDraft, setKfColorDraft] = useState<string | null>(null)
  const activePointerTxRef = useRef<string | null>(null)

  const safeFps = Math.max(1, activeScene.fps)
  const sceneDuration = frameToSeconds(activeScene.durationFrames, safeFps)

  useEffect(() => {
    setValidationError(null)
    setFillDraft(null)
    setStrokeDraft(null)
  }, [selectedLayer?.id, state.currentTime])

  useEffect(() => {
    setKfColorDraft(null)
  }, [state.selectedKeyframe?.keyframeId])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }
    const handleGlobalPointerEnd = () => {
      if (activePointerTxRef.current) {
        const key = activePointerTxRef.current
        activePointerTxRef.current = null
        commitHistoryTransaction(key)
      }
    }
    window.addEventListener('pointerup', handleGlobalPointerEnd)
    window.addEventListener('pointercancel', handleGlobalPointerEnd)
    return () => {
      window.removeEventListener('pointerup', handleGlobalPointerEnd)
      window.removeEventListener('pointercancel', handleGlobalPointerEnd)
      if (activePointerTxRef.current) {
        const key = activePointerTxRef.current
        activePointerTxRef.current = null
        commitHistoryTransaction(key)
      }
    }
  }, [commitHistoryTransaction])

  const getInputFocusHandlers = (txKey: string) => ({
    onFocus: () => beginHistoryTransaction(txKey),
    onBlur: () => commitHistoryTransaction(txKey),
  })

  const getContinuousDragHandlers = (txKey: string) => ({
    onPointerDown: () => {
      activePointerTxRef.current = txKey
      beginHistoryTransaction(txKey)
    },
    onPointerUp: () => {
      if (activePointerTxRef.current === txKey) {
        activePointerTxRef.current = null
      }
      commitHistoryTransaction(txKey)
    },
    onPointerCancel: () => {
      if (activePointerTxRef.current === txKey) {
        activePointerTxRef.current = null
      }
      commitHistoryTransaction(txKey)
    },
    onFocus: () => beginHistoryTransaction(txKey),
    onBlur: () => commitHistoryTransaction(txKey),
  })

  const selectedAnimObject = useMemo(
    () => (selectedLayer ? workspaceLayerToAnimationObject(selectedLayer, activeScene) : null),
    [selectedLayer, activeScene],
  )

  const evaluatedSelected = useMemo(
    () =>
      selectedAnimObject
        ? evaluateObjectAtTime(selectedAnimObject, Math.min(state.currentTime, sceneDuration))
        : null,
    [selectedAnimObject, state.currentTime, sceneDuration],
  )

  const selectedKeyframeInfo = useMemo(() => {
    if (!state.selectedKeyframe) {
      return null
    }
    const kfLayer = findLayerById(activeScene.layers, state.selectedKeyframe.layerId)
    if (!kfLayer) {
      return null
    }
    const kfAnimObj = workspaceLayerToAnimationObject(kfLayer, activeScene)
    const kf = findKeyframeById(
      kfAnimObj,
      state.selectedKeyframe.property,
      state.selectedKeyframe.keyframeId,
    )
    if (!kf) {
      return null
    }
    return {
      layer: kfLayer,
      animObject: kfAnimObj,
      property: state.selectedKeyframe.property,
      keyframe: kf,
      locked: isLayerEffectivelyLocked(activeScene.layers, kfLayer.id),
    }
  }, [state.selectedKeyframe, activeScene])

  const multiSelectionSummary = useMemo(() => {
    if (selectedLayerIds.length <= 1) {
      return null
    }
    let lockedCount = 0
    for (const id of selectedLayerIds) {
      if (isLayerEffectivelyLocked(activeScene.layers, id)) {
        lockedCount += 1
      }
    }
    return {
      total: selectedLayerIds.length,
      lockedCount,
    }
  }, [selectedLayerIds, activeScene.layers])

  if (state.rightPanelCollapsed) {
    return (
      <aside className="panel panel-collapsed-rail" aria-label="Properties Inspector (collapsed)">
        <button
          type="button"
          className="rail-expand-btn"
          aria-label="Expand Properties Inspector"
          title="Expand Properties Inspector"
          onClick={() => dispatch({ type: 'TOGGLE_RIGHT_PANEL' })}
        >
          <ChevronIcon expanded={false} />
          <span className="rail-label">Inspector</span>
        </button>
      </aside>
    )
  }

  const updateNumber = (raw: string, fallback: number): number => {
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? parsed : fallback
  }

  const effectivelyLocked = selectedLayer
    ? isLayerEffectivelyLocked(activeScene.layers, selectedLayer.id)
    : false
  const lockingAncestor = selectedLayer
    ? getLockingAncestor(activeScene.layers, selectedLayer.id)
    : null

  const getPropertyState = (property: AnimatableProperty) => {
    if (!selectedAnimObject || !evaluatedSelected) {
      return {
        evaluatedValue: 0 as number | string,
        isAnimated: false,
        keyframeAtPlayhead: null,
        canEditDirectly: false,
      }
    }
    const track = getPropertyTrackKeyframes(selectedAnimObject, property)
    const isAnimated = hasAnimatedKeyframes(selectedAnimObject, property)
    const keyframeAtPlayhead = findKeyframeAtTime(track, state.currentTime)
    const evaluatedValue = getEvaluatedPropertyValue(evaluatedSelected, property)
    const canEditDirectly = !effectivelyLocked && (!isAnimated || keyframeAtPlayhead !== null)
    return {
      evaluatedValue,
      isAnimated,
      keyframeAtPlayhead,
      canEditDirectly,
    }
  }

  const handleEditNumericProperty = (property: AnimatableProperty, rawValue: string) => {
    if (!selectedLayer || !selectedAnimObject || effectivelyLocked) {
      return
    }
    const parsed = Number(rawValue)
    const check = validatePropertyValue(selectedAnimObject.type, property, parsed)
    if (!check.ok) {
      setValidationError(check.error)
      return
    }
    setValidationError(null)
    dispatch({
      type: 'EDIT_ANIMATABLE_PROPERTY',
      layerId: selectedLayer.id,
      property,
      value: check.value,
    })
  }

  const handleEditColorProperty = (
    property: 'fill' | 'stroke',
    nextHex: string,
    fromPicker = false,
  ) => {
    if (!selectedLayer || !selectedAnimObject || effectivelyLocked) {
      return
    }
    if (!fromPicker) {
      if (property === 'fill') {
        setFillDraft(nextHex)
      } else {
        setStrokeDraft(nextHex)
      }
    }
    const check = validatePropertyValue(selectedAnimObject.type, property, nextHex)
    if (!check.ok) {
      setValidationError(check.error)
      return
    }
    setValidationError(null)
    if (property === 'fill') {
      setFillDraft(null)
    } else {
      setStrokeDraft(null)
    }
    dispatch({
      type: 'EDIT_ANIMATABLE_PROPERTY',
      layerId: selectedLayer.id,
      property,
      value: check.value,
    })
  }

  const handleKeyframeButtonClick = (property: AnimatableProperty) => {
    if (!selectedLayer || !selectedAnimObject || !evaluatedSelected || effectivelyLocked) {
      return
    }
    const { isAnimated, keyframeAtPlayhead, evaluatedValue } = getPropertyState(property)
    if (keyframeAtPlayhead) {
      dispatch({
        type: 'SELECT_KEYFRAME',
        selection: {
          layerId: selectedLayer.id,
          property,
          keyframeId: keyframeAtPlayhead.id,
        },
      })
      return
    }
    setValidationError(null)
    dispatch({
      type: 'UPSERT_KEYFRAME',
      layerId: selectedLayer.id,
      property,
      time: state.currentTime,
      value: evaluatedValue,
      easing: isAnimated ? 'LINEAR' : 'LINEAR',
    })
  }

  const renderKeyframeHeader = (property: AnimatableProperty, label: string) => {
    const { isAnimated, keyframeAtPlayhead } = getPropertyState(property)
    const isSelectedKf =
      Boolean(keyframeAtPlayhead) &&
      state.selectedKeyframe?.layerId === selectedLayer?.id &&
      state.selectedKeyframe?.property === property &&
      state.selectedKeyframe?.keyframeId === keyframeAtPlayhead?.id

    return (
      <div className="field-label-row">
        <span className="field-label">{label}</span>
        <span className="field-kf-actions">
          {isAnimated && !keyframeAtPlayhead && !effectivelyLocked && (
            <button
              type="button"
              className="kf-explicit-btn"
              aria-label={`Add keyframe for ${label} at current time`}
              title={`Add keyframe for ${label} at ${formatSecondsShort(state.currentTime)}`}
              onClick={() => handleKeyframeButtonClick(property)}
            >
              + Key
            </button>
          )}
          <button
            type="button"
            className={`kf-toggle-btn ${isAnimated ? 'is-animated' : ''} ${
              keyframeAtPlayhead ? 'is-at-playhead' : ''
            } ${isSelectedKf ? 'is-selected' : ''}`}
            disabled={effectivelyLocked}
            aria-label={
              keyframeAtPlayhead
                ? `Select keyframe for ${label}`
                : `Add keyframe for ${label}`
            }
            title={
              keyframeAtPlayhead
                ? `Keyframe at ${formatSecondsShort(keyframeAtPlayhead.time)} (click to inspect)`
                : `Add keyframe for ${label} at ${formatSecondsShort(state.currentTime)}`
            }
            onClick={() => handleKeyframeButtonClick(property)}
          >
            <span className="kf-diamond-glyph" aria-hidden="true" />
          </button>
        </span>
      </div>
    )
  }

  const posX = getPropertyState('position.x')
  const posY = getPropertyState('position.y')
  const scaleX = getPropertyState('scale.x')
  const scaleY = getPropertyState('scale.y')
  const rotation = getPropertyState('rotation')
  const opacity = getPropertyState('opacity')
  const fillState = getPropertyState('fill')
  const strokeState = getPropertyState('stroke')
  const strokeWidthState = getPropertyState('strokeWidth')
  const fontSizeState = getPropertyState('fontSize')
  const letterSpacingState = getPropertyState('letterSpacing')

  const isTextObject = selectedAnimObject?.type === 'TEXT'

  return (
    <aside className="panel right-panel" aria-label="Properties Inspector">
      <div className="panel-header">
        <span className="panel-title">Properties Inspector</span>
        <button
          type="button"
          className="tiny-icon-btn"
          aria-label="Collapse Properties Inspector"
          title="Collapse panel"
          onClick={() => dispatch({ type: 'TOGGLE_RIGHT_PANEL' })}
        >
          <ChevronIcon expanded={false} />
        </button>
      </div>

      {!selectedLayer ? (
        <div className="inspector-empty">
          <p className="inspector-empty-title">No Layer Selected</p>
          <p className="inspector-empty-copy">
            Select a layer in the Scene &amp; Layers panel or click an element in the composition
            viewport to inspect its properties.
          </p>
        </div>
      ) : (
        <div className="inspector-body">
          <div className="inspector-target-bar">
            <div className="inspector-target-id">
              <LayerKindIcon kind={selectedLayer.kind} size={14} />
              <span className="inspector-target-name">{selectedLayer.name}</span>
            </div>
            <span className="inspector-target-kind">
              {selectedAnimObject?.type.toLowerCase() ?? selectedLayer.kind}
              {effectivelyLocked ? ' · Locked' : ''}
            </span>
          </div>

          {multiSelectionSummary && (
            <div className="inspector-multi-select-banner" role="status">
              <span className="tabular-nums">
                {multiSelectionSummary.total} layers selected
                {multiSelectionSummary.lockedCount > 0
                  ? ` · ${multiSelectionSummary.lockedCount} locked`
                  : ''}
              </span>
              <span className="inspector-multi-select-hint">
                Arrow keys nudge unlocked
              </span>
            </div>
          )}

          {effectivelyLocked && (
            <div className="locked-notice" role="status">
              <span className="locked-notice-text">
                <LockIcon locked size={12} />
                <span>
                  {lockingAncestor
                    ? `Locked by parent (${lockingAncestor.name})`
                    : 'Layer is locked'}
                </span>
              </span>
              {selectedLayer.locked ? (
                <button
                  type="button"
                  className="compact-action-btn"
                  onClick={() =>
                    dispatch({ type: 'TOGGLE_LAYER_LOCKED', layerId: selectedLayer.id })
                  }
                >
                  Unlock
                </button>
              ) : lockingAncestor ? (
                <button
                  type="button"
                  className="compact-action-btn"
                  onClick={() =>
                    dispatch({ type: 'SELECT_LAYER', layerId: lockingAncestor.id })
                  }
                >
                  Select Parent
                </button>
              ) : null}
            </div>
          )}

          {validationError && (
            <div className="inspector-validation-error" role="alert">
              {validationError}
            </div>
          )}

          {selectedKeyframeInfo && (
            <section
              className="inspector-section selected-keyframe-card"
              aria-label="Selected Keyframe"
            >
              <h2 className="inspector-section-title">Selected Keyframe</h2>

              <div className="selected-kf-meta">
                <div className="selected-kf-meta-row">
                  <span>
                    {selectedKeyframeInfo.layer.name} ·{' '}
                    {ANIMATABLE_PROPERTY_LABELS[selectedKeyframeInfo.property] ??
                      selectedKeyframeInfo.property}
                  </span>
                  <span className="selected-kf-id">{selectedKeyframeInfo.keyframe.id}</span>
                </div>
                <div className="selected-kf-meta-row">
                  <span className="tabular-nums">
                    Time: {formatSecondsShort(selectedKeyframeInfo.keyframe.time)} (Frame{' '}
                    {secondsToFrame(selectedKeyframeInfo.keyframe.time, safeFps, 'round')})
                  </span>
                  <button
                    type="button"
                    className="compact-action-btn"
                    onClick={() => {
                      dispatch({ type: 'SET_PLAYING', isPlaying: false })
                      dispatch({
                        type: 'SET_CURRENT_TIME',
                        time: selectedKeyframeInfo.keyframe.time,
                      })
                    }}
                  >
                    Seek
                  </button>
                </div>
              </div>

              <div className="inspector-stack">
                {selectedKeyframeInfo.property === 'fill' ||
                selectedKeyframeInfo.property === 'stroke' ? (
                  <div className="color-field-row">
                    <span className="field-label">Value</span>
                    <div className="color-control-group">
                      <input
                        type="color"
                        className="studio-color-swatch"
                        aria-label="Selected keyframe color"
                        disabled={selectedKeyframeInfo.locked}
                        value={toColorPickerHex(String(selectedKeyframeInfo.keyframe.value))}
                        {...getContinuousDragHandlers(
                          `kf-color-${selectedKeyframeInfo.keyframe.id}`,
                        )}
                        onChange={(event) => {
                          setKfColorDraft(null)
                          setValidationError(null)
                          dispatch({
                            type: 'UPDATE_KEYFRAME',
                            layerId: selectedKeyframeInfo.layer.id,
                            property: selectedKeyframeInfo.property,
                            keyframeId: selectedKeyframeInfo.keyframe.id,
                            patch: { value: event.target.value },
                          })
                        }}
                      />
                      <input
                        type="text"
                        className="studio-input hex-input tabular-nums"
                        aria-label="Selected keyframe value"
                        disabled={selectedKeyframeInfo.locked}
                        value={kfColorDraft ?? String(selectedKeyframeInfo.keyframe.value)}
                        {...getInputFocusHandlers(
                          `kf-hex-${selectedKeyframeInfo.keyframe.id}`,
                        )}
                        onChange={(event) => {
                          const raw = event.target.value
                          setKfColorDraft(raw)
                          const check = validatePropertyValue(
                            selectedKeyframeInfo.animObject.type,
                            selectedKeyframeInfo.property,
                            raw,
                          )
                          if (!check.ok) {
                            setValidationError(check.error)
                            return
                          }
                          setValidationError(null)
                          setKfColorDraft(null)
                          dispatch({
                            type: 'UPDATE_KEYFRAME',
                            layerId: selectedKeyframeInfo.layer.id,
                            property: selectedKeyframeInfo.property,
                            keyframeId: selectedKeyframeInfo.keyframe.id,
                            patch: { value: check.value },
                          })
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <label className="field-row inline-split">
                    <span className="field-label">Value</span>
                    <input
                      type="number"
                      className="studio-input compact-num tabular-nums"
                      aria-label="Selected keyframe value"
                      disabled={selectedKeyframeInfo.locked}
                      value={Number(selectedKeyframeInfo.keyframe.value)}
                      {...getInputFocusHandlers(`kf-num-${selectedKeyframeInfo.keyframe.id}`)}
                      onChange={(event) => {
                        const parsed = Number(event.target.value)
                        const check = validatePropertyValue(
                          selectedKeyframeInfo.animObject.type,
                          selectedKeyframeInfo.property,
                          parsed,
                        )
                        if (!check.ok) {
                          setValidationError(check.error)
                          return
                        }
                        setValidationError(null)
                        dispatch({
                          type: 'UPDATE_KEYFRAME',
                          layerId: selectedKeyframeInfo.layer.id,
                          property: selectedKeyframeInfo.property,
                          keyframeId: selectedKeyframeInfo.keyframe.id,
                          patch: { value: check.value },
                        })
                      }}
                    />
                  </label>
                )}

                <label className="field-row inline-split">
                  <span className="field-label">Easing</span>
                  <select
                    className="studio-select"
                    aria-label="Keyframe easing"
                    disabled={selectedKeyframeInfo.locked}
                    value={selectedKeyframeInfo.keyframe.easing}
                    onChange={(event) =>
                      dispatch({
                        type: 'UPDATE_KEYFRAME',
                        layerId: selectedKeyframeInfo.layer.id,
                        property: selectedKeyframeInfo.property,
                        keyframeId: selectedKeyframeInfo.keyframe.id,
                        patch: { easing: event.target.value as EasingType },
                      })
                    }
                  >
                    {EASING_TYPES.map((easingOption) => (
                      <option key={easingOption} value={easingOption}>
                        {easingOption}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="selected-kf-actions">
                <button
                  type="button"
                  className="compact-action-btn"
                  onClick={() => dispatch({ type: 'SELECT_KEYFRAME', selection: null })}
                >
                  Deselect
                </button>
                <button
                  type="button"
                  className="danger-action-btn"
                  disabled={selectedKeyframeInfo.locked}
                  onClick={() =>
                    dispatch({
                      type: 'DELETE_KEYFRAME',
                      layerId: selectedKeyframeInfo.layer.id,
                      property: selectedKeyframeInfo.property,
                      keyframeId: selectedKeyframeInfo.keyframe.id,
                    })
                  }
                >
                  Delete Keyframe
                </button>
              </div>
            </section>
          )}

          <section className="inspector-section" aria-label="Transform">
            <h2 className="inspector-section-title">Transform</h2>

            <div className="inspector-grid-2">
              <div className="field-row">
                {renderKeyframeHeader('position.x', 'Position X')}
                <input
                  type="number"
                  aria-label="Position X"
                  className="studio-input tabular-nums"
                  disabled={!posX.canEditDirectly}
                  value={Number(posX.evaluatedValue)}
                  {...getInputFocusHandlers(`${selectedLayer.id}-position.x`)}
                  onChange={(event) =>
                    handleEditNumericProperty('position.x', event.target.value)
                  }
                />
              </div>

              <div className="field-row">
                {renderKeyframeHeader('position.y', 'Position Y')}
                <input
                  type="number"
                  aria-label="Position Y"
                  className="studio-input tabular-nums"
                  disabled={!posY.canEditDirectly}
                  value={Number(posY.evaluatedValue)}
                  {...getInputFocusHandlers(`${selectedLayer.id}-position.y`)}
                  onChange={(event) =>
                    handleEditNumericProperty('position.y', event.target.value)
                  }
                />
              </div>

              <div className="field-row">
                {renderKeyframeHeader('scale.x', 'Scale X (%)')}
                <input
                  type="number"
                  aria-label="Scale X (%)"
                  className="studio-input tabular-nums"
                  disabled={!scaleX.canEditDirectly}
                  value={Number(scaleX.evaluatedValue)}
                  {...getInputFocusHandlers(`${selectedLayer.id}-scale.x`)}
                  onChange={(event) =>
                    handleEditNumericProperty('scale.x', event.target.value)
                  }
                />
              </div>

              <div className="field-row">
                {renderKeyframeHeader('scale.y', 'Scale Y (%)')}
                <input
                  type="number"
                  aria-label="Scale Y (%)"
                  className="studio-input tabular-nums"
                  disabled={!scaleY.canEditDirectly}
                  value={Number(scaleY.evaluatedValue)}
                  {...getInputFocusHandlers(`${selectedLayer.id}-scale.y`)}
                  onChange={(event) =>
                    handleEditNumericProperty('scale.y', event.target.value)
                  }
                />
              </div>
            </div>

            <div className="inspector-stack">
              <div className="field-slider-row">
                {renderKeyframeHeader('rotation', 'Rotation (°)')}
                <div className="slider-input-pair">
                  <input
                    type="range"
                    aria-label="Rotation slider"
                    min={-180}
                    max={180}
                    step={1}
                    className="studio-range"
                    disabled={!rotation.canEditDirectly}
                    value={Number(rotation.evaluatedValue)}
                    {...getContinuousDragHandlers(`${selectedLayer.id}-rotation-slider`)}
                    onChange={(event) =>
                      handleEditNumericProperty('rotation', event.target.value)
                    }
                  />
                  <input
                    type="number"
                    aria-label="Rotation (°)"
                    className="studio-input compact-num tabular-nums"
                    disabled={!rotation.canEditDirectly}
                    value={Number(rotation.evaluatedValue)}
                    {...getInputFocusHandlers(`${selectedLayer.id}-rotation-num`)}
                    onChange={(event) =>
                      handleEditNumericProperty('rotation', event.target.value)
                    }
                  />
                </div>
              </div>

              <div className="field-slider-row">
                {renderKeyframeHeader('opacity', 'Opacity (%)')}
                <div className="slider-input-pair">
                  <input
                    type="range"
                    aria-label="Opacity slider"
                    min={0}
                    max={100}
                    step={1}
                    className="studio-range"
                    disabled={!opacity.canEditDirectly}
                    value={Number(opacity.evaluatedValue)}
                    {...getContinuousDragHandlers(`${selectedLayer.id}-opacity-slider`)}
                    onChange={(event) =>
                      handleEditNumericProperty('opacity', event.target.value)
                    }
                  />
                  <input
                    type="number"
                    aria-label="Opacity (%)"
                    min={0}
                    max={100}
                    className="studio-input compact-num tabular-nums"
                    disabled={!opacity.canEditDirectly}
                    value={Number(opacity.evaluatedValue)}
                    {...getInputFocusHandlers(`${selectedLayer.id}-opacity-num`)}
                    onChange={(event) =>
                      handleEditNumericProperty('opacity', event.target.value)
                    }
                  />
                </div>
              </div>
            </div>
          </section>

          <section className="inspector-section" aria-label="Appearance">
            <h2 className="inspector-section-title">Appearance</h2>

            <div className="inspector-stack">
              <div className="field-row">
                {renderKeyframeHeader('fill', 'Fill Color')}
                <div className="color-control-group">
                  <input
                    type="color"
                    className="studio-color-swatch"
                    aria-label="Fill color"
                    disabled={!fillState.canEditDirectly}
                    value={toColorPickerHex(String(fillState.evaluatedValue))}
                    {...getContinuousDragHandlers(`${selectedLayer.id}-fill-color`)}
                    onChange={(event) =>
                      handleEditColorProperty('fill', event.target.value, true)
                    }
                  />
                  <input
                    type="text"
                    className="studio-input hex-input tabular-nums"
                    aria-label="Fill color value"
                    disabled={!fillState.canEditDirectly}
                    value={fillDraft ?? String(fillState.evaluatedValue)}
                    {...getInputFocusHandlers(`${selectedLayer.id}-fill-hex`)}
                    onChange={(event) =>
                      handleEditColorProperty('fill', event.target.value, false)
                    }
                  />
                </div>
              </div>

              <div className="field-row">
                {renderKeyframeHeader('stroke', 'Stroke Color')}
                <div className="color-control-group">
                  <input
                    type="color"
                    className="studio-color-swatch"
                    aria-label="Stroke color"
                    disabled={!strokeState.canEditDirectly}
                    value={toColorPickerHex(String(strokeState.evaluatedValue))}
                    {...getContinuousDragHandlers(`${selectedLayer.id}-stroke-color`)}
                    onChange={(event) =>
                      handleEditColorProperty('stroke', event.target.value, true)
                    }
                  />
                  <input
                    type="text"
                    className="studio-input hex-input tabular-nums"
                    aria-label="Stroke color value"
                    disabled={!strokeState.canEditDirectly}
                    value={strokeDraft ?? String(strokeState.evaluatedValue)}
                    {...getInputFocusHandlers(`${selectedLayer.id}-stroke-hex`)}
                    onChange={(event) =>
                      handleEditColorProperty('stroke', event.target.value, false)
                    }
                  />
                </div>
              </div>

              <div className="field-row">
                {renderKeyframeHeader('strokeWidth', 'Stroke Width')}
                <input
                  type="number"
                  min={0}
                  max={40}
                  step={0.5}
                  className="studio-input compact-num tabular-nums"
                  aria-label="Stroke width"
                  title="Stroke width (px)"
                  disabled={!strokeWidthState.canEditDirectly}
                  value={Number(strokeWidthState.evaluatedValue)}
                  {...getInputFocusHandlers(`${selectedLayer.id}-strokeWidth`)}
                  onChange={(event) =>
                    handleEditNumericProperty('strokeWidth', event.target.value)
                  }
                />
              </div>

              {typeof selectedLayer.appearance.cornerRadius === 'number' && (
                <label className="field-row inline-split">
                  <span className="field-label">Corner Radius</span>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    className="studio-input compact-num tabular-nums"
                    disabled={effectivelyLocked}
                    value={selectedLayer.appearance.cornerRadius}
                    {...getInputFocusHandlers(`${selectedLayer.id}-cornerRadius`)}
                    onChange={(event) =>
                      dispatch({
                        type: 'UPDATE_LAYER_APPEARANCE',
                        layerId: selectedLayer.id,
                        patch: {
                          cornerRadius: Math.max(
                            0,
                            updateNumber(
                              event.target.value,
                              selectedLayer.appearance.cornerRadius ?? 0,
                            ),
                          ),
                        },
                      })
                    }
                  />
                </label>
              )}
            </div>
          </section>

          {isTextObject && selectedLayer.typography && (
            <section className="inspector-section" aria-label="Typography">
              <h2 className="inspector-section-title">Typography</h2>

              <div className="inspector-stack">
                <label className="field-row">
                  <span className="field-label">Text Content</span>
                  <input
                    type="text"
                    className="studio-input"
                    disabled={effectivelyLocked}
                    value={selectedLayer.typography.content}
                    {...getInputFocusHandlers(`${selectedLayer.id}-text-content`)}
                    onChange={(event) =>
                      dispatch({
                        type: 'UPDATE_LAYER_TYPOGRAPHY',
                        layerId: selectedLayer.id,
                        patch: { content: event.target.value },
                      })
                    }
                  />
                </label>

                <label className="field-row">
                  <span className="field-label">Font Family</span>
                  <select
                    className="studio-select full-width"
                    disabled={effectivelyLocked}
                    value={selectedLayer.typography.fontFamily}
                    onChange={(event) =>
                      dispatch({
                        type: 'UPDATE_LAYER_TYPOGRAPHY',
                        layerId: selectedLayer.id,
                        patch: { fontFamily: event.target.value },
                      })
                    }
                  >
                    {LOCAL_FONT_FAMILIES.map((family) => (
                      <option key={family} value={family}>
                        {family}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="inspector-grid-2">
                  <div className="field-row">
                    {renderKeyframeHeader('fontSize', 'Size (px)')}
                    <input
                      type="number"
                      aria-label="Font size (px)"
                      min={8}
                      max={280}
                      className="studio-input tabular-nums"
                      disabled={!fontSizeState.canEditDirectly}
                      value={Number(fontSizeState.evaluatedValue)}
                      {...getInputFocusHandlers(`${selectedLayer.id}-fontSize`)}
                      onChange={(event) =>
                        handleEditNumericProperty('fontSize', event.target.value)
                      }
                    />
                  </div>

                  <label className="field-row">
                    <span className="field-label">Weight</span>
                    <select
                      className="studio-select full-width tabular-nums"
                      disabled={effectivelyLocked}
                      value={selectedLayer.typography.fontWeight}
                      onChange={(event) =>
                        dispatch({
                          type: 'UPDATE_LAYER_TYPOGRAPHY',
                          layerId: selectedLayer.id,
                          patch: {
                            fontWeight: Number(event.target.value) as 400 | 500 | 600 | 700,
                          },
                        })
                      }
                    >
                      <option value={400}>Regular (400)</option>
                      <option value={500}>Medium (500)</option>
                      <option value={600}>SemiBold (600)</option>
                      <option value={700}>Bold (700)</option>
                    </select>
                  </label>
                </div>

                <div className="inspector-grid-2">
                  <div className="field-row">
                    {renderKeyframeHeader('letterSpacing', 'Tracking')}
                    <input
                      type="number"
                      aria-label="Letter spacing"
                      min={-10}
                      max={40}
                      step={0.5}
                      className="studio-input tabular-nums"
                      disabled={!letterSpacingState.canEditDirectly}
                      value={Number(letterSpacingState.evaluatedValue)}
                      {...getInputFocusHandlers(`${selectedLayer.id}-letterSpacing`)}
                      onChange={(event) =>
                        handleEditNumericProperty('letterSpacing', event.target.value)
                      }
                    />
                  </div>

                  <div className="field-row">
                    <span className="field-label">Align</span>
                    <div className="segmented-group" role="group" aria-label="Text alignment">
                      {(['left', 'center', 'right'] as TextAlign[]).map((alignOption) => (
                        <button
                          key={alignOption}
                          type="button"
                          className={`segmented-btn ${selectedLayer.typography?.align === alignOption ? 'is-active' : ''}`}
                          disabled={effectivelyLocked}
                          onClick={() =>
                            dispatch({
                              type: 'UPDATE_LAYER_TYPOGRAPHY',
                              layerId: selectedLayer.id,
                              patch: { align: alignOption },
                            })
                          }
                        >
                          {alignOption.charAt(0).toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </aside>
  )
}
