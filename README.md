# MotionForge

MotionForge is an offline-first desktop application foundation for motion
graphics and educational animation. The initial phase provides a secure
Electron + React shell; AI, animation, rendering, and project features are not
implemented yet.

## Prerequisites

- Windows 10 or later (other desktop platforms are not currently validated)
- Node.js 22.12 or later
- npm 10 or later

## Installation

From the repository root, install the locked dependencies:

```powershell
npm install
```

## Development

Start the Electron desktop application with the Vite development renderer:

```powershell
npm run dev
```

The React renderer loads from the local Vite server during development. The
preload bridge exposes only the typed `window.motionForge.getAppVersion()`
method; it does not expose Node.js or Electron APIs to the renderer.

## Build

Create production bundles for the Electron main process, preload, and renderer:

```powershell
npm run build
```

The build output is written to `out/`. Installer packaging and code signing are
not part of this phase.

## Type checking

Check the Electron and browser TypeScript projects independently:

```powershell
npm run typecheck
```

## Directory structure

```text
electron/       Electron main process and preload boundary
frontend/       React renderer and browser entry point
shared/types/   Types shared across process boundaries
engine/         Reserved for future local engine integrations
projects/       Reserved for local user project data; ignored by Git
docs/           Architecture and development documentation
```

`engine/` and `projects/` are architectural boundaries only at this stage; no
engine modules or project-management features are included.
