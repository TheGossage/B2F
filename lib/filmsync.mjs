// Keeps the film catalogue current from Wikidata (CC0 data; https://www.wikidata.org).
//   1. One SPARQL query per scope lists the titles in scope, with when each was last edited.
//   2. Titles that are new or edited since the last run are read with wbgetentities, 40 at a time.
//   3. Names for new people, genres and places are read in batches; titles that left the scope are dropped.
// It runs once a day from the server (see schedule()), from "Sync now" in /admin/films, or by hand:
//   node lib/filmsync.mjs            (only what changed)
//   node lib/filmsync.mjs --full     (read every title again)
// It is polite to Wikidata: one request at a time, a named User-Agent, and it waits when asked to (429/503).
import { DATA_DIR as _DATA_DIR } from "./paths.mjs";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "./labs.mjs";
import { catalog, saveCatalog, settings, kingstonTitles } from "./films.mjs";

export const SPARQL = process.env.WIKIDATA_SPARQL_URL || "https://query.wikidata.org/sparql";
export const API = process.env.WIKIDATA_API_URL || "https://www.wikidata.org/w/api.php";
const UA = `BrandedToFilmCatalogue/1.0 (${process.env.SITE_URL || "https://www.brandedtofilm.com"}/films; info@brandedtofilm.com) node`;
const STATE = join(_DATA_DIR, "film-sync.json");
const ONTARIO = "Q1904", CANADA = "Q16";

// Wikidata classes for each kind of title, and the properties read for each role.
const KIND_TYPES = {
  film: ["Q11424", "Q24869", "Q202866"], // film, feature film, animated film
  "tv-film": ["Q506240"],
  series: ["Q5398426", "Q1259759", "Q526877", "Q117467246"], // TV series, miniseries, web series, animated TV series
  documentary: ["Q93204"],
  short: ["Q24862"],
};
export const TYPE_KIND = Object.fromEntries(Object.entries(KIND_TYPES).flatMap(([k, qs]) => qs.map((q) => [q, k])));
const ROLE_PROPS = { P57: "director", P58: "writer", P1431: "executive-producer", P162: "producer", P161: "cast", P344: "cinematographer", P1040: "editor", P86: "composer", P2554: "production-designer", P2515: "costume-designer", P4608: "makeup-hair" };
const MAX_PER_ROLE = { cast: 40, producer: 12 };

