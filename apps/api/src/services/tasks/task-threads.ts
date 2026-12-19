import { cloneConversationSnapshots, copyTaskMediaBlobs, createTaskMessageMetadata, type TaskExecutionTarget } from "@meowbert/shared";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { query, withTransaction } from "../../lib/db.js";
import { listTaskMessageLineageIds } from "./task-message-lineage.js";
import { upsertTaskHostFolderAttachmentsInTx } from "../host-folders/store.js";
import {
  buildUserMessageContent,
  enqueueRun,
  setTaskBranchSelection,
  type TaskMessageAttachment,
  type TaskMessageAgentSelection,
  type TaskMessageToolOptions
} from "./task-service/index.js";
import type { ProjectCanvasIntent } from "../canvases/project-canvases.js";
import { buildThreadContextMessageContent, loadParentOutline, selectConversationOnlyMessages } from "./thread-context.js";
import type { TaskThreadSummary } from "@meowbert/shared";

export type { TaskThreadSummary };


interface ParentTaskRow {
  id: string;
  workspace_id: string;
  environment_id: string;
  default_timezone: string;
  subtask_depth: number;
  task_root_path: string;
  interactive_canvas_id: string | null;
  interactive_canvas_intent: ProjectCanvasIntent | null;
  execution_target?: TaskExecutionTarget | null;
  network_disabled?: boolean;
}

interface SourceMessageRow {
  id: string;
  role: string;
  content_json: Record<string, unknown>;
  message_metadata_json: Record<string, unknown> | null;
  token_usage_json: Record<string, unknown> | null;
  source_ref: string | null;
  author_user_id: string | null;
  parent_message_id: string | null;
  edited_from_message_id: string | null;
  created_at: string;
}

interface ThreadCountRow {
  parent_message_id: string;
  count: number;
}

interface ThreadSummaryRow {
  task_id: string;
  parent_message_id: string;
  title: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  selected_text: string | null;
  selected_text_location: string | null;
  latest_assistant_preview: string | null;
}

export interface TaskThreadCount {
  parent_message_id: string;
  count: number;
}

function buildThreadRootPath(parentTaskRootPath: string, taskId: string): string {
  const normalizedParent = parentTaskRootPath.replace(/\\/g, "/").replace(/\/+$/, "");
  return `${normalizedParent}/threads/${taskId}`;
}

function normalizeSelectedText(selectedText: string | null | undefined): string | null {
  if (typeof selectedText !== "string") {
    return null;
  }

  const normalized = selectedText.trim();
  return normalized.length > 0 ? normalized : null;
}

function quoteSelectedText(selectedText: string): string {
  return selectedText
    .split(/\r?\n/)
    .map((line) => `> ${line}`)
    .join("\n");
}

function buildThreadInitialMessageText(
  message: string,
  selectedText: string | null,
  selectedTextLocation: string | null
): string {
  if (!selectedText) {
    return message;
  }

  return [
    selectedTextLocation
      ? `About this selected snippet (${selectedTextLocation}):`
      : "About this selected snippet:",
    quoteSelectedText(selectedText),
    "",
    message
  ].join("\n");
}

function resolveThreadExecutionOptions(
  parentTask: ParentTaskRow,
  requestedReadOnly?: boolean,
  requestedExecutionTarget?: TaskExecutionTarget
): {
  executionTarget: TaskExecutionTarget;
  readOnly: boolean;
  networkDisabled: boolean;
} {
  const executionTarget = requestedExecutionTarget ?? parentTask.execution_target ?? { kind: "cloud" };
  const isHostMode = executionTarget.kind === "local" && executionTarget.mode === "host";
  const readOnly = requestedReadOnly ?? !isHostMode;
  if (readOnly && isHostMode) {
    throw new Error("Read-only threads require sandbox mode.");
  }
  return {
    executionTarget,
    readOnly,
    networkDisabled: isHostMode ? false : parentTask.network_disabled === true
  };
}

async function loadParentTaskOrThrow(client: PoolClient, taskId: string): Promise<ParentTaskRow> {
  const taskRes = await client.query<ParentTaskRow>(
    `SELECT id,
            workspace_id,
            environment_id,
            default_timezone,
            subtask_depth,
            task_root_path,
            interactive_canvas_id,
            interactive_canvas_intent,
            execution_target,
            network_disabled
       FROM tasks
      WHERE id = $1`,
    [taskId]
  );

  if ((taskRes.rowCount ?? 0) === 0) {
    throw new Error("Task not found");
  }

  return taskRes.rows[0];
}

