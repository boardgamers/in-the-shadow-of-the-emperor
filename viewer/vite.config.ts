import { defineConfig } from "vite";

export default defineConfig(({ mode }) => {
  if (mode === "viewer") {
    return {
      base: "./",
      publicDir: "public",
      build: {
        lib: {
          entry: "src/viewer.ts",
          name: "inTheShadowOfTheEmperorBundle",
          formats: ["iife"],
          fileName: () => "viewer.iife.js",
          cssFileName: "viewer",
        },
        outDir: "dist",
        emptyOutDir: true,
        cssCodeSplit: false,
        assetsInlineLimit: 4096,
      },
    };
  }

  return {
    base: "./",
    publicDir: "public",
    server: {
      port: 3000,
      open: false,
    },
    build: {
      outDir: "dist-app",
      emptyOutDir: true,
      assetsInlineLimit: 4096,
    },
  };
});
