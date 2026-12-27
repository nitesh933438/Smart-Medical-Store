import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "node",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    exclude:
      process.env.RUN_RULES_TESTS === "1"
        ? []
        : ["tests/firestore.rules.test.ts"],
    restoreMocks: true,
    clearMocks: true,
  },
});
