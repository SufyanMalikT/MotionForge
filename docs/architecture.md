# Architecture

MotionForge is a desktop application designed to remain usable offline. Phase 1
establishes the application boundary and build workflow only; it does not add AI,
animation, rendering, persistence, or network integrations.

## Electron main process

`electron/main/` owns the Electron application lifecycle and desktop window. It
loads the local renderer, applies navigation restrictions, and handles validated
IPC requests. Filesystem and process operations belong in this trusted process
or in a future, explicitly controlled engine integration—not in React.

## Preload boundary

`electron/preload/` runs with context isolation and exposes only the typed
`window.motionForge` API. It validates IPC results and does not expose
`ipcRenderer`, Node.js, or other privileged APIs to the page.

## React renderer

`frontend/` contains the browser-side React application. It has DOM and Vite
types, but no Node.js types. A Content Security Policy restricts its resources;
development relaxes only what Vite's local hot-reload server needs.

## Shared types

`shared/types/` contains the small contract shared by the main process, preload,
and renderer. Keep this layer limited to data and APIs that genuinely cross
process boundaries.

## Future engine integration

`engine/` is reserved for future Python, Ollama, Manim, and FFmpeg integration.
No engine code or runtime dependency is included in this phase. Any later
integration should be optional, run locally, and communicate with Electron
through a narrowly scoped interface.

## Projects boundary

`projects/` is reserved for user-created project data and is excluded from Git.
It is not a database or project-management implementation. A packaged
application should store writable user data in an OS-appropriate user data
directory rather than assuming the installation directory is writable.

## Offline-first architecture

The renderer and desktop shell load from local application assets. Phase 1 adds
no cloud AI services, remote application content, or mandatory online
dependencies at runtime. Future features must preserve local operation and
should not require internet access to start the application.