async function loadOrderedSourceMessages(
  client: PoolClient,
  sourceTaskId: string,
  lineageMessageIds: string[]
): Promise<SourceMessageRow[]> {
  const sourceMessagesRes = await client.query<SourceMessageRow>(
    `SELECT id,
            role,
            content_json,
            message_metadata_json,
            token_usage_json,
            source_ref,
            author_user_id,
            parent_message_id,
            edited_from_message_id,
            created_at
       FROM task_messages
      WHERE task_id = $1
        AND id = ANY($2::uuid[])`,
    [sourceTaskId, lineageMessageIds]
  );

  const byId = new Map(sourceMessagesRes.rows.map((row) => [row.id, row]));
  return lineageMessageIds
    .map((messageId) => byId.get(messageId) ?? null)
    .filter((row): row is SourceMessageRow => row !== null);
}

async function cloneLineageMessages(client: PoolClient, input: {
  taskId: string;
  sourceTaskId: string;
  sourceMessages: SourceMessageRow[];
  createdAtBase: number;
}): Promise<Map<string, string>> {
  const idMap = new Map<string, string>();

  for (let index = 0; index < input.sourceMessages.length; index += 1) {
    const sourceMessage = input.sourceMessages[index];
    const parentMessageId = sourceMessage.parent_message_id
      ? (idMap.get(sourceMessage.parent_message_id) ?? null)
      : null;
    const editedFromMessageId = sourceMessage.edited_from_message_id
      ? (idMap.get(sourceMessage.edited_from_message_id) ?? null)
      : null;
    const createdAt = new Date(input.createdAtBase + index).toISOString();
    const messageMetadata = sourceMessage.role === "tool"
      ? null
      : (sourceMessage.message_metadata_json ?? createTaskMessageMetadata(sourceMessage.created_at));

    const insertedMessage = await client.query<{ id: string }>(
      `INSERT INTO task_messages (
        task_id,
        role,
        content_json,
        message_metadata_json,
        token_usage_json,
        source_ref,
        author_user_id,
        parent_message_id,
        edited_from_message_id,
        created_at
      )
      VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6, $7, $8, $9, $10)
      RETURNING id`,
      [
        input.taskId,
        sourceMessage.role,
        JSON.stringify(sourceMessage.content_json),
        messageMetadata ? JSON.stringify(messageMetadata) : null,
        sourceMessage.token_usage_json ? JSON.stringify(sourceMessage.token_usage_json) : null,
        sourceMessage.source_ref,
        sourceMessage.author_user_id,
        parentMessageId,
        editedFromMessageId,
        createdAt
      ]
    );

    idMap.set(sourceMessage.id, insertedMessage.rows[0].id);
  }

  await copyTaskMediaBlobs(client, {
    sourceTaskId: input.sourceTaskId,
    targetTaskId: input.taskId,
    contents: input.sourceMessages.map((message) => message.content_json)
  });
  if (input.sourceMessages.length) {
    await cloneConversationSnapshots(client, {
      sourceTaskId: input.sourceTaskId, sourceLeafId: input.sourceMessages[input.sourceMessages.length - 1].id,
      targetTaskId: input.taskId, ids: idMap
    });
  }
  return idMap;
}

