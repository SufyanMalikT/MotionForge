import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import {
  CREATABLE_OBJECT_METADATA,
  CREATABLE_OBJECT_TYPES,
  type CreatableObjectType,
} from '../../engine/animation/objectFactory'
import {
  canReorderLayer,
  isGroupLayer,
  type LayerDropPosition,
} from '../../state/layerOperations'
import {
  findLayerById,
  getDirectChildren,
  getTopLevelLayers,
  isLayerEffectivelyLocked,
  isLayerEffectivelyVisible,
} from '../../state/layerTree'
import { useWorkspace } from '../../state/workspaceContext'
import type { LayerItem } from '../../types/workspace'
import {
  ChevronIcon,
  DuplicateIcon,
  EyeIcon,
  GroupIcon,
  LayerKindIcon,
  LockIcon,
  ObjectTypeIcon,
  RenameIcon,
  TrashIcon,
  UngroupIcon,
} from './Icons'

interface DropTargetIndicator {
  layerId: string
  position: LayerDropPosition
}

function resolveDropPosition(
  clientY: number,
  rect: DOMRect,
  isGroup: boolean,
): LayerDropPosition {
  if (rect.height <= 0) {
    return isGroup ? 'inside' : 'before'
  }
  const ratio = (clientY - rect.top) / rect.height
  if (isGroup) {
    if (ratio < 0.28) {
      return 'before'
    }
    if (ratio > 0.72) {
      return 'after'
    }
    return 'inside'
  }
  return ratio < 0.5 ? 'before' : 'after'
}

