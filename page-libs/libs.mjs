/**
 * The libraries a published page can use. `globals` is what each one puts on `window`; `package` is where its version comes
 * from. A page names a library with its version, so an upgrade adds a file and the pages made before keep the old one.
 */
export default {
  three: { package: "three", globals: ["THREE"], code: `
    import * as THREE from "three";
    import { OrbitControls } from "three/addons/controls/OrbitControls.js";
    import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
    import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
    window.THREE = { ...THREE, OrbitControls, GLTFLoader, CSS2DObject, CSS2DRenderer };` },
  // Its worker runs on the page itself, as a sealed page can't start one.
  pdfjs: { package: "pdfjs-dist", globals: ["pdfjsLib"], code: `
    import * as pdfjsLib from "pdfjs-dist/build/pdf.min.mjs";
    import * as worker from "pdfjs-dist/build/pdf.worker.min.mjs";
    globalThis.pdfjsWorker = worker;
    window.pdfjsLib = pdfjsLib;` },
  // Its own csvParse and tsvParse build a function from text, which a sealed page may not.
  d3: { package: "d3", globals: ["d3"], code: `
    import * as d3 from "d3";
    const parse = (parseRows) => (text, row = (d) => d) => {
      const [columns = [], ...rows] = parseRows(text);
      const out = rows.map((r, i) => row(Object.fromEntries(columns.map((c, n) => [c, r[n] ?? ""])), i, columns)).filter((d) => d != null);
      return Object.assign(out, { columns });
    };
    window.d3 = { ...d3, csvParse: parse(d3.csvParseRows), tsvParse: parse(d3.tsvParseRows) };` },
  chart: { package: "chart.js", globals: ["Chart"], code: `import Chart from "chart.js/auto"; window.Chart = Chart;` },
  echarts: { package: "echarts", globals: ["echarts"], code: `import * as echarts from "echarts"; window.echarts = echarts;` },
  react: { package: "react", with: ["react-dom", "htm"], globals: ["React", "ReactDOM", "html"], code: `
    import * as React from "react";
    import { createPortal, flushSync } from "react-dom";
    import { createRoot } from "react-dom/client";
    import htm from "htm";
    window.React = React;
    window.ReactDOM = { createRoot, createPortal, flushSync };
    window.html = htm.bind(React.createElement);` },
  tailwind: { package: "@tailwindcss/browser", globals: [], code: `import "@tailwindcss/browser";` },
  mermaid: { package: "mermaid", globals: ["mermaid"], code: `import mermaid from "mermaid"; window.mermaid = mermaid;` },
  katex: { package: "katex", globals: ["katex", "renderMathInElement"], code: `
    import katex from "katex";
    import renderMathInElement from "katex/contrib/auto-render";
    import css from "katex-css";
    document.head.append(Object.assign(document.createElement("style"), { textContent: css }));
    Object.assign(window, { katex, renderMathInElement });` },
  markdown: { package: "marked", with: ["dompurify"], globals: ["marked", "DOMPurify"], code: `
    import * as marked from "marked";
    import DOMPurify from "dompurify";
    Object.assign(window, { marked, DOMPurify });` },
  papaparse: { package: "papaparse", globals: ["Papa"], code: `import Papa from "papaparse"; window.Papa = Papa;` },
  xlsx: { package: "xlsx", globals: ["XLSX"], code: `import * as XLSX from "xlsx"; window.XLSX = XLSX;` },
  dayjs: { package: "dayjs", globals: ["dayjs"], code: `
    import dayjs from "dayjs";
    import relativeTime from "dayjs/plugin/relativeTime";
    import utc from "dayjs/plugin/utc";
    import quarterOfYear from "dayjs/plugin/quarterOfYear";
    [relativeTime, utc, quarterOfYear].forEach((p) => dayjs.extend(p));
    window.dayjs = dayjs;` },
  sortable: { package: "sortablejs", globals: ["Sortable"], code: `import Sortable from "sortablejs"; window.Sortable = Sortable;` },
  lucide: { package: "lucide", globals: ["lucide"], code: `import * as lucide from "lucide"; window.lucide = { ...lucide, createIcons: (o = {}) => lucide.createIcons({ icons: lucide.icons, ...o }) };` },
};
