import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { createProjectHostFolderBodySchema } from "@meowbert/shared";
import { assertEnvironmentMember } from "../services/workspaces/workspace-access.js";
import {
  deleteProjectContextHostFolder,
  listProjectContextHostFolders,
  upsertProjectContextHostFolder
} from "../services/host-folders/store.js";

const projectParamsSchema = z.object({ projectId: z.string().uuid() });
const deleteParamsSchema = z.object({ projectId: z.string().uuid(), linkId: z.string().uuid() });

export function registerHostFolderRoutes(app: FastifyInstance): void {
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

  app.delete("/api/projects/:projectId/host-folders/:linkId", { preHandler: app.authenticate }, async (request, reply) => {
    const { projectId, linkId } = deleteParamsSchema.parse(request.params);
    await assertEnvironmentMember(projectId, request.user.id);
    const deleted = await deleteProjectContextHostFolder(projectId, linkId);
    if (!deleted) {
      return reply.status(404).send({ error: "Host folder link not found." });
    }
    return { ok: true };
  });
}
