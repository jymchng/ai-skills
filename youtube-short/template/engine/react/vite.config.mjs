/* Build the React scene bundle.
 *
 * The output is a single ES module plus one stylesheet, written to fixed file
 * names so a scene's HTML can link them and so the runner's build manifest can
 * hash stable paths.  Minification is off on purpose: the manifest records the
 * bytes the renderer actually loads, and unminified output keeps a stack trace
 * readable when a scene fails at 1080x1920 in a way a probe cannot explain.
 */
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  define: {
    // Vite leaves `process.env.NODE_ENV` in place when building a library, and
    // a browser has no `process`: the bundle throws "process is not defined"
    // the moment it is imported, so the scene never mounts.  Inlining it is
    // what makes the output loadable outside a bundler.
    "process.env.NODE_ENV": JSON.stringify(mode === "development" ? "development" : "production"),
  },
  build: {
    target: "es2020",
    minify: false,
    sourcemap: false,
    cssCodeSplit: false,
    reportCompressedSize: false,
    emptyOutDir: true,
    lib: {
      entry: "src/scene-entry.jsx",
      formats: ["es"],
      fileName: () => "scene.bundle.js",
      cssFileName: "scene.bundle.css",
    },
    rollupOptions: {
      // One module, no code-splitting: a scene loads synchronously and the
      // bundle hash therefore describes everything the frame can depend on.
      output: { inlineDynamicImports: true },
    },
  },
}));

