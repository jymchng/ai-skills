// Copies the bundled Worker that `wrangler deploy --dry-run` produced into the directory that
// deploy/wasmer/wasmer.toml maps to /app. Plain Node, so it works on every OS without `cp`.
import { copyFile, mkdir } from "node:fs/promises";

const source = new URL("../dist/index.js", import.meta.url);
const targetDirectory = new URL("../deploy/wasmer/app/", import.meta.url);

await mkdir(targetDirectory, { recursive: true });
await copyFile(source, new URL("index.js", targetDirectory));
console.log("Wrote deploy/wasmer/app/index.js");
