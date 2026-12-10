import type { MotionForgeApi } from '../../shared/types'

declare global {
  const __APP_VERSION__: string

  interface Window {
    motionForge: MotionForgeApi
  }
}

export {}
