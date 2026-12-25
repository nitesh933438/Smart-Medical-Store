import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.ts"],
    exclude:
      process.env.RUN_RULES_TESTS === "1"
        ? []
        : ["tests/firestore.rules.test.ts"],
    restoreMocks: true,
    clearMocks: true,
  },
});
