import { getLockingAncestor, isLayerEffectivelyLocked } from '../../state/layerTree'
import { useWorkspace } from '../../state/workspaceContext'
import type { TextAlign } from '../../types/workspace'
import { ChevronIcon, LayerKindIcon, LockIcon } from './Icons'

const LOCAL_FONT_FAMILIES = ['Segoe UI', 'Cascadia Mono', 'Consolas', 'Georgia', 'Arial']

export function InspectorPanel() {
  const { state, dispatch, activeScene, selectedLayer } = useWorkspace()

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
              {selectedLayer.kind}
              {effectivelyLocked ? ' · Locked' : ''}
            </span>
          </div>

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

          <section className="inspector-section" aria-label="Transform">
            <h2 className="inspector-section-title">Transform</h2>

            <div className="inspector-grid-2">
              <label className="field-row">
                <span className="field-label">Position X</span>
                <input
                  type="number"
                  className="studio-input tabular-nums"
                  disabled={effectivelyLocked}
                  value={selectedLayer.transform.x}
                  onChange={(event) =>
                    dispatch({
                      type: 'UPDATE_LAYER_TRANSFORM',
                      layerId: selectedLayer.id,
                      patch: { x: updateNumber(event.target.value, selectedLayer.transform.x) },
                    })
                  }
                />
              </label>

              <label className="field-row">
                <span className="field-label">Position Y</span>
                <input
                  type="number"
                  className="studio-input tabular-nums"
                  disabled={effectivelyLocked}
                  value={selectedLayer.transform.y}
                  onChange={(event) =>
                    dispatch({
                      type: 'UPDATE_LAYER_TRANSFORM',
                      layerId: selectedLayer.id,
                      patch: { y: updateNumber(event.target.value, selectedLayer.transform.y) },
                    })
                  }
                />
              </label>

              <label className="field-row">
                <span className="field-label">Scale X (%)</span>
                <input
                  type="number"
                  className="studio-input tabular-nums"
                  disabled={effectivelyLocked}
                  value={selectedLayer.transform.scaleX}
                  onChange={(event) =>
                    dispatch({
                      type: 'UPDATE_LAYER_TRANSFORM',
                      layerId: selectedLayer.id,
                      patch: {
                        scaleX: updateNumber(event.target.value, selectedLayer.transform.scaleX),
                      },
                    })
                  }
                />
              </label>

              <label className="field-row">
                <span className="field-label">Scale Y (%)</span>
                <input
                  type="number"
                  className="studio-input tabular-nums"
                  disabled={effectivelyLocked}
                  value={selectedLayer.transform.scaleY}
                  onChange={(event) =>
                    dispatch({
                      type: 'UPDATE_LAYER_TRANSFORM',
                      layerId: selectedLayer.id,
                      patch: {
                        scaleY: updateNumber(event.target.value, selectedLayer.transform.scaleY),
                      },
                    })
                  }
                />
              </label>
            </div>

            <div className="inspector-stack">
              <label className="field-slider-row">
                <span className="field-label">Rotation (°)</span>
                <div className="slider-input-pair">
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    className="studio-range"
                    disabled={effectivelyLocked}
                    value={selectedLayer.transform.rotation}
                    onChange={(event) =>
                      dispatch({
                        type: 'UPDATE_LAYER_TRANSFORM',
                        layerId: selectedLayer.id,
                        patch: { rotation: Number(event.target.value) },
                      })
                    }
                  />
                  <input
                    type="number"
                    className="studio-input compact-num tabular-nums"
                    disabled={effectivelyLocked}
                    value={selectedLayer.transform.rotation}
                    onChange={(event) =>
                      dispatch({
                        type: 'UPDATE_LAYER_TRANSFORM',
                        layerId: selectedLayer.id,
                        patch: {
                          rotation: updateNumber(
                            event.target.value,
                            selectedLayer.transform.rotation,
                          ),
                        },
                      })
                    }
                  />
                </div>
              </label>

              <label className="field-slider-row">
                <span className="field-label">Opacity (%)</span>
                <div className="slider-input-pair">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    className="studio-range"
                    disabled={effectivelyLocked}
                    value={selectedLayer.transform.opacity}
                    onChange={(event) =>
                      dispatch({
                        type: 'UPDATE_LAYER_TRANSFORM',
                        layerId: selectedLayer.id,
                        patch: { opacity: Number(event.target.value) },
                      })
                    }
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    className="studio-input compact-num tabular-nums"
                    disabled={effectivelyLocked}
                    value={selectedLayer.transform.opacity}
                    onChange={(event) =>
                      dispatch({
                        type: 'UPDATE_LAYER_TRANSFORM',
                        layerId: selectedLayer.id,
                        patch: {
                          opacity: Math.max(
                            0,
                            Math.min(
                              100,
                              updateNumber(event.target.value, selectedLayer.transform.opacity),
                            ),
                          ),
                        },
                      })
                    }
                  />
                </div>
              </label>
            </div>
          </section>

          <section className="inspector-section" aria-label="Appearance">
            <h2 className="inspector-section-title">Appearance</h2>

            <div className="inspector-stack">
              <div className="color-field-row">
                <span className="field-label">Fill Color</span>
                <div className="color-control-group">
                  <input
                    type="color"
                    className="studio-color-swatch"
                    aria-label="Fill color"
                    disabled={effectivelyLocked}
                    value={
                      selectedLayer.appearance.fillColor === 'none'
                        ? '#000000'
                        : selectedLayer.appearance.fillColor
                    }
                    onChange={(event) =>
                      dispatch({
                        type: 'UPDATE_LAYER_APPEARANCE',
                        layerId: selectedLayer.id,
                        patch: { fillColor: event.target.value },
                      })
                    }
                  />
                  <input
                    type="text"
                    className="studio-input hex-input tabular-nums"
                    aria-label="Fill color value"
                    disabled={effectivelyLocked}
                    value={selectedLayer.appearance.fillColor}
                    onChange={(event) =>
                      dispatch({
                        type: 'UPDATE_LAYER_APPEARANCE',
                        layerId: selectedLayer.id,
                        patch: { fillColor: event.target.value },
                      })
                    }
                  />
                </div>
              </div>

              <div className="color-field-row">
                <span className="field-label">Stroke</span>
                <div className="color-control-group">
                  <input
                    type="color"
                    className="studio-color-swatch"
                    aria-label="Stroke color"
                    disabled={effectivelyLocked}
                    value={selectedLayer.appearance.strokeColor}
                    onChange={(event) =>
                      dispatch({
                        type: 'UPDATE_LAYER_APPEARANCE',
                        layerId: selectedLayer.id,
                        patch: { strokeColor: event.target.value },
                      })
                    }
                  />
                  <input
                    type="number"
                    min={0}
                    max={40}
                    step={0.5}
                    className="studio-input compact-num tabular-nums"
                    aria-label="Stroke width"
                    title="Stroke width (px)"
                    disabled={effectivelyLocked}
                    value={selectedLayer.appearance.strokeWidth}
                    onChange={(event) =>
                      dispatch({
                        type: 'UPDATE_LAYER_APPEARANCE',
                        layerId: selectedLayer.id,
                        patch: {
                          strokeWidth: Math.max(
                            0,
                            updateNumber(event.target.value, selectedLayer.appearance.strokeWidth),
                          ),
                        },
                      })
                    }
                  />
                </div>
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

          {selectedLayer.kind === 'text' && selectedLayer.typography && (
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
                  <label className="field-row">
                    <span className="field-label">Size (px)</span>
                    <input
                      type="number"
                      min={8}
                      max={280}
                      className="studio-input tabular-nums"
                      disabled={effectivelyLocked}
                      value={selectedLayer.typography.fontSize}
                      onChange={(event) =>
                        dispatch({
                          type: 'UPDATE_LAYER_TYPOGRAPHY',
                          layerId: selectedLayer.id,
                          patch: {
                            fontSize: Math.max(
                              8,
                              updateNumber(
                                event.target.value,
                                selectedLayer.typography?.fontSize ?? 48,
                              ),
                            ),
                          },
                        })
                      }
                    />
                  </label>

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
                  <label className="field-row">
                    <span className="field-label">Tracking</span>
                    <input
                      type="number"
                      min={-10}
                      max={40}
                      step={0.5}
                      className="studio-input tabular-nums"
                      disabled={effectivelyLocked}
                      value={selectedLayer.typography.letterSpacing}
                      onChange={(event) =>
                        dispatch({
                          type: 'UPDATE_LAYER_TYPOGRAPHY',
                          layerId: selectedLayer.id,
                          patch: {
                            letterSpacing: updateNumber(
                              event.target.value,
                              selectedLayer.typography?.letterSpacing ?? 0,
                            ),
                          },
                        })
                      }
                    />
                  </label>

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
