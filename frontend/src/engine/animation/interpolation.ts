import type { EasingType } from '../../types/animation'
import { applyEasing, clampUnitInterval } from './easing'

export interface RgbaColor {
  r: number
  g: number
  b: number
  a: number
  hasAlpha: boolean
}

const HEX_3_REGEX = /^#[0-9a-fA-F]{3}$/
const HEX_6_REGEX = /^#[0-9a-fA-F]{6}$/
const HEX_8_REGEX = /^#[0-9a-fA-F]{8}$/

export function isSupportedHexColor(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false
  }
  return HEX_3_REGEX.test(value) || HEX_6_REGEX.test(value) || HEX_8_REGEX.test(value)
}

export function parseHexColor(color: string): RgbaColor {
  if (typeof color !== 'string') {
    throw new TypeError(`Expected hex color string, received ${typeof color}`)
  }

  if (HEX_3_REGEX.test(color)) {
    const r = Number.parseInt(color[1] + color[1], 16)
    const g = Number.parseInt(color[2] + color[2], 16)
    const b = Number.parseInt(color[3] + color[3], 16)
    return { r, g, b, a: 255, hasAlpha: false }
  }

  if (HEX_6_REGEX.test(color)) {
    const r = Number.parseInt(color.slice(1, 3), 16)
    const g = Number.parseInt(color.slice(3, 5), 16)
    const b = Number.parseInt(color.slice(5, 7), 16)
    return { r, g, b, a: 255, hasAlpha: false }
  }

  if (HEX_8_REGEX.test(color)) {
    const r = Number.parseInt(color.slice(1, 3), 16)
    const g = Number.parseInt(color.slice(3, 5), 16)
    const b = Number.parseInt(color.slice(5, 7), 16)
    const a = Number.parseInt(color.slice(7, 9), 16)
    return { r, g, b, a, hasAlpha: true }
  }

  throw new Error(
    `Unsupported color format "${color}". Only #RGB, #RRGGBB, and #RRGGBBAA hex colors are supported.`,
  )
}

function toHexByte(channel: number): string {
  const clamped = Math.max(0, Math.min(255, Math.round(channel)))
  return clamped.toString(16).padStart(2, '0')
}

export function formatHexColor(rgba: RgbaColor): string {
  const base = `#${toHexByte(rgba.r)}${toHexByte(rgba.g)}${toHexByte(rgba.b)}`
  if (rgba.hasAlpha) {
    return `${base}${toHexByte(rgba.a)}`
  }
  return base
}

export function normalizeHexColor(color: string): string {
  return formatHexColor(parseHexColor(color))
}

export function interpolateNumber(
  from: number,
  to: number,
  t: number,
  easing: EasingType,
): number {
  if (!Number.isFinite(from) || !Number.isFinite(to)) {
    throw new RangeError(
      `Numeric interpolation requires finite values. Received from=${String(from)}, to=${String(to)}`,
    )
  }

  const u = clampUnitInterval(t)

  if (easing === 'STEP') {
    return u >= 1 ? to : from
  }

  if (from === to || u === 0) {
    return from
  }

  if (u === 1) {
    return to
  }

  const eased = applyEasing(u, easing)
  return from + (to - from) * eased
}

export function interpolateColor(
  fromHex: string,
  toHex: string,
  t: number,
  easing: EasingType,
): string {
  const from = parseHexColor(fromHex)
  const to = parseHexColor(toHex)
  const u = clampUnitInterval(t)

  if (easing === 'STEP') {
    return formatHexColor(u >= 1 ? to : from)
  }

  if (u === 0) {
    return formatHexColor(from)
  }

  if (u === 1) {
    return formatHexColor(to)
  }

  const eased = applyEasing(u, easing)
  const includeAlpha = from.hasAlpha || to.hasAlpha

  return formatHexColor({
    r: from.r + (to.r - from.r) * eased,
    g: from.g + (to.g - from.g) * eased,
    b: from.b + (to.b - from.b) * eased,
    a: from.a + (to.a - from.a) * eased,
    hasAlpha: includeAlpha,
  })
}
