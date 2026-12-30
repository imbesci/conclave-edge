/** Bundles each library in `libs.mjs` into one file next to the edge's code. Only `pnpm build` here changes those files. */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

import libs from "./libs.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "../services/edge-api/src/edge_api/page_libs");
mkdirSync(out, { recursive: true });
const info = (name) => JSON.parse(readFileSync(join(here, "node_modules", name, "package.json"), "utf8"));
const licence = (name) => {
  const dir = join(here, "node_modules", name);
  const file = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
  return file ? readFileSync(join(dir, file), "utf8").trim() : `Licence: ${info(name).license}`;
};

/** KaTeX's style sheet with its fonts in it. */
const katexCss = {
  name: "katex-css",
  setup(b) {
    b.onResolve({ filter: /^katex-css$/ }, () => ({ path: "katex-css", namespace: "katex-css" }));
    b.onLoad({ filter: /.*/, namespace: "katex-css" }, () => {
      const dist = join(here, "node_modules/katex/dist");
      const css = readFileSync(join(dist, "katex.min.css"), "utf8")
        .replace(/,url\([^)]*\.(?:woff|ttf)\) format\("[a-z]+"\)/g, "")
        .replace(/url\((fonts\/[^)]+\.woff2)\)/g, (_, f) => `url(data:font/woff2;base64,${readFileSync(join(dist, f)).toString("base64")})`);
      return { contents: css, loader: "text" };
    });
  },
};

const indexFile = join(out, "index.json");
const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, "utf8")) : {};
for (const [name, lib] of Object.entries(libs)) {
  const { version } = info(lib.package);
  const id = `${name}@${version}`;
  const { outputFiles } = await build({
    stdin: { contents: lib.code, resolveDir: here, loader: "js" },
    bundle: true,
    write: false,
    minify: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    charset: "ascii",
    legalComments: "none",
    define: { "process.env.NODE_ENV": '"production"', "import.meta.url": '"https://page.invalid/"' },
    plugins: [katexCss],
    logLevel: "error",
  });
  // It is put into a page between script tags, so nothing in it may end them.
  const code = outputFiles[0].text.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "\\x3C!--").trimEnd();
  const sha256 = createHash("sha256").update(code).digest("hex");
  if (index[id] && index[id].sha256 !== sha256) throw new Error(`${id} is in use by pages already and can't change. Upgrade its version.`);
  index[id] = { globals: lib.globals, bytes: Buffer.byteLength(code), sha256 };
  writeFileSync(join(out, `${id}.js`), code);
  writeFileSync(join(out, `${id}.LICENSE.txt`), [lib.package, ...(lib.with ?? [])].map((p) => `${p} ${info(p).version}\n\n${licence(p)}`).join("\n\n---\n\n") + "\n");
  console.log(id, `${Math.round(index[id].bytes / 1000)} KB`);
}
writeFileSync(indexFile, `${JSON.stringify(index, null, 2)}\n`);
