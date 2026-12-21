import { startSubagentWakeLoop } from "./services/subagents/wait.js";
import { startSwarmRecoveryLoop } from "./services/agent-swarm/recovery.js";
import { startProjectMasterWakeLoop } from "./services/project-master/wake-loop.js";
import { startIdleCompactionLoop } from "./services/idle-compaction/idle-compaction-loop.js";
import { Worker } from "bullmq";
import type { EmailDeliveryJob, TaskExecutionJob } from "@meowbert/shared";
import { EMAIL_DELIVERY_QUEUE_NAME, TASK_QUEUE_NAME, warmStorageBackendsOnStartup } from "@meowbert/shared";
import { config } from "./lib/config.js";
import { redis } from "./lib/redis.js";
import { pool } from "./lib/db.js";
import { closeQueue } from "./lib/queue.js";
import { runAgentJob } from "@meowbert/run-executor/agent/index";
import { createCloudRunEnvironment } from "./services/run-host/cloud-run-environment.js";
import { startAgyQuotaRefreshLoop } from "./services/agy-acp/agy-quota-refresh.js";
import { startAgyRotationUpkeepLoop } from "./services/agy-acp/agy-rotation-upkeep.js";
import { keepParkedAgySession, startKeptAgySessionPruning } from "./services/agy-acp/agy-session-resume.js";
import { stopWorkerBridgeHost } from "./services/agy-acp/agy-bridge-host.js";
import { agySessionPool } from "./services/agy-acp/agy-session-pool.js";
import { createCloudHttpRunEnvironment } from "./services/run-host/cloud-http-run-environment.js";
import { startRunApi } from "./services/run-api/runtime.js";
import { startTaskRunRecoveryLoop } from "./services/tasks/task-run-recovery.js";
import { startTaskScheduleLoop } from "./services/task-schedules/service.js";
import { startTaskCleanupLoop } from "./services/tasks/task-cleanup.js";
import { finalizeUnhandledRunFailure } from "./services/tasks/run-failure-fallback.js";
import { handleCancelledRun } from "./services/run-host/run-cancellation.js";
import { finishFailedLaneRun } from "./services/agent-swarm/run-finalize.js";
import { isIdleCompactionRun } from "@meowbert/run-executor/agent/idle-compaction";
import { settleFailedIdleCompaction } from "./services/idle-compaction/idle-compaction-failure.js";
import { processEmailDeliveryJob } from "./services/email/email-delivery.js";
import { stopWorkspaceMemoryWatchers } from "./services/memory/index.js";
import { scheduleTaskRunRetry } from "./services/tasks/task-run-retry.js";
import { startTaskTimeLimitLoop } from "./services/tasks/task-time-limit.js";
import { runRetiredClarifyJobAsMain } from "./services/task-workflows/retired-clarify-jobs.js";
import { startAdminRuntimeMigrationLoop } from "./services/admin-migrations/runtime-migrations.js";
import { startWorkspaceStorageMigrationLoop } from "./services/storage/workspace-storage-migrations.js";
import { storageBackendRegistry } from "./services/storage/backend-registry.js";
import { startTaskRunDispatchLoop } from "./services/tasks/task-run-dispatch.js";
import { startTaskHistoryArchiveLoop } from "./services/tasks/task-history-archive-loop.js";
import { startHistoryIndexDeletionLoop } from "./services/context-history-index/index.js";
import { startTaskHistoryArchiveRequestLoop } from "./services/tasks/task-history-archive-request-loop.js";
import { startSandboxOrphanCleanupLoop } from "./services/tasks/sandbox-orphan-cleanup.js";
import { startScratchCleanupLoop } from "./services/storage/scratch-eviction.js";
import { startEventRetentionCleanupLoop } from "./services/tasks/event-retention.js";
import { workerSandboxManager } from "./services/runtime/sandbox.js";
import { evictOldestWarmSandbox, stopAllWarmSandboxes } from "./services/run-host/warm-sandboxes.js";
import { restorePersistentShellExpiryTimers } from "./services/runtime/persistent-shell-sessions.js";
import { startMemoryReindexListener } from "./services/memory-reindex/service.js";
import { startMemorySynthesisEventListener } from "./services/memory-synthesis/service.js";
import { startMemoryHistorySyncLoop } from "./services/memory-history/sync-loop.js";

