// Tabs hold pages inside one workspace (`/app/:workspaceId/...`); everything else stays outside them.

const WORKSPACE_ROUTE = /^\/app\/([^/?#]+)(?:[/?#]|$)/;
const PROJECT_ROUTE = /^\/app\/[^/?#]+\/projects\/([^/?#]+)(?:[/?#]|$)/;

export interface RouteLocation {
  pathname: string;
  search: string;
  hash: string;
}

export function routeOf(location: RouteLocation): string {
  return `${location.pathname}${location.search}${location.hash}`;
}

/** Splits a route back into the parts a router location carries. */
export function locationOfRoute(route: string): RouteLocation {
  const hashStart = route.indexOf("#");
  const beforeHash = hashStart >= 0 ? route.slice(0, hashStart) : route;
  const searchStart = beforeHash.indexOf("?");
  return {
    pathname: searchStart >= 0 ? beforeHash.slice(0, searchStart) : beforeHash,
    search: searchStart >= 0 ? beforeHash.slice(searchStart) : "",
    hash: hashStart >= 0 ? route.slice(hashStart) : ""
  };
}

export function workspaceIdOfRoute(route: string): string | null {
  const id = WORKSPACE_ROUTE.exec(route)?.[1];
  return id ? decodeURIComponent(id) : null;
}

export function projectIdOfRoute(route: string): string | null {
  const id = PROJECT_ROUTE.exec(route)?.[1];
  return id ? decodeURIComponent(id) : null;
}

/** The page a new tab opens on. */
export function newTabRoute(workspaceId: string): string {
  return `/app/${encodeURIComponent(workspaceId)}/projects`;
}