export function syncState() { try { return existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {}; } catch { return {}; } }
const setState = (s) => writeFileSync(STATE, JSON.stringify({ ...syncState(), ...s }, null, 2) + "\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const qid = (uri) => String(uri).split("/").pop();

export async function request(url, init = {}, label = "Wikidata") {
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { ...init, headers: { "User-Agent": UA, Accept: "application/json", ...(init.headers || {}) }, signal: AbortSignal.timeout(120_000) });
    } catch (e) {
      if (attempt >= 4) throw new Error(`${label} could not be reached (${e.cause?.code || e.name}).`);
      await sleep(5000 * attempt); continue;
    }
    if (res.ok) return res.json();
    if ([429, 500, 502, 503, 504].includes(res.status) && attempt < 5) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || 10_000 * attempt;
      await sleep(Math.min(wait, 120_000)); continue;
    }
    throw new Error(`${label} answered ${res.status}${res.status === 400 ? " (query refused)" : res.status === 403 ? " (blocked; check the User-Agent)" : ""}.`);
  }
}
async function sparql(query) {
  const body = new URLSearchParams({ query, format: "json" });
  const j = await request(SPARQL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/sparql-results+json" }, body }, "Wikidata Query Service");
  return j.results?.bindings || [];
}

// ---- 1. what is in scope ----
function scopeQueries(s) {
  const types = s.kinds.flatMap((k) => KIND_TYPES[k] || []).map((q) => "wd:" + q).join(" ");
  const out = [];
  if (s.ontario) out.push(["ontario", `SELECT DISTINCT ?film ?mod WHERE {
  ?film wdt:P915 ?loc .
  ?loc wdt:P131* wd:${ONTARIO} . hint:Prior hint:gearing "forward" .
  VALUES ?type { ${types} }
  ?film wdt:P31 ?type ; schema:dateModified ?mod .
}`]);
  if (s.canada) out.push(["canada", `SELECT DISTINCT ?film ?mod WHERE {
  VALUES ?type { ${types} }
  ?film wdt:P495 wd:${CANADA} ; wdt:P31 ?type ; schema:dateModified ?mod .
  OPTIONAL { ?film wdt:P577 ?pub } OPTIONAL { ?film wdt:P580 ?start }
  FILTER(COALESCE(?pub, ?start, "1800-01-01T00:00:00Z"^^xsd:dateTime) >= "${s.canadaFrom}-01-01T00:00:00Z"^^xsd:dateTime)
}`]);
  const kq = kingstonTitles().filter((k) => k.published && k.wikidata).map((k) => k.wikidata);
  if (kq.length) out.push(["kingston", `SELECT ?film ?mod WHERE { VALUES ?film { ${kq.map((q) => "wd:" + q).join(" ")} } ?film schema:dateModified ?mod . }`]);
  if (s.extra.length) out.push(["extra", `SELECT ?film ?mod WHERE { VALUES ?film { ${s.extra.map((q) => "wd:" + q).join(" ")} } ?film schema:dateModified ?mod . }`]);
  return out;
}

// ---- 2. reading titles ----
const vals = (claims, p) => (claims?.[p] || []).filter((c) => c.rank !== "deprecated" && c.mainsnak?.snaktype === "value").sort((a, b) => (b.rank === "preferred") - (a.rank === "preferred"));
const items = (claims, p) => vals(claims, p).map((c) => c.mainsnak.datavalue.value.id).filter(Boolean);
export function parseEntity(e, scopes, mod) {
  const c = e.claims || {};
  // Wikidata now often keeps a title only as a "mul" (all languages) label, with no separate English one.
  const title = e.labels?.en?.value || e.labels?.mul?.value || vals(c, "P1476").find((x) => x.mainsnak.datavalue.value.language === "en")?.mainsnak.datavalue.value.text || e.labels?.fr?.value || "";
  const times = [...vals(c, "P577"), ...vals(c, "P580")].map((x) => x.mainsnak.datavalue.value.time).filter(Boolean);
  const first = times.map((t) => t.replace(/^\+/, "")).sort()[0] || "";
  const kinds = items(c, "P31").map((q) => TYPE_KIND[q]).filter(Boolean);
  const kind = ["series", "tv-film", "documentary", "short", "film"].find((k) => kinds.includes(k)) || "film";
  const dur = vals(c, "P2047")[0]?.mainsnak.datavalue.value;
  const runtime = dur ? Math.round(Number(dur.amount) * (dur.unit.endsWith("/Q25235") ? 60 : 1)) || null : null;
  const credits = [];
  for (const [p, role] of Object.entries(ROLE_PROPS)) {
    for (const cl of vals(c, p).slice(0, MAX_PER_ROLE[role] || 20)) {
      const who = cl.mainsnak.datavalue.value.id; if (!who) continue;
      let character = "";
      if (role === "cast") {
        const name = cl.qualifiers?.P4633?.[0]?.datavalue?.value; const item = cl.qualifiers?.P453?.[0]?.datavalue?.value?.id;
        character = typeof name === "string" ? name.slice(0, 120) : item || "";
      }
      credits.push(character ? [who, role, character] : [who, role]);
    }
  }
  return {
    title, description: e.descriptions?.en?.value || "", kind,
    year: first ? Number(first.slice(0, 4)) || null : null, date: /^\d{4}-\d\d-\d\d/.test(first) && !first.includes("-00") ? first.slice(0, 10) : null,
    runtime, imdb: vals(c, "P345").map((x) => x.mainsnak.datavalue.value).find((v) => /^tt\d+$/.test(v)) || "",
    enwiki: e.sitelinks?.enwiki?.title || "",
    genres: items(c, "P136").slice(0, 6), countries: items(c, "P495").slice(0, 4), filmedIn: items(c, "P915").slice(0, 12),
    credits, scopes, modified: mod,
  };
}
async function readTitles(ids, onBatch) {
  const out = {};
  for (let i = 0; i < ids.length; i += 40) {
    const batch = ids.slice(i, i + 40);
    const url = `${API}?action=wbgetentities&format=json&ids=${batch.join("|")}&props=labels|descriptions|claims|sitelinks&languages=en|mul|fr&sitefilter=enwiki&maxlag=5`;
    const j = await request(url, {}, "Wikidata");
    if (j.error?.code === "maxlag") { await sleep(10_000); i -= 40; continue; }
    for (const [q, e] of Object.entries(j.entities || {})) if (!e.missing) out[q] = e;
    onBatch(Math.min(i + 40, ids.length));
    await sleep(250);
  }
  return out;
}

// ---- 3. names for people, genres, places and characters ----
export async function readLabels(ids, onBatch) {
  const out = {};
  for (let i = 0; i < ids.length; i += 300) {
    const batch = ids.slice(i, i + 300);
    const rows = await sparql(`SELECT ?i ?en ?mul ?fr ?d ?imdb WHERE {
  VALUES ?i { ${batch.map((q) => "wd:" + q).join(" ")} }
  OPTIONAL { ?i rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?i rdfs:label ?mul FILTER(LANG(?mul) = "mul") }
  OPTIONAL { ?i rdfs:label ?fr FILTER(LANG(?fr) = "fr") }
  OPTIONAL { ?i schema:description ?d FILTER(LANG(?d) = "en") }
  OPTIONAL { ?i wdt:P345 ?imdb }
}`);
    for (const r of rows) {
      const q = qid(r.i.value); const cur = out[q] || {};
      out[q] = { l: cur.l || r.en?.value || r.mul?.value || r.fr?.value || "", ...(cur.d || r.d ? { d: cur.d || r.d.value } : {}), ...(cur.imdb || (r.imdb && /^nm\d+$/.test(r.imdb.value)) ? { imdb: cur.imdb || r.imdb.value } : {}) };
    }
    onBatch(Math.min(i + 300, ids.length));
    await sleep(250);
  }
  return out;
}

let running = null;
/** Runs one sync (only one at a time). `full` reads every title again. Resolves to the summary. */
export function syncFilms({ full = false, log = () => {} } = {}) {
  if (running) return running;
  running = (async () => {
    const s = settings();
    const started = Date.now();
    setState({ status: "listing", startedAt: new Date(started).toISOString(), error: null, progress: "Listing titles in scope" });
    try {
      // 1. titles in scope
      const inScope = new Map(); // Q -> { mod, scopes }
      for (const [scope, q] of scopeQueries(s)) {
        log(`listing: ${scope}`);
        const rows = await sparql(q);
        for (const r of rows) {
          const id = qid(r.film.value); const cur = inScope.get(id) || { mod: "", scopes: [] };
          if (!cur.scopes.includes(scope)) cur.scopes.push(scope);
          if (r.mod?.value > cur.mod) cur.mod = r.mod.value;
          inScope.set(id, cur);
        }
        log(`  ${rows.length} rows, ${inScope.size} titles so far`);
        await sleep(500);
      }
      if (!inScope.size && scopeQueries(s).length) throw new Error("Wikidata returned no titles; nothing was changed.");
      let ids = [...inScope.keys()];
      if (ids.length > s.maxTitles) ids = ids.sort((a, b) => (inScope.get(b).scopes.includes("kingston") - inScope.get(a).scopes.includes("kingston")) || (inScope.get(b).scopes.includes("ontario") - inScope.get(a).scopes.includes("ontario")) || inScope.get(b).mod.localeCompare(inScope.get(a).mod)).slice(0, s.maxTitles);
      const keep = new Set(ids);

      // 2. new or edited titles
      const c = catalog();
      const films = { ...c.films };
      let removed = 0;
      for (const q of Object.keys(films)) if (!keep.has(q) && !(films[q].scopes || []).includes("lookup")) { delete films[q]; removed++; } // titles looked up by visitors stay
      const changed = ids.filter((q) => full || !films[q] || films[q].modified !== inScope.get(q).mod);
      const fresh = changed.filter((q) => !films[q]).length;
      setState({ status: "reading", progress: `Reading ${changed.length} new or edited titles` });
      log(`reading ${changed.length} titles (${fresh} new)`);
      const entities = await readTitles(changed, (n) => setState({ progress: `Reading titles: ${n} of ${changed.length}` }));
      for (const q of changed) {
        if (entities[q]) films[q] = parseEntity(entities[q], [...new Set([...inScope.get(q).scopes, ...((films[q]?.scopes || []).includes("lookup") ? ["lookup"] : [])])], inScope.get(q).mod);
        else if (films[q]) films[q].scopes = inScope.get(q).scopes;
      }
      for (const q of ids) if (films[q]) films[q].scopes = [...new Set([...inScope.get(q).scopes, ...((films[q].scopes || []).includes("lookup") ? ["lookup"] : [])])];

      // 3. labels for anything new
      const needed = new Set();
      for (const f of Object.values(films)) {
        for (const [p, , ch] of f.credits) { needed.add(p); if (ch && /^Q\d+$/.test(ch)) needed.add(ch); }
        [...f.genres, ...f.countries, ...f.filmedIn].forEach((q) => needed.add(q));
      }
      const labels = {};
      for (const q of needed) if (c.labels[q] && !full) labels[q] = c.labels[q];
      const missing = [...needed].filter((q) => !labels[q]);
      setState({ status: "labels", progress: `Reading ${missing.length} names` });
      log(`reading ${missing.length} names`);
      Object.assign(labels, await readLabels(missing, (n) => setState({ progress: `Reading names: ${n} of ${missing.length}` })));

      saveCatalog({ films, labels });
      const summary = { status: "done", finishedAt: new Date().toISOString(), lastSuccess: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 1000),
        total: Object.keys(films).length, added: fresh, updated: changed.length - fresh, removed, people: Object.keys(labels).length, progress: "", full };
      setState(summary);
      log(`done: ${summary.total} titles (${fresh} new, ${summary.updated} updated, ${removed} removed) in ${summary.seconds}s`);
      return summary;
    } catch (e) {
      setState({ status: "error", error: e.message, finishedAt: new Date().toISOString(), progress: "" });
      throw e;
    } finally { running = null; }
  })();
  return running;
}
export const isRunning = () => Boolean(running);

/** Daily timer: runs at settings().hour local time; catches up at start if the last run is over a day old. */
let timer = null;
export function schedule(log = console.log) {
  clearTimeout(timer);
  const s = settings();
  if (!s.enabled) { setState({ nextRun: null }); return; }
  const now = new Date(), next = new Date(now);
  next.setHours(s.hour, 7, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  const last = Date.parse(syncState().lastSuccess || 0);
  const overdue = !last || Date.now() - last > 26 * 3600_000;
  const at = overdue ? new Date(Date.now() + 90_000) : next; // first run (or a missed day) shortly after the server starts
  setState({ nextRun: at.toISOString() });
  timer = setTimeout(async () => {
    try { await syncFilms({ log: (m) => log(`[films] ${m}`) }); } catch (e) { log(`[films] sync failed: ${e.message}`); }
    schedule(log);
  }, at - Date.now());
  timer.unref?.();
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  syncFilms({ full: process.argv.includes("--full"), log: (m) => console.log(m) })
    .then(() => process.exit(0), (e) => { console.error("Sync failed:", e.message); process.exit(1); });
}
