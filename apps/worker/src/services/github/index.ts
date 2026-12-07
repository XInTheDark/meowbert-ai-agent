import { query } from "../../lib/db.js";
import { mintGitHubInstallationAuthForWorkspace } from "./workspace-github-app.js";
import {
  attemptDelivery,
  deliveryFailed,
  deliverySent,
  deliverySkipped,
  sendChunks,
  splitTextIntoChunks,
  upsertOutboundMessageLink,
  type ConnectorDeliveryResult
} from "../communications/connector-delivery.js";

const GITHUB_MAX_COMMENT_LENGTH = 60_000;

interface GitHubSendResponse {
  id?: number;
  message?: string;
}

interface PendingStatusCommentRow {
  created_id: string | null;
  deleted_id: string | null;
}

export type NotificationDeliveryResult = ConnectorDeliveryResult<"github">;

function parseThreadIssueNumber(externalThreadId: string | null): number | null {
  if (!externalThreadId) {
    return null;
  }

  const match = externalThreadId.match(/^(?:issue|pr):(\d+)$/);
  if (!match) {
    return null;
  }

  const issueNumber = Number.parseInt(match[1], 10);
  if (!Number.isInteger(issueNumber) || issueNumber <= 0) {
    return null;
  }

  return issueNumber;
}

async function findPendingCreatedStatusCommentId(taskId: string): Promise<string | null> {
  const result = await query<PendingStatusCommentRow>(
    `SELECT (
        SELECT payload_json->>'githubCreatedStatusCommentId'
          FROM task_events
         WHERE task_id = $1
           AND payload_json ? 'githubCreatedStatusCommentId'
         ORDER BY created_at DESC
         LIMIT 1
      ) AS created_id,
      (
        SELECT payload_json->>'githubCreatedStatusCommentDeletedId'
          FROM task_events
         WHERE task_id = $1
           AND payload_json ? 'githubCreatedStatusCommentDeletedId'
         ORDER BY created_at DESC
         LIMIT 1
      ) AS deleted_id`,
    [taskId]
  );

  const row = result.rows[0];
  if (!row?.created_id) {
    return null;
  }

  return row.created_id === row.deleted_id ? null : row.created_id;
}

async function deleteGitHubComment(input: {
  owner: string;
  repo: string;
  commentId: string;
  accessToken: string;
}): Promise<void> {
  const response = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/issues/comments/${encodeURIComponent(input.commentId)}`,
    {
      method: "DELETE",
      headers: {
        authorization: `Bearer ${input.accessToken}`,
        accept: "application/vnd.github+json",
        "user-agent": "meowbert-worker"
      }
    }
  );

  if (response.ok || response.status === 404) {
    return;
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }

  const githubResponse = parsed as GitHubSendResponse | null;
  throw new Error(
    githubResponse && typeof githubResponse.message === "string"
      ? githubResponse.message
      : `GitHub delete comment failed with HTTP ${response.status}`
  );
}

/** The issue or pull request a GitHub connector thread comments on, and the token to comment with. */
interface GitHubCommentTarget {
  threadId: string;
  owner: string;
  repo: string;
  issueNumber: number;
  accessToken: string;
}

async function loadGitHubCommentTarget(
  connectorContextId: string
): Promise<{ target: GitHubCommentTarget } | { result: NotificationDeliveryResult }> {
  const threadRes = await query<{
    id: string;
    workspace_id: string;
    external_chat_id: string;
    external_thread_id: string | null;
  }>(
    `SELECT ct.id,
            ct.workspace_id,
            ct.external_chat_id,
            ct.external_thread_id
       FROM connector_threads ct
       JOIN connector_bindings cb ON cb.id = ct.binding_id
      WHERE ct.id = $1
        AND cb.type = 'github'`,
    [connectorContextId]
  );
  if ((threadRes.rowCount ?? 0) === 0) {
    return { result: deliverySkipped("github", "No GitHub connector thread found.") };
  }

  const thread = threadRes.rows[0];
  const issueNumber = parseThreadIssueNumber(thread.external_thread_id);
  if (!issueNumber) {
    return { result: deliveryFailed("github", "GitHub thread is missing a valid issue/PR context id.") };
  }

  const [owner, repo] = thread.external_chat_id.split("/");
  if (!owner || !repo) {
    return { result: deliveryFailed("github", "GitHub thread has an invalid repository identifier.") };
  }

  const githubAuth = await mintGitHubInstallationAuthForWorkspace({ workspaceId: thread.workspace_id });
  if (!githubAuth) {
    return { result: deliveryFailed("github", "No installed GitHub App token is available for this workspace.") };
  }

  return { target: { threadId: thread.id, owner, repo, issueNumber, accessToken: githubAuth.accessToken } };
}

/** Posts one comment on the issue or pull request and returns its id. */
async function postGitHubComment(target: GitHubCommentTarget, body: string): Promise<string | null> {
  const response = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/issues/${target.issueNumber}/comments`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${target.accessToken}`,
        accept: "application/vnd.github+json",
        "content-type": "application/json",
        "user-agent": "meowbert-worker"
      },
      body: JSON.stringify({ body })
    }
  );

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new Error("GitHub create comment returned invalid JSON");
  }

  if (!response.ok) {
    const githubResponse = parsed as GitHubSendResponse | null;
    throw new Error(
      githubResponse && typeof githubResponse.message === "string"
        ? githubResponse.message
        : `GitHub create comment failed with HTTP ${response.status}`
    );
  }

  const githubResponse = parsed as GitHubSendResponse;
  return typeof githubResponse.id === "number" && Number.isInteger(githubResponse.id) ? String(githubResponse.id) : null;
}

/** Removes the "working on it" comment posted when the task was created, now that the result is up. */
async function deletePendingStatusComment(taskId: string, target: GitHubCommentTarget, commentId: string): Promise<void> {
  await deleteGitHubComment({
    owner: target.owner,
    repo: target.repo,
    commentId,
    accessToken: target.accessToken
  });
  await query(
    `INSERT INTO task_events (task_id, type, payload_json)
     VALUES ($1, 'log', $2::jsonb)`,
    [
      taskId,
      JSON.stringify({
        githubCreatedStatusCommentDeletedId: commentId
      })
    ]
  );
}

export async function sendGitHubResultIfNeeded(
  taskId: string,
  connectorContextId: string | null,
  text: string
): Promise<NotificationDeliveryResult> {
  if (!connectorContextId) {
    return deliverySkipped("github", "Missing connector context.");
  }

  const loaded = await loadGitHubCommentTarget(connectorContextId);
  if ("result" in loaded) {
    return loaded.result;
  }

  const { target } = loaded;
  const chunks = splitTextIntoChunks(text, GITHUB_MAX_COMMENT_LENGTH);
  const pendingCreatedStatusCommentId = await findPendingCreatedStatusCommentId(taskId);
  return attemptDelivery({
    channel: "github",
    taskId,
    errorKey: "githubError",
    deliver: async () => {
      const lastOutboundMessageId = await sendChunks(chunks, (chunk) => postGitHubComment(target, chunk));
      if (!lastOutboundMessageId) {
        return deliveryFailed("github", "GitHub accepted comment without returning a comment id.");
      }

      await upsertOutboundMessageLink({ threadId: target.threadId, externalMessageId: lastOutboundMessageId, taskId });
      if (pendingCreatedStatusCommentId) {
        await deletePendingStatusComment(taskId, target, pendingCreatedStatusCommentId);
      }
      return deliverySent("github", lastOutboundMessageId);
    }
  });
}
