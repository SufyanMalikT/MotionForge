import type {
  AnimationGeometryProperties,
  AnimationTextProperties,
  EvaluatedAnimationObject,
} from '../../types/animation'

export interface StagePoint {
  x: number
  y: number
}

export interface StageRect {
  left: number
  top: number
  width: number
  height: number
}

export interface StageBox {
  x: number
  y: number
  width: number
  height: number
}

export type StageTransformHandle =
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w'
  | 'rotate'
  | 'line-start'
  | 'line-end'

/**
 * 2D affine transformation matrix representing:
 * [ a c e ]
 * [ b d f ]
 * [ 0 0 1 ]
 */
export type AffineMatrix2D = readonly [number, number, number, number, number, number]

export const IDENTITY_MATRIX_2D: AffineMatrix2D = [1, 0, 0, 1, 0, 0]

/**
 * Numerical tolerance for linear column norms and scale magnitudes in 2D affine decomposition.
 * Values at or below this threshold are treated as degenerate/rank-deficient to prevent division by zero.
 */
export const AFFINE_MATRIX_EPSILON = 1e-10

/**
 * Numerical tolerance in degrees below which skewX is treated as zero for SVG transform output
 * and clean transform decomposition.
 */
export const SKEW_ZERO_EPSILON_DEG = 1e-6

/**
 * Maximum supported horizontal skew angle in degrees. Clamping within [-89.9, 89.9]
 * prevents tan(skewX) singularities near ±90° while supporting shear ratios up to ~572.96.
 */
export const MAX_SKEW_X_DEG = 89.9

export interface AffineTransformComponents {
  x: number
  y: number
  scaleX: number
  scaleY: number
  rotation: number
  skewX: number
}

export const MIN_VISUAL_SIZE_PX = 16
export const MIN_LINE_LENGTH_PX = 12
export const ROTATION_HANDLE_OFFSET_PX = 28

const DEFAULT_TEXT_PROPERTIES: AnimationTextProperties = {
  content: '',
  fontFamily: 'Segoe UI',
  fontSize: 32,
  fontWeight: 400,
  letterSpacing: 0,
  align: 'center',
}

/**
 * Converts client/screen pointer coordinates into SVG composition coordinates,
 * accurately accounting for SVG bounding box position, viewport zoom, and
 * `preserveAspectRatio="xMidYMid meet"` letterboxing.
 */
export function screenToCompositionPoint(
  clientX: number,
  clientY: number,
  svgRect: StageRect,
  sceneWidth: number,
  sceneHeight: number,
): StagePoint {
  const safeSceneW = Number.isFinite(sceneWidth) && sceneWidth > 0 ? sceneWidth : 1920
  const safeSceneH = Number.isFinite(sceneHeight) && sceneHeight > 0 ? sceneHeight : 1080

  if (svgRect.width <= 0 || svgRect.height <= 0) {
    return { x: 0, y: 0 }
  }

  const scale = Math.min(svgRect.width / safeSceneW, svgRect.height / safeSceneH)
  if (!Number.isFinite(scale) || scale <= 0) {
    return { x: 0, y: 0 }
  }

  const renderedW = safeSceneW * scale
  const renderedH = safeSceneH * scale
  const offsetX = (svgRect.width - renderedW) / 2
  const offsetY = (svgRect.height - renderedH) / 2

  return {
    x: (clientX - svgRect.left - offsetX) / scale,
    y: (clientY - svgRect.top - offsetY) / scale,
  }
}

export function multiplyMatrices2D(m1: AffineMatrix2D, m2: AffineMatrix2D): AffineMatrix2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ]
}

function sanitizeFinite(value: number | undefined, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback
  }
  return Object.is(value, -0) ? 0 : value
}

export function clampSkewXDegrees(skewX: number): number {
  const finite = sanitizeFinite(skewX, 0)
  return Math.max(-MAX_SKEW_X_DEG, Math.min(MAX_SKEW_X_DEG, finite))
}

/**
 * Composes a 2D affine matrix using the canonical MotionForge convention:
 *   M = T(x, y) · R(rotation) · SkewX(skewX) · S(scaleX / 100, scaleY / 100)
 *
 * Zero-skew inputs produce the exact T · R · S matrix without floating-point skew drift.
 */
