import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

const serverPort = Number(process.env.MCV_PORT || 0);

export default defineConfig({
  plugins: [react()],
  root: path.resolve(__dirname),
  build: {
    outDir: path.resolve(__dirname, "server/public"),
    emptyOutDir: true,
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: serverPort
      ? {
          "/api": `http://127.0.0.1:${serverPort}`,
          "/ws": { target: `ws://127.0.0.1:${serverPort}`, ws: true },
        }
      : undefined,
  },
});
