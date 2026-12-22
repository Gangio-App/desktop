import { defineConfig } from "vite";

// https://vitejs.dev/config
export default defineConfig({
  build: {
    rollupOptions: {
      // loads its own .node file: shipped as is, see forge.config.ts
      external: ["koffi"],
    },
  },
});
