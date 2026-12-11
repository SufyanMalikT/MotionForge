import type { CreatableObjectType } from '../../engine/animation/objectFactory'
import type { LayerKind } from '../../types/workspace'

interface IconProps {
  size?: number
}

export function MotionForgeMark({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="16" height="16" rx="4" stroke="#6992f5" strokeWidth="1.75" />
      <path d="M6 13.5L9.2 6.5L11.5 11L14 7.5" stroke="#e4e9f5" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="14" cy="7.5" r="1.4" fill="#6992f5" />
    </svg>
  )
}

export function PlayIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M4.2 3.1a.6.6 0 0 1 .9-.52l7.8 4.9a.6.6 0 0 1 0 1.04l-7.8 4.9a.6.6 0 0 1-.9-.52V3.1Z" />
    </svg>
  )
}

export function PauseIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <rect x="3.5" y="3" width="3" height="10" rx="0.8" />
      <rect x="9.5" y="3" width="3" height="10" rx="0.8" />
    </svg>
  )
}

export function StopIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <rect x="3.5" y="3.5" width="9" height="9" rx="1.2" />
    </svg>
  )
}

export function SkipBackIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 3.5v9" />
      <path d="M12.5 3.5L6.5 8l6 4.5V3.5Z" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function SkipForwardIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12.5 3.5v9" />
      <path d="M3.5 3.5L9.5 8l-6 4.5V3.5Z" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function StepBackIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10.5 3.5L5.5 8l5 4.5" />
    </svg>
  )
}

export function StepForwardIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5.5 3.5L10.5 8l-5 4.5" />
    </svg>
  )
}

export function EyeIcon({ visible, size = 14 }: IconProps & { visible: boolean }) {
  if (!visible) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
        <path d="M2.5 8c1.4-2.5 3.4-3.7 5.5-3.7s4.1 1.2 5.5 3.7" opacity="0.45" />
        <path d="M3 13L13 3" />
      </svg>
    )
  }
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M1.8 8c1.5-2.7 3.6-4 6.2-4s4.7 1.3 6.2 4c-1.5 2.7-3.6 4-6.2 4s-4.7-1.3-6.2-4Z" />
      <circle cx="8" cy="8" r="1.8" />
    </svg>
  )
}

export function LockIcon({ locked, size = 13 }: IconProps & { locked: boolean }) {
  if (!locked) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3.5" y="7.2" width="9" height="6.3" rx="1.2" opacity="0.45" />
        <path d="M5.5 7.2V5.3a2.5 2.5 0 0 1 4.8-1" opacity="0.45" />
      </svg>
    )
  }
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="7.2" width="9" height="6.3" rx="1.2" />
      <path d="M5.5 7.2V5.3a2.5 2.5 0 0 1 5 0v1.9" />
    </svg>
  )
}

export function ChevronIcon({ expanded, size = 12 }: IconProps & { expanded: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)' }}
      aria-hidden="true"
    >
      <path d="M6 4l4 4-4 4" />
    </svg>
  )
}

export function LayerKindIcon({ kind, size = 13 }: IconProps & { kind: LayerKind }) {
  switch (kind) {
    case 'text':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
          <path d="M3.5 4h9M8 4v8.5M6 12.5h4" />
        </svg>
      )
    case 'shape':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <rect x="3" y="3" width="10" height="10" rx="2" />
        </svg>
      )
    case 'group':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
          <path d="M2.5 4.5h4l1.3 1.5h5.7v6.5h-11V4.5Z" />
        </svg>
      )
    case 'backdrop':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <rect x="2.5" y="3.5" width="11" height="9" rx="1.2" />
          <path d="M2.5 9.5l3.2-2.5 2.6 2 2.4-1.8 2.8 2.3" />
        </svg>
      )
  }
}

export function GridIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
      <rect x="2.5" y="2.5" width="11" height="11" rx="1" />
      <path d="M6.2 2.5v11M9.8 2.5v11M2.5 6.2h11M2.5 9.8h11" />
    </svg>
  )
}

export function SafeGuidesIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
      <rect x="2" y="3" width="12" height="10" rx="1" />
      <rect x="4.5" y="5" width="7" height="6" strokeDasharray="1.5 1.5" />
    </svg>
  )
}

export function FitViewIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
      <path d="M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3" />
    </svg>
  )
}

export function UndoIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 4.5L3 7.5l3 3" />
      <path d="M3.5 7.5h6a3.5 3.5 0 1 1 0 7H8" />
    </svg>
  )
}

export function RedoIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 4.5l3 3-3 3" />
      <path d="M12.5 7.5h-6a3.5 3.5 0 1 0 0 7H8" />
    </svg>
  )
}

export function PanelToggleIcon({ side, size = 14 }: IconProps & { side: 'left' | 'right' | 'bottom' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
      <rect x="2.2" y="2.8" width="11.6" height="10.4" rx="1.2" />
      {side === 'left' && <path d="M6 2.8v10.4" />}
      {side === 'right' && <path d="M10 2.8v10.4" />}
      {side === 'bottom' && <path d="M2.2 9.5h11.6" />}
    </svg>
  )
}

export function PlusIcon({ size = 13 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="M8 3.2v9.6M3.2 8h9.6" />
    </svg>
  )
}

export function ObjectTypeIcon({
  type,
  size = 14,
}: IconProps & { type: CreatableObjectType }) {
  switch (type) {
    case 'RECTANGLE':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <rect x="2.5" y="3.5" width="11" height="9" rx="1.6" />
        </svg>
      )
    case 'CIRCLE':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <circle cx="8" cy="8" r="5.2" />
        </svg>
      )
    case 'ELLIPSE':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <ellipse cx="8" cy="8" rx="5.8" ry="3.8" />
        </svg>
      )
    case 'LINE':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="M3 12.5L13 3.5" />
        </svg>
      )
    case 'TEXT':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
          <path d="M3.5 4h9M8 4v8.5M6 12.5h4" />
        </svg>
      )
  }
}

export function RenameIcon({ size = 12 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11.2 2.5a1.5 1.5 0 0 1 2.1 2.1L5.8 12.1 2.5 13l.9-3.3 7.8-7.2Z" />
    </svg>
  )
}

export function DuplicateIcon({ size = 12 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="5" width="8.2" height="8.2" rx="1.2" />
      <path d="M11 5V3.5A1.2 1.2 0 0 0 9.8 2.3H3.5A1.2 1.2 0 0 0 2.3 3.5v6.3A1.2 1.2 0 0 0 3.5 11H5" />
    </svg>
  )
}

export function TrashIcon({ size = 12 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 4.5h10M6.2 4.5V3.2c0-.4.3-.7.7-.7h2.2c.4 0 .7.3.7.7v1.3M4.5 4.5l.6 8.3c0 .4.4.7.8.7h4.2c.4 0 .8-.3.8-.7l.6-8.3" />
    </svg>
  )
}

export function GroupIcon({ size = 12 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.2" y="2.2" width="11.6" height="11.6" rx="1.4" strokeDasharray="2.2 1.6" />
      <rect x="4.6" y="4.6" width="4.4" height="4.4" rx="0.8" />
      <rect x="7" y="7" width="4.4" height="4.4" rx="0.8" />
    </svg>
  )
}

export function UngroupIcon({ size = 12 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.5" y="2.5" width="5.2" height="5.2" rx="0.9" />
      <rect x="8.3" y="8.3" width="5.2" height="5.2" rx="0.9" />
      <path d="M9.5 3.5h3v3M6.5 12.5h-3v-3" />
    </svg>
  )
}
