// Sends the published locations to the assistant's Rezolve Labs knowledge base.
// Uploads kingston-locations.csv next to the site pages, waits until it is searchable,
// then removes the previous copy, so the assistant never answers from a half-loaded list.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { labs, dataOf } from "./labs.mjs";
import { load, feedCsv, DATA_DIR } from "./locations.mjs";

export const FEED_NAME = "kingston-locations.csv";
const STATE = join(DATA_DIR, "sync-state.json");

export function syncState() {
  try { return existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {}; } catch { return {}; }
}
const setState = (s) => writeFileSync(STATE, JSON.stringify({ ...syncState(), ...s }, null, 2) + "\n");

let running = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const docsOf = (d) => (Array.isArray(d) ? d : d.items || d.documents || []);

export function syncLocations() {
  if (running) return running;                     // one sync at a time
  running = (async () => {
    const kb = process.env.LABS_KB_ID;
    if (!kb) throw new Error("LABS_KB_ID is not set. Run setup first.");
    const list = load();
    const csv = feedCsv(list);
    const count = list.filter((l) => l.published).length;
    setState({ status: "uploading", startedAt: new Date().toISOString(), error: null });

    const before = docsOf(await dataOf(labs("GET", `/unstructured-data/knowledge-bases/${kb}/documents?pageSize=100`), "Could not list documents"));
    const form = new FormData();
    form.append("file", new Blob([csv], { type: "text/csv" }), FEED_NAME);
    const doc = await dataOf(labs("POST", `/unstructured-data/knowledge-bases/${kb}/documents`, form), "Could not upload the locations");
    const docId = doc.id || doc.documentId;

    setState({ status: "indexing" });
    const started = Date.now();
    for (;;) {
      const s = await dataOf(labs("GET", `/unstructured-data/knowledge-bases/${kb}/documents/${docId}`), "Could not read the document");
      if (s.status === "ready") break;
      if (s.status === "failed") throw new Error(`Indexing failed: ${s.error ?? "no reason given"}. The previous locations are kept.`);
      if (Date.now() - started > 10 * 60_000) throw new Error("Still indexing after 10 minutes. The previous locations are kept.");
      await sleep(5000);
    }
    // "ready" can come slightly before search finds it: wait for a free search to see it.
    const probe = list.find((l) => l.published)?.name || "Kingston";
    for (let t = 0; t < 24; t++) {
      const r = await labs("POST", "/unstructured-data/search", { knowledgeBaseId: kb, query: probe, limit: 1, documentIds: [docId] });
      if (r.ok && ((await r.json()).data?.hitCount ?? 0) > 0) break;
      await sleep(5000);
    }
    // Remove only older copies of the locations feed, never the site pages.
    const old = before.filter((d) => (d.name || d.filename) === FEED_NAME && (d.id || d.documentId) !== docId);
    for (const d of old) await labs("DELETE", `/unstructured-data/knowledge-bases/${kb}/documents/${d.id || d.documentId}`);

    const result = { status: "done", finishedAt: new Date().toISOString(), docId, count, bytes: Buffer.byteLength(csv), error: null };
    setState(result);
    return result;
  })().catch((err) => {
    setState({ status: "error", error: err.message, finishedAt: new Date().toISOString() });
    throw err;
  }).finally(() => { running = null; });
  return running;
}

// Auto-sync a few minutes after the last admin change, so a burst of edits makes one upload.
let timer = null;
export function scheduleSync(delayMs = Number(process.env.LOCATIONS_SYNC_DELAY_MS || 3 * 60_000)) {
  if (process.env.LOCATIONS_AUTOSYNC === "0") return;
  clearTimeout(timer);
  setState({ pending: true, pendingSince: new Date().toISOString() });
  timer = setTimeout(() => {
    setState({ pending: false });
    syncLocations().catch((e) => console.error("[locations sync]", e.message));
  }, delayMs);
  timer.unref?.();
}

// CLI: node lib/locsync.mjs
if (import.meta.url === `file://${process.argv[1]}`) {
  syncLocations().then((r) => console.log(`synced ${r.count} locations (${r.bytes} bytes) as document ${r.docId}`))
    .catch((e) => { console.error(e.message); process.exit(1); });
}
