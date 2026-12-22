import { copyFileSync, cpSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { defineConfig } from "vite";

const outDir = resolve("backend/dist/web");

export default defineConfig({
  root: "web",
  build: { outDir, emptyOutDir: true, sourcemap: true },
  plugins: [
    {
      name: "pdfjs-assets",
      apply: "build",
      writeBundle() {
        const source = resolve("node_modules/pdfjs-dist");
        const destination = join(outDir, "assets/vendor/pdfjs");
        mkdirSync(destination, { recursive: true });
        for (const file of ["pdf.min.mjs", "pdf.worker.min.mjs"]) {
          copyFileSync(
            join(source, "legacy/build", file),
            join(destination, file),
          );
        }
        copyFileSync(join(source, "LICENSE"), join(destination, "LICENSE"));
        for (const directory of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
          cpSync(join(source, directory), join(destination, directory), {
            recursive: true,
          });
        }
      },
    },
  ],
});