async function insertThreadContextMessage(client: PoolClient, input: {
  taskId: string;
  parentMessageId: string;
  content: Record<string, unknown>;
  createdAt: string;
}): Promise<string> {
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO task_messages (task_id, role, content_json, message_metadata_json, parent_message_id, created_at)
     VALUES ($1, 'system', $2::jsonb, $3::jsonb, $4, $5)
     RETURNING id`,
    [
      input.taskId,
      JSON.stringify(input.content),
      JSON.stringify(createTaskMessageMetadata(input.createdAt)),
      input.parentMessageId,
      input.createdAt
    ]
  );
  return inserted.rows[0].id;
}

export async function listTaskThreadCounts(parentTaskId: string): Promise<TaskThreadCount[]> {
  const countsRes = await query<ThreadCountRow>(
    `SELECT parent_message_id, COUNT(*)::int AS count
       FROM task_threads
      WHERE parent_task_id = $1
      GROUP BY parent_message_id`,
    [parentTaskId]
  );

  return countsRes.rows;
}

export async function listTaskThreads(input: {
  parentTaskId: string;
  parentMessageId: string;
}): Promise<TaskThreadSummary[]> {
  const threadsRes = await query<ThreadSummaryRow>(
    `SELECT tt.task_id,
            tt.parent_message_id,
            t.title,
            t.status,
            t.created_at,
            t.updated_at,
            tt.selected_text,
            tt.selected_text_location,
            COALESCE(
              latest_assistant.content_json->>'text',
              latest_assistant.content_json::text,
              ''
            ) AS latest_assistant_preview
       FROM task_threads tt
       JOIN tasks t
         ON t.id = tt.task_id
       LEFT JOIN LATERAL (
         SELECT tm.content_json
           FROM task_messages tm
          WHERE tm.task_id = tt.task_id
            AND tm.role = 'assistant'
            AND COALESCE(tm.content_json->>'text', '') <> ''
          ORDER BY tm.created_at DESC, tm.id DESC
          LIMIT 1
       ) latest_assistant ON true
      WHERE tt.parent_task_id = $1
        AND tt.parent_message_id = $2
      ORDER BY t.updated_at DESC, t.id DESC`,
    [input.parentTaskId, input.parentMessageId]
  );

  return threadsRes.rows;
}

export interface CreateThreadTaskInput {
  taskId?: string;
  parentTaskId: string;
  parentMessageId: string;
  userId: string;
  message: string;
  attachments?: TaskMessageAttachment[];
  selectedText?: string | null;
  selectedTextLocation?: string | null;
  tools?: TaskMessageToolOptions;
  agent?: TaskMessageAgentSelection;
  interactiveCanvasId?: string | null;
  interactiveCanvasIntent?: ProjectCanvasIntent | null;
  includeFullHistory?: boolean;
  readOnly?: boolean;
  executionTarget?: TaskExecutionTarget;
}

/** What a thread task is created from, once the request is normalized. */
interface ThreadTaskPlan {
  request: CreateThreadTaskInput;
  taskId: string;
  lineageMessageIds: string[];
  selectedText: string | null;
  selectedTextLocation: string | null;
  initialMessageText: string;
}

interface PreparedThreadTask {
  taskId: string;
  messageId: string;
  activeLeafMessageId: string;
  workspaceId: string;
  environmentId: string;
}

async function assertThreadAnchorMessage(client: PoolClient, parentTaskId: string, parentMessageId: string): Promise<void> {
  const anchorMessageRes = await client.query<{ role: string }>(
    `SELECT role
       FROM task_messages
      WHERE task_id = $1
        AND id = $2`,
    [parentTaskId, parentMessageId]
  );

  if ((anchorMessageRes.rowCount ?? 0) === 0) {
    throw new Error("Message not found");
  }
  if (anchorMessageRes.rows[0].role !== "assistant") {
    throw new Error("Threads can only start from assistant messages");
  }
}

/** The thread runs as a queued subtask of the parent, under the parent's root path and canvas unless the request picks another. */
async function insertThreadTaskRow(
  client: PoolClient,
  plan: ThreadTaskPlan,
  parentTask: ParentTaskRow,
  executionOptions: ReturnType<typeof resolveThreadExecutionOptions>
): Promise<void> {
  const { request } = plan;
  await client.query(
    `INSERT INTO tasks (
      id,
      workspace_id,
      environment_id,
      title,
      status,
      source,
      initiator_user_id,
      default_timezone,
      parent_task_id,
      subtask_depth,
      task_root_path,
      interactive_canvas_id,
      interactive_canvas_intent,
      read_only,
      network_disabled,
      execution_target
    )
    VALUES ($1, $2, $3, NULL, 'queued', 'web', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb)`,
    [
      plan.taskId,
      parentTask.workspace_id,
      parentTask.environment_id,
      request.userId,
      parentTask.default_timezone,
      request.parentTaskId,
      parentTask.subtask_depth + 1,
      buildThreadRootPath(parentTask.task_root_path, plan.taskId),
      request.interactiveCanvasId ?? parentTask.interactive_canvas_id,
      request.interactiveCanvasIntent ?? (request.interactiveCanvasId ? "update" : parentTask.interactive_canvas_intent),
      executionOptions.readOnly,
      executionOptions.networkDisabled,
      JSON.stringify(executionOptions.executionTarget)
    ]
  );
}

async function insertThreadRecord(client: PoolClient, plan: ThreadTaskPlan): Promise<void> {
  const { request } = plan;
  await client.query(
    `INSERT INTO task_threads (
      task_id,
      parent_task_id,
      parent_message_id,
      selected_text,
      selected_text_location,
      agent_id,
      created_by_user_id
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      plan.taskId,
      request.parentTaskId,
      request.parentMessageId,
      plan.selectedText,
      plan.selectedTextLocation,
      request.agent?.id ?? null,
      request.userId
    ]
  );
}

/**
 * Copies the parent's conversation up to the anchor into the thread. Unless the full history was asked for,
 * a context message outlining the parent follows the copy. Returns the message the user's first message replies to.
 */
