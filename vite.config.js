import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig(({ command, mode }) => ({
  plugins: [react(), tailwindcss(), cloudflare({
    inspectorPort: false,
    // Normal development and Vitest work offline. Hosted dev uses Wrangler login.
    config: command === "build" || mode === "hosted" ? { ai: { binding: "AI", remote: true } } : {},
  })],
}));