import { startRunDeliveryLoop } from "./services/notifications/run-delivery-loop.js";
import { startLocalStorageLoop } from "./services/tasks/local-storage-loop.js";
import { startUsageActivationLoop } from "./services/usage-activation/service.js";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { readStorageMarker, writeStorageMarker } from "@meowbert/shared";

async function waitForSchema(maxRetries = 60, intervalMs = 2000): Promise<void> {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const result = await pool.query<{ t: string | null }>(
        "SELECT to_regclass('public.tasks') AS t"
      );
      if (result.rows[0]?.t) {
        console.log("[worker] Schema ready (tasks table exists)");
        return;
      }
    } catch {
      // DB or table not ready yet
    }
    console.log(`[worker] Waiting for schema… (${i + 1}/${maxRetries})`);
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(
    "[worker] Schema not ready after max retries. Ensure the API has started and applied migrations."
  );
}

async function start(): Promise<void> {
  await workerSandboxManager.assertImageAvailable();
  await waitForSchema();
  const sandboxImage = await workerSandboxManager.inspectImageReference().catch(() => null);
  if (sandboxImage) {
    await pool.query(
      `UPDATE platform_settings SET sandbox_image_reference = $1, sandbox_image_digest = $2 WHERE id = 1`,
      [sandboxImage.reference, sandboxImage.digest]
    );
  }
  await restorePersistentShellExpiryTimers();
  await warmStorageBackendsOnStartup(storageBackendRegistry, {
    logger: {
      info: (message: string) => console.info(message),
      warn: (message: string) => console.warn(message),
      error: (message: string) => console.error(message)
    }
  });
  await Promise.all(config.storage.backends.map(async (backend) => {
    const root = backend.type === "mounted" ? backend.mountPath : path.dirname(backend.workspacesRoot);
    await writeStorageMarker(root, {
      version: 1,
      backendId: backend.id,
      installId: process.env.MEOWBERT_INSTALL_ID?.trim() || (await readStorageMarker(root))?.installId || randomUUID()
    }).catch((error) => console.warn(`[storage] Failed to write marker for ${backend.id}:`, error));
  }));

  const runApi = config.runApi ? await startRunApi({ security: config.security, runApi: config.runApi }) : null;
  const runOverHttp = runApi !== null && config.runApi?.executorTransport === "http";

  const worker = new Worker<TaskExecutionJob>(
    TASK_QUEUE_NAME,
    async (job) => {
      const data = runRetiredClarifyJobAsMain(job.data);
      if (!runOverHttp) {
        await runAgentJob(data, createCloudRunEnvironment(data));
        return;
      }
      const { environment, dispose } = await createCloudHttpRunEnvironment(data, runApi);
      try {
        await runAgentJob(data, environment);
      } finally {
        dispose();
      }
    },
    {
      connection: redis,
      concurrency: config.runtime.workerConcurrency
    }
  );

  const emailWorker = new Worker<EmailDeliveryJob>(
    EMAIL_DELIVERY_QUEUE_NAME,
    async (job) => {
      await processEmailDeliveryJob(job.data.outboxEmailId);
    },
    {
      connection: redis,
      concurrency: Math.max(1, Math.min(8, config.runtime.workerConcurrency)),
      limiter: {
        max: config.email.queue.globalRatePerMinute,
        duration: 60_000
      }
    }
  );

  const runDeliveryLoop = startRunDeliveryLoop();
  const localStorageLoop = startLocalStorageLoop();
  const usageActivationLoop = startUsageActivationLoop();
  const agyQuotaRefreshLoop = startAgyQuotaRefreshLoop();
  const agyRotationUpkeepLoop = startAgyRotationUpkeepLoop();
  agySessionPool.setKeeper(keepParkedAgySession);
  const keptAgySessionPruning = startKeptAgySessionPruning();
  const subagentWakeLoop = startSubagentWakeLoop();
  const swarmRecoveryLoop = startSwarmRecoveryLoop();
  const projectMasterWakeLoop = startProjectMasterWakeLoop();
  const idleCompactionLoop = startIdleCompactionLoop();
  const taskRunRecoveryLoop = startTaskRunRecoveryLoop();
  const taskScheduleLoop = startTaskScheduleLoop();
  const taskCleanupLoop = startTaskCleanupLoop();
  const taskTimeLimitLoop = startTaskTimeLimitLoop();
  const taskRunDispatchLoop = startTaskRunDispatchLoop();
  const taskHistoryArchiveLoop = startTaskHistoryArchiveLoop();
  const taskHistoryArchiveRequestLoop = startTaskHistoryArchiveRequestLoop();
  const historyIndexDeletionLoop = startHistoryIndexDeletionLoop();
  const eventRetentionCleanupLoop = startEventRetentionCleanupLoop();
  const adminRuntimeMigrationLoop = startAdminRuntimeMigrationLoop();
  const workspaceStorageMigrationLoop = startWorkspaceStorageMigrationLoop();
  const sandboxOrphanCleanupLoop = startSandboxOrphanCleanupLoop();
  // A new sandbox waiting for capacity stops a warm one first.
  workerSandboxManager.setCapacityReliever(evictOldestWarmSandbox);
  const scratchCleanupLoop = startScratchCleanupLoop();
  const memorySynthesisEventListener = startMemorySynthesisEventListener();
  const memoryHistorySyncLoop = startMemoryHistorySyncLoop();
  const memoryReindexListener = startMemoryReindexListener();

  worker.on("ready", () => {
    console.log("Worker ready");
  });

  worker.on("completed", (job) => {
    console.log(`Task completed: ${job.id}`);
  });

  worker.on("failed", (job, error) => {
    console.error(`Task failed: ${job?.id}`, error);
    if (!job?.data) {
      return;
    }

    void (async () => {
      const retryResult = await scheduleTaskRunRetry({
        job: job.data,
        error
      });
      if (retryResult.status === "cancelled") {
        await handleCancelledRun(job.data);
        await finishFailedLaneRun(job.data, "cancelled", true);
        return;
      }
      if (retryResult.status === "scheduled" || retryResult.status === "noop") {
        return;
      }
      if (isIdleCompactionRun(job.data)) {
        await settleFailedIdleCompaction(job.data, retryResult.errorMessage);
        return;
      }

      const finalized = await finalizeUnhandledRunFailure({
        taskId: job.data.taskId,
        runId: job.data.runId,
        error
      });
      // A lane that fails before its agent loop starts must still end, or its parked parent never wakes.
      if (finalized.taskMarkedFailed) {
        await finishFailedLaneRun(job.data, retryResult.errorMessage, false);
      }
    })().catch((finalizeError) => {
      console.error(
        `Failed to handle unhandled run error for task ${job.data.taskId} / run ${job.data.runId}`,
        finalizeError
      );
    });
  });

  emailWorker.on("ready", () => {
    console.log("Email worker ready");
  });

  emailWorker.on("failed", (job, error) => {
    console.error(`Email delivery failed: ${job?.id}`, error);
  });

  async function shutdown(): Promise<void> {
    await localStorageLoop.stop();
    await usageActivationLoop.stop();
    await agyQuotaRefreshLoop.stop();
    await stopWorkspaceMemoryWatchers();
    await taskCleanupLoop.stop();
    await taskScheduleLoop.stop();
    await subagentWakeLoop.stop();
    await swarmRecoveryLoop.stop();
    await projectMasterWakeLoop.stop();
    await idleCompactionLoop.stop();
    await taskRunRecoveryLoop.stop();
    await taskTimeLimitLoop.stop();
    await taskRunDispatchLoop.stop();
    await taskHistoryArchiveLoop.stop();
    await taskHistoryArchiveRequestLoop.stop();
    await historyIndexDeletionLoop.stop();
    await eventRetentionCleanupLoop.stop();
    await adminRuntimeMigrationLoop.stop();
    await workspaceStorageMigrationLoop.stop();
    await sandboxOrphanCleanupLoop.stop();
    await scratchCleanupLoop.stop();
    await memorySynthesisEventListener.stop();
    await memoryHistorySyncLoop.stop();
    await memoryReindexListener.stop();
    await worker.close();
    await emailWorker.close();
    await stopAllWarmSandboxes();
    await runDeliveryLoop.stop();
    await runApi?.close();
    await agySessionPool.clearAll();
    await keptAgySessionPruning.stop();
    // Runs still draining above keep their account leases renewed until here.
    await agyRotationUpkeepLoop.stop();
    await stopWorkerBridgeHost();
    await closeQueue();
    await redis.quit();
    await pool.end();
    process.exit(0);
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((error) => {
  console.error(error);
  process.exit(1);
});
