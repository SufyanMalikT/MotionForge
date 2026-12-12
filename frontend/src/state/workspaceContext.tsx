import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
} from 'react'
import { frameToSeconds } from '../engine/animation/time'
import { PlaybackController } from '../engine/playback/playbackController'
import { getDesktopRuntimeInfo, type RuntimeEnvironmentInfo } from '../services/desktopBridge'
import type { LayerItem, SceneItem, WorkspaceState } from '../types/workspace'
import { initialWorkspaceState } from './initialWorkspaceState'
import { hasMovableUnlockedLayer, isGroupLayer } from './layerOperations'
import { findLayerById, isLayerEffectivelyLocked } from './layerTree'
import {
  canRedoHistory,
  canUndoHistory,
  createInitialHistoryState,
  workspaceHistoryReducer,
} from './workspaceHistory'
import { getActiveScene, type WorkspaceAction } from './workspaceReducer'

interface WorkspaceContextValue {
  state: WorkspaceState
  dispatch: Dispatch<WorkspaceAction>
  activeScene: SceneItem
  selectedLayer: LayerItem | null
  selectedLayerIds: string[]
  runtimeInfo: RuntimeEnvironmentInfo
  canUndo: boolean
  canRedo: boolean
  undoCount: number
  redoCount: number
  undo: () => void
  redo: () => void
  beginHistoryTransaction: (key: string) => void
  commitHistoryTransaction: (key?: string) => void
  cancelHistoryTransaction: (key?: string) => void
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)

export const NARROW_WORKSPACE_BREAKPOINT_PX = 960

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  if (target.isContentEditable) {
    return true
  }
  const tagName = target.tagName.toLowerCase()
  if (tagName === 'textarea' || tagName === 'select') {
    return true
  }
  if (tagName === 'input') {
    const inputType = (target as HTMLInputElement).type.toLowerCase()
    const nonTextTypes = new Set([
      'button',
      'submit',
      'reset',
      'checkbox',
      'radio',
      'range',
      'color',
    ])
    return !nonTextTypes.has(inputType)
  }
  return false
}

function isArrowKeyConsumedByTarget(target: EventTarget | null): boolean {
  if (isEditableKeyboardTarget(target)) {
    return true
  }
  if (!(target instanceof HTMLElement)) {
    return false
  }
  if (target.closest('[role="slider"]')) {
    return true
  }
  const tagName = target.tagName.toLowerCase()
  if (tagName === 'input') {
    const inputType = (target as HTMLInputElement).type.toLowerCase()
    return inputType === 'range' || inputType === 'radio' || inputType === 'checkbox'
  }
  return false
}

