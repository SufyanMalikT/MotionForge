import type { MotionForgeApi } from '../../shared/types'

declare global {
  interface Window {
    motionForge: MotionForgeApi
  }
}

export {}
