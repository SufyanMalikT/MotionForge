import { EASING_TYPES, type EasingType } from '../../types/animation'

export function isEasingType(value: unknown): value is EasingType {
  return typeof value === 'string' && (EASING_TYPES as readonly string[]).includes(value)
}

export function clampUnitInterval(t: number): number {
  if (typeof t !== 'number' || !Number.isFinite(t)) {
    throw new RangeError(`Progress t must be a finite number. Received: ${String(t)}`)
  }
  if (t <= 0) {
    return 0
  }
  if (t >= 1) {
    return 1
  }
  return t
}

/**
 * Evaluates normalized easing progress on [0, 1].
 * STEP holds the starting value (0) until t reaches 1.
 */
export function applyEasing(t: number, easing: EasingType): number {
  const u = clampUnitInterval(t)

  switch (easing) {
    case 'LINEAR':
      return u
    case 'EASE_IN':
      return u * u * u
    case 'EASE_OUT': {
      const inv = 1 - u
      return 1 - inv * inv * inv
    }
    case 'EASE_IN_OUT':
      return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2
    case 'STEP':
      return u >= 1 ? 1 : 0
    default: {
      const exhaustive: never = easing
      throw new Error(`Unsupported easing type: ${String(exhaustive)}`)
    }
  }
}
