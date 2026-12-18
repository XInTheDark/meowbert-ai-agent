import { buildWorkspaceRouteTitleParts } from "../../pages/workspace/layout/routeTitleParts";
import { currentRoute, type DesktopTab } from "./tabModel";
import { locationOfRoute, projectIdOfRoute } from "./tabRoutes";

export interface TabLabel {
  /** Short name shown on the tab. */
  label: string;
  /** The name with its project or workspace, for the tooltip. */
  tooltip: string;
}

/** Names a tab after its page: the title the page reported (a task's title), else the page's route. */
export function tabLabel(
  tab: DesktopTab,
  names: { workspaceName: string | null; projectName: (projectId: string) => string | null }
): TabLabel {
  const route = currentRoute(tab);
  const projectId = projectIdOfRoute(route);
  const parts = buildWorkspaceRouteTitleParts({
    pathname: locationOfRoute(route).pathname,
    workspaceName: names.workspaceName,
    projectName: projectId ? names.projectName(projectId) : null
  });
  const label = tab.title ?? parts[0] ?? "Meowbert";
  return { label, tooltip: [label, ...parts.slice(1)].join(" - ") };
}
