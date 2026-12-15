// Checks the pure URL-slug and circular-search helpers against the
// ux-enhancements Phase 1 acceptance cases.
//
//   node scripts/check_ux_phase1.mjs
//
// The helpers are TypeScript under src/, so this bundles them on the fly with
// the esbuild that ships with Vite (no extra dependency).
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = await build({
  stdin: {
    contents: `
      export * from "./src/lib/upi/slugs.ts";
      export * from "./src/lib/upi/circularSearchQuery.ts";
      export * from "./src/lib/upi/circularTopics.ts";
    `,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const mod = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);

let fail = 0;
function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) {
    fail++;
    console.error(`FAIL ${label}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  }
}

// ── Search normalization (spec 7a acceptance) ──
for (const q of ["163", "OC-163", "oc163", "OC 163", "oc 163", "OC No. 163"]) {
  const parsed = mod.classifySearch(q);
  eq(`classify ${q}`, parsed, { mode: "oc_number", base: "OC 163", full: null });
  eq(`normalized ${q}`, mod.normalizedQuery(parsed), "OC 163");
}
eq("classify 100a", mod.classifySearch("100a"), {
  mode: "oc_number",
  base: "OC 100",
  full: "OC 100A",
});
eq("classify Mcc", mod.classifySearch(" Mcc "), { mode: "keyword", term: "Mcc" });
eq("normalized keyword", mod.normalizedQuery(mod.classifySearch("Credit  Line")), "credit line");

// "100" → 100, 100A, 100B with the exact match first, whatever the DB order
const series = [{ oc_number: "OC 100B" }, { oc_number: "OC 100" }, { oc_number: "OC 100A" }];
eq(
  "sort 100",
  mod.sortForQuery(series, mod.classifySearch("100")).map((r) => r.oc_number),
  ["OC 100", "OC 100A", "OC 100B"],
);
eq("sort 100b", mod.sortForQuery(series, mod.classifySearch("oc-100b"))[0].oc_number, "OC 100B");
eq("keyword order kept", mod.sortForQuery(series, mod.classifySearch("mcc")), series);

// ── Circular slugs + legacy redirects ──
eq("slug OC 163", mod.circularSlug("OC 163"), "oc-163");
eq("slug OC 100A", mod.circularSlug("OC 100A"), "oc-100a");
eq("slug id", mod.circularSlug("id-42"), "id-42");
for (const legacy of ["OC%2520163", "OC%20163", "OC 163", "OC-163", "oc-163"]) {
  eq(`canonical circ ${legacy}`, mod.canonicalCircularSlug(legacy), "oc-163");
}
eq("canonical circ junk", mod.canonicalCircularSlug("hello"), null);
eq("key oc-100a", mod.circularKeyFromSlug("oc-100a"), "OC 100A");
eq("key id-42", mod.circularKeyFromSlug("id-42"), "id-42");
eq("key junk", mod.circularKeyFromSlug("hello"), null);

// ── App slugs + legacy redirects ──
eq("app slug", mod.appSlug("Airtel Payments Bank"), "airtel-payments-bank");
eq("app &", mod.appSlug("J&K Bank"), "j-and-k-bank");
eq("app dot", mod.appSlug("super.money"), "super-money");
eq("app #", mod.appSlug("Scapia #"), "scapia");
for (const legacy of [
  "Airtel%2520Payments%2520Bank",
  "Airtel%20Payments%20Bank",
  "Airtel Payments Bank",
]) {
  eq(`canonical app ${legacy}`, mod.canonicalAppSlug(legacy), "airtel-payments-bank");
}
eq("canonical app stray %", mod.canonicalAppSlug("100%25 Pay"), "100-pay");
const index = mod.buildAppSlugIndex(["PhonePe", "J&K Bank"]);
eq("index lookup", index.get("j-and-k-bank"), "J&K Bank");

// Phase 3: circular topics + reference matching.
eq("topic count", mod.CIRCULAR_TOPICS.length <= 8, true);
eq("topic for category", mod.topicForCategory("mandates/autopay")?.id, "autopay");
eq("unmapped category", mod.topicForCategory("onboarding"), null);
eq("topic by id", mod.topicById("limits")?.label, "Limits");
eq("bad topic id", mod.topicById("nope"), null);
for (const [ref, want] of [
  ["OC 149", "OC 149"],
  ["oc-149a", "OC 149A"],
  ["OC149", "OC 149"],
  ["NPCI/UPI/OC-99/2020-21", null],
]) {
  eq(`normalizeOcRef ${ref}`, mod.normalizeOcRef(ref), want);
}

console.log(fail ? `${fail} failure(s)` : "all UX helper checks OK");
process.exit(fail ? 1 : 0);
