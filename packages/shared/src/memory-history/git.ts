import { execFile } from "node:child_process";

// A history repository. The work tree is the workspace's .memory folder, or null where the files
// are not on this server (device workspaces keep records only).
export interface HistoryRepo {
  gitDir: string;
  workTree: string | null;
}

export const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 5 * 60_000;
const IDENTITY = {
  GIT_AUTHOR_NAME: "Meowbert",
  GIT_AUTHOR_EMAIL: "meowbert@localhost",
  GIT_COMMITTER_NAME: "Meowbert",
  GIT_COMMITTER_EMAIL: "meowbert@localhost"
};
// Server git settings must not change what history records (line endings, modes, hooks).
const FIXED_CONFIG = ["safe.directory=*", "core.autocrlf=false", "core.fileMode=false", "core.quotePath=false", "gc.auto=0"];

export class GitError extends Error {
  constructor(readonly args: readonly string[], readonly stderr: string, readonly code: number | null) {
    super(`git ${args.join(" ")} failed (${code ?? "signal"}): ${stderr.trim().slice(0, 2_000)}`);
    this.name = "GitError";
  }
}

export interface GitOptions {
  // Run against the work tree, for commands that read or write files.
  workTree?: boolean;
  input?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  okCodes?: number[];
}

export async function runGit(repo: HistoryRepo, args: string[], options: GitOptions = {}): Promise<{ stdout: string; code: number }> {
  const { stdout, code } = await execGit(repo, args, options);
  return { stdout: stdout.toString("utf8"), code };
}

// For file contents, which are not always text.
export async function runGitBuffer(repo: HistoryRepo, args: string[], options: GitOptions = {}): Promise<Buffer> {
  return (await execGit(repo, args, options)).stdout;
}

function execGit(repo: HistoryRepo, args: string[], options: GitOptions): Promise<{ stdout: Buffer; code: number }> {
  if (options.workTree && !repo.workTree) throw new Error("This history has no Memory folder to read or write.");
  const fullArgs = [
    ...FIXED_CONFIG.flatMap((entry) => ["-c", entry]),
    `--git-dir=${repo.gitDir}`,
    ...(options.workTree ? [`--work-tree=${repo.workTree}`] : []),
    ...args
  ];
  return new Promise((resolve, reject) => {
    const child = execFile("git", fullArgs, {
      cwd: options.workTree ? repo.workTree! : repo.gitDir,
      env: { ...process.env, ...IDENTITY, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", ...options.env },
      maxBuffer: MAX_OUTPUT_BYTES,
      timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      encoding: "buffer"
    }, (error, stdout, stderr) => {
      const code = error ? (typeof error.code === "number" ? error.code : null) : 0;
      if (code === 0 || (code !== null && options.okCodes?.includes(code))) resolve({ stdout, code });
      else reject(new GitError(args, stderr.toString("utf8") || error?.message || "", code));
    });
    // git may exit before reading its input, and writing to it then fails with EPIPE. Unhandled,
    // that error would take the whole process down; git's exit status already reports the outcome.
    child.stdin?.on("error", () => undefined);
    // Without input, close stdin so no command waits for it.
    child.stdin?.end(options.input ?? "");
  });
}
