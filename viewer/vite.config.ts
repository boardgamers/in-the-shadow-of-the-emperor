import { defineConfig } from "vite";

export default defineConfig(({ mode }) => {
  if (mode === "viewer") {
    return {
      build: {
        lib: {
          entry: "src/viewer.ts",
          name: "inTheShadowOfTheEmperorBundle",
          formats: ["iife", "es"],
          fileName: (format) => `viewer.${format}.js`,
        },
        outDir: "dist",
        emptyOutDir: false,
        cssCodeSplit: false,
        assetsInlineLimit: 10000000,
      },
    };
  }

  return {
    server: {
      port: 3000,
      open: false,
    },
    build: {
      outDir: "dist-app",
      emptyOutDir: true,
      assetsInlineLimit: 10000000,
    },
  };
});
