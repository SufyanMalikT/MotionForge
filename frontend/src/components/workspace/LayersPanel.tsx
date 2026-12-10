import {
  getDirectChildren,
  getTopLevelLayers,
  isLayerEffectivelyLocked,
  isLayerEffectivelyVisible,
} from '../../state/layerTree'
import { useWorkspace } from '../../state/workspaceContext'
import type { LayerItem } from '../../types/workspace'
import { ChevronIcon, EyeIcon, LayerKindIcon, LockIcon } from './Icons'

export function LayersPanel() {
  const { state, dispatch, activeScene } = useWorkspace()

  if (state.leftPanelCollapsed) {
    return (
      <aside className="panel panel-collapsed-rail" aria-label="Scene and Layers (collapsed)">
        <button
          type="button"
          className="rail-expand-btn"
          aria-label="Expand Scene & Layers panel"
          title="Expand Scene & Layers panel"
          onClick={() => dispatch({ type: 'TOGGLE_LEFT_PANEL' })}
        >
          <ChevronIcon expanded={false} />
          <span className="rail-label">Layers</span>
        </button>
      </aside>
    )
  }

  const topLevelLayers = getTopLevelLayers(activeScene.layers)

  const renderLayerRow = (layer: LayerItem, depth: number) => {
    const children = getDirectChildren(activeScene.layers, layer.id)
    const hasChildren = children.length > 0
    const isSelected = state.selectedLayerId === layer.id
    const effectivelyVisible = isLayerEffectivelyVisible(activeScene.layers, layer.id)
    const effectivelyLocked = isLayerEffectivelyLocked(activeScene.layers, layer.id)
    const hiddenByParent = layer.visible && !effectivelyVisible
    const lockedByParent = !layer.locked && effectivelyLocked

    return (
      <div key={layer.id}>
        <div
          className={`layer-row ${isSelected ? 'is-selected' : ''} ${!effectivelyVisible ? 'is-hidden-layer' : ''}`}
          style={{ paddingLeft: `${8 + depth * 16}px` }}
          onClick={() => dispatch({ type: 'SELECT_LAYER', layerId: layer.id })}
        >
          <span className="layer-disclosure-slot">
            {hasChildren ? (
              <button
                type="button"
                className="tiny-icon-btn"
                aria-label={layer.expanded ? `Collapse ${layer.name}` : `Expand ${layer.name}`}
                onClick={(event) => {
                  event.stopPropagation()
                  dispatch({ type: 'TOGGLE_LAYER_EXPANDED', layerId: layer.id })
                }}
              >
                <ChevronIcon expanded={layer.expanded} />
              </button>
            ) : null}
          </span>

          <span className="layer-kind-icon">
            <LayerKindIcon kind={layer.kind} />
          </span>

          <button
            type="button"
            className="layer-name-btn"
            onClick={(event) => {
              event.stopPropagation()
              dispatch({ type: 'SELECT_LAYER', layerId: layer.id })
            }}
          >
            <span className="layer-name-text">{layer.name}</span>
          </button>

          <div className="layer-row-actions">
            <button
              type="button"
              className={`tiny-icon-btn ${effectivelyVisible ? 'is-on' : 'is-off'}`}
              aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
              title={
                hiddenByParent
                  ? 'Hidden by parent layer (own visibility is enabled)'
                  : layer.visible
                    ? 'Hide layer'
                    : 'Show layer'
              }
              onClick={(event) => {
                event.stopPropagation()
                dispatch({ type: 'TOGGLE_LAYER_VISIBLE', layerId: layer.id })
              }}
            >
              <EyeIcon visible={layer.visible} />
            </button>
            <button
              type="button"
              className={`tiny-icon-btn ${effectivelyLocked ? 'is-locked' : ''}`}
              aria-label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
              title={
                lockedByParent
                  ? 'Locked by parent layer'
                  : layer.locked
                    ? 'Unlock layer'
                    : 'Lock layer'
              }
              onClick={(event) => {
                event.stopPropagation()
                dispatch({ type: 'TOGGLE_LAYER_LOCKED', layerId: layer.id })
              }}
            >
              <LockIcon locked={effectivelyLocked} />
            </button>
          </div>
        </div>

        {hasChildren && layer.expanded && children.map((child) => renderLayerRow(child, depth + 1))}
      </div>
    )
  }

  return (
    <aside className="panel left-panel" aria-label="Scene and Layers">
      <div className="panel-header">
        <span className="panel-title">Scene &amp; Layers</span>
        <button
          type="button"
          className="tiny-icon-btn"
          aria-label="Collapse Scene & Layers panel"
          title="Collapse panel"
          onClick={() => dispatch({ type: 'TOGGLE_LEFT_PANEL' })}
        >
          <ChevronIcon expanded={false} />
        </button>
      </div>

      <section className="panel-section scenes-section" aria-label="Scenes">
        <div className="section-subheader">
          <span className="section-label">Scenes</span>
          <span className="section-meta tabular-nums">{state.scenes.length}</span>
        </div>
        <div className="scenes-list">
          {state.scenes.map((scene) => {
            const isActive = scene.id === activeScene.id
            return (
              <button
                key={scene.id}
                type="button"
                className={`scene-item ${isActive ? 'is-active' : ''}`}
                onClick={() => dispatch({ type: 'SELECT_SCENE', sceneId: scene.id })}
              >
                <span className="scene-item-name">{scene.name}</span>
                <span className="scene-item-meta tabular-nums">
                  {scene.width}×{scene.height} · {scene.fps}fps
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="panel-section layers-section" aria-label="Layer hierarchy">
        <div className="section-subheader">
          <span className="section-label">Layers</span>
          <button
            type="button"
            className="compact-action-btn is-placeholder"
            disabled
            aria-disabled="true"
            title="Add Layer — disabled visual placeholder (layer creation scheduled for Phase 3)"
          >
            + Add Layer
          </button>
        </div>

        <div className="layers-tree" role="tree" aria-label="Composition layers">
          {topLevelLayers.map((layer) => renderLayerRow(layer, 0))}
        </div>

        <div className="panel-footer-hint">
          {state.selectedLayerId ? (
            <button
              type="button"
              className="subtle-link-btn"
              onClick={() => dispatch({ type: 'SELECT_LAYER', layerId: null })}
            >
              Clear selection
            </button>
          ) : (
            <span className="muted-hint">No layer selected</span>
          )}
        </div>
      </section>
    </aside>
  )
}
