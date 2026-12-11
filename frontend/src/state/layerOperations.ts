import { evaluateNumericTrack, evaluateObjectAtTime } from '../engine/animation/evaluateAnimation'
import { generateUniqueKeyframeId } from '../engine/animation/keyframeOperations'
import {
  IDENTITY_MATRIX_2D,
  applyMatrixToPoint,
  createObjectLocalMatrix,
  getObjectWorldMatrix,
  invertMatrix2D,
  multiplyMatrices2D,
  roundToPrecision,
  type AffineMatrix2D,
} from '../engine/animation/stageTransform'
import {
  buildKeyframeTracksFromAnimatedProperties,
  collectSceneLayerKeyframeIds,
  workspaceLayerToAnimationObject,
} from '../engine/animation/workspaceAdapter'
import type {
  AnimatableProperty,
  AnimationKeyframe,
  EvaluatedAnimationObject,
  PropertyTrackMap,
} from '../types/animation'
import type { LayerItem, LayerTransform, SceneItem } from '../types/workspace'
import {
  findLayerById,
  flattenLayersInOrder,
  getDirectChildren,
  getTopLevelLayers,
  isLayerEffectivelyLocked,
  updateLayerById,
} from './layerTree'

export const DUPLICATE_POSITION_OFFSET = 24

export type LayerDropPosition = 'before' | 'after' | 'inside'

interface HierarchyTreeNode {
  layer: LayerItem
  children: HierarchyTreeNode[]
}

export function isGroupLayer(layer: Pick<LayerItem, 'kind' | 'animationObjectType'>): boolean {
  return layer.kind === 'group' || layer.animationObjectType === 'GROUP'
}

export function collectAllDescendantIds(layers: LayerItem[], rootId: string): Set<string> {
  const descendants = new Set<string>()
  const visited = new Set<string>([rootId])

  const visit = (parentId: string) => {
    for (const child of getDirectChildren(layers, parentId)) {
      if (visited.has(child.id)) {
        continue
      }
      visited.add(child.id)
      descendants.add(child.id)
      visit(child.id)
    }
  }

  visit(rootId)
  return descendants
}

/**
 * Normalizes any flat, nested-children, or hybrid LayerItem[] hierarchy into
 * canonical DFS pre-order flat layers linked purely by `parentId`.
 */
export function normalizeLayersToCanonicalFlat(layers: LayerItem[]): LayerItem[] {
  const result: LayerItem[] = []
  const visited = new Set<string>()

  const visit = (layer: LayerItem, parentId: string | null) => {
    if (visited.has(layer.id)) {
      return
    }
    visited.add(layer.id)

    const normalizedNode: LayerItem = {
      ...layer,
      parentId,
    }
    delete normalizedNode.children
    result.push(normalizedNode)

    for (const child of getDirectChildren(layers, layer.id)) {
      visit(child, layer.id)
    }
  }

  for (const topLayer of getTopLevelLayers(layers)) {
    visit(topLayer, null)
  }

  // Fallback for any orphaned items with missing parentId targets
  for (const candidate of flattenLayersInOrder(layers)) {
    if (!visited.has(candidate.id)) {
      visit(candidate, null)
    }
  }

  return result
}

function buildHierarchyTree(canonicalLayers: LayerItem[]): HierarchyTreeNode[] {
  const byParent = new Map<string | null, LayerItem[]>()
  const validIds = new Set(canonicalLayers.map((l) => l.id))

  for (const layer of canonicalLayers) {
    const parentKey = layer.parentId && validIds.has(layer.parentId) ? layer.parentId : null
    const bucket = byParent.get(parentKey)
    if (bucket) {
      bucket.push(layer)
    } else {
      byParent.set(parentKey, [layer])
    }
  }

  const visited = new Set<string>()
  const makeNodes = (parentId: string | null): HierarchyTreeNode[] => {
    const items = byParent.get(parentId) ?? []
    const nodes: HierarchyTreeNode[] = []
    for (const item of items) {
      if (visited.has(item.id)) {
        continue
      }
      visited.add(item.id)
      nodes.push({
        layer: item,
        children: makeNodes(item.id),
      })
    }
    return nodes
  }

  return makeNodes(null)
}

function serializeHierarchyTree(roots: HierarchyTreeNode[]): LayerItem[] {
  const result: LayerItem[] = []

  const visit = (node: HierarchyTreeNode, parentId: string | null) => {
    const cleanLayer: LayerItem = {
      ...node.layer,
      parentId,
    }
    delete cleanLayer.children
    result.push(cleanLayer)
    for (const child of node.children) {
      visit(child, cleanLayer.id)
    }
  }

  for (const root of roots) {
    visit(root, null)
  }

  return result
}

