/** The page name and its place (project or workspace) for a workspace route, most specific first. */
export function buildWorkspaceRouteTitleParts(input: {
  pathname: string;
  workspaceName: string | null;
  projectName: string | null;
}): string[] {
  const segments = input.pathname.split("/").filter((segment) => segment.length > 0);
  const workspaceName = input.workspaceName ?? "Workspace";
  const projectName = input.projectName ?? "Project";
  const section = segments[2] ?? null;
  const projectSection = segments[4] ?? null;
  const projectTaskSegment = segments[5] ?? null;

  if (section === "projects" && !segments[3]) {
    return ["Projects", workspaceName];
  }

  if (section === "files") {
    return ["Files", workspaceName];
  }

  if (section === "memory") {
    return ["Memory", workspaceName];
  }

  if (section === "search") {
    return ["Search", workspaceName];
  }

  if (section === "settings") {
    return ["Workspace Settings", workspaceName];
  }

  if (section === "preferences") {
    return ["Preferences", workspaceName];
  }

  if (section === "notifications") {
    return ["Notifications", workspaceName];
  }

  if (section === "subscription") {
    return ["Subscription", workspaceName];
  }

  if (section === "connectors") {
    return ["Connectors", workspaceName];
  }

  if (section === "admin") {
    return ["Admin", workspaceName];
  }

  if (section === "manage") {
    return ["Workspaces", workspaceName];
  }

  if (section !== "projects" || !segments[3]) {
    return [workspaceName];
  }

  if (!projectSection || projectSection === "overview") {
    return [projectName];
  }

  if (projectSection === "settings") {
    return ["Settings", projectName];
  }

  if (projectSection === "files") {
    return ["Files", projectName];
  }

  if (projectSection === "context") {
    return ["Context", projectName];
  }

  if (projectSection === "canvases") {
    return ["Canvases", projectName];
  }

  if (projectSection === "shells") {
    return ["Background shells", projectName];
  }

  if (projectSection === "map") {
    return ["Map", projectName];
  }

  if (projectSection === "tasks" && projectTaskSegment === "new") {
    return ["New Task", projectName];
  }

  if (projectSection === "tasks" && projectTaskSegment) {
    return ["Task", projectName];
  }

  return [projectName];
}
