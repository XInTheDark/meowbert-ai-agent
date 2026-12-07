import type { Environment } from "../../../lib/types";

export function getEnvironmentSortTimestamp(environment: Environment): string {
  return environment.updated_at ?? environment.created_at ?? "";
}

/** Most recently updated project first. */
export function sortEnvironments(environments: Environment[]): Environment[] {
  return [...environments].sort((left, right) => getEnvironmentSortTimestamp(right).localeCompare(getEnvironmentSortTimestamp(left)));
}

export function upsertEnvironment(environments: Environment[], environment: Environment): Environment[] {
  const remaining = environments.filter((item) => item.id !== environment.id);
  return sortEnvironments([environment, ...remaining]);
}
