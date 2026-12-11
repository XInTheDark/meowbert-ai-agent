import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { assertWorkspaceMember } from "../../services/workspaces/workspace-access.js";
import { listWorkspaceMemoryFiles, readWorkspaceMemoryFile, saveWorkspaceMemoryFile } from "../../services/workspaces/memory-files.js";
import { workspaceParamsSchema } from "./shared.js";

const scopeSchema = z.object({ projectId: z.string().uuid().optional() });
const contentQuerySchema = scopeSchema.extend({ path: z.string().min(1).max(500) });
const contentBodySchema = z.object({
  projectId: z.string().uuid().nullable(),
  path: z.string().min(1).max(500),
  content: z.string().max(1_100_000),
  baseHash: z.string().regex(/^[0-9a-f]{64}$/)
});

export async function registerWorkspaceMemoryFileRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get("/api/workspaces/:wsId/memory/files", { preHandler: fastify.authenticate }, async (request) => {
    const params = workspaceParamsSchema.parse(request.params);
    const input = scopeSchema.parse(request.query);
    await assertWorkspaceMember(params.wsId, request.user.id);
    return { files: await listWorkspaceMemoryFiles(params.wsId, input.projectId ?? null) };
  });

  fastify.get("/api/workspaces/:wsId/memory/files/content", { preHandler: fastify.authenticate }, async (request) => {
    const params = workspaceParamsSchema.parse(request.params);
    const input = contentQuerySchema.parse(request.query);
    await assertWorkspaceMember(params.wsId, request.user.id);
    return { file: await readWorkspaceMemoryFile(params.wsId, input.projectId ?? null, input.path) };
  });

  fastify.put("/api/workspaces/:wsId/memory/files/content", { preHandler: fastify.authenticate }, async (request) => {
    const params = workspaceParamsSchema.parse(request.params);
    const body = contentBodySchema.parse(request.body);
    await assertWorkspaceMember(params.wsId, request.user.id);
    return { file: await saveWorkspaceMemoryFile(params.wsId, request.user.id, body) };
  });
}
