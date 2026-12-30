import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

function computeDeterministicViewerBuildId(rootDir: string): string {
  const hash = crypto.createHash("sha256");
  const pkgDirs = [
    "@extend-ai/react-docx",
    "@extend-ai/react-xlsx",
    "@extend-ai/react-pptx",
    "pdfjs-dist",
    "@excalidraw/excalidraw",
  ];
  for (const pkg of pkgDirs) {
    const pkgJson = path.join(rootDir, "node_modules", pkg, "package.json");
    if (fs.existsSync(pkgJson)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(pkgJson, "utf8")) as { version?: string };
        hash.update(`${pkg}@${parsed.version ?? "0"}\n`);
      } catch {
        hash.update(`${pkg}@unknown\n`);
      }
    }
  }
  return hash.digest("hex").slice(0, 12);
}

const BUILD_ID = computeDeterministicViewerBuildId(__dirname);
const COMPRESSIBLE_EXTS = new Set([".js", ".mjs", ".css", ".wasm", ".svg", ".json", ".bcmap"]);

function precompressTree(dir: string) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      precompressTree(full);
      continue;
    }
    if (!entry.isFile() || entry.name === "index.html" || entry.name === "sw.js") continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!COMPRESSIBLE_EXTS.has(ext)) continue;
    const raw = fs.readFileSync(full);
    if (raw.length < 1024) continue;
    const gz = zlib.gzipSync(raw, { level: 6 });
    if (gz.length < raw.length * 0.95) fs.writeFileSync(`${full}.gz`, gz);
    const br = zlib.brotliCompressSync(raw, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 },
    });
    if (br.length < raw.length * 0.95) fs.writeFileSync(`${full}.br`, br);
  }
}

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
      fs.writeFileSync(path.join(outDir, ".build-id"), BUILD_ID, "utf8");
      precompressTree(outDir);
    },
  };
}

export default defineConfig({
  define: {
    __CONCLAVE_BUILD_ID__: JSON.stringify(BUILD_ID),
  },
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
      "/page-content": { target: "http://localhost:8080" },
    },
  },
  build: {
    outDir: "dist/browser",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const nmIdx = id.lastIndexOf("node_modules/");
          if (nmIdx === -1) return undefined;
          const pkgPath = id.slice(nmIdx + "node_modules/".length);
          // Only pin genuinely entry-loaded vendor chunks here; forcing lazy-only libraries
          // (@excalidraw, recharts, @xyflow) into manualChunks causes Rollup to absorb shared
          // UI/React helpers into them and preload all 5+ MB in index.html on initial load.
          if (pkgPath.startsWith("lucide-react/")) {
            return "vendor-icons";
          }
          return undefined;
        },
      },
    },
  },
});
