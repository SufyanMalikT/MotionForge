import {
  createContext,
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
import { findLayerById } from './layerTree'
import { getActiveScene, workspaceReducer, type WorkspaceAction } from './workspaceReducer'

interface WorkspaceContextValue {
  state: WorkspaceState
  dispatch: Dispatch<WorkspaceAction>
  activeScene: SceneItem
  selectedLayer: LayerItem | null
  runtimeInfo: RuntimeEnvironmentInfo
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(workspaceReducer, initialWorkspaceState)
  const [runtimeInfo, setRuntimeInfo] = useState<RuntimeEnvironmentInfo>({
    version: 'Loading...',
    isElectronRuntime: false,
  })

  const activeScene = getActiveScene(state)
  const selectedLayer = findLayerById(activeScene.layers, state.selectedLayerId)
  const safeFps = Math.max(1, activeScene.fps)
  const sceneDurationSeconds = frameToSeconds(activeScene.durationFrames, safeFps)

  const controllerRef = useRef<PlaybackController | null>(null)
  const prevSceneIdRef = useRef<string>(activeScene.id)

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
        runtimeInfo,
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
