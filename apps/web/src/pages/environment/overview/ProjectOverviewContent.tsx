import { useRef } from "react";
import { ProjectCommandHeader } from "./ProjectCommandHeader";
import {
  ProjectTaskDialogs,
  ProjectTaskPagination,
  ProjectTaskToolbar,
  ProjectTaskTree,
  useDismissTaskMenusOnOutsideClick,
  type ProjectTaskListSectionProps
} from "./ProjectTaskListSections";
import { TaskSelectionBar } from "./TaskSelectionBar";

interface ProjectOverviewContentProps extends ProjectTaskListSectionProps {
  activePersistentShellCount: number;
}

export function ProjectOverviewContent(props: ProjectOverviewContentProps) {
  const { taskList } = props.browser;
  const menuRef = useRef<HTMLDivElement | null>(null);

  useDismissTaskMenusOnOutsideClick(props.browser, menuRef);

  return (
    <section className="workbench-page">
      <article className="workbench-panel padded task-command-panel" data-onboarding-id="project-overview">
        <ProjectCommandHeader {...props} menuRef={menuRef} />
        <ProjectTaskToolbar {...props} />
        <TaskSelectionBar browser={props.browser} menuRef={menuRef} />
        {taskList.loadError ? <div className="error-banner">{taskList.loadError}</div> : null}
        <ProjectTaskTree {...props} />
        <ProjectTaskPagination browser={props.browser} />
      </article>
      <ProjectTaskDialogs browser={props.browser} />
    </section>
  );
}
