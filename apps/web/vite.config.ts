import path from "path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    proxy: {
      "/api": process.env.VITE_API_PROXY || "http://localhost:3000",
    },
  },
  build: {
    outDir: "dist",
    assetsDir: "frontend-assets",
    copyPublicDir: false,
  },
});