export function composeAffineMatrix2D(
  components: Omit<AffineTransformComponents, 'skewX'> & { skewX?: number },
): AffineMatrix2D {
  const tx = sanitizeFinite(components.x, 0)
  const ty = sanitizeFinite(components.y, 0)
  const sx = sanitizeFinite(components.scaleX, 100) / 100
  const sy = sanitizeFinite(components.scaleY, 100) / 100
  const rotDeg = sanitizeFinite(components.rotation, 0)
  const skewDeg = clampSkewXDegrees(components.skewX ?? 0)

  const rotRad = (rotDeg * Math.PI) / 180
  const cos = Math.cos(rotRad)
  const sin = Math.sin(rotRad)

  if (skewDeg === 0) {
    return [
      sanitizeFinite(cos * sx, 0),
      sanitizeFinite(sin * sx, 0),
      sanitizeFinite(-sin * sy, 0),
      sanitizeFinite(cos * sy, 0),
      tx,
      ty,
    ]
  }

  const tanSkew = Math.tan((skewDeg * Math.PI) / 180)
  return [
    sanitizeFinite(cos * sx, 0),
    sanitizeFinite(sin * sx, 0),
    sanitizeFinite(sy * (cos * tanSkew - sin), 0),
    sanitizeFinite(sy * (sin * tanSkew + cos), 0),
    tx,
    ty,
  ]
}

/**
 * Decomposes a 2D affine matrix [a, b, c, d, e, f] via exact QR factorization into:
 *   M = T(x, y) · R(rotation) · SkewX(skewX) · S(scaleX / 100, scaleY / 100)
 *
 * Supports negative scales / mirrored transforms (via signed scaleY), singular or rank-deficient
 * matrices, and near-singular shear safely without ever producing NaN or Infinity.
 */
export function decomposeAffineMatrix2D(matrix: AffineMatrix2D): AffineTransformComponents {
  const [rawA, rawB, rawC, rawD, rawE, rawF] = matrix
  const x = sanitizeFinite(rawE, 0)
  const y = sanitizeFinite(rawF, 0)

  if (
    !Number.isFinite(rawA) ||
    !Number.isFinite(rawB) ||
    !Number.isFinite(rawC) ||
    !Number.isFinite(rawD)
  ) {
    return { x, y, scaleX: 0, scaleY: 0, rotation: 0, skewX: 0 }
  }

  const a = rawA
  const b = rawB
  const c = rawC
  const d = rawD

  const sx = Math.hypot(a, b)
  const col2Norm = Math.hypot(c, d)
  const det = a * d - b * c

  if (sx > AFFINE_MATRIX_EPSILON) {
    const ux = a / sx
    const uy = b / sx
    const rotRad = Math.atan2(b, a)
    let rotationDeg = sanitizeFinite((rotRad * 180) / Math.PI, 0)
    if (Math.abs(rotationDeg) < 1e-12) {
      rotationDeg = 0
    }

    const rawSy = det / sx
    if (Math.abs(rawSy) <= AFFINE_MATRIX_EPSILON) {
      return {
        x,
        y,
        scaleX: sanitizeFinite(sx * 100, 0),
        scaleY: 0,
        rotation: rotationDeg,
        skewX: 0,
      }
    }

    const shearProjection = ux * c + uy * d
    const tanSkew = shearProjection / rawSy
    let skewXDeg = sanitizeFinite((Math.atan(tanSkew) * 180) / Math.PI, 0)
    if (Math.abs(skewXDeg) < 1e-9) {
      skewXDeg = 0
    } else {
      skewXDeg = clampSkewXDegrees(skewXDeg)
    }

    return {
      x,
      y,
      scaleX: sanitizeFinite(sx * 100, 0),
      scaleY: sanitizeFinite(rawSy * 100, 0),
      rotation: rotationDeg,
      skewX: skewXDeg,
    }
  }

  if (col2Norm > AFFINE_MATRIX_EPSILON) {
    const rotRad = Math.atan2(-c, d)
    let rotationDeg = sanitizeFinite((rotRad * 180) / Math.PI, 0)
    if (Math.abs(rotationDeg) < 1e-12) {
      rotationDeg = 0
    }
    return {
      x,
      y,
      scaleX: 0,
      scaleY: sanitizeFinite(col2Norm * 100, 0),
      rotation: rotationDeg,
      skewX: 0,
    }
  }

  return {
    x,
    y,
    scaleX: 0,
    scaleY: 0,
    rotation: 0,
    skewX: 0,
  }
}

