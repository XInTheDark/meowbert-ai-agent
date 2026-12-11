import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { MEMORY_RECORD_SCOPES } from "@meowbert/shared";
import { assertWorkspaceMember } from "../../services/workspaces/workspace-access.js";
import { listMemoryRecords, retireMemoryRecordByUser, saveMemoryRecord } from "../../services/workspaces/memory-records.js";
import { saveMemoryHistoryQuietly } from "../../services/memory-history/save.js";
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
  value: z.string().max(2_000).nullable(),
  pinned: z.boolean().nullable(),
  link: z.string().max(1_000).nullable()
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
    // Whatever changed before this edit gets its own step, so the edit can be undone on its own.
    await saveMemoryHistoryQuietly(params.wsId, { source: "outside", title: "Other changes" });
    const saved = await saveMemoryRecord(
      { workspaceId: params.wsId, scope: body.scope, projectId: body.projectId, taskId: body.taskId },
      { key: body.key, value: body.value, pinned: body.pinned, link: body.link }
    );
    await saveMemoryHistoryQuietly(params.wsId, { source: "user", title: `Edited record ${saved.record.key}`, userId: request.user.id, projectId: body.projectId });
    return saved;
  });

  fastify.post("/api/workspaces/:wsId/memory/records/retire", { preHandler: fastify.authenticate }, async (request) => {
    const params = workspaceParamsSchema.parse(request.params);
    const body = retireBodySchema.parse(request.body);
    await assertWorkspaceMember(params.wsId, request.user.id);
    await saveMemoryHistoryQuietly(params.wsId, { source: "outside", title: "Other changes" });
    const record = await retireMemoryRecordByUser({ workspaceId: params.wsId, scope: body.scope, projectId: body.projectId, taskId: body.taskId }, body.key, body.reason);
    await saveMemoryHistoryQuietly(params.wsId, { source: "user", title: `Retired record ${record.key}`, userId: request.user.id, projectId: body.projectId });
    return { record };
  });
}
