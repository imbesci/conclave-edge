import fs from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

type CopyEntry = { src: string; relDest: string };

function collectOfficeAssets(rootDir: string): CopyEntry[] {
  const entries: CopyEntry[] = [];
  const nm = path.join(rootDir, "node_modules");

  const addIfExists = (src: string, relDest: string) => {
    if (fs.existsSync(src)) entries.push({ src, relDest });
  };

  // DOCX
  const docxDist = path.join(nm, "@extend-ai/react-docx/dist");
  addIfExists(path.join(docxDist, "docx_wasm_bg.wasm"), "assets/office-wasm/docx_wasm_bg.wasm");
  addIfExists(path.join(docxDist, "docx-import-worker.js"), "docx-import-worker.js");

  // XLSX
  const xlsxDist = path.join(nm, "@extend-ai/react-xlsx/dist");
  if (fs.existsSync(xlsxDist)) {
    const ignoreJs = new Set(["index.js", "internal.js", "vanilla.js"]);
    for (const file of fs.readdirSync(xlsxDist)) {
      const full = path.join(xlsxDist, file);
      if (!fs.statSync(full).isFile()) continue;
      if (file.endsWith(".wasm")) {
        entries.push({ src: full, relDest: `assets/office-wasm/${file}` });
        entries.push({ src: full, relDest: file });
      } else if (file.endsWith(".js") && !ignoreJs.has(file)) {
        entries.push({ src: full, relDest: file });
      }
    }
  }

  // PPTX
  const pptxDist = path.join(nm, "@extend-ai/react-pptx/dist");
  addIfExists(path.join(pptxDist, "pptx_wasm_bg.wasm"), "assets/office-wasm/pptx_wasm_bg.wasm");
  addIfExists(path.join(pptxDist, "native-parser-worker.js"), "native-parser-worker.js");
  addIfExists(path.join(pptxDist, "index.css"), "assets/office-wasm/pptx/index.css");

  // PDF: decoders for scanned pages, and the fonts and character maps a file may leave out.
  for (const dir of ["wasm", "cmaps", "standard_fonts", "iccs"]) {
    const from = path.join(nm, "pdfjs-dist", dir);
    if (!fs.existsSync(from)) continue;
    for (const file of fs.readdirSync(from)) addIfExists(path.join(from, file), `assets/pdf/${dir}/${file}`);
  }

  // Excalidraw: self-hosted fonts so diagrams work 100% air-gapped under Conclave's strict CSP.
  const excalFontsRoot = path.join(nm, "@excalidraw/excalidraw/dist/prod/fonts");
  if (fs.existsSync(excalFontsRoot)) {
    for (const family of fs.readdirSync(excalFontsRoot)) {
      const famDir = path.join(excalFontsRoot, family);
      if (!fs.statSync(famDir).isDirectory()) continue;
      for (const file of fs.readdirSync(famDir)) {
        const full = path.join(famDir, file);
        if (fs.statSync(full).isFile()) {
          entries.push({ src: full, relDest: `assets/excalidraw/fonts/${family}/${file}` });
        }
      }
    }
  }

  return entries;
}

function officeWasmAssetsPlugin(): Plugin {
  let rootDir = process.cwd();
  let outDir = path.resolve(rootDir, "dist/browser");

  return {
    name: "conclave-office-wasm-assets",
    configResolved(cfg) {
      rootDir = cfg.root;
      outDir = path.resolve(cfg.root, cfg.build.outDir);
    },
    configureServer(server) {
      const assets = new Map(
        collectOfficeAssets(rootDir).map((e) => [`/${e.relDest}`, e.src]),
      );
      server.middlewares.use((req, res, next) => {
        const urlPath = (req.url || "").split("?")[0] || "";
        const filePath = assets.get(urlPath);
        if (!filePath || !fs.existsSync(filePath)) return next();
        if (filePath.endsWith(".wasm")) res.setHeader("Content-Type", "application/wasm");
        else if (filePath.endsWith(".js")) res.setHeader("Content-Type", "application/javascript");
        else if (filePath.endsWith(".css")) res.setHeader("Content-Type", "text/css");
        else if (filePath.endsWith(".woff2")) res.setHeader("Content-Type", "font/woff2");
        fs.createReadStream(filePath).pipe(res);
      });
    },
    writeBundle() {
      for (const { src, relDest } of collectOfficeAssets(rootDir)) {
        const dest = path.join(outDir, relDest);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), officeWasmAssetsPlugin()],
  worker: {
    format: "es",
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:8080",
        changeOrigin: true,
        ws: true,
      },
    },
  },
  build: {
    outDir: "dist/browser",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("recharts") || id.includes("d3-") || id.includes("victory-vendor")) {
            return "vendor-charts";
          }
          if (id.includes("@xyflow")) {
            return "vendor-flow";
          }
          if (id.includes("@excalidraw")) {
            return "vendor-excalidraw";
          }
          if (id.includes("lucide-react")) {
            return "vendor-icons";
          }
          return undefined;
        },
      },
    },
  },
});