export function createObjectLocalMatrix(obj: EvaluatedAnimationObject): AffineMatrix2D {
  const { position, rotation, scale, skewX } = obj.properties
  return composeAffineMatrix2D({
    x: position.x,
    y: position.y,
    scaleX: scale.x,
    scaleY: scale.y,
    rotation,
    skewX: skewX ?? 0,
  })
}

export function applyMatrixToPoint(m: AffineMatrix2D, p: StagePoint): StagePoint {
  return {
    x: m[0] * p.x + m[2] * p.y + m[4],
    y: m[1] * p.x + m[3] * p.y + m[5],
  }
}

export function invertMatrix2D(m: AffineMatrix2D): AffineMatrix2D | null {
  const det = m[0] * m[3] - m[1] * m[2]
  if (!Number.isFinite(det) || Math.abs(det) < 1e-10) {
    return null
  }
  const invDet = 1 / det
  return [
    m[3] * invDet,
    -m[1] * invDet,
    -m[2] * invDet,
    m[0] * invDet,
    (m[2] * m[5] - m[3] * m[4]) * invDet,
    (m[1] * m[4] - m[0] * m[5]) * invDet,
  ]
}

export function getAncestorChain(
  obj: EvaluatedAnimationObject,
  byId: ReadonlyMap<string, EvaluatedAnimationObject>,
): EvaluatedAnimationObject[] {
  const chain: EvaluatedAnimationObject[] = []
  const visited = new Set<string>([obj.id])
  let cursorId = obj.parentId
  while (cursorId && !visited.has(cursorId)) {
    const parent = byId.get(cursorId)
    if (!parent) {
      break
    }
    visited.add(parent.id)
    chain.unshift(parent)
    cursorId = parent.parentId
  }
  return chain
}

export function getParentWorldMatrix(
  obj: EvaluatedAnimationObject,
  byId: ReadonlyMap<string, EvaluatedAnimationObject>,
): AffineMatrix2D {
  const ancestors = getAncestorChain(obj, byId)
  let matrix: AffineMatrix2D = IDENTITY_MATRIX_2D
  for (const ancestor of ancestors) {
    matrix = multiplyMatrices2D(matrix, createObjectLocalMatrix(ancestor))
  }
  return matrix
}

export function getObjectWorldMatrix(
  obj: EvaluatedAnimationObject,
  byId: ReadonlyMap<string, EvaluatedAnimationObject>,
): AffineMatrix2D {
  return multiplyMatrices2D(getParentWorldMatrix(obj, byId), createObjectLocalMatrix(obj))
}

export function computeObjectLocalBounds(
  obj: EvaluatedAnimationObject,
  childrenByParent: ReadonlyMap<string | null, EvaluatedAnimationObject[]>,
): StageBox {
  const geom = obj.properties.geometry
  switch (obj.type) {
    case 'TEXT': {
      const text = obj.properties.text ?? DEFAULT_TEXT_PROPERTIES
      const boxW = Math.max(120, text.content.length * (text.fontSize * 0.56))
      const boxH = text.fontSize * 1.4
      const offsetX =
        text.align === 'left' ? 0 : text.align === 'right' ? -boxW : -boxW / 2
      return { x: offsetX, y: -boxH / 2, width: boxW, height: boxH }
    }
    case 'RECTANGLE': {
      const boxW = geom?.width ?? 160
      const boxH = geom?.height ?? 100
      return { x: -boxW / 2, y: -boxH / 2, width: boxW, height: boxH }
    }
    case 'CIRCLE': {
      const r = geom?.radius ?? 50
      return { x: -r, y: -r, width: r * 2, height: r * 2 }
    }
    case 'ELLIPSE': {
      const rx = geom?.rx ?? 80
      const ry = geom?.ry ?? 45
      return { x: -rx, y: -ry, width: rx * 2, height: ry * 2 }
    }
    case 'LINE': {
      const x1 = geom?.x1 ?? -80
      const y1 = geom?.y1 ?? 0
      const x2 = geom?.x2 ?? 80
      const y2 = geom?.y2 ?? 0
      const minX = Math.min(x1, x2) - 8
      const minY = Math.min(y1, y2) - 8
      const boxW = Math.max(16, Math.abs(x2 - x1) + 16)
      const boxH = Math.max(16, Math.abs(y2 - y1) + 16)
      return { x: minX, y: minY, width: boxW, height: boxH }
    }
    case 'GROUP': {
      const children = childrenByParent.get(obj.id) ?? []
      if (children.length === 0) {
        return { x: -120, y: -80, width: 240, height: 160 }
      }
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const child of children) {
        const childBox = computeObjectLocalBounds(child, childrenByParent)
        const childMatrix = createObjectLocalMatrix(child)
        const corners: StagePoint[] = [
          applyMatrixToPoint(childMatrix, { x: childBox.x, y: childBox.y }),
          applyMatrixToPoint(childMatrix, { x: childBox.x + childBox.width, y: childBox.y }),
          applyMatrixToPoint(childMatrix, {
            x: childBox.x + childBox.width,
            y: childBox.y + childBox.height,
          }),
          applyMatrixToPoint(childMatrix, { x: childBox.x, y: childBox.y + childBox.height }),
        ]
        for (const pt of corners) {
          minX = Math.min(minX, pt.x)
          minY = Math.min(minY, pt.y)
          maxX = Math.max(maxX, pt.x)
          maxY = Math.max(maxY, pt.y)
        }
      }
      if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
        return { x: -120, y: -80, width: 240, height: 160 }
      }
      return {
        x: minX - 10,
        y: minY - 10,
        width: Math.max(40, maxX - minX + 20),
        height: Math.max(40, maxY - minY + 20),
      }
    }
  }
}

