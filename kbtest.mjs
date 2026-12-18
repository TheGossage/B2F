// Tests the knowledge-base search directly, with the free /unstructured-data/search call (no chat credits).
//   node kbtest.mjs              searches your current knowledge base three ways
//   node kbtest.mjs --formats    also uploads the pages in two other layouts to a temporary knowledge base,
//                                searches each, reports which one finds the pages, then deletes the temporary one
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { labs, dataOf, ROOT } from "./lib/labs.mjs";

const KB = process.env.LABS_KB_ID;
const QUESTIONS = ["What is Branded to Film building in Kingston?", "studio", "Doom Boogie"];

async function search(kb, query, mode) {
  const res = await labs("POST", "/unstructured-data/search", { knowledgeBaseId: kb, query, searchMode: mode, limit: 3 });
  if (!res.ok) return { hits: -1, top: "" };
  const d = (await res.json()).data ?? {};
  const r = d.results ?? [];
  const first = r[0] ?? {};
  return { hits: d.hitCount ?? r.length, top: JSON.stringify(first).slice(0, 220), fields: Object.keys(d.availableFilters ?? {}) };
}

async function report(label, kb) {
  console.log(`\n== ${label}`);
  for (const q of QUESTIONS) for (const mode of ["hybrid", "keyword"]) {
    const s = await search(kb, q, mode);
    console.log(`  [${mode}] "${q}" -> ${s.hits} hit(s)${s.fields?.length ? `  fields: ${s.fields.join(",")}` : ""}${s.top && s.hits > 0 ? `\n      top: ${s.top}` : ""}`);
  }
}

async function upload(kb, name, type, data) {
  const form = new FormData();
  form.append("file", new Blob([data], { type }), name);
  const doc = await dataOf(labs("POST", `/unstructured-data/knowledge-bases/${kb}/documents`, form), `Could not upload ${name}`);
  const id = doc.id || doc.documentId;
  for (let t = 0; t < 120; t++) {
    const s = await dataOf(labs("GET", `/unstructured-data/knowledge-bases/${kb}/documents/${id}`), "Could not read the document");
    if (s.status === "ready") return id;
    if (s.status === "failed") { console.log(`  ${name}: indexing failed: ${s.error ?? ""}`); return null; }
    await new Promise((r) => setTimeout(r, 5000));
  }
  return null;
}

if (KB) await report(`current knowledge base ${KB}`, KB);

if (process.argv.includes("--formats")) {
  // Read the rows setup wrote.
  const csv = readFileSync(join(ROOT, "out", "site-pages.csv"), "utf8");
  const rows = [];
  for (const m of csv.slice(csv.indexOf("\n") + 1).matchAll(/"((?:[^"]|"")*)","((?:[^"]|"")*)","((?:[^"]|"")*)"/g)) {
    rows.push(m.slice(1, 4).map((s) => s.replace(/""/g, '"')));
  }
  const cell = (s) => `"${s.replace(/"/g, '""')}"`;
  // A: the columns the search shows in its own example (title, description), plus page.
  const a = "page,title,description\n" + rows.map(([p, t, x]) => [p, t, x].map(cell).join(",")).join("\n") + "\n";
  // B: plain text, one section per page.
  const b = rows.map(([p, t, x]) => `${t}\nPage: ${p}\n\n${x}\n`).join("\n---\n\n");

  for (const [label, name, type, data] of [["A: CSV with a description column", "site-pages.csv", "text/csv", a], ["B: plain text", "site-pages.txt", "text/plain", b]]) {
    const tmp = (await dataOf(labs("POST", "/unstructured-data/knowledge-bases", { name: `B2F test ${label.slice(0, 1)}` }), "Could not create a test knowledge base")).id;
    try {
      if (await upload(tmp, name, type, data)) await report(label, tmp);
    } finally {
      await labs("DELETE", `/unstructured-data/knowledge-bases/${tmp}`);
    }
  }
}
