import { spawn } from "node:child_process";

const MODES = {
  build: [
    [{ label: "shared", args: ["run", "build", "--workspace", "packages/shared"] }],
    [
      { label: "backend-core", args: ["run", "build", "--workspace", "packages/backend-core"] },
      { label: "run-executor", args: ["run", "build", "--workspace", "packages/run-executor"] }
    ],
    [
      { label: "api", args: ["run", "build", "--workspace", "apps/api"] },
      { label: "worker", args: ["run", "build", "--workspace", "apps/worker"] },
      { label: "web", args: ["run", "build", "--workspace", "apps/web"] }
    ]
  ],
  lint: [
    [{ label: "shared", args: ["run", "build", "--workspace", "packages/shared"] }],
    [
      { label: "backend-core", args: ["run", "build", "--workspace", "packages/backend-core"] },
      { label: "run-executor", args: ["run", "build", "--workspace", "packages/run-executor"] }
    ],
    [
      { label: "api", args: ["run", "lint", "--workspace", "apps/api"] },
      { label: "worker", args: ["run", "lint", "--workspace", "apps/worker"] },
      { label: "web", args: ["run", "lint", "--workspace", "apps/web"] },
      { label: "desktop", args: ["run", "lint", "--workspace", "apps/desktop"] }
    ]
  ]
};

function runNpmTask(task) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.platform === "win32" ? "npm.cmd" : "npm", task.args, {
      stdio: "inherit",
      env: process.env
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`[${task.label}] failed with exit code ${code ?? 1}`));
    });
  });
}

const mode = process.argv[2];
const stages = MODES[mode];
if (!stages) {
  console.error(`Usage: node scripts/run-workspaces.mjs <${Object.keys(MODES).join("|")}>`);
  process.exit(1);
}

try {
  for (const stage of stages) {
    await Promise.all(stage.map(runNpmTask));
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
