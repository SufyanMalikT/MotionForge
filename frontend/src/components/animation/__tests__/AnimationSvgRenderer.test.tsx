// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cpuInstructionCycleDocument,
  evaluateSceneAtTime,
} from '../../../engine/animation'
import {
  animationSceneToWorkspaceScene,
  workspaceSceneToAnimationScene,
} from '../../../engine/animation/workspaceAdapter'
import type { EvaluatedAnimationScene } from '../../../types/animation'
import { AnimationSvgRenderer } from '../AnimationSvgRenderer'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function createSampleEvaluatedScene(): EvaluatedAnimationScene {
  return {
    sceneId: 'scene-primitives',
    time: 1.5,
    frame: 45,
    fps: 30,
    duration: 4,
    objects: [
      {
        id: 'obj-rect',
        name: 'Box',
        type: 'RECTANGLE',
        parentId: null,
        properties: {
          position: { x: 200, y: 150 },
          scale: { x: 150, y: 50 },
          rotation: 25,
          opacity: 80,
          fill: '#1b2434',
          stroke: '#5c7cfa',
          strokeWidth: 4,
          visible: true,
          locked: false,
          geometry: { width: 320, height: 180, cornerRadius: 12 },
        },
      },
      {
        id: 'obj-circle',
        name: 'Dot',
        type: 'CIRCLE',
        parentId: null,
        properties: {
          position: { x: 500, y: 250 },
          scale: { x: 100, y: 100 },
          rotation: 0,
          opacity: 50,
          fill: '#f59f00',
          stroke: '#ffffff',
          strokeWidth: 2,
          visible: true,
          locked: false,
          geometry: { radius: 24 },
        },
      },
      {
        id: 'obj-ellipse',
        name: 'Orbit',
        type: 'ELLIPSE',
        parentId: null,
        properties: {
          position: { x: 640, y: 360 },
          scale: { x: 100, y: 100 },
          rotation: 0,
          opacity: 100,
          fill: '#00000000',
          stroke: '#7ea2ff',
          strokeWidth: 2,
          visible: true,
          locked: false,
          geometry: { rx: 140, ry: 60 },
        },
      },
      {
        id: 'obj-line',
        name: 'Connector',
        type: 'LINE',
        parentId: null,
        properties: {
          position: { x: 800, y: 400 },
          scale: { x: 100, y: 100 },
          rotation: 0,
          opacity: 90,
          fill: '#000000',
          stroke: '#51cf66',
          strokeWidth: 3,
          visible: true,
          locked: false,
          geometry: { x1: -100, y1: -20, x2: 100, y2: 20 },
        },
      },
      {
        id: 'obj-text',
        name: 'Heading',
        type: 'TEXT',
        parentId: null,
        properties: {
          position: { x: 960, y: 180 },
          scale: { x: 100, y: 100 },
          rotation: 0,
          opacity: 100,
          fill: '#eef2fb',
          stroke: '#000000',
          strokeWidth: 0,
          visible: true,
          locked: false,
          text: {
            content: 'HELLO MOTIONFORGE',
            fontFamily: 'Segoe UI',
            fontSize: 64,
            fontWeight: 700,
            letterSpacing: 4,
            align: 'center',
          },
        },
      },
      {
        id: 'obj-group',
        name: 'Container Group',
        type: 'GROUP',
        parentId: null,
        properties: {
          position: { x: 100, y: 200 },
          scale: { x: 120, y: 120 },
          rotation: 10,
          opacity: 75,
          fill: '#000000',
          stroke: '#000000',
          strokeWidth: 0,
          visible: true,
          locked: false,
        },
      },
      {
        id: 'obj-group-child',
        name: 'Grouped Rect',
        type: 'RECTANGLE',
        parentId: 'obj-group',
        properties: {
          position: { x: 40, y: 20 },
          scale: { x: 100, y: 100 },
          rotation: 0,
          opacity: 100,
          fill: '#3d9970',
          stroke: '#ffffff',
          strokeWidth: 1,
          visible: true,
          locked: false,
          geometry: { width: 80, height: 40, cornerRadius: 4 },
        },
      },
    ],
  }
}

