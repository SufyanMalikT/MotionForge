import { WorkspaceProvider } from '../../state/workspaceContext'
import { InspectorPanel } from './InspectorPanel'
import { LayersPanel } from './LayersPanel'
import { StageViewport } from './StageViewport'
import { TimelinePanel } from './TimelinePanel'
import { TopToolbar } from './TopToolbar'

export function WorkspaceLayout() {
  return (
    <WorkspaceProvider>
      <div className="workspace-shell">
        <TopToolbar />
        <main className="workspace-main">
          <LayersPanel />
          <StageViewport />
          <InspectorPanel />
        </main>
        <TimelinePanel />
      </div>
    </WorkspaceProvider>
  )
}
