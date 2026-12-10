export type FrameRoundingMode = 'round' | 'floor' | 'ceil'

const DRIFT_EPSILON = 1e-9

function assertValidFps(fps: number): void {
  if (typeof fps !== 'number' || !Number.isFinite(fps) || fps <= 0) {
    throw new RangeError(`FPS must be a positive finite number. Received: ${String(fps)}`)
  }
}

function assertValidNonNegativeFinite(value: number, label: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative finite number. Received: ${String(value)}`)
  }
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value
}

/**
 * Converts canonical seconds to a discrete frame index for a given FPS.
 * Compensates for tiny IEEE-754 representation drift (e.g. 8.999999999999998 -> 9)
 * before applying the requested rounding mode.
 */
export function secondsToFrame(
  seconds: number,
  fps: number,
  mode: FrameRoundingMode = 'round',
): number {
  assertValidNonNegativeFinite(seconds, 'seconds')
  assertValidFps(fps)

  const exactFrame = seconds * fps
  const nearestInteger = Math.round(exactFrame)
  const stabilized =
    Math.abs(exactFrame - nearestInteger) <= DRIFT_EPSILON ? nearestInteger : exactFrame

  let result: number
  switch (mode) {
    case 'floor':
      result = Math.floor(stabilized)
      break
    case 'ceil':
      result = Math.ceil(stabilized)
      break
    case 'round':
      result = Math.round(stabilized)
      break
  }

  return normalizeZero(result)
}

/**
 * Converts a frame index to canonical seconds.
 * Rounds to 10 decimal places to prevent trailing floating-point noise while
 * keeping round-trip conversion via secondsToFrame exact.
 */
export function frameToSeconds(frame: number, fps: number): number {
  assertValidNonNegativeFinite(frame, 'frame')
  assertValidFps(fps)

  const rawSeconds = frame / fps
  return normalizeZero(Number(rawSeconds.toFixed(10)))
}

/**
 * Computes total frame count for a positive scene duration (in seconds) and FPS.
 */
export function getFrameCount(durationSeconds: number, fps: number): number {
  if (typeof durationSeconds !== 'number' || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new RangeError(
      `durationSeconds must be a positive finite number. Received: ${String(durationSeconds)}`,
    )
  }
  assertValidFps(fps)

  return Math.max(1, secondsToFrame(durationSeconds, fps, 'round'))
}

/**
 * Formats an integer frame number as HH:MM:SS:FF timecode.
 */
export function formatTimecode(frame: number, fps: number): string {
  assertValidNonNegativeFinite(frame, 'frame')
  assertValidFps(fps)

  const wholeFps = Math.max(1, Math.round(fps))
  const wholeFrame = Math.max(0, Math.round(frame))
  const frameRemainder = wholeFrame % wholeFps
  const totalSeconds = Math.floor(wholeFrame / wholeFps)
  const seconds = totalSeconds % 60
  const minutes = Math.floor(totalSeconds / 60) % 60
  const hours = Math.floor(totalSeconds / 3600)

  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}:${pad(frameRemainder)}`
}

/**
 * Converts canonical seconds to HH:MM:SS:FF timecode at the given FPS.
 */
export function secondsToTimecode(seconds: number, fps: number): string {
  const frame = secondsToFrame(seconds, fps, 'round')
  return formatTimecode(frame, fps)
}
