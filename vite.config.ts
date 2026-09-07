import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  root: "apps/web",
  plugins: [react()],
  server: {
    watch: { usePolling: true, interval: 1000 },
    proxy: { "/api": "http://127.0.0.1:8787" },
  },
  build: { outDir: "../../dist", emptyOutDir: true },
});