describe('AnimationSvgRenderer', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
  })

  it('renders all 6 AnimationObjectTypes with transforms, opacity, and text properties', () => {
    const scene = createSampleEvaluatedScene()

    act(() => {
      root.render(
        <AnimationSvgRenderer
          scene={scene}
          width={1920}
          height={1080}
          background="#11151d"
        />,
      )
    })

    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg?.getAttribute('viewBox')).toBe('0 0 1920 1080')

    const rectGroup = container.querySelector('g[data-object-id="obj-rect"]')
    expect(rectGroup?.getAttribute('transform')).toBe('translate(200 150) rotate(25) scale(1.5 0.5)')
    expect(rectGroup?.getAttribute('opacity')).toBe('0.8')
    const rect = rectGroup?.querySelector('rect')
    expect(rect?.getAttribute('width')).toBe('320')
    expect(rect?.getAttribute('height')).toBe('180')
    expect(rect?.getAttribute('rx')).toBe('12')

    const circleGroup = container.querySelector('g[data-object-id="obj-circle"]')
    expect(circleGroup?.getAttribute('opacity')).toBe('0.5')
    const circle = circleGroup?.querySelector('circle')
    expect(circle?.getAttribute('r')).toBe('24')
    expect(circle?.getAttribute('fill')).toBe('#f59f00')

    const ellipse = container.querySelector('g[data-object-id="obj-ellipse"] ellipse')
    expect(ellipse?.getAttribute('rx')).toBe('140')
    expect(ellipse?.getAttribute('ry')).toBe('60')

    const line = container.querySelector('g[data-object-id="obj-line"] line')
    expect(line?.getAttribute('x1')).toBe('-100')
    expect(line?.getAttribute('y1')).toBe('-20')
    expect(line?.getAttribute('x2')).toBe('100')
    expect(line?.getAttribute('y2')).toBe('20')
    expect(line?.getAttribute('stroke')).toBe('#51cf66')

    const textEl = container.querySelector('g[data-object-id="obj-text"] text')
    expect(textEl?.textContent).toBe('HELLO MOTIONFORGE')
    expect(textEl?.getAttribute('font-size')).toBe('64')
    expect(textEl?.getAttribute('letter-spacing')).toBe('4')
    expect(textEl?.getAttribute('text-anchor')).toBe('middle')

    const groupEl = container.querySelector('g[data-object-id="obj-group"]')
    expect(groupEl?.getAttribute('data-object-type')).toBe('GROUP')
    expect(groupEl?.getAttribute('opacity')).toBe('0.75')
    const nestedChild = groupEl?.querySelector('g[data-object-id="obj-group-child"]')
    expect(nestedChild).not.toBeNull()
  })

  it('hides group and all descendant objects when parent visible is false', () => {
    const scene = createSampleEvaluatedScene()
    const groupObj = scene.objects.find((obj) => obj.id === 'obj-group')
    expect(groupObj).toBeDefined()
    if (groupObj) {
      groupObj.properties.visible = false
    }

    act(() => {
      root.render(
        <AnimationSvgRenderer scene={scene} width={1920} height={1080} />,
      )
    })

    expect(container.querySelector('g[data-object-id="obj-group"]')).toBeNull()
    expect(container.querySelector('g[data-object-id="obj-group-child"]')).toBeNull()
    expect(container.querySelector('g[data-object-id="obj-rect"]')).not.toBeNull()
  })

  it('renders safely with sensible defaults when optional geometry or text properties are missing', () => {
    const scene: EvaluatedAnimationScene = {
      sceneId: 'scene-defaults',
      time: 0,
      frame: 0,
      fps: 30,
      duration: 2,
      objects: [
        {
          id: 'default-rect',
          name: 'Default Rect',
          type: 'RECTANGLE',
          parentId: null,
          properties: {
            position: { x: 0, y: 0 },
            scale: { x: 100, y: 100 },
            rotation: 0,
            opacity: 100,
            fill: '#ffffff',
            stroke: '#000000',
            strokeWidth: 1,
            visible: true,
            locked: false,
          },
        },
        {
          id: 'default-circle',
          name: 'Default Circle',
          type: 'CIRCLE',
          parentId: null,
          properties: {
            position: { x: 0, y: 0 },
            scale: { x: 100, y: 100 },
            rotation: 0,
            opacity: 100,
            fill: '#ffffff',
            stroke: '#000000',
            strokeWidth: 1,
            visible: true,
            locked: false,
          },
        },
        {
          id: 'default-ellipse',
          name: 'Default Ellipse',
          type: 'ELLIPSE',
          parentId: null,
          properties: {
            position: { x: 0, y: 0 },
            scale: { x: 100, y: 100 },
            rotation: 0,
            opacity: 100,
            fill: '#ffffff',
            stroke: '#000000',
            strokeWidth: 1,
            visible: true,
            locked: false,
          },
        },
        {
          id: 'default-line',
          name: 'Default Line',
          type: 'LINE',
          parentId: null,
          properties: {
            position: { x: 0, y: 0 },
            scale: { x: 100, y: 100 },
            rotation: 0,
            opacity: 100,
            fill: '#ffffff',
            stroke: '#000000',
            strokeWidth: 2,
            visible: true,
            locked: false,
          },
        },
        {
          id: 'default-text',
          name: 'Default Text',
          type: 'TEXT',
          parentId: null,
          properties: {
            position: { x: 0, y: 0 },
            scale: { x: 100, y: 100 },
            rotation: 0,
            opacity: 100,
            fill: '#ffffff',
            stroke: '#000000',
            strokeWidth: 0,
            visible: true,
            locked: false,
          },
        },
      ],
    }

    act(() => {
      root.render(
        <AnimationSvgRenderer scene={scene} width={1920} height={1080} />,
      )
    })

    expect(container.querySelector('g[data-object-id="default-rect"] rect')?.getAttribute('width')).toBe('160')
    expect(container.querySelector('g[data-object-id="default-circle"] circle')?.getAttribute('r')).toBe('50')
    expect(container.querySelector('g[data-object-id="default-ellipse"] ellipse')?.getAttribute('rx')).toBe('80')
    expect(container.querySelector('g[data-object-id="default-line"] line')?.getAttribute('x2')).toBe('80')
    expect(container.querySelector('g[data-object-id="default-text"] text')?.getAttribute('font-size')).toBe('32')
  })

  it('supports object selection, selection overlay, and stable SVG DOM identity across evaluated frames', () => {
    const onSelectObject = vi.fn()
    const baseScene = cpuInstructionCycleDocument.scenes[0]
    const atStart = evaluateSceneAtTime(baseScene, 0)

    act(() => {
      root.render(
        <AnimationSvgRenderer
          scene={atStart}
          width={cpuInstructionCycleDocument.width}
          height={cpuInstructionCycleDocument.height}
          background={cpuInstructionCycleDocument.background}
          selectedObjectId="cpu-instruction-indicator"
          onSelectObject={onSelectObject}
        />,
      )
    })

    const indicatorBefore = container.querySelector('g[data-object-id="cpu-instruction-indicator"]')
    expect(indicatorBefore?.getAttribute('opacity')).toBe('0')
    expect(container.querySelector('g[data-role="selection-overlay"]')).not.toBeNull()

    act(() => {
      indicatorBefore?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onSelectObject).toHaveBeenCalledWith('cpu-instruction-indicator')

    // Re-evaluate at t=2.8s (indicator visible at x=960, fill=#f59f00)
    const atDecode = evaluateSceneAtTime(baseScene, 2.8)
    act(() => {
      root.render(
        <AnimationSvgRenderer
          scene={atDecode}
          width={cpuInstructionCycleDocument.width}
          height={cpuInstructionCycleDocument.height}
          background={cpuInstructionCycleDocument.background}
          selectedObjectId="cpu-instruction-indicator"
          onSelectObject={onSelectObject}
        />,
      )
    })

    const indicatorAfter = container.querySelector('g[data-object-id="cpu-instruction-indicator"]')
    expect(indicatorAfter).toBe(indicatorBefore)
    expect(indicatorAfter?.getAttribute('opacity')).toBe('1')
    expect(indicatorAfter?.getAttribute('transform')).toContain('translate(960 390)')
    expect(indicatorAfter?.querySelector('circle')?.getAttribute('fill')).toBe('#f59f00')
  })

  it('round-trips cpuInstructionCycleDocument through workspaceAdapter without losing keyframes', () => {
    const workspaceScene = animationSceneToWorkspaceScene(cpuInstructionCycleDocument.scenes[0], {
      width: cpuInstructionCycleDocument.width,
      height: cpuInstructionCycleDocument.height,
      background: cpuInstructionCycleDocument.background,
    })
    const adaptedBack = workspaceSceneToAnimationScene(workspaceScene)
    const evaluated = evaluateSceneAtTime(adaptedBack, 4.5)
    const indicator = evaluated.objects.find((obj) => obj.id === 'cpu-instruction-indicator')

    expect(indicator?.properties.position.x).toBe(1460)
    expect(indicator?.properties.fill).toBe('#51cf66')
  })
})
