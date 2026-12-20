import { defineConfig } from "vitest/config";
import path from "node:path";

const src = (p: string) => path.resolve(__dirname, "src", p);

// Same aliases as tsconfig.json "paths", plus an electron stub: the real module
// only exists inside the Electron runtime.
export default defineConfig({
  resolve: {
    alias: [
      { find: /^electron$/, replacement: path.resolve(__dirname, "tests/mocks/electron.ts") },
      { find: /^Main\/(.*)$/, replacement: src("main/$1") },
      { find: /^Utils\/(.*)$/, replacement: src("utils/$1") },
      { find: /^Types\/(.*)$/, replacement: src("types/$1") },
      { find: /^Const$/, replacement: src("constants") },
    ],
  },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
  },
});
