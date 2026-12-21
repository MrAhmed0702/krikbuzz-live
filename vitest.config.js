import { defineConfig } from "vitest/config";

// Exercise the Worker handler directly without starting the Vite development server.
export default defineConfig({
  test: { environment: "node" },
});
