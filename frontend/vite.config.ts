import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) {
            const norm = id.replace(/\\/g, "/");
            if (
              norm.includes("/src/components/CategoryIcons.tsx") ||
              norm.includes("/src/components/KiraIcons.tsx") ||
              norm.includes("/src/components/KiraPageIcons.tsx") ||
              norm.includes("/src/components/NavIcons.tsx")
            ) {
              return "ui-icons";
            }
            return;
          }
          if (
            id.includes("react-dom") ||
            id.includes("/react/") ||
            id.includes("\\react\\") ||
            id.includes("scheduler")
          ) {
            return "vendor-react";
          }
          if (
            id.includes("recharts") ||
            id.includes("victory-vendor") ||
            id.includes("d3-") ||
            id.includes("lodash")
          ) {
            return "vendor-charts";
          }
          if (id.includes("@untitled-ui") || id.includes("lucide-react")) {
            return "vendor-icons";
          }
          return "vendor";
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      // Same-origin in development too, so the sign-in cookie works as in production.
      "/api": {
        target: process.env.KIRA_API_TARGET || "http://127.0.0.1:8000",
        changeOrigin: true,
        // Ask Kira streams over a WebSocket at /api/graphql.
        ws: true,
      },
    },
  },
});
