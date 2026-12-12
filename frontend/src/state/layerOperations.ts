import { evaluateSceneAtTime } from '../engine/animation/evaluateAnimation'
import {
  findKeyframeAtTime,
  generateUniqueKeyframeId,
  getPropertyTrackKeyframes,
  hasAnimatedKeyframes,
  setObjectInitialProperty,
  upsertKeyframe,
} from '../engine/animation/keyframeOperations'
import {
  IDENTITY_MATRIX_2D,
  applyMatrixToPoint,
  getObjectWorldMatrix,
  getParentWorldMatrix,
  invertMatrix2D,
  roundToPrecision,
} from '../engine/animation/stageTransform'
import {
  combinePreservationOutcomes,
  getAncestorIdChainFromObjects,
  reparentAnimationObjectAcrossTimeline,
  type TransformPreservationOutcome,
} from '../engine/animation/timelineReparenting'
import {
  applyAnimationObjectToWorkspaceLayer,
  buildKeyframeTracksFromAnimatedProperties,
  collectSceneLayerKeyframeIds,
  workspaceLayerToAnimationObject,
  workspaceSceneToAnimationScene,
} from '../engine/animation/workspaceAdapter'
import type {
  AnimatableProperty,
  AnimationKeyframe,
  EvaluatedAnimationObject,
  PropertyTrackMap,
} from '../types/animation'
import type { LayerItem, SceneItem } from '../types/workspace'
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

export interface ReorderLayerWithOutcomeResult {
  layers: LayerItem[] | null
  outcome: TransformPreservationOutcome
}

