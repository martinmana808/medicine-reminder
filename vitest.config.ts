import { defineConfig } from "vitest/config";

// The database tests (repo, care) share one local test database: run files one at a time.
export default defineConfig({
  test: { fileParallelism: false },
});
