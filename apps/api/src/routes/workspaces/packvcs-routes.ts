import { PACKVCS_RCLONE_CONFIG_MAX_LENGTH, PACKVCS_REPOSITORIES_MAX_LENGTH, PackvcsSettingsError } from "@meowbert/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { assertWorkspaceMember, assertWorkspaceOwner } from "../../services/workspaces/workspace-access.js";
import {
  copyWorkspacePackvcsSettings,
  listWorkspacePackvcsCopySources,
  readWorkspacePackvcsSettings,
  removeWorkspacePackvcsSettings,
  saveWorkspacePackvcsSettings
} from "../../services/workspaces/workspace-packvcs.js";
import { isWorkspaceOwner, workspaceParamsSchema } from "./shared.js";

const saveBodySchema = z.object({
  // Twice the limit, so an oversized file gets the readable error from validation.
  rcloneConfig: z.string().max(PACKVCS_RCLONE_CONFIG_MAX_LENGTH * 2).nullable(),
  repositories: z.string().max(PACKVCS_REPOSITORIES_MAX_LENGTH * 2).nullable()
});

const copyBodySchema = z.object({ sourceWorkspaceId: z.string().uuid() });

async function describe(workspaceId: string, userId: string) {
  const owner = await isWorkspaceOwner(workspaceId, userId);
  return {
    settings: await readWorkspacePackvcsSettings(workspaceId),
    copySources: owner ? await listWorkspacePackvcsCopySources({ workspaceId, userId }) : []
  };
}

async function applyChange(reply: FastifyReply, workspaceId: string, userId: string, change: () => Promise<void>) {
  try {
    await change();
  } catch (error) {
    if (error instanceof PackvcsSettingsError) return reply.status(400).send({ error: error.message });
    throw error;
  }
  return describe(workspaceId, userId);
}

export async function registerWorkspacePackvcsRoutes(fastify: FastifyInstance): Promise<void> {
  const authenticated = { preHandler: fastify.authenticate };

  fastify.get("/api/workspaces/:wsId/packvcs", authenticated, async (request) => {
    const { wsId } = workspaceParamsSchema.parse(request.params);
    await assertWorkspaceMember(wsId, request.user.id);
    return describe(wsId, request.user.id);
  });

  fastify.put("/api/workspaces/:wsId/packvcs", authenticated, async (request, reply) => {
    const { wsId } = workspaceParamsSchema.parse(request.params);
    const body = saveBodySchema.parse(request.body);
    await assertWorkspaceOwner(wsId, request.user.id);
    return applyChange(reply, wsId, request.user.id, () =>
      saveWorkspacePackvcsSettings({ workspaceId: wsId, userId: request.user.id, ...body }));
  });

  fastify.delete("/api/workspaces/:wsId/packvcs", authenticated, async (request, reply) => {
    const { wsId } = workspaceParamsSchema.parse(request.params);
    await assertWorkspaceOwner(wsId, request.user.id);
    return applyChange(reply, wsId, request.user.id, () =>
      removeWorkspacePackvcsSettings({ workspaceId: wsId, userId: request.user.id }));
  });

  fastify.post("/api/workspaces/:wsId/packvcs/copy", authenticated, async (request, reply) => {
    const { wsId } = workspaceParamsSchema.parse(request.params);
    const body = copyBodySchema.parse(request.body);
    // Copying moves credentials, so the user has to own both ends.
    await assertWorkspaceOwner(wsId, request.user.id);
    await assertWorkspaceOwner(body.sourceWorkspaceId, request.user.id);
    return applyChange(reply, wsId, request.user.id, () =>
      copyWorkspacePackvcsSettings({ workspaceId: wsId, sourceWorkspaceId: body.sourceWorkspaceId, userId: request.user.id }));
  });
}
