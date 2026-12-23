import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";

const backend = "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [reactRouter()],
  server: {
    proxy: {
      "/api": backend,
      "/login": backend,
      "/auth": backend,
      "/logout": backend,
      "/favicon.svg": backend,
    },
  },
});
