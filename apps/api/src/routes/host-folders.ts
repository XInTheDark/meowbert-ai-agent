import { z } from "zod";
import type { FastifyInstance } from "fastify";
import {
  createProjectHostFolderBodySchema,
  moveProjectHostFolderBodySchema,
  openWorkspaceHostFolderBodySchema
} from "@meowbert/shared";
import { assertEnvironmentMember, assertWorkspaceMember } from "../services/workspaces/workspace-access.js";
import { createEnvironment } from "../services/environments/environment-creation.js";
import {
  assertOwnedActiveDevice,
  deleteProjectContextHostFolder,
  findActiveWorkspaceContextHostFolder,
  listProjectContextHostFolders,
  listWorkspaceContextHostFolders,
  moveProjectContextHostFolder,
  upsertProjectContextHostFolder
} from "../services/host-folders/store.js";

const workspaceParamsSchema = z.object({ wsId: z.string().uuid() });
const projectParamsSchema = z.object({ projectId: z.string().uuid() });
const linkParamsSchema = z.object({ projectId: z.string().uuid(), linkId: z.string().uuid() });

export function registerHostFolderRoutes(app: FastifyInstance): void {
  app.get("/api/workspaces/:wsId/host-folders", { preHandler: app.authenticate }, async (request) => {
    const { wsId } = workspaceParamsSchema.parse(request.params);
    await assertWorkspaceMember(wsId, request.user.id);
    const items = await listWorkspaceContextHostFolders(wsId);
    return { items };
  });

  app.post("/api/workspaces/:wsId/host-folders/open", { preHandler: app.authenticate }, async (request, reply) => {
    const { wsId } = workspaceParamsSchema.parse(request.params);
    const body = openWorkspaceHostFolderBodySchema.parse(request.body);
    await assertWorkspaceMember(wsId, request.user.id);
    await assertOwnedActiveDevice(body.deviceId, request.user.id);

    const existing = await findActiveWorkspaceContextHostFolder({
      workspaceId: wsId,
      deviceId: body.deviceId,
      hostPath: body.hostPath
    });
    if (existing) {
      const hostFolder = await upsertProjectContextHostFolder({
        workspaceId: wsId,
        environmentId: existing.link.environmentId,
        deviceId: body.deviceId,
        grantId: body.grantId,
        name: body.name,
        hostPath: body.hostPath,
        userId: request.user.id
      });
      return {
        created: false,
        project: { id: existing.link.environmentId, name: existing.projectName },
        hostFolder
      };
    }

    const projectName = body.name.slice(0, 120);
    const project = await createEnvironment({
      workspaceId: wsId,
      name: projectName,
      createdByUserId: request.user.id
    });
    const hostFolder = await upsertProjectContextHostFolder({
      workspaceId: wsId,
      environmentId: project.id,
      deviceId: body.deviceId,
      grantId: body.grantId,
      name: body.name,
      hostPath: body.hostPath,
      userId: request.user.id
    });
    return reply.status(201).send({
      created: true,
      project: { id: project.id, name: project.name },
      hostFolder
    });
  });

  app.get("/api/projects/:projectId/host-folders", { preHandler: app.authenticate }, async (request) => {
    const { projectId } = projectParamsSchema.parse(request.params);
    await assertEnvironmentMember(projectId, request.user.id);
    const items = await listProjectContextHostFolders(projectId);
    return { items };
  });

  app.post("/api/projects/:projectId/host-folders", { preHandler: app.authenticate }, async (request, reply) => {
    const { projectId } = projectParamsSchema.parse(request.params);
    const body = createProjectHostFolderBodySchema.parse(request.body);
    const access = await assertEnvironmentMember(projectId, request.user.id);
    const item = await upsertProjectContextHostFolder({
      workspaceId: access.workspaceId,
      environmentId: projectId,
      deviceId: body.deviceId,
      grantId: body.grantId,
      name: body.name,
      hostPath: body.hostPath,
      userId: request.user.id
    });
    return reply.status(201).send({ item });
  });

  app.patch("/api/projects/:projectId/host-folders/:linkId", { preHandler: app.authenticate }, async (request, reply) => {
    const { projectId, linkId } = linkParamsSchema.parse(request.params);
    const body = moveProjectHostFolderBodySchema.parse(request.body);
    const access = await assertEnvironmentMember(projectId, request.user.id);
    const item = await moveProjectContextHostFolder({
      workspaceId: access.workspaceId,
      sourceEnvironmentId: projectId,
      targetEnvironmentId: body.targetProjectId,
      linkId,
      userId: request.user.id
    });
    if (!item) {
      return reply.status(404).send({ error: "Host folder link not found." });
    }
    return { item };
  });

  app.delete("/api/projects/:projectId/host-folders/:linkId", { preHandler: app.authenticate }, async (request, reply) => {
    const { projectId, linkId } = linkParamsSchema.parse(request.params);
    await assertEnvironmentMember(projectId, request.user.id);
    const deleted = await deleteProjectContextHostFolder(projectId, linkId);
    if (!deleted) {
      return reply.status(404).send({ error: "Host folder link not found." });
    }
    return { ok: true };
  });
}
