import {
  createContext,
  useContext,
  useEffect,
  useReducer,
  useState,
  type Dispatch,
  type ReactNode,
} from 'react'
import { getDesktopRuntimeInfo, type RuntimeEnvironmentInfo } from '../services/desktopBridge'
import type { LayerItem, SceneItem, WorkspaceState } from '../types/workspace'
import { initialWorkspaceState } from './initialWorkspaceState'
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
  const selectedLayer =
    activeScene.layers.find((layer) => layer.id === state.selectedLayerId) ?? null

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
    if (!state.isPlaying) {
      return
    }

    const intervalMs = Math.max(16, Math.round(1000 / activeScene.fps))
    const timer = window.setInterval(() => {
      const nextFrame = state.currentFrame + 1
      if (nextFrame > activeScene.durationFrames) {
        dispatch({ type: 'SET_CURRENT_FRAME', frame: 0 })
      } else {
        dispatch({ type: 'SET_CURRENT_FRAME', frame: nextFrame })
      }
    }, intervalMs)

    return () => {
      window.clearInterval(timer)
    }
  }, [state.isPlaying, state.currentFrame, activeScene.fps, activeScene.durationFrames])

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
