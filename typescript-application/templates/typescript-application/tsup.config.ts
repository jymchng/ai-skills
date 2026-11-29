import { defineConfig } from "tsup";

// Two entry points: the server and the migration runner. Both are plain ESM files for
// Node. Packages listed in `dependencies` stay external and are installed in the image.
export default defineConfig({
  entry: {
    index: "src/index.ts",
    migrate: "scripts/migrate.ts",
  },
  format: ["esm"],
  platform: "node",
  target: "node24",
  outDir: "dist",
  tsconfig: "tsconfig.build.json",
  sourcemap: true,
  clean: true,
  dts: false,
  splitting: true,
});
