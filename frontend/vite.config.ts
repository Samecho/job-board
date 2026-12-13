import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./",
  plugins: [react()],
  // The TeX engine resolves a bundled worker relative to its own module URL.
  optimizeDeps: { exclude: ["@typeward/texlive-wasm"] },
  build: {
    rollupOptions: {
      output: {
        // Cache the company data separately from navigation and tracker updates.
        manualChunks(id) {
          if (id.indexOf("/src/data/") !== -1) return "catalog";
        },
      },
    },
  },
  server: { port: 5173 },
});