export function getVisibleResizeHandlesForObject(
  objectType: EvaluatedAnimationObject['type'],
): StageTransformHandle[] {
  switch (objectType) {
    case 'LINE':
      return ['line-start', 'line-end']
    case 'CIRCLE':
    case 'TEXT':
      return ['nw', 'ne', 'se', 'sw']
    case 'RECTANGLE':
    case 'ELLIPSE':
    case 'GROUP':
      return ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
  }
}

function applyShearedRotationBasis(
  x: number,
  y: number,
  cosRot: number,
  sinRot: number,
  tanSkew: number,
): StagePoint {
  return {
    x: x * cosRot + y * (cosRot * tanSkew - sinRot),
    y: x * sinRot + y * (sinRot * tanSkew + cosRot),
  }
}

function applyInverseShearedRotationBasis(
  x: number,
  y: number,
  cosRot: number,
  sinRot: number,
  tanSkew: number,
): StagePoint {
  return {
    x: x * (sinRot * tanSkew + cosRot) + y * (sinRot - cosRot * tanSkew),
    y: -x * sinRot + y * cosRot,
  }
}

export function roundToPrecision(value: number, decimals = 2): number {
  const factor = 10 ** decimals
  const rounded = Math.round(value * factor) / factor
  return Object.is(rounded, -0) ? 0 : rounded
}

export interface ResizeComputationInput {
  handle: Exclude<StageTransformHandle, 'rotate' | 'line-start' | 'line-end'>
  objectType: EvaluatedAnimationObject['type']
  localBox: StageBox
  initialPosition: StagePoint
  initialScale: StagePoint
  rotationDeg: number
  skewXDeg?: number
  pointerParent: StagePoint
  proportionalModifier: boolean
  canEditScaleX: boolean
  canEditScaleY: boolean
  canEditPositionX: boolean
  canEditPositionY: boolean
}

export interface ResizeComputationOutput {
  position: StagePoint
  scale: StagePoint
}

function getHandleDirection(
  handle: ResizeComputationInput['handle'],
): { dirX: -1 | 0 | 1; dirY: -1 | 0 | 1 } {
  switch (handle) {
    case 'nw':
      return { dirX: -1, dirY: -1 }
    case 'n':
      return { dirX: 0, dirY: -1 }
    case 'ne':
      return { dirX: 1, dirY: -1 }
    case 'e':
      return { dirX: 1, dirY: 0 }
    case 'se':
      return { dirX: 1, dirY: 1 }
    case 's':
      return { dirX: 0, dirY: 1 }
    case 'sw':
      return { dirX: -1, dirY: 1 }
    case 'w':
      return { dirX: -1, dirY: 0 }
  }
}

/**
 * Computes new scale (and anchored position) in parent coordinate space
 * while respecting skewX, mirrored negative scales, minimum visual dimensions,
 * object-type aspect constraints (e.g. CIRCLE stays uniform), Shift proportional
 * resizing, and animated-axis locks.
 */
