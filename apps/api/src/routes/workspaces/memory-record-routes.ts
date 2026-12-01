import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { MEMORY_RECORD_SCOPES, MEMORY_RECORD_TYPES } from "@meowbert/shared";
import { assertWorkspaceMember } from "../../services/workspaces/workspace-access.js";
import { listMemoryRecords, retireMemoryRecordByUser, saveMemoryRecord } from "../../services/workspaces/memory-records.js";
import { workspaceParamsSchema } from "./shared.js";

const listQuerySchema = z.object({
  projectId: z.string().uuid().optional(),
  includeInactive: z.enum(["true", "false"]).optional()
});

const locationSchema = z.object({
  scope: z.enum(MEMORY_RECORD_SCOPES),
  projectId: z.string().uuid().nullable(),
  taskId: z.string().uuid().nullable(),
  key: z.string().min(1).max(200)
});

const setBodySchema = locationSchema.extend({
  type: z.enum(MEMORY_RECORD_TYPES).nullable(),
  value: z.string().max(2_000).nullable(),
  pinned: z.boolean().nullable(),
  link: z.string().max(1_000).nullable(),
  sourceDetail: z.string().max(1_000).nullable()
});

const retireBodySchema = locationSchema.extend({ reason: z.string().min(1).max(1_000) });

export async function registerWorkspaceMemoryRecordRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get("/api/workspaces/:wsId/memory/records", { preHandler: fastify.authenticate }, async (request) => {
    const params = workspaceParamsSchema.parse(request.params);
    const input = listQuerySchema.parse(request.query);
    await assertWorkspaceMember(params.wsId, request.user.id);
    const records = await listMemoryRecords({ workspaceId: params.wsId, projectId: input.projectId ?? null, includeInactive: input.includeInactive === "true" });
    return { records };
  });

  fastify.put("/api/workspaces/:wsId/memory/records", { preHandler: fastify.authenticate }, async (request) => {
    const params = workspaceParamsSchema.parse(request.params);
    const body = setBodySchema.parse(request.body);
    await assertWorkspaceMember(params.wsId, request.user.id);
    return saveMemoryRecord(
      { workspaceId: params.wsId, scope: body.scope, projectId: body.projectId, taskId: body.taskId },
      { key: body.key, type: body.type, value: body.value, pinned: body.pinned, link: body.link, sourceDetail: body.sourceDetail },
      request.user.id
    );
  });

  fastify.post("/api/workspaces/:wsId/memory/records/retire", { preHandler: fastify.authenticate }, async (request) => {
    const params = workspaceParamsSchema.parse(request.params);
    const body = retireBodySchema.parse(request.body);
    await assertWorkspaceMember(params.wsId, request.user.id);
    const record = await retireMemoryRecordByUser({ workspaceId: params.wsId, scope: body.scope, projectId: body.projectId, taskId: body.taskId }, body.key, body.reason);
    return { record };
  });
}
