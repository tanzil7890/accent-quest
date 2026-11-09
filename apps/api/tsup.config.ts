import { defineConfig } from "tsup";

/*
 * Production build for Railway: one ESM file for Node. The shared core package (plain
 * TypeScript) is bundled in; npm dependencies stay external and are installed normally.
 */
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  platform: "node",
  target: "node20",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  noExternal: [/^@accent-quest\//],
});