export function computeResizedTransform(
  input: ResizeComputationInput,
): ResizeComputationOutput {
  const {
    handle,
    objectType,
    localBox,
    initialPosition,
    initialScale,
    rotationDeg,
    skewXDeg = 0,
    pointerParent,
    proportionalModifier,
    canEditScaleX,
    canEditScaleY,
    canEditPositionX,
    canEditPositionY,
  } = input

  const baseW = Math.max(1, localBox.width)
  const baseH = Math.max(1, localBox.height)
  const sx0 = Math.max(0.01, Math.abs(initialScale.x) / 100)
  const sy0 = Math.max(0.01, Math.abs(initialScale.y) / 100)
  const signX = initialScale.x < 0 ? -1 : 1
  const signY = initialScale.y < 0 ? -1 : 1

  const initVisualW = baseW * sx0
  const initVisualH = baseH * sy0

  const { dirX, dirY } = getHandleDirection(handle)
  const isCorner = dirX !== 0 && dirY !== 0
  const mustKeepProportion =
    objectType === 'CIRCLE' || (isCorner && proportionalModifier)

  if (objectType === 'CIRCLE' && (!canEditScaleX || !canEditScaleY)) {
    return { position: initialPosition, scale: initialScale }
  }

  const rotRad = (sanitizeFinite(rotationDeg, 0) * Math.PI) / 180
  const cosRot = Math.cos(rotRad)
  const sinRot = Math.sin(rotRad)
  const clampedSkew = clampSkewXDegrees(skewXDeg)
  const tanSkew =
    Math.abs(clampedSkew) > SKEW_ZERO_EPSILON_DEG
      ? Math.tan((clampedSkew * Math.PI) / 180)
      : 0

  const anchorFractionX = dirX === 1 ? 0 : dirX === -1 ? 1 : 0.5
  const anchorFractionY = dirY === 1 ? 0 : dirY === -1 ? 1 : 0.5
  const anchorUnscaledX = localBox.x + localBox.width * anchorFractionX
  const anchorUnscaledY = localBox.y + localBox.height * anchorFractionY

  const canAnchorMoveCenter = canEditPositionX && canEditPositionY
  const anchorRotatedOffset = applyShearedRotationBasis(
    anchorUnscaledX * signX * sx0,
    anchorUnscaledY * signY * sy0,
    cosRot,
    sinRot,
    tanSkew,
  )
  const anchorParent: StagePoint = canAnchorMoveCenter
    ? {
        x: initialPosition.x + anchorRotatedOffset.x,
        y: initialPosition.y + anchorRotatedOffset.y,
      }
    : initialPosition

  const deltaParentX = pointerParent.x - anchorParent.x
  const deltaParentY = pointerParent.y - anchorParent.y
  const localFromAnchor = applyInverseShearedRotationBasis(
    deltaParentX,
    deltaParentY,
    cosRot,
    sinRot,
    tanSkew,
  )

  let nextVisualW = initVisualW
  let nextVisualH = initVisualH

  if (dirX !== 0 && canEditScaleX) {
    const rawW = canAnchorMoveCenter
      ? dirX * signX * localFromAnchor.x
      : Math.abs(localFromAnchor.x) * 2
    nextVisualW = Math.max(MIN_VISUAL_SIZE_PX, rawW)
  }

  if (dirY !== 0 && canEditScaleY) {
    const rawH = canAnchorMoveCenter
      ? dirY * signY * localFromAnchor.y
      : Math.abs(localFromAnchor.y) * 2
    nextVisualH = Math.max(MIN_VISUAL_SIZE_PX, rawH)
  }

  if (mustKeepProportion && canEditScaleX && canEditScaleY) {
    const aspect = initVisualW / Math.max(1e-4, initVisualH)
    if (objectType === 'CIRCLE') {
      const ratioX = dirX !== 0 ? nextVisualW / initVisualW : 1
      const ratioY = dirY !== 0 ? nextVisualH / initVisualH : 1
      const chosenRatio =
        dirX !== 0 && dirY !== 0
          ? Math.abs(ratioX - 1) >= Math.abs(ratioY - 1)
            ? ratioX
            : ratioY
          : dirX !== 0
            ? ratioX
            : ratioY
      const minUniform = Math.max(MIN_VISUAL_SIZE_PX / initVisualW, MIN_VISUAL_SIZE_PX / initVisualH)
      const clampedRatio = Math.max(minUniform, chosenRatio)
      nextVisualW = initVisualW * clampedRatio
      nextVisualH = initVisualH * clampedRatio
    } else {
      const ratioX = nextVisualW / initVisualW
      const ratioY = nextVisualH / initVisualH
      if (Math.abs(ratioX - 1) >= Math.abs(ratioY - 1)) {
        nextVisualH = Math.max(MIN_VISUAL_SIZE_PX, nextVisualW / aspect)
        nextVisualW = nextVisualH * aspect
      } else {
        nextVisualW = Math.max(MIN_VISUAL_SIZE_PX, nextVisualH * aspect)
        nextVisualH = nextVisualW / aspect
      }
    }
  }

  const nextSx = nextVisualW / baseW
  const nextSy = nextVisualH / baseH

  const nextScale: StagePoint = {
    x: roundToPrecision(signX * nextSx * 100, 1),
    y: roundToPrecision(signY * nextSy * 100, 1),
  }

  if (!canAnchorMoveCenter) {
    return {
      position: initialPosition,
      scale: nextScale,
    }
  }

  const centerOffsetFromAnchorLocalX = -anchorUnscaledX * signX * nextSx
  const centerOffsetFromAnchorLocalY = -anchorUnscaledY * signY * nextSy
  const rotatedCenterOffset = applyShearedRotationBasis(
    centerOffsetFromAnchorLocalX,
    centerOffsetFromAnchorLocalY,
    cosRot,
    sinRot,
    tanSkew,
  )

  return {
    position: {
      x: roundToPrecision(anchorParent.x + rotatedCenterOffset.x, 1),
      y: roundToPrecision(anchorParent.y + rotatedCenterOffset.y, 1),
    },
    scale: nextScale,
  }
}

