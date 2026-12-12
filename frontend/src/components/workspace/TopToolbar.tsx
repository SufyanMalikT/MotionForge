import { useEffect, useRef, type ReactNode } from 'react'
import {
  CREATABLE_OBJECT_METADATA,
  CREATABLE_OBJECT_TYPES,
} from '../../engine/animation/objectFactory'
import { isGroupLayer } from '../../state/layerOperations'
import { findLayerById, isLayerEffectivelyLocked } from '../../state/layerTree'
import { formatTimecode, useWorkspace } from '../../state/workspaceContext'
import type { PreviewQuality, TopMenuId, WorkspaceLayoutPreset } from '../../types/workspace'
import {
  MotionForgeMark,
  ObjectTypeIcon,
  PanelToggleIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RedoIcon,
  SkipBackIcon,
  SkipForwardIcon,
  StepBackIcon,
  StepForwardIcon,
  StopIcon,
  UndoIcon,
} from './Icons'

interface MenuEntry {
  id: string
  label: string
  shortcut?: string
  tooltip?: string
  icon?: ReactNode
  disabled?: boolean
  checked?: boolean
  onSelect?: () => void
}

export function TopToolbar() {
  const {
    state,
    dispatch,
    activeScene,
    selectedLayer,
    selectedLayerIds,
    runtimeInfo,
    canUndo,
    canRedo,
    undo,
    redo,
  } = useWorkspace()
  const menuContainerRef = useRef<HTMLDivElement>(null)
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

  useEffect(() => {
    if (!state.activeMenu) {
      return
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        dispatch({ type: 'SET_ACTIVE_MENU', menu: null })
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        dispatch({ type: 'SET_ACTIVE_MENU', menu: null })
      }
    }

    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [state.activeMenu, dispatch])

  const toggleMenu = (menu: TopMenuId) => {
    dispatch({
      type: 'SET_ACTIVE_MENU',
      menu: state.activeMenu === menu ? null : menu,
    })
  }

  const menus: Record<TopMenuId, MenuEntry[]> = {
    file: [
      { id: 'new-project', label: 'New Project…', shortcut: 'Ctrl+N', disabled: true },
      { id: 'open-project', label: 'Open Project…', shortcut: 'Ctrl+O', disabled: true },
      { id: 'save-project', label: 'Save Project', shortcut: 'Ctrl+S', disabled: true },
      { id: 'export-video', label: 'Export Composition…', shortcut: 'Ctrl+M', disabled: true },
    ],
    edit: [
      { id: 'undo', label: 'Undo', shortcut: 'Ctrl+Z', disabled: !canUndo, onSelect: undo },
      { id: 'redo', label: 'Redo', shortcut: 'Ctrl+Y', disabled: !canRedo, onSelect: redo },
      {
        id: 'duplicate-layer',
        label: 'Duplicate Layer',
        shortcut: 'Ctrl+D',
        disabled: !selectedLayer,
        onSelect: () => {
          if (selectedLayer) {
            dispatch({ type: 'DUPLICATE_LAYER', layerId: selectedLayer.id })
          }
        },
      },
      {
        id: 'group-layers',
        label: 'Group Layers',
        shortcut: 'Ctrl+G',
        disabled: !canGroupSelection,
        onSelect: () => {
          if (canGroupSelection) {
            dispatch({ type: 'GROUP_LAYERS', layerIds: selectedLayerIds })
          }
        },
      },
      {
        id: 'ungroup-layer',
        label: 'Ungroup Layer',
        shortcut: 'Ctrl+Shift+G',
        disabled: !canUngroupSelection,
        onSelect: () => {
          if (selectedLayer && canUngroupSelection) {
            dispatch({ type: 'UNGROUP_LAYER', layerId: selectedLayer.id })
          }
        },
      },
      {
        id: 'delete-layer',
        label: 'Delete Layer',
        shortcut: 'Del',
        disabled: !selectedLayer || selectedLayerLocked,
        onSelect: () => {
          if (selectedLayer && !selectedLayerLocked) {
            dispatch({ type: 'DELETE_LAYER', layerId: selectedLayer.id })
          }
        },
      },
      {
        id: 'deselect',
        label: 'Deselect Layer',
        disabled: !selectedLayer,
        onSelect: () => dispatch({ type: 'SELECT_LAYER', layerId: null }),
      },
    ],
    view: [
      {
        id: 'toggle-grid',
        label: 'Composition Grid',
        checked: state.showGrid,
        onSelect: () => dispatch({ type: 'TOGGLE_GRID' }),
      },
      {
        id: 'toggle-safe',
        label: 'Title & Action Safe Guides',
        checked: state.showSafeGuides,
        onSelect: () => dispatch({ type: 'TOGGLE_SAFE_GUIDES' }),
      },
      {
        id: 'fit-view',
        label: 'Fit Composition to View',
        onSelect: () => dispatch({ type: 'SET_VIEWPORT_ZOOM', zoom: 'fit' }),
      },
      {
        id: 'toggle-left',
        label: 'Scene & Layers Panel',
        checked: !state.leftPanelCollapsed,
        onSelect: () => dispatch({ type: 'TOGGLE_LEFT_PANEL' }),
      },
      {
        id: 'toggle-right',
        label: 'Properties Inspector',
        checked: !state.rightPanelCollapsed,
        onSelect: () => dispatch({ type: 'TOGGLE_RIGHT_PANEL' }),
      },
      {
        id: 'toggle-timeline',
        label: 'Timeline Panel',
        checked: !state.timelineCollapsed,
        onSelect: () => dispatch({ type: 'TOGGLE_TIMELINE_PANEL' }),
      },
    ],
    add: CREATABLE_OBJECT_TYPES.map((objectType) => {
      const meta = CREATABLE_OBJECT_METADATA[objectType]
      return {
        id: `create-${meta.idPrefix}`,
        label: meta.label,
        tooltip: meta.tooltip,
        icon: <ObjectTypeIcon type={objectType} size={13} />,
        onSelect: () => dispatch({ type: 'CREATE_OBJECT', objectType }),
      }
    }),
    help: [
      { id: 'phase-info', label: 'Phase 4A · Studio Editor', disabled: true },
      {
        id: 'runtime-info',
        label: `${runtimeInfo.isElectronRuntime ? 'Electron Desktop' : 'Browser Preview'} · v${runtimeInfo.version}`,
        disabled: true,
      },
    ],
  }

  return (
    <header className="top-toolbar" role="banner">
      <div className="toolbar-left" ref={menuContainerRef}>
        <div className="brand-lockup" title="MotionForge">
          <MotionForgeMark size={18} />
          <span className="brand-name">MotionForge</span>
        </div>

        <nav className="menu-bar" aria-label="Application menu">
          {(['file', 'edit', 'view', 'help'] as TopMenuId[]).map((menuId) => {
            const isOpen = state.activeMenu === menuId
            const label = menuId.charAt(0).toUpperCase() + menuId.slice(1)
            return (
              <div key={menuId} className="menu-wrapper">
                <button
                  type="button"
                  className={`menu-trigger ${isOpen ? 'is-open' : ''}`}
                  aria-expanded={isOpen}
                  aria-haspopup="menu"
                  onClick={() => toggleMenu(menuId)}
                >
                  {label}
                </button>
                {isOpen && (
                  <div className="menu-dropdown" role="menu">
                    {menus[menuId].map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        role="menuitem"
                        className={`menu-item ${entry.disabled ? 'is-disabled' : ''}`}
                        disabled={entry.disabled}
                        onClick={() => {
                          if (!entry.disabled && entry.onSelect) {
                            entry.onSelect()
                            dispatch({ type: 'SET_ACTIVE_MENU', menu: null })
                          }
                        }}
                      >
                        <span className="menu-item-check" aria-hidden="true">
                          {entry.checked ? '✓' : ''}
                        </span>
                        <span className="menu-item-label">{entry.label}</span>
                        {entry.shortcut && <span className="menu-item-shortcut">{entry.shortcut}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </nav>

        <div className="toolbar-divider" aria-hidden="true" />

        <div className="toolbar-group" aria-label="Project placeholders">
          <button
            type="button"
            className="toolbar-btn is-placeholder"
            disabled
            aria-disabled="true"
            title="New Project — disabled visual placeholder (file operations scheduled for a later phase)"
          >
            New Project
          </button>
          <button
            type="button"
            className="toolbar-btn is-placeholder"
            disabled
            aria-disabled="true"
            title="Open Project — disabled visual placeholder (file operations scheduled for a later phase)"
          >
            Open Project
          </button>
        </div>

        <div className="toolbar-divider" aria-hidden="true" />

        <div className="toolbar-group" aria-label="History controls">
          <button
            type="button"
            className="icon-btn"
            disabled={!canUndo}
            aria-label="Undo"
            title={canUndo ? 'Undo last edit (Ctrl+Z)' : 'Nothing to undo (Ctrl+Z)'}
            onClick={undo}
          >
            <UndoIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled={!canRedo}
            aria-label="Redo"
            title={
              canRedo ? 'Redo last undone edit (Ctrl+Y / Ctrl+Shift+Z)' : 'Nothing to redo (Ctrl+Y)'
            }
            onClick={redo}
          >
            <RedoIcon />
          </button>
        </div>

        <div className="toolbar-divider" aria-hidden="true" />

        <div className="menu-wrapper" aria-label="Object creation">
          <button
            type="button"
            className={`toolbar-btn toolbar-add-btn ${state.activeMenu === 'add' ? 'is-active' : ''}`}
            aria-label="Add object"
            aria-expanded={state.activeMenu === 'add'}
            aria-haspopup="menu"
            title="Create shape or text object"
            onClick={() => toggleMenu('add')}
          >
            <PlusIcon size={12} />
            <span>Add</span>
          </button>
          {state.activeMenu === 'add' && (
            <div className="menu-dropdown add-object-dropdown" role="menu" aria-label="Add object menu">
              {menus.add.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  title={entry.tooltip}
                  onClick={() => {
                    entry.onSelect?.()
                    dispatch({ type: 'SET_ACTIVE_MENU', menu: null })
                  }}
                >
                  <span className="menu-item-icon" aria-hidden="true">
                    {entry.icon}
                  </span>
                  <span className="menu-item-label">{entry.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="toolbar-center">
        <div className="transport-cluster" aria-label="Playback transport">
          <button
            type="button"
            className="icon-btn"
            aria-label="Jump to start"
            title="Jump to start frame"
            onClick={() => dispatch({ type: 'SET_CURRENT_FRAME', frame: 0 })}
          >
            <SkipBackIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Previous frame"
            title="Step back 1 frame"
            onClick={() => dispatch({ type: 'STEP_FRAME', delta: -1 })}
          >
            <StepBackIcon />
          </button>
          <button
            type="button"
            className={`icon-btn play-btn ${state.isPlaying ? 'is-playing' : ''}`}
            aria-label={state.isPlaying ? 'Pause' : 'Play'}
            title={state.isPlaying ? 'Pause playhead' : 'Play playhead'}
            onClick={() => dispatch({ type: 'TOGGLE_PLAYING' })}
          >
            {state.isPlaying ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Stop"
            title="Stop playback and reset to start"
            onClick={() => dispatch({ type: 'STOP_PLAYBACK' })}
          >
            <StopIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Next frame"
            title="Step forward 1 frame"
            onClick={() => dispatch({ type: 'STEP_FRAME', delta: 1 })}
          >
            <StepForwardIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Jump to end"
            title="Jump to end frame"
            onClick={() => dispatch({ type: 'SET_CURRENT_FRAME', frame: activeScene.durationFrames })}
          >
            <SkipForwardIcon />
          </button>
        </div>

        <span className="toolbar-timecode tabular-nums" title="Current composition timecode">
          {formatTimecode(state.currentFrame, activeScene.fps)}
        </span>

        <label className="toolbar-select-label">
          <span className="select-prefix">Quality</span>
          <select
            className="studio-select"
            aria-label="Preview quality"
            value={state.previewQuality}
            onChange={(event) =>
              dispatch({
                type: 'SET_PREVIEW_QUALITY',
                quality: event.target.value as PreviewQuality,
              })
            }
          >
            <option value="full">Full (1:1)</option>
            <option value="half">Half (1:2)</option>
            <option value="quarter">Quarter (1:4)</option>
          </select>
        </label>
      </div>

      <div className="toolbar-right">
        <label className="toolbar-select-label">
          <span className="select-prefix">Workspace</span>
          <select
            className="studio-select"
            aria-label="Workspace layout"
            value={state.layoutPreset}
            onChange={(event) =>
              dispatch({
                type: 'SET_LAYOUT_PRESET',
                preset: event.target.value as WorkspaceLayoutPreset,
              })
            }
          >
            <option value="standard">Standard</option>
            <option value="animation">Animation</option>
            <option value="compact">Compact</option>
          </select>
        </label>

        <div className="toolbar-divider" aria-hidden="true" />

        <div className="toolbar-group" aria-label="Panel visibility">
          <button
            type="button"
            className={`icon-btn ${!state.leftPanelCollapsed ? 'is-active' : ''}`}
            aria-label="Toggle Scene & Layers panel"
            title="Toggle Scene & Layers panel"
            onClick={() => dispatch({ type: 'TOGGLE_LEFT_PANEL' })}
          >
            <PanelToggleIcon side="left" />
          </button>
          <button
            type="button"
            className={`icon-btn ${!state.timelineCollapsed ? 'is-active' : ''}`}
            aria-label="Toggle Timeline panel"
            title="Toggle Timeline panel"
            onClick={() => dispatch({ type: 'TOGGLE_TIMELINE_PANEL' })}
          >
            <PanelToggleIcon side="bottom" />
          </button>
          <button
            type="button"
            className={`icon-btn ${!state.rightPanelCollapsed ? 'is-active' : ''}`}
            aria-label="Toggle Properties Inspector panel"
            title="Toggle Properties Inspector panel"
            onClick={() => dispatch({ type: 'TOGGLE_RIGHT_PANEL' })}
          >
            <PanelToggleIcon side="right" />
          </button>
        </div>

        <span className="runtime-version tabular-nums" title="Application version">
          v{runtimeInfo.version}
        </span>
      </div>
    </header>
  )
}
