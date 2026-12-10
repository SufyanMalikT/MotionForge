import { frameToSeconds, secondsToFrame } from '../animation/time'

export type PlaybackStatus = 'idle' | 'playing' | 'paused'

export interface PlaybackSnapshot {
  status: PlaybackStatus
  currentTime: number
  currentFrame: number
  fps: number
  duration: number
  isPlaying: boolean
}

export interface PlaybackControllerOptions {
  duration: number
  fps: number
  initialTime?: number
  onUpdate?: (snapshot: PlaybackSnapshot) => void
  requestFrame?: (callback: FrameRequestCallback) => number
  cancelFrame?: (handle: number) => void
  now?: () => number
}

function clampDuration(duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) {
    return 0
  }
  return duration
}

function clampFps(fps: number): number {
  if (!Number.isFinite(fps) || fps <= 0) {
    return 30
  }
  return fps
}

function clampTime(time: number, duration: number): number {
  if (!Number.isFinite(time) || time <= 0) {
    return 0
  }
  if (time >= duration) {
    return duration
  }
  return time
}

export class PlaybackController {
  private status: PlaybackStatus = 'idle'
  private currentTime: number
  private fps: number
  private duration: number
  private rafId: number | null = null
  private lastTimestamp: number | null = null
  private disposed = false
  private onUpdate?: (snapshot: PlaybackSnapshot) => void
  private readonly requestFrame: (callback: FrameRequestCallback) => number
  private readonly cancelFrame: (handle: number) => void
  private readonly now: () => number

  constructor(options: PlaybackControllerOptions) {
    this.duration = clampDuration(options.duration)
    this.fps = clampFps(options.fps)
    this.currentTime = clampTime(options.initialTime ?? 0, this.duration)
    this.onUpdate = options.onUpdate
    this.requestFrame =
      options.requestFrame ??
      ((cb) => {
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          return window.requestAnimationFrame(cb)
        }
        return globalThis.requestAnimationFrame(cb)
      })
    this.cancelFrame =
      options.cancelFrame ??
      ((id) => {
        if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
          window.cancelAnimationFrame(id)
          return
        }
        globalThis.cancelAnimationFrame(id)
      })
    this.now =
      options.now ??
      (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()))
  }

  public getSnapshot(): PlaybackSnapshot {
    return {
      status: this.status,
      currentTime: this.currentTime,
      currentFrame: secondsToFrame(this.currentTime, this.fps, 'round'),
      fps: this.fps,
      duration: this.duration,
      isPlaying: this.status === 'playing',
    }
  }

  public play(): void {
    if (this.disposed) {
      return
    }
    if (this.status === 'playing' && this.rafId !== null) {
      return
    }
    if (this.duration <= 0) {
      this.status = 'idle'
      this.currentTime = 0
      this.emit()
      return
    }
    if (this.currentTime >= this.duration) {
      this.currentTime = 0
    }

    this.status = 'playing'
    this.lastTimestamp = this.now()
    this.emit()
    this.scheduleNextFrame()
  }

  public pause(): void {
    if (this.disposed) {
      return
    }
    this.clearScheduledFrame()
    this.lastTimestamp = null
    if (this.status === 'playing') {
      this.status = 'paused'
      this.emit()
    }
  }

  public stop(): void {
    if (this.disposed) {
      return
    }
    const wasActive = this.status !== 'idle' || this.currentTime !== 0 || this.rafId !== null
    this.clearScheduledFrame()
    this.lastTimestamp = null
    this.status = 'idle'
    this.currentTime = 0
    if (wasActive) {
      this.emit()
    }
  }

  public seek(timeSeconds: number): void {
    if (this.disposed) {
      return
    }
    const clamped = clampTime(timeSeconds, this.duration)
    this.currentTime = clamped

    if (this.status === 'playing') {
      if (clamped >= this.duration) {
        this.clearScheduledFrame()
        this.lastTimestamp = null
        this.status = 'paused'
      } else {
        this.lastTimestamp = this.now()
      }
    }

    this.emit()
  }

  public seekFrame(frame: number): void {
    const safeFrame = Number.isFinite(frame) ? Math.max(0, Math.round(frame)) : 0
    const seconds = frameToSeconds(safeFrame, this.fps)
    this.seek(seconds)
  }

  public configure(next: {
    duration: number
    fps: number
    time?: number
    stop?: boolean
  }): void {
    if (this.disposed) {
      return
    }
    this.duration = clampDuration(next.duration)
    this.fps = clampFps(next.fps)

    if (next.stop) {
      this.clearScheduledFrame()
      this.lastTimestamp = null
      this.status = 'idle'
    }

    if (typeof next.time === 'number') {
      this.currentTime = clampTime(next.time, this.duration)
    } else {
      this.currentTime = clampTime(this.currentTime, this.duration)
    }
  }

  public dispose(): void {
    if (this.disposed) {
      return
    }
    this.clearScheduledFrame()
    this.lastTimestamp = null
    this.status = 'idle'
    this.disposed = true
    this.onUpdate = undefined
  }

  private scheduleNextFrame(): void {
    if (this.disposed || this.status !== 'playing' || this.rafId !== null) {
      return
    }
    this.rafId = this.requestFrame(this.handleAnimationFrame)
  }

  private clearScheduledFrame(): void {
    if (this.rafId !== null) {
      this.cancelFrame(this.rafId)
      this.rafId = null
    }
  }

  private readonly handleAnimationFrame: FrameRequestCallback = (timestamp: number) => {
    this.rafId = null
    if (this.disposed || this.status !== 'playing') {
      return
    }

    let deltaMs = 0
    if (this.lastTimestamp === null) {
      this.lastTimestamp = timestamp
    } else if (timestamp < this.lastTimestamp) {
      if (this.lastTimestamp - timestamp > 50) {
        this.lastTimestamp = timestamp
      }
    } else {
      deltaMs = timestamp - this.lastTimestamp
      this.lastTimestamp = timestamp
    }

    const nextTime = clampTime(this.currentTime + deltaMs / 1000, this.duration)
    this.currentTime = nextTime

    if (nextTime >= this.duration) {
      this.status = 'paused'
      this.lastTimestamp = null
      this.emit()
      return
    }

    this.emit()
    this.scheduleNextFrame()
  }

  private emit(): void {
    if (this.disposed) {
      return
    }
    this.onUpdate?.(this.getSnapshot())
  }
}
