import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { defineConfig } from "vitest/config";

const workerLimit = 4;

// Worktrees share a temp directory. SQLite releases its writer lock even if
// the runner is killed, so there is no stale lock file to clean up.
async function acquireLock(key: string) {
  const path = join(tmpdir(), `bb-sidebar-vitest-${process.getuid?.() ?? "user"}-${key}.sqlite`);
  const db = new Database(path, { timeout: 0 });
  let waiting = false;
  for (;;) {
    try {
      db.exec("BEGIN IMMEDIATE");
      return () => db.close();
    } catch (error) {
      if (!(error instanceof Database.SqliteError) || error.code !== "SQLITE_BUSY") {
        db.close();
        throw error;
      }
      if (!waiting) {
        const scope = key === "suite" ? "a full bb-sidebar suite" : "Vitest in this bb thread";
        console.error(`Waiting for ${scope} to finish…`);
      }
      waiting = true;
      await delay(500);
    }
  }
}

const appTests = ["src/ThreadInbox.*.test.tsx", "src/ProjectFavicon.test.tsx"];
const common = {
  silent: "passed-only" as const,
  testTimeout: 30_000,
  setupFiles: ["./src/test-setup.ts"],
};

export default defineConfig({
  plugins: [
    {
      name: "bb-sidebar-test-limits",
      configureVitest({ vitest, project }) {
        // Respect lower CLI limits, and cap overrides from the CLI or environment.
        project.config.maxWorkers = Math.min(vitest.config.maxWorkers ?? workerLimit, workerLimit);
        // Register once for both projects, even with a custom --reporter.
        if (project !== vitest.projects[0]) return;
        const locks: Array<() => void> = [];
        function releaseLocks() {
          for (const release of locks.splice(0)) release();
        }
        vitest.onClose(releaseLocks);
        vitest.config.reporters.push({
          async onTestRunStart(specs) {
            if (!specs.length) return;
            // One runner per bb thread keeps parallel commands within its worker budget.
            const thread = process.env.BB_THREAD_ID;
            if (thread) locks.push(await acquireLock(`thread-${encodeURIComponent(thread)}`));
            if (vitest.config.testNamePattern) return;
            const files = await Promise.all(vitest.projects.map((p) => p.globTestFiles()));
            const total = files.reduce((count, project) => count + project.testFiles.length, 0);
            if (specs.length === total) locks.push(await acquireLock("suite"));
          },
          onTestRunEnd: releaseLocks,
        });
      },
    },
  ],
  resolve: {
    // Load the real SVG data through leaf exports instead of the full barrel.
    alias: [
      {
        find: /^@hugeicons\/core-free-icons$/,
        replacement: fileURLToPath(new URL("./src/test-icon-data.ts", import.meta.url)),
      },
    ],
  },
  test: {
    maxWorkers: workerLimit,
    projects: [
      {
        extends: true,
        test: {
          ...common,
          name: "app",
          environment: "jsdom",
          include: appTests,
          isolate: true,
          setupFiles: [...common.setupFiles, "./src/test-app-setup.ts"],
        },
      },
      {
        extends: true,
        test: {
          ...common,
          name: "isolated",
          include: ["**/*.test.{ts,tsx}"],
          exclude: ["node_modules/**", ...appTests],
        },
      },
    ],
  },
});