export function reorderLayerInSceneWithOutcome(
  scene: SceneItem,
  sourceLayerId: string,
  targetLayerId: string,
  position: LayerDropPosition,
  _currentTime = 0,
): ReorderLayerWithOutcomeResult {
  if (!canReorderLayer(scene.layers, sourceLayerId, targetLayerId, position)) {
    const sourceLocked = sourceLayerId ? isLayerEffectivelyLocked(scene.layers, sourceLayerId) : false
    const targetLayer = targetLayerId ? findLayerById(scene.layers, targetLayerId) : null
    const containerLocked =
      position === 'inside'
        ? Boolean(targetLayerId && isLayerEffectivelyLocked(scene.layers, targetLayerId))
        : Boolean(
            targetLayer?.parentId && isLayerEffectivelyLocked(scene.layers, targetLayer.parentId),
          )
    const isLockedBlock = sourceLocked || containerLocked
    return {
      layers: null,
      outcome: {
        status: 'blocked',
        blockCode: isLockedBlock ? 'locked' : 'invalid-target',
        reason: isLockedBlock
          ? 'Cannot reorder locked layers or drop into a locked container.'
          : 'Invalid reorder target.',
        maxVisualDeviationPx: 0,
        maxOpacityDeviation: 0,
      },
    }
  }

  const canonical = normalizeLayersToCanonicalFlat(scene.layers)
  const sourceLayer = findLayerById(canonical, sourceLayerId)
  const targetLayer = findLayerById(canonical, targetLayerId)
  if (!sourceLayer || !targetLayer) {
    return {
      layers: null,
      outcome: {
        status: 'blocked',
        blockCode: 'invalid-target',
        reason: 'Source or target layer was not found.',
        maxVisualDeviationPx: 0,
        maxOpacityDeviation: 0,
      },
    }
  }

  const nextParentId = position === 'inside' ? targetLayerId : targetLayer.parentId
  const safeFps = Math.max(1, scene.fps)
  const existingKeyframeIds = collectSceneLayerKeyframeIds(scene)

  let transformedSource = sourceLayer
  let preservationOutcome: TransformPreservationOutcome = {
    status: 'exact',
    maxVisualDeviationPx: 0,
    maxOpacityDeviation: 0,
  }

  if (sourceLayer.parentId !== nextParentId) {
    const canonicalScene: SceneItem = { ...scene, layers: canonical }
    const animScene = workspaceSceneToAnimationScene(canonicalScene)
    const animObjById = new Map(animScene.objects.map((obj) => [obj.id, obj]))

    const oldParentChain = getAncestorIdChainFromObjects(sourceLayer.parentId, animObjById)
    const newParentChain = getAncestorIdChainFromObjects(nextParentId, animObjById)

    const reparentRes = reparentAnimationObjectAcrossTimeline({
      oldScene: animScene,
      objectId: sourceLayerId,
      oldParentChain,
      newParentChain,
      oldObjectById: animObjById,
      durationFrames: scene.durationFrames,
      existingKeyframeIds,
    })

    if (reparentRes.outcome.status === 'blocked') {
      return {
        layers: null,
        outcome: reparentRes.outcome,
      }
    }

    preservationOutcome = reparentRes.outcome
    transformedSource = applyAnimationObjectToWorkspaceLayer(
      sourceLayer,
      reparentRes.object,
      safeFps,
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
    return {
      layers: null,
      outcome: {
        status: 'blocked',
        blockCode: 'invalid-target',
        reason: 'Source layer could not be moved.',
        maxVisualDeviationPx: 0,
        maxOpacityDeviation: 0,
      },
    }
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
    return {
      layers: null,
      outcome: {
        status: 'blocked',
        blockCode: 'invalid-target',
        reason: 'Target layer slot could not be resolved.',
        maxVisualDeviationPx: 0,
        maxOpacityDeviation: 0,
      },
    }
  }

  const serialized = serializeHierarchyTree(nextTree)
  if (
    areCanonicalStructuresIdentical(canonical, serialized) &&
    sourceLayer.parentId === nextParentId
  ) {
    return {
      layers: null,
      outcome: {
        status: 'blocked',
        blockCode: 'no-op',
        reason: 'Layer is already in that hierarchy position.',
        maxVisualDeviationPx: 0,
        maxOpacityDeviation: 0,
      },
    }
  }

  return {
    layers: serialized,
    outcome: preservationOutcome,
  }
}

export function reorderLayerInScene(
  scene: SceneItem,
  sourceLayerId: string,
  targetLayerId: string,
  position: LayerDropPosition,
  currentTime = 0,
): LayerItem[] | null {
  return reorderLayerInSceneWithOutcome(
    scene,
    sourceLayerId,
    targetLayerId,
    position,
    currentTime,
  ).layers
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
  outcome?: TransformPreservationOutcome
}

export interface GroupLayersWithOutcomeResult {
  result: GroupLayersResult | null
  outcome: TransformPreservationOutcome
}

export function groupLayersInSceneWithOutcome(
  scene: SceneItem,
  requestedLayerIds: readonly string[],
  currentTime = 0,
  customGroupName?: string,
): GroupLayersWithOutcomeResult {
  if (requestedLayerIds.length === 0) {
    return {
      result: null,
      outcome: {
        status: 'blocked',
        blockCode: 'empty-selection',
        reason: 'Select one or more unlocked layers to group.',
        maxVisualDeviationPx: 0,
        maxOpacityDeviation: 0,
      },
    }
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
    return {
      result: null,
      outcome: {
        status: 'blocked',
        blockCode: 'locked',
        reason: 'Cannot group locked or backdrop layers.',
        maxVisualDeviationPx: 0,
        maxOpacityDeviation: 0,
      },
    }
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
    return {
      result: null,
      outcome: {
        status: 'blocked',
        blockCode: 'empty-selection',
        reason: 'No groupable layers in selection.',
        maxVisualDeviationPx: 0,
        maxOpacityDeviation: 0,
      },
    }
  }

  const firstParentId = orderedSelected[0].parentId
  const targetParentId =
    firstParentId !== null && !isLayerEffectivelyLocked(canonical, firstParentId)
      ? firstParentId
      : null

  const canonicalScene: SceneItem = { ...scene, layers: canonical }
  const animScene = workspaceSceneToAnimationScene(canonicalScene)
  const animObjById = new Map(animScene.objects.map((obj) => [obj.id, obj]))

  const safeTime = Number.isFinite(currentTime) && currentTime >= 0 ? currentTime : 0
  const evaluatedAtTime = evaluateSceneAtTime(animScene, safeTime)
  const evaluatedById = new Map(evaluatedAtTime.objects.map((obj) => [obj.id, obj]))

  const targetParentEval = targetParentId ? evaluatedById.get(targetParentId) : undefined
  const targetParentWorld = targetParentEval
    ? getObjectWorldMatrix(targetParentEval, evaluatedById)
    : IDENTITY_MATRIX_2D

  const invTargetParent = invertMatrix2D(targetParentWorld)
  if (!invTargetParent) {
    return {
      result: null,
      outcome: {
        status: 'blocked',
        blockCode: 'singular-parent',
        reason: 'Blocked: target parent transform is singular (zero scale) at current playhead.',
        maxVisualDeviationPx: 0,
        maxOpacityDeviation: 0,
      },
    }
  }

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

  const newGroupAnimObj = workspaceLayerToAnimationObject(newGroupLayer, canonicalScene)
  const newObjById = new Map(animObjById)
  newObjById.set(newGroupId, newGroupAnimObj)

  const targetParentChain = getAncestorIdChainFromObjects(targetParentId, animObjById)
  const newGroupChain = [...targetParentChain, newGroupId]

  const safeFps = Math.max(1, scene.fps)
  const existingKeyframeIds = collectSceneLayerKeyframeIds(scene)

  const roots = buildHierarchyTree(canonical)
  const extractedChildNodes = new Map<string, HierarchyTreeNode>()
  const anchorId = orderedSelected[0].id
  let placedInAnchorSlot = false
  const childOutcomes: TransformPreservationOutcome[] = []
  let blockedOutcome: TransformPreservationOutcome | null = null

  const extractNodes = (nodes: HierarchyTreeNode[]): HierarchyTreeNode[] => {
    const next: HierarchyTreeNode[] = []
    for (const node of nodes) {
      if (blockedOutcome) {
        next.push(node)
        continue
      }
      if (effectiveSelectedSet.has(node.layer.id)) {
        const oldParentChain = getAncestorIdChainFromObjects(node.layer.parentId, animObjById)
        const reparentRes = reparentAnimationObjectAcrossTimeline({
          oldScene: animScene,
          objectId: node.layer.id,
          oldParentChain,
          newParentChain: newGroupChain,
          oldObjectById: animObjById,
          newObjectById: newObjById,
          durationFrames: scene.durationFrames,
          existingKeyframeIds,
        })

        if (reparentRes.outcome.status === 'blocked') {
          blockedOutcome = reparentRes.outcome
          next.push(node)
          continue
        }

        childOutcomes.push(reparentRes.outcome)
        const transformedLayer = applyAnimationObjectToWorkspaceLayer(
          node.layer,
          reparentRes.object,
          safeFps,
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
  if (blockedOutcome) {
    return {
      result: null,
      outcome: blockedOutcome,
    }
  }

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

  const combinedOutcome = combinePreservationOutcomes(childOutcomes)
  return {
    result: {
      layers: serializeHierarchyTree(finalTree),
      groupLayerId: newGroupId,
      outcome: combinedOutcome,
    },
    outcome: combinedOutcome,
  }
}

export function groupLayersInScene(
  scene: SceneItem,
  requestedLayerIds: readonly string[],
  currentTime = 0,
  customGroupName?: string,
): GroupLayersResult | null {
  return groupLayersInSceneWithOutcome(scene, requestedLayerIds, currentTime, customGroupName)
    .result
}

export interface UngroupLayerResult {
  layers: LayerItem[]
  promotedLayerIds: string[]
  outcome?: TransformPreservationOutcome
}

export interface UngroupLayerWithOutcomeResult {
  result: UngroupLayerResult | null
  outcome: TransformPreservationOutcome
}

export function ungroupLayerInSceneWithOutcome(
  scene: SceneItem,
  groupLayerId: string,
  _currentTime = 0,
): UngroupLayerWithOutcomeResult {
  const canonical = normalizeLayersToCanonicalFlat(scene.layers)
  const groupLayer = findLayerById(canonical, groupLayerId)
  if (!groupLayer || !isGroupLayer(groupLayer)) {
    return {
      result: null,
      outcome: {
        status: 'blocked',
        blockCode: 'invalid-target',
        reason: 'Target layer is not a group.',
        maxVisualDeviationPx: 0,
        maxOpacityDeviation: 0,
      },
    }
  }
  if (isLayerEffectivelyLocked(canonical, groupLayerId)) {
    return {
      result: null,
      outcome: {
        status: 'blocked',
        blockCode: 'locked',
        reason: 'Locked groups cannot be ungrouped.',
        maxVisualDeviationPx: 0,
        maxOpacityDeviation: 0,
      },
    }
  }

  const directChildren = getDirectChildren(canonical, groupLayerId)
  if (directChildren.some((child) => child.locked)) {
    return {
      result: null,
      outcome: {
        status: 'blocked',
        blockCode: 'locked-child',
        reason: 'Cannot ungroup because a child layer inside the group is locked.',
        maxVisualDeviationPx: 0,
        maxOpacityDeviation: 0,
      },
    }
  }

  const safeFps = Math.max(1, scene.fps)
  const existingKeyframeIds = collectSceneLayerKeyframeIds(scene)
  const canonicalScene: SceneItem = { ...scene, layers: canonical }
  const animScene = workspaceSceneToAnimationScene(canonicalScene)
  const animObjById = new Map(animScene.objects.map((obj) => [obj.id, obj]))

  const targetParentId = groupLayer.parentId
  const oldParentChain = getAncestorIdChainFromObjects(groupLayerId, animObjById)
  const newParentChain = getAncestorIdChainFromObjects(targetParentId, animObjById)

  const roots = buildHierarchyTree(canonical)
  const promotedIds: string[] = []
  const childOutcomes: TransformPreservationOutcome[] = []
  let foundGroup = false
  let blockedOutcome: TransformPreservationOutcome | null = null

  const replaceGroupNode = (nodes: HierarchyTreeNode[]): HierarchyTreeNode[] => {
    const next: HierarchyTreeNode[] = []
    for (const node of nodes) {
      if (blockedOutcome) {
        next.push(node)
        continue
      }
      if (node.layer.id === groupLayerId) {
        foundGroup = true
        for (const childNode of node.children) {
          const reparentRes = reparentAnimationObjectAcrossTimeline({
            oldScene: animScene,
            objectId: childNode.layer.id,
            oldParentChain,
            newParentChain,
            oldObjectById: animObjById,
            durationFrames: scene.durationFrames,
            existingKeyframeIds,
          })

          if (reparentRes.outcome.status === 'blocked') {
            blockedOutcome = reparentRes.outcome
            return next
          }

          childOutcomes.push(reparentRes.outcome)
          const transformedChild = applyAnimationObjectToWorkspaceLayer(
            childNode.layer,
            reparentRes.object,
            safeFps,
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
  if (blockedOutcome) {
    return {
      result: null,
      outcome: blockedOutcome,
    }
  }
  if (!foundGroup) {
    return {
      result: null,
      outcome: {
        status: 'blocked',
        blockCode: 'invalid-target',
        reason: 'Target group was not found in the scene.',
        maxVisualDeviationPx: 0,
        maxOpacityDeviation: 0,
      },
    }
  }

  const combinedOutcome = combinePreservationOutcomes(childOutcomes)
  return {
    result: {
      layers: serializeHierarchyTree(nextTree),
      promotedLayerIds: promotedIds,
      outcome: combinedOutcome,
    },
    outcome: combinedOutcome,
  }
}

export function ungroupLayerInScene(
  scene: SceneItem,
  groupLayerId: string,
  currentTime = 0,
): UngroupLayerResult | null {
  return ungroupLayerInSceneWithOutcome(scene, groupLayerId, currentTime).result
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

export function hasMovableUnlockedLayer(
  layers: LayerItem[],
  requestedLayerIds: readonly string[],
): boolean {
  for (const id of requestedLayerIds) {
    const layer = findLayerById(layers, id)
    if (layer && layer.kind !== 'backdrop' && !isLayerEffectivelyLocked(layers, id)) {
      return true
    }
  }
  return false
}

export function nudgeLayersInScene(
  scene: SceneItem,
  requestedLayerIds: readonly string[],
  dx: number,
  dy: number,
  currentTime = 0,
): LayerItem[] {
  if ((dx === 0 && dy === 0) || requestedLayerIds.length === 0) {
    return scene.layers
  }

  const validTargetSet = new Set<string>()
  for (const id of requestedLayerIds) {
    const layer = findLayerById(scene.layers, id)
    if (!layer || layer.kind === 'backdrop' || isLayerEffectivelyLocked(scene.layers, id)) {
      continue
    }
    validTargetSet.add(id)
  }

  if (validTargetSet.size === 0) {
    return scene.layers
  }

  // Exclude descendants whose ancestor is also nudged so group+child selections never double-move
  const effectiveTargetIds = new Set<string>(validTargetSet)
  for (const id of validTargetSet) {
    for (const descId of collectAllDescendantIds(scene.layers, id)) {
      effectiveTargetIds.delete(descId)
    }
  }

  const safeFps = Math.max(1, scene.fps)
  const sceneDuration = scene.durationFrames / safeFps
  const safeTime = Number.isFinite(currentTime) && currentTime >= 0 ? currentTime : 0
  const evaluatedScene = evaluateSceneAtTime(workspaceSceneToAnimationScene(scene), safeTime)
  const evaluatedById = new Map<string, EvaluatedAnimationObject>()
  for (const obj of evaluatedScene.objects) {
    evaluatedById.set(obj.id, obj)
  }

  let nextLayers = scene.layers
  let anyChanged = false

  for (const id of effectiveTargetIds) {
    const layer = findLayerById(nextLayers, id)
    if (!layer) {
      continue
    }

    const evaluatedObj = evaluatedById.get(id)
    const parentWorld = evaluatedObj
      ? getParentWorldMatrix(evaluatedObj, evaluatedById)
      : IDENTITY_MATRIX_2D
    const invParent = invertMatrix2D(parentWorld)
    if (!invParent) {
      continue
    }
    const localDx = invParent[0] * dx + invParent[2] * dy
    const localDy = invParent[1] * dx + invParent[3] * dy

    let nextAnimObj = workspaceLayerToAnimationObject(layer, scene)
    let layerModified = false

    const applyAxisDelta = (property: 'position.x' | 'position.y', delta: number) => {
      if (Math.abs(delta) <= 1e-6) {
        return
      }
      if (hasAnimatedKeyframes(nextAnimObj, property)) {
        const track = getPropertyTrackKeyframes(nextAnimObj, property)
        const existingAtPlayhead = findKeyframeAtTime(track, safeTime)
        if (!existingAtPlayhead || typeof existingAtPlayhead.value !== 'number') {
          return
        }
        const nextVal = roundToPrecision(existingAtPlayhead.value + delta, 2)
        const upsertResult = upsertKeyframe({
          object: nextAnimObj,
          property,
          time: existingAtPlayhead.time,
          value: nextVal,
          sceneDuration,
        })
        if (upsertResult.ok) {
          nextAnimObj = upsertResult.value.object
          layerModified = true
        }
      } else {
        const baseVal =
          property === 'position.x'
            ? nextAnimObj.initialProperties.position.x
            : nextAnimObj.initialProperties.position.y
        const nextVal = roundToPrecision(baseVal + delta, 2)
        const initResult = setObjectInitialProperty(nextAnimObj, property, nextVal)
        if (initResult.ok) {
          nextAnimObj = initResult.value
          layerModified = true
        }
      }
    }

    applyAxisDelta('position.x', localDx)
    applyAxisDelta('position.y', localDy)

    if (layerModified) {
      anyChanged = true
      nextLayers = updateLayerById(nextLayers, id, (existing) =>
        applyAnimationObjectToWorkspaceLayer(existing, nextAnimObj, safeFps),
      )
    }
  }

  return anyChanged ? nextLayers : scene.layers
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