async function cloneThreadHistory(
  client: PoolClient,
  plan: ThreadTaskPlan,
  sourceMessages: SourceMessageRow[],
  createdAtBase: number
): Promise<{ parentMessageId: string; clonedCount: number }> {
  const { request } = plan;
  const idMap = await cloneLineageMessages(client, {
    sourceTaskId: request.parentTaskId,
    taskId: plan.taskId,
    sourceMessages,
    createdAtBase
  });
  const clonedAnchorMessageId = idMap.get(request.parentMessageId);
  if (!clonedAnchorMessageId) {
    throw new Error("Failed to clone thread anchor message");
  }
  if (request.includeFullHistory) {
    return { parentMessageId: clonedAnchorMessageId, clonedCount: sourceMessages.length };
  }

  const contextMessageId = await insertThreadContextMessage(client, {
    taskId: plan.taskId,
    parentMessageId: clonedAnchorMessageId,
    content: buildThreadContextMessageContent(
      await loadParentOutline(client, request.parentTaskId, request.parentMessageId, idMap)
    ),
    createdAt: new Date(createdAtBase + sourceMessages.length).toISOString()
  });
  return { parentMessageId: contextMessageId, clonedCount: sourceMessages.length };
}

async function insertThreadUserMessage(client: PoolClient, plan: ThreadTaskPlan, parentMessageId: string, createdAt: string): Promise<string> {
  const { request } = plan;
  const insertedMessage = await client.query<{ id: string }>(
    `INSERT INTO task_messages (
      task_id,
      role,
      content_json,
      message_metadata_json,
      author_user_id,
      parent_message_id,
      created_at
    )
    VALUES ($1, 'user', $2::jsonb, $3::jsonb, $4, $5, $6)
    RETURNING id`,
    [
      plan.taskId,
      JSON.stringify(
        buildUserMessageContent({
          message: plan.initialMessageText,
          attachments: request.attachments,
          tools: request.tools,
          agent: request.agent
        })
      ),
      JSON.stringify(createTaskMessageMetadata(createdAt)),
      request.userId,
      parentMessageId,
      createdAt
    ]
  );
  return insertedMessage.rows[0].id;
}

/** Creates the thread task, its copied history and the user's first message, and points the user's branch at it. */
async function prepareThreadTask(client: PoolClient, plan: ThreadTaskPlan): Promise<PreparedThreadTask> {
  const { request } = plan;
  await assertThreadAnchorMessage(client, request.parentTaskId, request.parentMessageId);
  const parentTask = await loadParentTaskOrThrow(client, request.parentTaskId);
  const executionOptions = resolveThreadExecutionOptions(parentTask, request.readOnly, request.executionTarget);
  const lineageMessages = await loadOrderedSourceMessages(client, request.parentTaskId, plan.lineageMessageIds);
  const sourceMessages = request.includeFullHistory
    ? lineageMessages
    : selectConversationOnlyMessages(lineageMessages, request.parentMessageId);
  const createdAtBase = Date.now();

  await insertThreadTaskRow(client, plan, parentTask, executionOptions);
  await insertThreadRecord(client, plan);
  const history = await cloneThreadHistory(client, plan, sourceMessages, createdAtBase);
  const userMessageCreatedAt = new Date(createdAtBase + history.clonedCount + 1).toISOString();
  const messageId = await insertThreadUserMessage(client, plan, history.parentMessageId, userMessageCreatedAt);
  await upsertTaskHostFolderAttachmentsInTx(client, {
    workspaceId: parentTask.workspace_id,
    environmentId: parentTask.environment_id,
    taskId: plan.taskId,
    userId: request.userId,
    attachments: request.attachments
  });

  await setTaskBranchSelection({
    taskId: plan.taskId,
    userId: request.userId,
    activeLeafMessageId: messageId,
    client
  });

  return {
    taskId: plan.taskId,
    messageId,
    activeLeafMessageId: messageId,
    workspaceId: parentTask.workspace_id,
    environmentId: parentTask.environment_id
  };
}

export async function createThreadTask(input: CreateThreadTaskInput): Promise<{
  taskId: string;
  messageId: string;
  activeLeafMessageId: string;
  runId: string;
  attemptNo: number;
}> {
  const lineageMessageIds = await listTaskMessageLineageIds(input.parentTaskId, input.parentMessageId);
  if (lineageMessageIds.length === 0) {
    throw new Error("Message not found");
  }

  const selectedText = normalizeSelectedText(input.selectedText);
  const selectedTextLocation = normalizeSelectedText(input.selectedTextLocation);
  const plan: ThreadTaskPlan = {
    request: input,
    taskId: input.taskId ?? randomUUID(),
    lineageMessageIds,
    selectedText,
    selectedTextLocation,
    initialMessageText: buildThreadInitialMessageText(input.message, selectedText, selectedTextLocation)
  };
  const prepared = await withTransaction((client) => prepareThreadTask(client, plan));

  const run = await enqueueRun({
    taskId: prepared.taskId,
    workspaceId: prepared.workspaceId,
    environmentId: prepared.environmentId,
    triggerSource: "web",
    branchMessageId: prepared.messageId,
    selectionUserId: input.userId
  });

  return {
    taskId: prepared.taskId,
    messageId: prepared.messageId,
    activeLeafMessageId: prepared.activeLeafMessageId,
    runId: run.runId,
    attemptNo: run.attemptNo
  };
}
