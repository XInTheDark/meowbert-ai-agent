import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Worker threads start faster than forked processes; no test needs its own process.
    pool: "threads",
    maxWorkers: "50%",
    exclude: [...configDefaults.exclude, "dist/**"]
  }
});
