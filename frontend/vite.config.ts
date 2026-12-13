import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./",
  plugins: [react()],
  // The TeX engine resolves a bundled worker relative to its own module URL.
  optimizeDeps: { exclude: ["@typeward/texlive-wasm"] },
  server: { port: 5173 },
});
