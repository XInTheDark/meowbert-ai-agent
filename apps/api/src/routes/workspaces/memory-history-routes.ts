import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { assertWorkspaceMember } from "../../services/workspaces/workspace-access.js";
import { clearMemoryHistory } from "../../services/memory-history/clear.js";
import { getMemoryHistoryStatus, getMemoryHistoryStep, listMemoryHistory } from "../../services/memory-history/read.js";
import { previewMemoryRestore, restoreMemory } from "../../services/memory-history/restore.js";
import { workspaceParamsSchema } from "./shared.js";

const stepId = z.string().regex(/^[0-9a-f]{40}$/);
const listQuerySchema = z.object({ projectId: z.string().uuid().optional(), before: stepId.optional() });
const stepParamsSchema = workspaceParamsSchema.extend({ stepId });
const stepQuerySchema = z.object({ projectId: z.string().uuid().optional() });
const restoreBodySchema = z.object({ projectId: z.string().uuid().nullable() });

export async function registerWorkspaceMemoryHistoryRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get("/api/workspaces/:wsId/memory/history/status", { preHandler: fastify.authenticate }, async (request) => {
    const params = workspaceParamsSchema.parse(request.params);
    await assertWorkspaceMember(params.wsId, request.user.id);
    return getMemoryHistoryStatus(params.wsId);
  });

  fastify.get("/api/workspaces/:wsId/memory/history", { preHandler: fastify.authenticate }, async (request) => {
    const params = workspaceParamsSchema.parse(request.params);
    const input = listQuerySchema.parse(request.query);
    await assertWorkspaceMember(params.wsId, request.user.id);
    return listMemoryHistory(params.wsId, { projectId: input.projectId ?? null, before: input.before ?? null });
  });

  fastify.get("/api/workspaces/:wsId/memory/history/:stepId", { preHandler: fastify.authenticate }, async (request) => {
    const params = stepParamsSchema.parse(request.params);
    const input = stepQuerySchema.parse(request.query);
    await assertWorkspaceMember(params.wsId, request.user.id);
    return getMemoryHistoryStep(params.wsId, params.stepId, input.projectId ?? null);
  });

  fastify.post("/api/workspaces/:wsId/memory/history/:stepId/restore-preview", { preHandler: fastify.authenticate }, async (request) => {
    const params = stepParamsSchema.parse(request.params);
    const body = restoreBodySchema.parse(request.body);
    await assertWorkspaceMember(params.wsId, request.user.id);
    return { plan: await previewMemoryRestore(params.wsId, { stepId: params.stepId, projectId: body.projectId, userId: request.user.id }) };
  });

  fastify.post("/api/workspaces/:wsId/memory/history/:stepId/restore", { preHandler: fastify.authenticate }, async (request) => {
    const params = stepParamsSchema.parse(request.params);
    const body = restoreBodySchema.parse(request.body);
    await assertWorkspaceMember(params.wsId, request.user.id);
    return { plan: await restoreMemory(params.wsId, { stepId: params.stepId, projectId: body.projectId, userId: request.user.id }) };
  });

  fastify.delete("/api/workspaces/:wsId/memory/history", { preHandler: fastify.authenticate }, async (request) => {
    const params = workspaceParamsSchema.parse(request.params);
    await assertWorkspaceMember(params.wsId, request.user.id);
    await clearMemoryHistory(params.wsId, request.user.id);
    return { cleared: true };
  });
}
