/**
 * Renders every public page to static HTML in dist-static/, so crawlers, AI
 * assistants and link previews get a 200 with real content. Runs after the
 * client build, as part of `npm run build:static`.
 *
 * Also writes sitemap.xml. Exits non-zero, which stops the deploy, if any page is
 * incomplete: better to keep the last good site than to publish blank pages.
 *
 * Needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, like the client build.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "dist-static");
// Inside node_modules so the bundle can resolve the packages it leaves external.
const SSR_OUT = path.join(ROOT, "node_modules/.prerender");
const CONCURRENCY = 8;

const escapeHtml = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function headHtml(tags) {
  return tags
    .map(({ tag, attrs, text }) => {
      const a = Object.entries(attrs)
        .map(([k, v]) => ` ${k}="${escapeHtml(v)}"`)
        .join("");
      return tag === "title"
        ? `<title data-static-head>${escapeHtml(text)}</title>`
        : `<${tag} data-static-head${a} />`;
    })
    .join("\n    ");
}

/** "/" → index.html; "/dashboard/data" → dashboard/data.html (no trailing-slash redirect). */
const fileFor = (p) => path.join(OUT, p === "/" ? "index.html" : `${p.slice(1)}.html`);

function checkPage({ html, head, problems }) {
  const found = [...problems];
  const h1s = html.match(/<h1[\s>]/g)?.length ?? 0;
  if (h1s !== 1) found.push(`expected one <h1>, found ${h1s}`);
  if (!head.some((t) => t.tag === "title" && t.text)) found.push("no title");
  if (!head.some((t) => t.attrs.name === "description" && t.attrs.content)) {
    found.push("no description");
  }
  if (head.filter((t) => t.attrs.rel === "canonical").length !== 1) found.push("no canonical");
  if (html.includes("Loading…")) found.push("still shows a loading state");
  return found;
}

async function main() {
  await build({
    configFile: false,
    root: ROOT,
    logLevel: "warn",
    plugins: [react(), tsConfigPaths()],
    base: process.env.VITE_BASE_PATH ?? "/",
    define: { "import.meta.env.VITE_STATIC_BUILD": "true" },
    build: {
      ssr: path.join(ROOT, "src/prerender-entry.tsx"),
      outDir: SSR_OUT,
      emptyOutDir: true,
      copyPublicDir: false,
    },
  });

  const app = await import(pathToFileURL(path.join(SSR_OUT, "prerender-entry.js")).href);
  const qc = app.createQueryClient();

  const template = readFileSync(path.join(OUT, "index.html"), "utf8");
  const bare = template.replace(
    /[ \t]*<(title|meta|link) data-static-head[^>]*>(?:[^<]*<\/title>)?\n/g,
    "",
  );
  if (bare.includes("data-static-head>") || !bare.includes('<div id="root"></div>')) {
    throw new Error("index.html doesn't have the expected static head tags and empty #root");
  }

  const pages = await app.listPages(qc);
  const failures = [];
  const titles = new Map();
  let next = 0;

  async function worker() {
    while (next < pages.length) {
      const page = pages[next++];
      const result = await app.renderPage(qc, page.path);
      const problems = checkPage(result);
      if (problems.length) failures.push(`${page.path}: ${problems.join("; ")}`);

      const title = result.head.find((t) => t.tag === "title")?.text;
      if (page.inSitemap) titles.set(title, [...(titles.get(title) ?? []), page.path]);

      const file = fileFor(page.path);
      mkdirSync(path.dirname(file), { recursive: true });
      // Replacer functions: page text can contain "$&"-style patterns.
      writeFileSync(
        file,
        bare
          .replace("<html ", () => "<html data-prerendered ")
          .replace("</head>", () => `  ${headHtml(result.head)}\n  </head>`)
          .replace('<div id="root"></div>', () => `<div id="root">${result.html}</div>`),
      );
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  for (const [title, paths] of titles) {
    if (paths.length > 1) console.warn(`[prerender] shared title "${title}": ${paths.join(", ")}`);
  }
  if (failures.length) {
    throw new Error(
      `${failures.length} page(s) incomplete:\n  ${failures.slice(0, 20).join("\n  ")}`,
    );
  }

  const urls = pages.filter((p) => p.inSitemap).map((p) => `${app.SITE_ORIGIN}${p.path}`);
  writeFileSync(
    path.join(OUT, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map((u) => `  <url><loc>${escapeHtml(u)}</loc></url>`)
      .join("\n")}\n</urlset>\n`,
  );
  console.log(`[prerender] ${pages.length} pages, ${urls.length} in sitemap.xml`);
}

try {
  await main();
  process.exitCode = 0;
} catch (err) {
  console.error("[prerender] FAILED:", err);
  process.exitCode = 1;
} finally {
  rmSync(SSR_OUT, { recursive: true, force: true });
}
// The Supabase client can keep the event loop alive.
process.exit();
