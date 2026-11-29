import { defineConfig } from "tsup";

// Two executables share every module: `index` serves stdio (the `bin`), `http`
// serves Streamable HTTP. Dependencies stay external — they are installed next
// to the build, and bundling them would hide their licences and break patching.
// No `dts`: this package ships a program, not a library API.
export default defineConfig({
  entry: { index: "src/index.ts", http: "src/http.ts" },
  format: ["esm"],
  target: "node24",
  platform: "node",
  tsconfig: "tsconfig.build.json",
  sourcemap: true,
  clean: true,
  dts: false,
  splitting: false,
});
