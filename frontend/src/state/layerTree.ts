import type { LayerItem } from '../types/workspace'

export function findLayerById(layers: LayerItem[], layerId: string | null): LayerItem | null {
  if (!layerId) {
    return null
  }

  for (const layer of layers) {
    if (layer.id === layerId) {
      return layer
    }
    if (layer.children && layer.children.length > 0) {
      const foundInChildren = findLayerById(layer.children, layerId)
      if (foundInChildren) {
        return foundInChildren
      }
    }
  }

  return null
}

export function updateLayerById(
  layers: LayerItem[],
  layerId: string,
  updater: (layer: LayerItem) => LayerItem,
): LayerItem[] {
  let changed = false

  const nextLayers = layers.map((layer) => {
    if (layer.id === layerId) {
      const updated = updater(layer)
      if (updated !== layer) {
        changed = true
      }
      return updated
    }

    if (layer.children && layer.children.length > 0) {
      const updatedChildren = updateLayerById(layer.children, layerId, updater)
      if (updatedChildren !== layer.children) {
        changed = true
        return {
          ...layer,
          children: updatedChildren,
        }
      }
    }

    return layer
  })

  return changed ? nextLayers : layers
}

export function flattenLayersInOrder(layers: LayerItem[]): LayerItem[] {
  const result: LayerItem[] = []

  const visit = (items: LayerItem[]) => {
    for (const item of items) {
      result.push(item)
      if (item.children && item.children.length > 0) {
        visit(item.children)
      }
    }
  }

  visit(layers)
  return result
}

function findTreeAncestors(
  layers: LayerItem[],
  targetId: string,
  trail: LayerItem[] = [],
): LayerItem[] | null {
  for (const layer of layers) {
    if (layer.id === targetId) {
      return trail
    }
    if (layer.children && layer.children.length > 0) {
      const found = findTreeAncestors(layer.children, targetId, [...trail, layer])
      if (found) {
        return found
      }
    }
  }
  return null
}

export function getLayerAncestors(layers: LayerItem[], layerId: string): LayerItem[] {
  const treeAncestors = findTreeAncestors(layers, layerId)
  const target = findLayerById(layers, layerId)
  if (!target) {
    return []
  }

  const ancestors: LayerItem[] = treeAncestors ? [...treeAncestors] : []
  const seenIds = new Set<string>([layerId, ...ancestors.map((item) => item.id)])

  let current: LayerItem | null = ancestors.length > 0 ? ancestors[0] : target
  while (current && current.parentId && !seenIds.has(current.parentId)) {
    const parent = findLayerById(layers, current.parentId)
    if (!parent) {
      break
    }
    seenIds.add(parent.id)
    ancestors.unshift(parent)
    const parentTreeAncestors = findTreeAncestors(layers, parent.id)
    if (parentTreeAncestors && parentTreeAncestors.length > 0) {
      for (let i = parentTreeAncestors.length - 1; i >= 0; i -= 1) {
        const ancestor = parentTreeAncestors[i]
        if (!seenIds.has(ancestor.id)) {
          seenIds.add(ancestor.id)
          ancestors.unshift(ancestor)
        }
      }
      current = parentTreeAncestors[0]
    } else {
      current = parent
    }
  }

  return ancestors
}

export function isLayerEffectivelyVisible(layers: LayerItem[], layerId: string): boolean {
  const layer = findLayerById(layers, layerId)
  if (!layer || !layer.visible) {
    return false
  }

  const ancestors = getLayerAncestors(layers, layerId)
  return ancestors.every((ancestor) => ancestor.visible)
}

export function isLayerEffectivelyLocked(layers: LayerItem[], layerId: string): boolean {
  const layer = findLayerById(layers, layerId)
  if (!layer) {
    return false
  }
  if (layer.locked) {
    return true
  }

  const ancestors = getLayerAncestors(layers, layerId)
  return ancestors.some((ancestor) => ancestor.locked)
}

export function getLockingAncestor(layers: LayerItem[], layerId: string): LayerItem | null {
  const layer = findLayerById(layers, layerId)
  if (!layer || layer.locked) {
    return null
  }
  const ancestors = getLayerAncestors(layers, layerId)
  return ancestors.find((ancestor) => ancestor.locked) ?? null
}

export function getEffectiveLayerOpacity(layers: LayerItem[], layerId: string): number {
  const layer = findLayerById(layers, layerId)
  if (!layer) {
    return 1
  }

  const ancestors = getLayerAncestors(layers, layerId)
  let opacity = layer.transform.opacity / 100
  for (const ancestor of ancestors) {
    opacity *= ancestor.transform.opacity / 100
  }
  return opacity
}

export function getDirectChildren(layers: LayerItem[], parentId: string): LayerItem[] {
  const parent = findLayerById(layers, parentId)
  const direct: LayerItem[] = []
  const seen = new Set<string>()

  if (parent?.children) {
    for (const child of parent.children) {
      seen.add(child.id)
      direct.push(child)
    }
  }

  for (const candidate of flattenLayersInOrder(layers)) {
    if (candidate.parentId === parentId && !seen.has(candidate.id)) {
      seen.add(candidate.id)
      direct.push(candidate)
    }
  }

  return direct
}

export function getTopLevelLayers(layers: LayerItem[]): LayerItem[] {
  return layers.filter((layer) => layer.parentId === null)
}

export function removeLayerById(layers: LayerItem[], targetId: string): LayerItem[] {
  const toRemove = new Set<string>([targetId])
  let added = true
  const flat = flattenLayersInOrder(layers)
  while (added) {
    added = false
    for (const candidate of flat) {
      if (candidate.parentId && toRemove.has(candidate.parentId) && !toRemove.has(candidate.id)) {
        toRemove.add(candidate.id)
        added = true
      }
    }
  }

  let changed = false
  const filterTree = (items: LayerItem[]): LayerItem[] => {
    const next: LayerItem[] = []
    for (const item of items) {
      if (toRemove.has(item.id)) {
        changed = true
        continue
      }
      if (item.children && item.children.length > 0) {
        const nextChildren = filterTree(item.children)
        if (nextChildren !== item.children) {
          changed = true
          next.push({ ...item, children: nextChildren })
          continue
        }
      }
      next.push(item)
    }
    return next
  }

  const filtered = filterTree(layers)
  return changed ? filtered : layers
}