export function WorkspaceProvider({
  children,
  initialState = initialWorkspaceState,
}: {
  children: ReactNode
  initialState?: WorkspaceState
}) {
  const [historyState, historyDispatch] = useReducer(
    workspaceHistoryReducer,
    initialState,
    createInitialHistoryState,
  )
  const state = historyState.present
  const canUndo = canUndoHistory(historyState)
  const canRedo = canRedoHistory(historyState)
  const undoCount = historyState.past.length
  const redoCount = historyState.future.length

  const activeNudgeTxRef = useRef<string | null>(null)
  const nudgeSeqRef = useRef(0)
  const heldArrowKeysRef = useRef<Set<string>>(new Set())

  const flushActiveNudgeTransaction = useCallback(() => {
    heldArrowKeysRef.current.clear()
    const txKey = activeNudgeTxRef.current
    if (txKey) {
      activeNudgeTxRef.current = null
      historyDispatch({ type: 'COMMIT_HISTORY_TRANSACTION', key: txKey })
    }
  }, [])

  const dispatch = useCallback<Dispatch<WorkspaceAction>>((action) => {
    if (action.type !== 'NUDGE_LAYERS' && activeNudgeTxRef.current) {
      flushActiveNudgeTransaction()
    }
    historyDispatch({ type: 'WORKSPACE_ACTION', action })
  }, [flushActiveNudgeTransaction])

  const undo = useCallback(() => {
    heldArrowKeysRef.current.clear()
    activeNudgeTxRef.current = null
    historyDispatch({ type: 'UNDO' })
  }, [])

  const redo = useCallback(() => {
    heldArrowKeysRef.current.clear()
    activeNudgeTxRef.current = null
    historyDispatch({ type: 'REDO' })
  }, [])

  const beginHistoryTransaction = useCallback((key: string) => {
    if (activeNudgeTxRef.current && activeNudgeTxRef.current !== key) {
      heldArrowKeysRef.current.clear()
      activeNudgeTxRef.current = null
    }
    historyDispatch({ type: 'BEGIN_HISTORY_TRANSACTION', key })
  }, [])

  const commitHistoryTransaction = useCallback((key?: string) => {
    if (activeNudgeTxRef.current && (key === undefined || activeNudgeTxRef.current === key)) {
      heldArrowKeysRef.current.clear()
      activeNudgeTxRef.current = null
    }
    historyDispatch({ type: 'COMMIT_HISTORY_TRANSACTION', key })
  }, [])

  const cancelHistoryTransaction = useCallback((key?: string) => {
    if (activeNudgeTxRef.current && (key === undefined || activeNudgeTxRef.current === key)) {
      heldArrowKeysRef.current.clear()
      activeNudgeTxRef.current = null
    }
    historyDispatch({ type: 'CANCEL_HISTORY_TRANSACTION', key })
  }, [])

  const [runtimeInfo, setRuntimeInfo] = useState<RuntimeEnvironmentInfo>({
    version: 'Loading...',
    isElectronRuntime: false,
  })

  const activeScene = getActiveScene(state)
  const selectedLayer = findLayerById(activeScene.layers, state.selectedLayerId)
  const selectedLayerIds =
    state.selectedLayerIds ?? (state.selectedLayerId ? [state.selectedLayerId] : [])
  const safeFps = Math.max(1, activeScene.fps)
  const sceneDurationSeconds = frameToSeconds(activeScene.durationFrames, safeFps)

  const controllerRef = useRef<PlaybackController | null>(null)
  const prevSceneIdRef = useRef<string>(activeScene.id)
  const wasNarrowRef = useRef<boolean>(false)
  const savedDesktopPanelsRef = useRef<{
    leftPanelCollapsed: boolean
    rightPanelCollapsed: boolean
  } | null>(null)
  const panelStateRef = useRef({
    leftPanelCollapsed: state.leftPanelCollapsed,
    rightPanelCollapsed: state.rightPanelCollapsed,
  })
  panelStateRef.current = {
    leftPanelCollapsed: state.leftPanelCollapsed,
    rightPanelCollapsed: state.rightPanelCollapsed,
  }
  const selectionRef = useRef({
    selectedLayerId: state.selectedLayerId,
    selectedLayerIds,
    selectedKeyframe: state.selectedKeyframe,
    activeMenu: state.activeMenu,
    layers: activeScene.layers,
  })
  selectionRef.current = {
    selectedLayerId: state.selectedLayerId,
    selectedLayerIds,
    selectedKeyframe: state.selectedKeyframe,
    activeMenu: state.activeMenu,
    layers: activeScene.layers,
  }

  useEffect(() => {
    let active = true
    void getDesktopRuntimeInfo().then((info) => {
      if (active) {
        setRuntimeInfo(info)
      }
    })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    const syncViewportMode = () => {
      const isNarrow = window.innerWidth <= NARROW_WORKSPACE_BREAKPOINT_PX
      if (isNarrow && !wasNarrowRef.current) {
        wasNarrowRef.current = true
        savedDesktopPanelsRef.current = { ...panelStateRef.current }
        dispatch({ type: 'SET_NARROW_VIEWPORT', isNarrow: true })
      } else if (!isNarrow && wasNarrowRef.current) {
        wasNarrowRef.current = false
        const restorePanels = savedDesktopPanelsRef.current ?? undefined
        savedDesktopPanelsRef.current = null
        dispatch({
          type: 'SET_NARROW_VIEWPORT',
          isNarrow: false,
          restorePanels,
        })
      }
    }

    syncViewportMode()
    window.addEventListener('resize', syncViewportMode)
    return () => {
      window.removeEventListener('resize', syncViewportMode)
    }
  }, [dispatch])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey) {
        return
      }
      if (isEditableKeyboardTarget(event.target)) {
        return
      }

      if (event.ctrlKey || event.metaKey) {
        const key = event.key.toLowerCase()
        if (key === 'z' && !event.shiftKey) {
          event.preventDefault()
          undo()
        } else if ((key === 'z' && event.shiftKey) || (key === 'y' && !event.shiftKey)) {
          event.preventDefault()
          redo()
        } else if (key === 'd' && !event.shiftKey) {
          const { selectedLayerId } = selectionRef.current
          if (selectedLayerId) {
            event.preventDefault()
            dispatch({ type: 'DUPLICATE_LAYER', layerId: selectedLayerId })
          }
        } else if (key === 'g' && !event.shiftKey) {
          const { selectedLayerIds: ids } = selectionRef.current
          if (ids.length > 0) {
            event.preventDefault()
            dispatch({ type: 'GROUP_LAYERS', layerIds: ids })
          }
        } else if (key === 'g' && event.shiftKey) {
          const { selectedLayerId, layers } = selectionRef.current
          const target = selectedLayerId ? findLayerById(layers, selectedLayerId) : null
          if (target && isGroupLayer(target) && !isLayerEffectivelyLocked(layers, target.id)) {
            event.preventDefault()
            dispatch({ type: 'UNGROUP_LAYER', layerId: target.id })
          }
        }
        return
      }

      if (event.key === 'Escape' && !event.shiftKey) {
        const {
          activeMenu,
          selectedLayerId,
          selectedLayerIds: ids,
          selectedKeyframe,
        } = selectionRef.current
        const hasOpenMenu =
          activeMenu !== null || Boolean(document.querySelector('[role="menu"]'))
        if (hasOpenMenu) {
          return
        }
        if (selectedLayerId !== null || ids.length > 0 || selectedKeyframe !== null) {
          event.preventDefault()
          dispatch({ type: 'SELECT_LAYER', layerId: null })
        }
        return
      }

      if (
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight' ||
        event.key === 'ArrowUp' ||
        event.key === 'ArrowDown'
      ) {
        if (isArrowKeyConsumedByTarget(event.target)) {
          return
        }
        const { selectedLayerId, selectedLayerIds: ids, layers } = selectionRef.current
        const targetIds = ids.length > 0 ? ids : selectedLayerId ? [selectedLayerId] : []
        if (!hasMovableUnlockedLayer(layers, targetIds)) {
          return
        }

        event.preventDefault()
        const step = event.shiftKey ? 10 : 1
        const dx =
          event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
        const dy =
          event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0

        heldArrowKeysRef.current.add(event.key)
        if (!activeNudgeTxRef.current) {
          nudgeSeqRef.current += 1
          const txKey = `nudge-${nudgeSeqRef.current}`
          activeNudgeTxRef.current = txKey
          historyDispatch({ type: 'BEGIN_HISTORY_TRANSACTION', key: txKey })
        }

        historyDispatch({
          type: 'WORKSPACE_ACTION',
          action: {
            type: 'NUDGE_LAYERS',
            layerIds: targetIds,
            dx,
            dy,
          },
        })
        return
      }

      if (!event.shiftKey && (event.key === 'Delete' || event.key === 'Backspace')) {
        if (event.key === 'Backspace') {
          event.preventDefault()
        }
        const { selectedLayerId, layers } = selectionRef.current
        if (selectedLayerId && !isLayerEffectivelyLocked(layers, selectedLayerId)) {
          event.preventDefault()
          dispatch({ type: 'DELETE_LAYER', layerId: selectedLayerId })
        }
      }
    }

    const handleKeyUp = (event: KeyboardEvent) => {
      if (
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight' ||
        event.key === 'ArrowUp' ||
        event.key === 'ArrowDown'
      ) {
        heldArrowKeysRef.current.delete(event.key)
        if (heldArrowKeysRef.current.size === 0 && activeNudgeTxRef.current) {
          flushActiveNudgeTransaction()
        }
      }
    }

    const handleWindowBlur = () => {
      if (activeNudgeTxRef.current) {
        flushActiveNudgeTransaction()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
    window.addEventListener('blur', handleWindowBlur)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
      window.removeEventListener('blur', handleWindowBlur)
    }
  }, [undo, redo, dispatch, flushActiveNudgeTransaction])

  useEffect(() => {
    const controller = new PlaybackController({
      duration: sceneDurationSeconds,
      fps: safeFps,
      initialTime: state.currentTime,
      onUpdate: (snapshot) => {
        dispatch({
          type: 'SYNC_PLAYBACK',
          time: snapshot.currentTime,
          isPlaying: snapshot.isPlaying,
        })
      },
    })
    controllerRef.current = controller
    prevSceneIdRef.current = activeScene.id

    return () => {
      controller.dispose()
      controllerRef.current = null
    }
    // Mount-only lifecycle for the playback controller instance; scene/playback updates sync below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const controller = controllerRef.current
    if (!controller) {
      return
    }

    const sceneChanged = prevSceneIdRef.current !== activeScene.id
    if (sceneChanged) {
      prevSceneIdRef.current = activeScene.id
      controller.configure({
        duration: sceneDurationSeconds,
        fps: safeFps,
        time: state.currentTime,
        stop: true,
      })
    } else {
      controller.configure({
        duration: sceneDurationSeconds,
        fps: safeFps,
      })
    }

    if (!state.isPlaying && controller.getSnapshot().isPlaying) {
      controller.pause()
    }

    const currentSnapshot = controller.getSnapshot()
    if (Math.abs(state.currentTime - currentSnapshot.currentTime) > 1e-7) {
      controller.seek(state.currentTime)
    }

    if (state.isPlaying && !controller.getSnapshot().isPlaying) {
      controller.play()
    }
  }, [
    state.isPlaying,
    state.currentTime,
    activeScene.id,
    safeFps,
    sceneDurationSeconds,
  ])

  return (
    <WorkspaceContext.Provider
      value={{
        state,
        dispatch,
        activeScene,
        selectedLayer,
        selectedLayerIds,
        runtimeInfo,
        canUndo,
        canRedo,
        undoCount,
        redoCount,
        undo,
        redo,
        beginHistoryTransaction,
        commitHistoryTransaction,
        cancelHistoryTransaction,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  )
}

export function useWorkspace(): WorkspaceContextValue {
  const context = useContext(WorkspaceContext)
  if (!context) {
    throw new Error('useWorkspace must be used inside a WorkspaceProvider.')
  }
  return context
}

export function formatTimecode(frame: number, fps: number): string {
  const safeFps = Math.max(1, fps)
  const clamped = Math.max(0, Math.round(frame))
  const frames = clamped % safeFps
  const totalSeconds = Math.floor(clamped / safeFps)
  const seconds = totalSeconds % 60
  const minutes = Math.floor(totalSeconds / 60) % 60
  const hours = Math.floor(totalSeconds / 3600)

  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}:${pad(frames)}`
}