export function computeRotationAngleDegrees(
  centerParent: StagePoint,
  pointerParent: StagePoint,
  startPointerParent: StagePoint,
  initialRotationDeg: number,
  snapToIncrements = false,
): number {
  const startAngle = Math.atan2(
    startPointerParent.y - centerParent.y,
    startPointerParent.x - centerParent.x,
  )
  const currentAngle = Math.atan2(
    pointerParent.y - centerParent.y,
    pointerParent.x - centerParent.x,
  )
  let deltaDeg = ((currentAngle - startAngle) * 180) / Math.PI
  if (deltaDeg > 180) deltaDeg -= 360
  if (deltaDeg < -180) deltaDeg += 360

  let next = initialRotationDeg + deltaDeg
  if (snapToIncrements) {
    next = Math.round(next / 15) * 15
  }
  return roundToPrecision(next, 1)
}

export function computeLineEndpointGeometry(input: {
  handle: 'line-start' | 'line-end'
  initialGeometry: AnimationGeometryProperties
  pointerLocal: StagePoint
  snapAngle: boolean
}): AnimationGeometryProperties {
  const x1 = input.initialGeometry.x1 ?? -80
  const y1 = input.initialGeometry.y1 ?? 0
  const x2 = input.initialGeometry.x2 ?? 80
  const y2 = input.initialGeometry.y2 ?? 0

  const fixedX = input.handle === 'line-start' ? x2 : x1
  const fixedY = input.handle === 'line-start' ? y2 : y1

  let dx = input.pointerLocal.x - fixedX
  let dy = input.pointerLocal.y - fixedY
  let length = Math.hypot(dx, dy)

  if (length < 1e-6) {
    dx = input.handle === 'line-start' ? -MIN_LINE_LENGTH_PX : MIN_LINE_LENGTH_PX
    dy = 0
    length = MIN_LINE_LENGTH_PX
  }

  if (input.snapAngle) {
    const rawAngle = Math.atan2(dy, dx)
    const snappedAngle = Math.round(rawAngle / (Math.PI / 4)) * (Math.PI / 4)
    dx = Math.cos(snappedAngle) * length
    dy = Math.sin(snappedAngle) * length
  }

  if (length < MIN_LINE_LENGTH_PX) {
    const factor = MIN_LINE_LENGTH_PX / length
    dx *= factor
    dy *= factor
  }

  const movedX = roundToPrecision(fixedX + dx, 1)
  const movedY = roundToPrecision(fixedY + dy, 1)

  return input.handle === 'line-start'
    ? { ...input.initialGeometry, x1: movedX, y1: movedY }
    : { ...input.initialGeometry, x2: movedX, y2: movedY }
}
