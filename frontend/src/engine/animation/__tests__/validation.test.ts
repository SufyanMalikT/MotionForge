import { describe, expect, it } from 'vitest'
import type { AnimationDocument } from '../../../types/animation'
import { cpuInstructionCycleDocument } from '../examples/cpuInstructionCycle'
import { validateAnimationDocument } from '../validation'

function cloneDoc(): AnimationDocument {
  return structuredClone(cpuInstructionCycleDocument)
}

describe('validateAnimationDocument', () => {
  it('accepts the valid CPU Instruction Cycle example document', () => {
    const result = validateAnimationDocument(cpuInstructionCycleDocument)
    expect(result.valid).toBe(true)
    expect(result.errors).toEqual([])
  })

  it('rejects missing identifiers, invalid schemaVersion, and non-positive dimensions', () => {
    const doc = cloneDoc()
    doc.id = '   '
    doc.name = ''
    doc.schemaVersion = 99
    doc.width = 0
    doc.height = -1080
    doc.background = 'not-a-color'

    const result = validateAnimationDocument(doc)
    expect(result.valid).toBe(false)
    const codes = result.errors.map((e) => e.code)
    expect(codes).toContain('MISSING_DOCUMENT_ID')
    expect(codes).toContain('MISSING_DOCUMENT_NAME')
    expect(codes).toContain('INVALID_SCHEMA_VERSION')
    expect(codes).toContain('INVALID_DIMENSIONS')
    expect(codes).toContain('INVALID_BACKGROUND_COLOR')
  })

  it('rejects duplicate scene IDs and duplicate object IDs within a scene', () => {
    const doc = cloneDoc()
    const secondScene = structuredClone(doc.scenes[0])
    doc.scenes.push(secondScene)

    const duplicateObj = structuredClone(doc.scenes[0].objects[0])
    doc.scenes[0].objects.push(duplicateObj)

    const result = validateAnimationDocument(doc)
    expect(result.valid).toBe(false)
    expect(result.errors.some((e) => e.code === 'DUPLICATE_SCENE_ID' && e.path === 'scenes[1].id')).toBe(
      true,
    )
    expect(result.errors.some((e) => e.code === 'DUPLICATE_OBJECT_ID')).toBe(true)
  })

  it('rejects invalid FPS and non-positive scene duration', () => {
    const doc = cloneDoc()
    doc.scenes[0].fps = 0
    doc.scenes[0].duration = -2

    const result = validateAnimationDocument(doc)
    expect(result.valid).toBe(false)
    expect(result.errors.some((e) => e.path === 'scenes[0].fps' && e.code === 'INVALID_FPS')).toBe(
      true,
    )
    expect(
      result.errors.some(
        (e) => e.path === 'scenes[0].duration' && e.code === 'INVALID_SCENE_DURATION',
      ),
    ).toBe(true)

    const highFpsDoc = cloneDoc()
    highFpsDoc.scenes[0].fps = 500
    expect(validateAnimationDocument(highFpsDoc).errors.some((e) => e.code === 'INVALID_FPS')).toBe(
      true,
    )
  })

  it('rejects missing parent references and self-parenting', () => {
    const doc = cloneDoc()
    doc.scenes[0].objects[1].parentId = 'missing-parent'
    doc.scenes[0].objects[2].parentId = doc.scenes[0].objects[2].id

    const result = validateAnimationDocument(doc)
    expect(result.valid).toBe(false)
    expect(
      result.errors.some(
        (e) => e.path === 'scenes[0].objects[1].parentId' && e.code === 'MISSING_PARENT',
      ),
    ).toBe(true)
    expect(
      result.errors.some(
        (e) => e.path === 'scenes[0].objects[2].parentId' && e.code === 'SELF_PARENT',
      ),
    ).toBe(true)
  })

  it('detects circular parent hierarchies across multiple objects', () => {
    const doc = cloneDoc()
    const fetchObj = doc.scenes[0].objects[2]
    const decodeObj = doc.scenes[0].objects[3]
    const executeObj = doc.scenes[0].objects[4]

    fetchObj.parentId = executeObj.id
    decodeObj.parentId = fetchObj.id
    executeObj.parentId = decodeObj.id

    const result = validateAnimationDocument(doc)
    expect(result.valid).toBe(false)
    const circularErrors = result.errors.filter((e) => e.code === 'CIRCULAR_PARENT_REFERENCE')
    expect(circularErrors.length).toBe(3)
  })

  it('rejects keyframes outside scene duration, out-of-order times, and duplicate times', () => {
    const doc = cloneDoc()
    const titleObj = doc.scenes[0].objects[1]
    titleObj.animatedProperties.opacity = [
      { id: 'kf-1', time: 2.0, value: 0, easing: 'LINEAR' },
      { id: 'kf-2', time: 1.0, value: 50, easing: 'LINEAR' },
      { id: 'kf-3', time: 1.0, value: 80, easing: 'LINEAR' },
      { id: 'kf-4', time: 9.5, value: 100, easing: 'LINEAR' },
    ]

    const result = validateAnimationDocument(doc)
    expect(result.valid).toBe(false)
    const codes = result.errors.map((e) => e.code)
    expect(codes).toContain('KEYFRAME_OUT_OF_ORDER')
    expect(codes).toContain('DUPLICATE_KEYFRAME_TIME')
    expect(codes).toContain('KEYFRAME_OUT_OF_RANGE')
  })

  it('rejects unsupported properties, text-only properties on shapes, invalid easing, and unsupported colors', () => {
    const doc = cloneDoc()
    const shapeObj = doc.scenes[0].objects[2]
    shapeObj.animatedProperties.fontSize = [
      { id: 'kf-bad-target', time: 0, value: 24, easing: 'LINEAR' },
    ]
    shapeObj.animatedProperties.fill = [
      { id: 'kf-bad-color', time: 0, value: 'rgb(255, 0, 0)', easing: 'BAD_EASING' as never },
    ]
    ;(shapeObj.animatedProperties as Record<string, unknown>).blurRadius = [
      { id: 'kf-bad-prop', time: 0, value: 5, easing: 'LINEAR' },
    ]

    const result = validateAnimationDocument(doc)
    expect(result.valid).toBe(false)
    const codes = result.errors.map((e) => e.code)
    expect(codes).toContain('INVALID_TEXT_PROPERTY_TARGET')
    expect(codes).toContain('INVALID_COLOR_VALUE')
    expect(codes).toContain('INVALID_EASING')
    expect(codes).toContain('UNSUPPORTED_PROPERTY')
  })
})