function areCanonicalStructuresIdentical(a: LayerItem[], b: LayerItem[]): boolean {
  if (a.length !== b.length) {
    return false
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].id !== b[i].id || a[i].parentId !== b[i].parentId) {
      return false
    }
  }
  return true
}

function createMatrixFromLayerTransform(transform: LayerTransform): AffineMatrix2D {
  const rad = (transform.rotation * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const sx = transform.scaleX / 100
  const sy = transform.scaleY / 100
  return [cos * sx, sin * sx, -sin * sy, cos * sy, transform.x, transform.y]
}

function decomposeMatrixToTransform(
  m: AffineMatrix2D,
  opacity: number,
): LayerTransform {
  const [a, b, c, d, tx, ty] = m
  const det = a * d - b * c
  const sx = Math.hypot(a, b)
  let rotationRad = 0
  let sy = Math.hypot(c, d)

  if (sx > 1e-8) {
    rotationRad = Math.atan2(b, a)
    sy = det / sx
  } else if (sy > 1e-8) {
    rotationRad = Math.atan2(-c, d)
  }

  return {
    x: roundToPrecision(tx, 2),
    y: roundToPrecision(ty, 2),
    scaleX: roundToPrecision(sx * 100, 2),
    scaleY: roundToPrecision(sy * 100, 2),
    rotation: roundToPrecision((rotationRad * 180) / Math.PI, 2),
    opacity: Math.max(0, Math.min(100, roundToPrecision(opacity, 2))),
  }
}

function isNearIdentityMatrix(m: AffineMatrix2D): boolean {
  return (
    Math.abs(m[0] - 1) < 1e-6 &&
    Math.abs(m[1]) < 1e-6 &&
    Math.abs(m[2]) < 1e-6 &&
    Math.abs(m[3] - 1) < 1e-6 &&
    Math.abs(m[4]) < 1e-6 &&
    Math.abs(m[5]) < 1e-6
  )
}

function isPureTranslationMatrix(m: AffineMatrix2D): boolean {
  return (
    Math.abs(m[0] - 1) < 1e-6 &&
    Math.abs(m[1]) < 1e-6 &&
    Math.abs(m[2]) < 1e-6 &&
    Math.abs(m[3] - 1) < 1e-6
  )
}

function evaluateSceneObjectsMap(
  scene: SceneItem,
  canonicalLayers: LayerItem[],
  time: number,
): Map<string, EvaluatedAnimationObject> {
  const safeTime = Number.isFinite(time) && time >= 0 ? time : 0
  const map = new Map<string, EvaluatedAnimationObject>()
  for (const layer of canonicalLayers) {
    const animObj = workspaceLayerToAnimationObject(layer, scene)
    map.set(layer.id, evaluateObjectAtTime(animObj, safeTime))
  }
  return map
}

function getEffectiveOpacityFactorForParent(
  parentId: string | null,
  evaluatedById: ReadonlyMap<string, EvaluatedAnimationObject>,
): number {
  let factor = 1
  let cursorId = parentId
  const visited = new Set<string>()
  while (cursorId && !visited.has(cursorId)) {
    visited.add(cursorId)
    const obj = evaluatedById.get(cursorId)
    if (!obj) {
      break
    }
    const unit = Math.max(0, Math.min(100, obj.properties.opacity)) / 100
    factor *= unit
    cursorId = obj.parentId
  }
  return factor
}

function reparentLayerWithMatrices(
  layer: LayerItem,
  oldParentWorldMatrix: AffineMatrix2D,
  newParentWorldMatrix: AffineMatrix2D,
  opacityRatio: number,
  sceneFps: number,
  existingKeyframeIds: Set<string>,
): LayerItem {
  const invNewParent = invertMatrix2D(newParentWorldMatrix) ?? IDENTITY_MATRIX_2D
  const mDelta = multiplyMatrices2D(invNewParent, oldParentWorldMatrix)

  if (isNearIdentityMatrix(mDelta) && Math.abs(opacityRatio - 1) < 1e-6) {
    return layer
  }

  const nextTransform = decomposeMatrixToTransform(
    multiplyMatrices2D(mDelta, createMatrixFromLayerTransform(layer.transform)),
    layer.transform.opacity * opacityRatio,
  )

  const sourceAnimProps = layer.animatedProperties
  if (!sourceAnimProps || Object.keys(sourceAnimProps).length === 0) {
    return {
      ...layer,
      transform: nextTransform,
    }
  }

  const nextAnimProps: PropertyTrackMap = { ...sourceAnimProps }
  const pureTranslation = isPureTranslationMatrix(mDelta)
  const deltaDecomposed = decomposeMatrixToTransform(mDelta, 100)

  const posXTrack = sourceAnimProps['position.x']
  const posYTrack = sourceAnimProps['position.y']
  const hasPosX = Array.isArray(posXTrack) && posXTrack.length > 0
  const hasPosY = Array.isArray(posYTrack) && posYTrack.length > 0

  if (hasPosX || hasPosY) {
    if (pureTranslation) {
      if (hasPosX) {
        nextAnimProps['position.x'] = posXTrack.map((kf) => ({
          ...kf,
          value: roundToPrecision(kf.value + deltaDecomposed.x, 2),
        }))
      }
      if (hasPosY) {
        nextAnimProps['position.y'] = posYTrack.map((kf) => ({
          ...kf,
          value: roundToPrecision(kf.value + deltaDecomposed.y, 2),
        }))
      }
    } else {
      const timeSet = new Set<number>()
      for (const kf of posXTrack ?? []) timeSet.add(kf.time)
      for (const kf of posYTrack ?? []) timeSet.add(kf.time)
      const sortedTimes = Array.from(timeSet).sort((a, b) => a - b)

      const nextPosX: AnimationKeyframe<number>[] = []
      const nextPosY: AnimationKeyframe<number>[] = []

      for (const t of sortedTimes) {
        const px = evaluateNumericTrack(posXTrack, layer.transform.x, t, 'position.x')
        const py = evaluateNumericTrack(posYTrack, layer.transform.y, t, 'position.y')
        const mapped = applyMatrixToPoint(mDelta, { x: px, y: py })

        const existingX = posXTrack?.find((kf) => Math.abs(kf.time - t) <= 1e-4)
        const existingY = posYTrack?.find((kf) => Math.abs(kf.time - t) <= 1e-4)

        const idX =
          existingX?.id ??
          generateUniqueKeyframeId(existingKeyframeIds, layer.id, 'position.x')
        existingKeyframeIds.add(idX)
        const idY =
          existingY?.id ??
          generateUniqueKeyframeId(existingKeyframeIds, layer.id, 'position.y')
        existingKeyframeIds.add(idY)

        nextPosX.push({
          id: idX,
          time: t,
          value: roundToPrecision(mapped.x, 2),
          easing: existingX?.easing ?? existingY?.easing ?? 'LINEAR',
        })
        nextPosY.push({
          id: idY,
          time: t,
          value: roundToPrecision(mapped.y, 2),
          easing: existingY?.easing ?? existingX?.easing ?? 'LINEAR',
        })
      }

      nextAnimProps['position.x'] = nextPosX
      nextAnimProps['position.y'] = nextPosY
    }
  }

  const rotTrack = sourceAnimProps.rotation
  if (Array.isArray(rotTrack) && rotTrack.length > 0 && Math.abs(deltaDecomposed.rotation) > 1e-6) {
    nextAnimProps.rotation = rotTrack.map((kf) => ({
      ...kf,
      value: roundToPrecision(kf.value + deltaDecomposed.rotation, 2),
    }))
  }

  const scaleXTrack = sourceAnimProps['scale.x']
  if (
    Array.isArray(scaleXTrack) &&
    scaleXTrack.length > 0 &&
    Math.abs(deltaDecomposed.scaleX - 100) > 1e-4
  ) {
    const factor = deltaDecomposed.scaleX / 100
    nextAnimProps['scale.x'] = scaleXTrack.map((kf) => ({
      ...kf,
      value: roundToPrecision(kf.value * factor, 2),
    }))
  }

  const scaleYTrack = sourceAnimProps['scale.y']
  if (
    Array.isArray(scaleYTrack) &&
    scaleYTrack.length > 0 &&
    Math.abs(deltaDecomposed.scaleY - 100) > 1e-4
  ) {
    const factor = deltaDecomposed.scaleY / 100
    nextAnimProps['scale.y'] = scaleYTrack.map((kf) => ({
      ...kf,
      value: roundToPrecision(kf.value * factor, 2),
    }))
  }

  const opacityTrack = sourceAnimProps.opacity
  if (Array.isArray(opacityTrack) && opacityTrack.length > 0 && Math.abs(opacityRatio - 1) > 1e-6) {
    nextAnimProps.opacity = opacityTrack.map((kf) => ({
      ...kf,
      value: Math.max(0, Math.min(100, roundToPrecision(kf.value * opacityRatio, 2))),
    }))
  }

  return {
    ...layer,
    transform: nextTransform,
    animatedProperties: nextAnimProps,
    keyframeTracks: buildKeyframeTracksFromAnimatedProperties(layer.id, nextAnimProps, sceneFps),
  }
}

export function canReorderLayer(
  layers: LayerItem[],
  sourceLayerId: string,
  targetLayerId: string,
  position: LayerDropPosition,
): boolean {
  if (!sourceLayerId || !targetLayerId || sourceLayerId === targetLayerId) {
    return false
  }
  const source = findLayerById(layers, sourceLayerId)
  const target = findLayerById(layers, targetLayerId)
  if (!source || !target) {
    return false
  }
  if (isLayerEffectivelyLocked(layers, sourceLayerId)) {
    return false
  }

  const descendants = collectAllDescendantIds(layers, sourceLayerId)
  if (descendants.has(targetLayerId)) {
    return false
  }

  if (position === 'inside') {
    if (!isGroupLayer(target)) {
      return false
    }
    if (isLayerEffectivelyLocked(layers, targetLayerId)) {
      return false
    }
    return true
  }

  if (target.parentId !== null && isLayerEffectivelyLocked(layers, target.parentId)) {
    return false
  }

  return true
}

export function reorderLayerInScene(
  scene: SceneItem,
  sourceLayerId: string,
  targetLayerId: string,
  position: LayerDropPosition,
  currentTime = 0,
): LayerItem[] | null {
  if (!canReorderLayer(scene.layers, sourceLayerId, targetLayerId, position)) {
    return null
  }

  const canonical = normalizeLayersToCanonicalFlat(scene.layers)
  const sourceLayer = findLayerById(canonical, sourceLayerId)
  const targetLayer = findLayerById(canonical, targetLayerId)
  if (!sourceLayer || !targetLayer) {
    return null
  }

  const nextParentId = position === 'inside' ? targetLayerId : targetLayer.parentId
  const safeFps = Math.max(1, scene.fps)
  const existingKeyframeIds = collectSceneLayerKeyframeIds(scene)

  let transformedSource = sourceLayer
  if (sourceLayer.parentId !== nextParentId) {
    const evaluatedById = evaluateSceneObjectsMap(scene, canonical, currentTime)
    const oldParentEval = sourceLayer.parentId ? evaluatedById.get(sourceLayer.parentId) : undefined
    const newParentEval = nextParentId ? evaluatedById.get(nextParentId) : undefined

    const oldParentWorld = oldParentEval
      ? getObjectWorldMatrix(oldParentEval, evaluatedById)
      : IDENTITY_MATRIX_2D
    const newParentWorld = newParentEval
      ? getObjectWorldMatrix(newParentEval, evaluatedById)
      : IDENTITY_MATRIX_2D
    const oldOpacityFactor = getEffectiveOpacityFactorForParent(sourceLayer.parentId, evaluatedById)
    const newOpacityFactor = getEffectiveOpacityFactorForParent(nextParentId, evaluatedById)
    const opacityRatio = newOpacityFactor > 1e-6 ? oldOpacityFactor / newOpacityFactor : 1

    transformedSource = reparentLayerWithMatrices(
      sourceLayer,
      oldParentWorld,
      newParentWorld,
      opacityRatio,
      safeFps,
      existingKeyframeIds,
    )
  }

  const roots = buildHierarchyTree(canonical)
  let extractedNode: HierarchyTreeNode | null = null

  const removeFromTree = (nodes: HierarchyTreeNode[]): HierarchyTreeNode[] => {
    const next: HierarchyTreeNode[] = []
    for (const node of nodes) {
      if (node.layer.id === sourceLayerId) {
        extractedNode = {
          layer: { ...transformedSource, parentId: nextParentId },
          children: node.children,
        }
        continue
      }
      next.push({
        layer: node.layer,
        children: removeFromTree(node.children),
      })
    }
    return next
  }

  const withoutSource = removeFromTree(roots)
  if (!extractedNode) {
    return null
  }
  const nodeToInsert: HierarchyTreeNode = extractedNode

  let inserted = false
  const insertIntoTree = (nodes: HierarchyTreeNode[]): HierarchyTreeNode[] => {
    const next: HierarchyTreeNode[] = []
    for (const node of nodes) {
      if (node.layer.id === targetLayerId) {
        if (position === 'inside') {
          inserted = true
          next.push({
            layer: { ...node.layer, expanded: true },
            children: [...node.children, nodeToInsert],
          })
          continue
        }
        if (position === 'before') {
          inserted = true
          next.push(nodeToInsert, node)
          continue
        }
        if (position === 'after') {
          inserted = true
          next.push(node, nodeToInsert)
          continue
        }
      }
      next.push({
        layer: node.layer,
        children: insertIntoTree(node.children),
      })
    }
    return next
  }

  const nextTree = insertIntoTree(withoutSource)
  if (!inserted) {
    return null
  }

  const serialized = serializeHierarchyTree(nextTree)
  if (
    areCanonicalStructuresIdentical(canonical, serialized) &&
    sourceLayer.parentId === nextParentId
  ) {
    return null
  }

  return serialized
}

function generateUniqueGroupId(layers: LayerItem[]): string {
  const existingIds = new Set(flattenLayersInOrder(layers).map((layer) => layer.id))
  let index = 1
  while (existingIds.has(`obj-group-${index}`)) {
    index += 1
  }
  return `obj-group-${index}`
}

function generateUniqueGroupName(layers: LayerItem[]): string {
  const existingNames = new Set(
    flattenLayersInOrder(layers).map((layer) => layer.name.toLowerCase()),
  )
  let index = 1
  while (existingNames.has(`group ${index}`)) {
    index += 1
  }
  return `Group ${index}`
}

export interface GroupLayersResult {
  layers: LayerItem[]
  groupLayerId: string
}

export function groupLayersInScene(
  scene: SceneItem,
  requestedLayerIds: readonly string[],
  currentTime = 0,
  customGroupName?: string,
): GroupLayersResult | null {
  if (requestedLayerIds.length === 0) {
    return null
  }

  const canonical = normalizeLayersToCanonicalFlat(scene.layers)
  const requestedSet = new Set<string>()
  for (const id of requestedLayerIds) {
    const layer = findLayerById(canonical, id)
    if (!layer || layer.kind === 'backdrop' || isLayerEffectivelyLocked(canonical, id)) {
      continue
    }
    requestedSet.add(id)
  }

  if (requestedSet.size === 0) {
    return null
  }

  // Exclude items whose ancestor is also in requestedSet so subtrees move intact
  const effectiveSelectedSet = new Set<string>(requestedSet)
  for (const id of requestedSet) {
    const descendants = collectAllDescendantIds(canonical, id)
    for (const descId of descendants) {
      effectiveSelectedSet.delete(descId)
    }
  }

  const orderedSelected = canonical.filter((layer) => effectiveSelectedSet.has(layer.id))
  if (orderedSelected.length === 0) {
    return null
  }

  const firstParentId = orderedSelected[0].parentId
  const targetParentId =
    firstParentId !== null && !isLayerEffectivelyLocked(canonical, firstParentId)
      ? firstParentId
      : null

  const evaluatedById = evaluateSceneObjectsMap(scene, canonical, currentTime)
  const targetParentEval = targetParentId ? evaluatedById.get(targetParentId) : undefined
  const targetParentWorld = targetParentEval
    ? getObjectWorldMatrix(targetParentEval, evaluatedById)
    : IDENTITY_MATRIX_2D
  const invTargetParent = invertMatrix2D(targetParentWorld) ?? IDENTITY_MATRIX_2D
  const targetParentOpacity = getEffectiveOpacityFactorForParent(targetParentId, evaluatedById)

  let sumX = 0
  let sumY = 0
  let minStartFrame = Infinity
  let maxEndFrame = -Infinity

  for (const layer of orderedSelected) {
    const evalObj = evaluatedById.get(layer.id)
    if (evalObj) {
      const worldMat = getObjectWorldMatrix(evalObj, evaluatedById)
      const localInTarget = applyMatrixToPoint(invTargetParent, {
        x: worldMat[4],
        y: worldMat[5],
      })
      sumX += localInTarget.x
      sumY += localInTarget.y
    } else {
      sumX += layer.transform.x
      sumY += layer.transform.y
    }
    minStartFrame = Math.min(minStartFrame, layer.startFrame)
    maxEndFrame = Math.max(maxEndFrame, layer.endFrame)
  }

  const groupX = roundToPrecision(sumX / orderedSelected.length, 1)
  const groupY = roundToPrecision(sumY / orderedSelected.length, 1)

  const newGroupId = generateUniqueGroupId(canonical)
  const trimmedName = customGroupName?.trim()
  const newGroupName =
    trimmedName && trimmedName.length > 0 ? trimmedName : generateUniqueGroupName(canonical)

  const newGroupLayer: LayerItem = {
    id: newGroupId,
    name: newGroupName,
    kind: 'group',
    parentId: targetParentId,
    visible: true,
    locked: false,
    expanded: true,
    timelineExpanded: false,
    trackColor: '#8d6e63',
    startFrame: Number.isFinite(minStartFrame) ? minStartFrame : 0,
    endFrame: Number.isFinite(maxEndFrame) ? maxEndFrame : scene.durationFrames,
    transform: {
      x: groupX,
      y: groupY,
      scaleX: 100,
      scaleY: 100,
      rotation: 0,
      opacity: 100,
    },
    appearance: {
      fillColor: '#00000000',
      strokeColor: '#566785',
      strokeWidth: 0,
    },
    keyframeTracks: [],
    animationObjectType: 'GROUP',
    animatedProperties: {},
  }

  const newGroupLocalMatrix: AffineMatrix2D = [1, 0, 0, 1, groupX, groupY]
  const newGroupWorldMatrix = multiplyMatrices2D(targetParentWorld, newGroupLocalMatrix)
  const safeFps = Math.max(1, scene.fps)
  const existingKeyframeIds = collectSceneLayerKeyframeIds(scene)

  const roots = buildHierarchyTree(canonical)
  const extractedChildNodes = new Map<string, HierarchyTreeNode>()
  const anchorId = orderedSelected[0].id
  let placedInAnchorSlot = false

  const extractNodes = (nodes: HierarchyTreeNode[]): HierarchyTreeNode[] => {
    const next: HierarchyTreeNode[] = []
    for (const node of nodes) {
      if (effectiveSelectedSet.has(node.layer.id)) {
        const oldParentEval = node.layer.parentId
          ? evaluatedById.get(node.layer.parentId)
          : undefined
        const oldParentWorld = oldParentEval
          ? getObjectWorldMatrix(oldParentEval, evaluatedById)
          : IDENTITY_MATRIX_2D
        const oldOpacity = getEffectiveOpacityFactorForParent(node.layer.parentId, evaluatedById)
        const opacityRatio = targetParentOpacity > 1e-6 ? oldOpacity / targetParentOpacity : 1

        const transformedLayer = reparentLayerWithMatrices(
          node.layer,
          oldParentWorld,
          newGroupWorldMatrix,
          opacityRatio,
          safeFps,
          existingKeyframeIds,
        )

        extractedChildNodes.set(node.layer.id, {
          layer: { ...transformedLayer, parentId: newGroupId },
          children: node.children,
        })

        if (node.layer.id === anchorId && node.layer.parentId === targetParentId) {
          placedInAnchorSlot = true
          next.push({
            layer: newGroupLayer,
            children: [],
          })
        }
        continue
      }

      next.push({
        layer: node.layer,
        children: extractNodes(node.children),
      })
    }
    return next
  }

  const treeWithoutSelected = extractNodes(roots)
  const groupedChildren = orderedSelected
    .map((item) => extractedChildNodes.get(item.id))
    .filter((node): node is HierarchyTreeNode => Boolean(node))

  const attachGroupChildren = (nodes: HierarchyTreeNode[]): HierarchyTreeNode[] => {
    return nodes.map((node) => {
      if (node.layer.id === newGroupId) {
        return {
          layer: node.layer,
          children: groupedChildren,
        }
      }
      if (targetParentId !== null && node.layer.id === targetParentId && !placedInAnchorSlot) {
        placedInAnchorSlot = true
        return {
          layer: { ...node.layer, expanded: true },
          children: [
            ...node.children,
            {
              layer: newGroupLayer,
              children: groupedChildren,
            },
          ],
        }
      }
      return {
        layer: node.layer,
        children: attachGroupChildren(node.children),
      }
    })
  }

  let finalTree = attachGroupChildren(treeWithoutSelected)
  if (!placedInAnchorSlot) {
    finalTree = [
      ...finalTree,
      {
        layer: newGroupLayer,
        children: groupedChildren,
      },
    ]
  }

  return {
    layers: serializeHierarchyTree(finalTree),
    groupLayerId: newGroupId,
  }
}

export interface UngroupLayerResult {
  layers: LayerItem[]
  promotedLayerIds: string[]
}

export function ungroupLayerInScene(
  scene: SceneItem,
  groupLayerId: string,
  currentTime = 0,
): UngroupLayerResult | null {
  const canonical = normalizeLayersToCanonicalFlat(scene.layers)
  const groupLayer = findLayerById(canonical, groupLayerId)
  if (!groupLayer || !isGroupLayer(groupLayer) || isLayerEffectivelyLocked(canonical, groupLayerId)) {
    return null
  }

  const safeFps = Math.max(1, scene.fps)
  const existingKeyframeIds = collectSceneLayerKeyframeIds(scene)
  const evaluatedById = evaluateSceneObjectsMap(scene, canonical, currentTime)

  const groupEval = evaluatedById.get(groupLayerId)
  const groupWorld = groupEval
    ? getObjectWorldMatrix(groupEval, evaluatedById)
    : createObjectLocalMatrix(
        workspaceLayerToAnimationObject(groupLayer, scene) as unknown as EvaluatedAnimationObject,
      )

  const targetParentId = groupLayer.parentId
  const targetParentEval = targetParentId ? evaluatedById.get(targetParentId) : undefined
  const targetParentWorld = targetParentEval
    ? getObjectWorldMatrix(targetParentEval, evaluatedById)
    : IDENTITY_MATRIX_2D

  const groupOpacityFactor = getEffectiveOpacityFactorForParent(groupLayerId, evaluatedById)
  const targetParentOpacity = getEffectiveOpacityFactorForParent(targetParentId, evaluatedById)
  const opacityRatio =
    targetParentOpacity > 1e-6 ? groupOpacityFactor / targetParentOpacity : groupOpacityFactor

  const roots = buildHierarchyTree(canonical)
  const promotedIds: string[] = []
  let foundGroup = false

  const replaceGroupNode = (nodes: HierarchyTreeNode[]): HierarchyTreeNode[] => {
    const next: HierarchyTreeNode[] = []
    for (const node of nodes) {
      if (node.layer.id === groupLayerId) {
        foundGroup = true
        for (const childNode of node.children) {
          const transformedChild = reparentLayerWithMatrices(
            childNode.layer,
            groupWorld,
            targetParentWorld,
            opacityRatio,
            safeFps,
            existingKeyframeIds,
          )
          const visiblePreserved = groupLayer.visible ? transformedChild.visible : false
          promotedIds.push(transformedChild.id)
          next.push({
            layer: {
              ...transformedChild,
              parentId: targetParentId,
              visible: visiblePreserved,
            },
            children: childNode.children,
          })
        }
        continue
      }
      next.push({
        layer: node.layer,
        children: replaceGroupNode(node.children),
      })
    }
    return next
  }

  const nextTree = replaceGroupNode(roots)
  if (!foundGroup) {
    return null
  }

  return {
    layers: serializeHierarchyTree(nextTree),
    promotedLayerIds: promotedIds,
  }
}

function generateUniqueDuplicateLayerId(
  sourceId: string,
  existingIds: Set<string>,
): string {
  const baseId = sourceId.replace(/-copy(?:-\d+)?$/, '')
  let index = 1
  let candidate = `${baseId}-copy-${index}`
  while (existingIds.has(candidate)) {
    index += 1
    candidate = `${baseId}-copy-${index}`
  }
  existingIds.add(candidate)
  return candidate
}

function generateUniqueDuplicateLayerName(
  sourceName: string,
  existingNamesLower: Set<string>,
): string {
  const baseName = sourceName.replace(/\s+Copy(?:\s+\d+)?$/, '').trim() || 'Layer'
  let candidate = `${baseName} Copy`
  let index = 2
  while (existingNamesLower.has(candidate.toLowerCase())) {
    candidate = `${baseName} Copy ${index}`
    index += 1
  }
  existingNamesLower.add(candidate.toLowerCase())
  return candidate
}

function cloneAnimatedPropertiesForDuplicate(
  source: PropertyTrackMap | undefined,
  newLayerId: string,
  existingKeyframeIds: Set<string>,
  offsetPosition: boolean,
): PropertyTrackMap | undefined {
  if (!source) {
    return undefined
  }

  const nextTracks: PropertyTrackMap = {}

  for (const [propKey, track] of Object.entries(source)) {
    if (!Array.isArray(track) || track.length === 0) {
      continue
    }
    const property = propKey as AnimatableProperty
    const clonedTrack = (track as AnimationKeyframe[]).map((kf) => {
      const nextKfId = generateUniqueKeyframeId(existingKeyframeIds, newLayerId, property)
      existingKeyframeIds.add(nextKfId)
      const shouldOffset =
        offsetPosition &&
        (property === 'position.x' || property === 'position.y') &&
        typeof kf.value === 'number'
      return {
        ...kf,
        id: nextKfId,
        value: shouldOffset ? (kf.value as number) + DUPLICATE_POSITION_OFFSET : kf.value,
      }
    })
    ;(nextTracks as Record<string, AnimationKeyframe[]>)[property] = clonedTrack
  }

  return nextTracks
}

function collectFlatSubtreeIds(layers: LayerItem[], rootId: string): Set<string> {
  const flat = flattenLayersInOrder(layers)
  const subtreeIds = new Set<string>([rootId])
  let added = true
  while (added) {
    added = false
    for (const candidate of flat) {
      if (
        candidate.parentId &&
        subtreeIds.has(candidate.parentId) &&
        !subtreeIds.has(candidate.id)
      ) {
        subtreeIds.add(candidate.id)
        added = true
      }
    }
  }
  return subtreeIds
}

export function renameLayerInTree(
  layers: LayerItem[],
  layerId: string,
  rawName: string,
): LayerItem[] {
  const trimmed = rawName.trim()
  if (!trimmed) {
    return layers
  }
  const existing = findLayerById(layers, layerId)
  if (!existing || existing.name === trimmed) {
    return layers
  }
  return updateLayerById(layers, layerId, (layer) => ({
    ...layer,
    name: trimmed,
  }))
}

export interface DuplicateLayerResult {
  layers: LayerItem[]
  duplicatedLayerId: string
}

export function duplicateLayerInScene(
  scene: SceneItem,
  targetLayerId: string,
): DuplicateLayerResult | null {
  const targetLayer = findLayerById(scene.layers, targetLayerId)
  if (!targetLayer) {
    return null
  }

  const safeFps = Math.max(1, scene.fps)
  const existingIds = new Set(flattenLayersInOrder(scene.layers).map((layer) => layer.id))
  const existingNamesLower = new Set(
    flattenLayersInOrder(scene.layers).map((layer) => layer.name.toLowerCase()),
  )
  const existingKeyframeIds = collectSceneLayerKeyframeIds(scene)
  const idMap = new Map<string, string>()

  const cloneLayerRecursive = (
    source: LayerItem,
    parentId: string | null,
    isDuplicatedRoot: boolean,
  ): LayerItem => {
    const newId = generateUniqueDuplicateLayerId(source.id, existingIds)
    idMap.set(source.id, newId)

    const nextName = isDuplicatedRoot
      ? generateUniqueDuplicateLayerName(source.name, existingNamesLower)
      : source.name
    const positionOffset = isDuplicatedRoot ? DUPLICATE_POSITION_OFFSET : 0

    const nextAnimatedProperties = cloneAnimatedPropertiesForDuplicate(
      source.animatedProperties,
      newId,
      existingKeyframeIds,
      isDuplicatedRoot,
    )

    const hasAnimatedEntries = Boolean(
      nextAnimatedProperties && Object.keys(nextAnimatedProperties).length > 0,
    )

    const nextKeyframeTracks = hasAnimatedEntries
      ? buildKeyframeTracksFromAnimatedProperties(newId, nextAnimatedProperties, safeFps)
      : source.keyframeTracks.map((track, idx) => ({
          ...track,
          id: `kf-${newId}-${track.property}-${idx + 1}`,
          frames: [...track.frames],
        }))

    const nextChildren = source.children
      ? source.children.map((child) => cloneLayerRecursive(child, newId, false))
      : undefined

    return {
      ...source,
      id: newId,
      name: nextName,
      parentId,
      transform: {
        ...source.transform,
        x: source.transform.x + positionOffset,
        y: source.transform.y + positionOffset,
      },
      appearance: { ...source.appearance },
      ...(source.typography ? { typography: { ...source.typography } } : {}),
      ...(source.geometry ? { geometry: { ...source.geometry } } : {}),
      keyframeTracks: nextKeyframeTracks,
      ...(nextAnimatedProperties !== undefined
        ? { animatedProperties: nextAnimatedProperties }
        : {}),
      ...(nextChildren !== undefined ? { children: nextChildren } : {}),
    }
  }

  const subtreeIds = collectFlatSubtreeIds(scene.layers, targetLayerId)
  let duplicatedRootId: string | null = null

  const insertDuplicateInContainer = (items: LayerItem[]): LayerItem[] => {
    const targetIndex = items.findIndex((item) => item.id === targetLayerId)
    if (targetIndex !== -1) {
      const sourceRoot = items[targetIndex]
      const clonedRoot = cloneLayerRecursive(sourceRoot, sourceRoot.parentId, true)
      duplicatedRootId = clonedRoot.id

      const clonedFlatDescendants: LayerItem[] = []
      let insertAfterIndex = targetIndex

      for (let i = 0; i < items.length; i += 1) {
        if (i === targetIndex) {
          continue
        }
        const candidate = items[i]
        if (subtreeIds.has(candidate.id)) {
          const mappedParentId =
            candidate.parentId !== null
              ? (idMap.get(candidate.parentId) ?? candidate.parentId)
              : null
          clonedFlatDescendants.push(cloneLayerRecursive(candidate, mappedParentId, false))
          if (i > insertAfterIndex) {
            insertAfterIndex = i
          }
        }
      }

      const nextItems = [...items]
      nextItems.splice(insertAfterIndex + 1, 0, clonedRoot, ...clonedFlatDescendants)
      return nextItems
    }

    let changed = false
    const nextItems = items.map((item) => {
      if (!item.children || item.children.length === 0) {
        return item
      }
      const nextChildren = insertDuplicateInContainer(item.children)
      if (nextChildren !== item.children) {
        changed = true
        return {
          ...item,
          children: nextChildren,
        }
      }
      return item
    })

    return changed ? nextItems : items
  }

  const nextLayers = insertDuplicateInContainer(scene.layers)
  if (!duplicatedRootId) {
    return null
  }

  return {
    layers: nextLayers,
    duplicatedLayerId: duplicatedRootId,
  }
}