export function LayersPanel() {
  const { state, dispatch, activeScene, selectedLayer, selectedLayerIds } = useWorkspace()
  const [addMenuOpen, setAddMenuOpen] = useState(false)
  const [editingLayerId, setEditingLayerId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [draggedLayerId, setDraggedLayerId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTargetIndicator | null>(null)

  const addMenuRef = useRef<HTMLDivElement>(null)
  const renameInputRef = useRef<HTMLInputElement>(null)
  const layersTreeRef = useRef<HTMLDivElement>(null)
  const ignoreNextBlurRef = useRef(false)
  const draggedLayerIdRef = useRef<string | null>(null)

  useEffect(() => {
    if (!addMenuOpen) {
      return
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(event.target as Node)) {
        setAddMenuOpen(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setAddMenuOpen(false)
      }
    }

    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [addMenuOpen])

  useEffect(() => {
    if (!editingLayerId) {
      return
    }
    const existing = findLayerById(activeScene.layers, editingLayerId)
    if (!existing) {
      setEditingLayerId(null)
      setRenameDraft('')
      return
    }
    if (renameInputRef.current) {
      renameInputRef.current.focus()
      renameInputRef.current.select()
    }
  }, [editingLayerId, activeScene.id, activeScene.layers])

  const visibleOrderIds = useMemo(() => {
    const ids: string[] = []
    const visit = (layer: LayerItem) => {
      ids.push(layer.id)
      const children = getDirectChildren(activeScene.layers, layer.id)
      if (children.length > 0 && layer.expanded) {
        for (const child of children) {
          visit(child)
        }
      }
    }
    for (const top of getTopLevelLayers(activeScene.layers)) {
      visit(top)
    }
    return ids
  }, [activeScene.layers])

  const handleCreateObject = (objectType: CreatableObjectType) => {
    dispatch({ type: 'CREATE_OBJECT', objectType })
    setAddMenuOpen(false)
  }

  const startRename = (layer: LayerItem) => {
    dispatch({ type: 'SELECT_LAYER', layerId: layer.id })
    setEditingLayerId(layer.id)
    setRenameDraft(layer.name)
    ignoreNextBlurRef.current = false
  }

  const cancelRename = () => {
    ignoreNextBlurRef.current = true
    setEditingLayerId(null)
    setRenameDraft('')
  }

  const commitRename = () => {
    if (!editingLayerId) {
      return
    }
    const trimmed = renameDraft.trim()
    const targetId = editingLayerId
    ignoreNextBlurRef.current = true
    setEditingLayerId(null)
    setRenameDraft('')
    if (trimmed.length > 0) {
      dispatch({ type: 'RENAME_LAYER', layerId: targetId, name: trimmed })
    }
  }

  const selectLayerFromEvent = (layerId: string, event: ReactMouseEvent) => {
    if (event.shiftKey) {
      dispatch({
        type: 'SELECT_LAYER',
        layerId,
        mode: 'range',
        visibleOrderIds,
      })
      return
    }
    if (event.ctrlKey || event.metaKey) {
      dispatch({
        type: 'SELECT_LAYER',
        layerId,
        mode: 'toggle',
      })
      return
    }
    dispatch({
      type: 'SELECT_LAYER',
      layerId,
      mode: 'replace',
    })
  }

  const clearDragState = () => {
    draggedLayerIdRef.current = null
    setDraggedLayerId(null)
    setDropTarget(null)
  }

  const autoScrollTreeOnDrag = (clientY: number) => {
    const treeEl = layersTreeRef.current
    if (!treeEl) {
      return
    }
    const treeRect = treeEl.getBoundingClientRect()
    if (treeRect.height <= 0) {
      return
    }
    const edgeZonePx = 24
    if (clientY < treeRect.top + edgeZonePx) {
      treeEl.scrollTop -= 10
    } else if (clientY > treeRect.bottom - edgeZonePx) {
      treeEl.scrollTop += 10
    }
  }

  const selectedLayerLocked = selectedLayer
    ? isLayerEffectivelyLocked(activeScene.layers, selectedLayer.id)
    : false

  const canGroupSelection = selectedLayerIds.some((id) => {
    const layer = findLayerById(activeScene.layers, id)
    return (
      layer !== null &&
      layer.kind !== 'backdrop' &&
      !isLayerEffectivelyLocked(activeScene.layers, id)
    )
  })

  const canUngroupSelection = Boolean(
    selectedLayer && isGroupLayer(selectedLayer) && !selectedLayerLocked,
  )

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
    const isGroup = isGroupLayer(layer)
    const isSelected = selectedLayerIds.includes(layer.id)
    const isEditing = editingLayerId === layer.id
    const isDragging = draggedLayerId === layer.id
    const dropPosForRow = dropTarget?.layerId === layer.id ? dropTarget.position : null
    const effectivelyVisible = isLayerEffectivelyVisible(activeScene.layers, layer.id)
    const effectivelyLocked = isLayerEffectivelyLocked(activeScene.layers, layer.id)
    const hiddenByParent = layer.visible && !effectivelyVisible
    const lockedByParent = !layer.locked && effectivelyLocked

    const rowClasses = [
      'layer-row',
      isSelected ? 'is-selected' : '',
      !effectivelyVisible ? 'is-hidden-layer' : '',
      isDragging ? 'is-dragging' : '',
      dropPosForRow === 'before' ? 'drop-before' : '',
      dropPosForRow === 'after' ? 'drop-after' : '',
      dropPosForRow === 'inside' ? 'drop-inside' : '',
    ]
      .filter(Boolean)
      .join(' ')

    const handleDragStart = (event: ReactDragEvent<HTMLDivElement>) => {
      if (effectivelyLocked || isEditing) {
        event.preventDefault()
        return
      }
      draggedLayerIdRef.current = layer.id
      setDraggedLayerId(layer.id)
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', layer.id)
      }
    }

    const handleDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
      const sourceId =
        draggedLayerIdRef.current || event.dataTransfer?.getData('text/plain') || ''
      if (!sourceId) {
        return
      }
      autoScrollTreeOnDrag(event.clientY)
      const rect = event.currentTarget.getBoundingClientRect()
      const position = resolveDropPosition(event.clientY, rect, isGroup)

      if (!canReorderLayer(activeScene.layers, sourceId, layer.id, position)) {
        if (dropTarget?.layerId === layer.id) {
          setDropTarget(null)
        }
        return
      }

      event.preventDefault()
      event.stopPropagation()
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'move'
      }
      if (dropTarget?.layerId !== layer.id || dropTarget.position !== position) {
        setDropTarget({ layerId: layer.id, position })
      }
    }

    const handleDrop = (event: ReactDragEvent<HTMLDivElement>) => {
      const sourceId =
        draggedLayerIdRef.current || event.dataTransfer?.getData('text/plain') || ''
      const rect = event.currentTarget.getBoundingClientRect()
      const position = resolveDropPosition(event.clientY, rect, isGroup)

      if (sourceId && canReorderLayer(activeScene.layers, sourceId, layer.id, position)) {
        event.preventDefault()
        event.stopPropagation()
        dispatch({
          type: 'REORDER_LAYER',
          sourceLayerId: sourceId,
          targetLayerId: layer.id,
          position,
        })
      }
      clearDragState()
    }

    return (
      <div key={layer.id}>
        <div
          className={rowClasses}
          role="treeitem"
          aria-selected={isSelected}
          aria-expanded={hasChildren || isGroup ? layer.expanded : undefined}
          data-layer-id={layer.id}
          data-depth={depth}
          draggable={!effectivelyLocked && !isEditing}
          style={{ paddingLeft: `${8 + depth * 16}px` }}
          onClick={(event) => {
            if (!isEditing) {
              selectLayerFromEvent(layer.id, event)
            }
          }}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragLeave={() => {
            if (dropTarget?.layerId === layer.id) {
              setDropTarget(null)
            }
          }}
          onDrop={handleDrop}
          onDragEnd={clearDragState}
        >
          <span className="layer-disclosure-slot">
            {hasChildren || isGroup ? (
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

          {isEditing ? (
            <input
              ref={renameInputRef}
              type="text"
              className="layer-rename-input"
              aria-label={`Rename ${layer.name}`}
              value={renameDraft}
              onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onChange={(event) => setRenameDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  event.stopPropagation()
                  commitRename()
                } else if (event.key === 'Escape') {
                  event.preventDefault()
                  event.stopPropagation()
                  cancelRename()
                }
              }}
              onBlur={() => {
                if (ignoreNextBlurRef.current) {
                  ignoreNextBlurRef.current = false
                  return
                }
                commitRename()
              }}
            />
          ) : (
            <button
              type="button"
              className="layer-name-btn"
              title="Click to select · Ctrl/Shift+Click to multi-select · Double-click to rename"
              onClick={(event) => {
                event.stopPropagation()
                selectLayerFromEvent(layer.id, event)
              }}
              onDoubleClick={(event) => {
                event.stopPropagation()
                startRename(layer)
              }}
            >
              <span className="layer-name-text">{layer.name}</span>
            </button>
          )}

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

        {(hasChildren || isGroup) &&
          layer.expanded &&
          children.map((child) => renderLayerRow(child, depth + 1))}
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
          <div className="layers-add-wrapper" ref={addMenuRef}>
            <button
              type="button"
              className={`compact-action-btn ${addMenuOpen ? 'is-active' : ''}`}
              aria-label="Add Layer"
              aria-expanded={addMenuOpen}
              aria-haspopup="menu"
              title="Add shape or text layer to the active scene"
              onClick={() => setAddMenuOpen((open) => !open)}
            >
              + Add Layer
            </button>
            {addMenuOpen && (
              <div
                className="menu-dropdown layers-add-dropdown"
                role="menu"
                aria-label="Add layer object menu"
              >
                {CREATABLE_OBJECT_TYPES.map((objectType) => {
                  const meta = CREATABLE_OBJECT_METADATA[objectType]
                  return (
                    <button
                      key={objectType}
                      type="button"
                      role="menuitem"
                      className="menu-item"
                      title={meta.tooltip}
                      onClick={() => handleCreateObject(objectType)}
                    >
                      <span className="menu-item-icon" aria-hidden="true">
                        <ObjectTypeIcon type={objectType} size={13} />
                      </span>
                      <span className="menu-item-label">{meta.label}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        <div className="layers-action-bar" role="toolbar" aria-label="Layer actions">
          <button
            type="button"
            className="compact-action-btn"
            aria-label="Rename selected layer"
            title={selectedLayer ? `Rename ${selectedLayer.name}` : 'Select a layer to rename'}
            disabled={!selectedLayer || editingLayerId !== null}
            onClick={() => {
              if (selectedLayer) {
                startRename(selectedLayer)
              }
            }}
          >
            <RenameIcon size={11} />
            <span>Rename</span>
          </button>
          <button
            type="button"
            className="compact-action-btn"
            aria-label="Duplicate selected layer"
            title={
              selectedLayer
                ? `Duplicate ${selectedLayer.name} (Ctrl+D)`
                : 'Select a layer to duplicate'
            }
            disabled={!selectedLayer}
            onClick={() => {
              if (selectedLayer) {
                dispatch({ type: 'DUPLICATE_LAYER', layerId: selectedLayer.id })
              }
            }}
          >
            <DuplicateIcon size={11} />
            <span>Duplicate</span>
          </button>
          <button
            type="button"
            className="compact-action-btn"
            aria-label="Group selected layers"
            title={
              canGroupSelection
                ? 'Group selected layers (Ctrl+G)'
                : 'Select one or more unlocked layers to group'
            }
            disabled={!canGroupSelection}
            onClick={() => {
              if (canGroupSelection) {
                dispatch({ type: 'GROUP_LAYERS', layerIds: selectedLayerIds })
              }
            }}
          >
            <GroupIcon size={11} />
            <span>Group</span>
          </button>
          <button
            type="button"
            className="compact-action-btn"
            aria-label="Ungroup selected group"
            title={
              canUngroupSelection
                ? `Ungroup ${selectedLayer?.name} (Ctrl+Shift+G)`
                : 'Select an unlocked group to ungroup'
            }
            disabled={!canUngroupSelection}
            onClick={() => {
              if (selectedLayer && canUngroupSelection) {
                dispatch({ type: 'UNGROUP_LAYER', layerId: selectedLayer.id })
              }
            }}
          >
            <UngroupIcon size={11} />
            <span>Ungroup</span>
          </button>
          <button
            type="button"
            className="compact-action-btn is-danger"
            aria-label="Delete selected layer"
            title={
              !selectedLayer
                ? 'Select a layer to delete'
                : selectedLayerLocked
                  ? 'Locked layers cannot be deleted — unlock first'
                  : `Delete ${selectedLayer.name} (Del / Backspace)`
            }
            disabled={!selectedLayer || selectedLayerLocked}
            onClick={() => {
              if (selectedLayer && !selectedLayerLocked) {
                dispatch({ type: 'DELETE_LAYER', layerId: selectedLayer.id })
              }
            }}
          >
            <TrashIcon size={11} />
            <span>Delete</span>
          </button>
        </div>

        <div className="layers-tree" ref={layersTreeRef} role="tree" aria-label="Composition layers">
          {topLevelLayers.map((layer) => renderLayerRow(layer, 0))}
        </div>

        <div className="panel-footer-hint">
          {selectedLayerIds.length > 0 ? (
            <button
              type="button"
              className="subtle-link-btn"
              onClick={() => dispatch({ type: 'SELECT_LAYER', layerId: null })}
            >
              {selectedLayerIds.length > 1
                ? `${selectedLayerIds.length} layers selected · Clear`
                : 'Clear selection'}
            </button>
          ) : (
            <span className="muted-hint">No layer selected</span>
          )}
        </div>
      </section>
    </aside>
  )
}
