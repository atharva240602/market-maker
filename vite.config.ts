/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "web",
  plugins: [react()],
  worker: { format: "es" },
  build: { outDir: "../dist", emptyOutDir: true, target: "es2022" },
  server: { proxy: { "/api": "http://127.0.0.1:5530" }, fs: { allow: [".."] } },
  test: { root: ".", include: ["tests/**/*.test.ts"] },
});
