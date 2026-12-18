import { Plus, X } from "lucide-react";
import { useState, type DragEvent, type KeyboardEvent } from "react";
import { useOptionalWorkspaceApp } from "../../contexts/WorkspaceContext";
import { useDesktopTabs, type DesktopTabs } from "./desktopTabsContext";
import type { DesktopTab } from "./tabModel";
import { tabLabel, type TabLabel } from "./tabLabels";

const TAB_DRAG_TYPE = "application/x-meowbert-tab";

function DesktopTabItem(props: {
  tab: DesktopTab;
  index: number;
  active: boolean;
  label: TabLabel;
  tabs: DesktopTabs;
  isDropTarget: boolean;
  onDropTargetChange: (index: number | null) => void;
}) {
  const { tab, tabs, label } = props;
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      tabs.selectTab(tab.id);
    } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      tabs.selectAdjacentTab(event.key === "ArrowRight" ? 1 : -1);
    }
  };
  const acceptsDrag = (event: DragEvent<HTMLDivElement>) => event.dataTransfer.types.includes(TAB_DRAG_TYPE);

  return (
    <div
      role="tab"
      aria-selected={props.active}
      tabIndex={props.active ? 0 : -1}
      className={`desktop-tab${props.active ? " active" : ""}${props.isDropTarget ? " drop-target" : ""}`}
      title={label.tooltip}
      draggable
      onClick={() => tabs.selectTab(tab.id)}
      onKeyDown={handleKeyDown}
      // The middle button closes a tab, as in browsers; stop it starting autoscroll first.
      onMouseDown={(event) => { if (event.button === 1) event.preventDefault(); }}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        tabs.closeTab(tab.id);
      }}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData(TAB_DRAG_TYPE, tab.id);
      }}
      onDragOver={(event) => {
        if (!acceptsDrag(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (!props.isDropTarget) props.onDropTargetChange(props.index);
      }}
      onDragLeave={() => { if (props.isDropTarget) props.onDropTargetChange(null); }}
      onDrop={(event) => {
        const draggedId = event.dataTransfer.getData(TAB_DRAG_TYPE);
        props.onDropTargetChange(null);
        if (!draggedId) return;
        event.preventDefault();
        tabs.moveTab(draggedId, props.index);
      }}
      onDragEnd={() => props.onDropTargetChange(null)}
    >
      <span className="desktop-tab-title">{label.label}</span>
      <button
        type="button"
        className="desktop-tab-close"
        aria-label={`Close ${label.label}`}
        tabIndex={-1}
        onClick={(event) => {
          event.stopPropagation();
          tabs.closeTab(tab.id);
        }}
      >
        <X size={13} />
      </button>
    </div>
  );
}

/** The desktop app's tabs for the current workspace, shown once a second tab is open. */
export function DesktopTabStrip(props: { workspaceId: string }) {
  const tabs = useDesktopTabs();
  const workspace = useOptionalWorkspaceApp();
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const set = tabs?.workspaceId === props.workspaceId ? tabs.set : null;
  if (!tabs || !set || set.tabs.length < 2) return null;

  const projects = workspace?.projects ?? [];
  const names = {
    workspaceName: workspace?.workspaces.find((candidate) => candidate.id === props.workspaceId)?.name ?? null,
    projectName: (projectId: string) => projects.find((project) => project.id === projectId)?.name ?? null
  };

  return (
    <nav className="desktop-tab-strip" aria-label="Tabs">
      <div className="desktop-tab-list" role="tablist">
        {set.tabs.map((tab, index) => (
          <DesktopTabItem
            key={tab.id}
            tab={tab}
            index={index}
            active={tab.id === set.activeTabId}
            label={tabLabel(tab, names)}
            tabs={tabs}
            isDropTarget={dropIndex === index}
            onDropTargetChange={setDropIndex}
          />
        ))}
      </div>
      <button type="button" className="icon-btn desktop-tab-new" aria-label="New tab" title="New tab" onClick={tabs.newTab}>
        <Plus size={15} />
      </button>
    </nav>
  );
}
