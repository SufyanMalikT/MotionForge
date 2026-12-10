# MotionForge Animation Data Model (Phase 3A)

The animation data model (`frontend/src/types/animation.ts`) and pure evaluation engine (`frontend/src/engine/animation/`) define a serializable, deterministic document format designed to bridge the Phase 2 studio workspace and future local AI / rendering integrations.

## Canonical Time Representation

- **Canonical stored unit**: Seconds (`number`, non-negative finite).
- **Derived discrete frames**: Computed from `scene.fps` via `secondsToFrame()` and `frameToSeconds()` in `frontend/src/engine/animation/time.ts`.

## Mapping Between Workspace Layers and Animation Objects

| Workspace Type (`frontend/src/types/workspace.ts`) | Animation Model (`frontend/src/types/animation.ts`) | Notes |
| --- | --- | --- |
| `SceneItem` | `AnimationScene` | `durationFrames / fps` maps to `duration` (seconds); `width` and `height` live at `AnimationDocument` level. |
| `LayerItem` (`kind: 'text'`) | `AnimationObject` (`type: 'TEXT'`) | `typography` maps to `initialProperties.text`; `fontSize` and `letterSpacing` can be keyframed. |
| `LayerItem` (`kind: 'shape'`) | `AnimationObject` (`type: 'RECTANGLE' \| 'CIRCLE' \| 'ELLIPSE' \| 'LINE'`) | Specific geometric shape kinds preserve exact dimensions in `initialProperties.geometry`. |
| `LayerItem` (`kind: 'backdrop'`) | `AnimationObject` (`type: 'RECTANGLE'`) | Full-canvas background rectangle or `AnimationDocument.background` hex color. |
| `LayerItem` (`kind: 'group'`) | `AnimationObject` (`type: 'GROUP'`) | Preserves `parentId` hierarchy; `children` trees can be flattened into `objects` with `parentId`. |
| `LayerTransform` | `initialProperties.position`, `.scale`, `.rotation`, `.opacity` | Maps 1:1 to `position.x`, `position.y`, `scale.x`, `scale.y`, `rotation`, `opacity`. |
| `LayerAppearance` | `initialProperties.fill`, `.stroke`, `.strokeWidth` | Hex colors (`#RGB`, `#RRGGBB`, `#RRGGBBAA`); unsupported color strings are explicitly rejected. |
| `KeyframeTrack` (`frames: number[]`) | `animatedProperties[property]` (`AnimationKeyframe[]`) | Upgrades frame-only markers into timed keyframes (`time` in seconds, `value`, `easing`). |
