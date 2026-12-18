// Any film, on demand. The daily update keeps Ontario and Canadian titles; anything else a visitor asks about
// (in the concierge or the /films search) is looked up on Wikidata when asked, then kept in the catalogue
// with the scope "lookup", so it has its own /films page from then on.
import { catalog, saveCatalog, titleDetail, personDetail } from "./films.mjs";
import { API, SPARQL, TYPE_KIND, parseEntity, readLabels } from "./filmsync.mjs";

const UA = `BrandedToFilmCatalogue/1.0 (${process.env.SITE_URL || "https://www.brandedtofilm.com"}/films; info@brandedtofilm.com) node`;
const EXTRA_TYPES = { Q29168811: "film", Q15416: "series", Q63952888: "series", Q20650540: "film", Q17517379: "film", Q21191270: "series" }; // animated feature, TV programme, anime series, fan film, animated short, episode
const kindOf = (ids) => ids.map((q) => TYPE_KIND[q] || EXTRA_TYPES[q]).find(Boolean);
const ADULT = /porn|erotic|hentai|sexploitation/i;

async function get(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`Wikidata answered ${r.status}`);
  return r.json();
}

/** Likely film titles inside a question, best guess first. */
export function titleCandidates(question) {
  let q = String(question || "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').trim();
  const out = [];
  const add = (s) => {
    s = String(s || "").replace(/^[\s,:;-]+|[\s?!.,:;-]+$/g, "")
      .replace(/\s+(movie|film|series|show|tv show|tv series)$/i, "")
      .replace(/^(the movie|the film|the series|the show|movie|film)\s+/i, "")
      .replace(/\s+(that|it|this)$/i, "").trim();
    if (s.length >= 2 && s.length <= 90 && !/^(it|that|this|them|who|what)$/i.test(s) && !out.includes(s)) out.push(s);
  };
  for (const m of q.matchAll(/"([^"]{2,90})"/g)) add(m[1]);
  q = q.replace(/^(uh+|um+|so|hey|ok|okay|and|also|please|tell me|can you tell me|do you know)\b[\s,]*/gi, "");
  // "...producers of The Lord of the Rings", "...directed The Sweet Hereafter", "...cast in Titanic"
  const lead = /\b(?:directors?|producers?|executive producers?|writers?|screenwriters?|cast|stars?|actors?|composer|cinematographer|editor|credits?|made|plot|about|year|release|released|runtime)\s+(?:of|on|for|in|behind)\s+(.+)$/i.exec(q);
  if (lead) add(lead[1]);
  const verb = /\b(?:directed|produced|wrote|written|starred in|stars in|acted in|was in|made|filmed|shot|scored)\s+(.+?)(?:\?|$)/i.exec(q);
  if (verb) add(verb[1]);
  // "Godfather, who are the producers on that" -> the part before the question
  const before = /^(.+?)[,\s]+(?:who|what|when|where|which|how)\b/i.exec(q);
  if (before) add(before[1]);
  const of = /\b(?:of|on|for|about|in)\s+(.+)$/i.exec(q);
  if (of) add(of[1]);
  // Capitalized runs: "The Godfather Part II"
  const STOP = /^(Who|What|When|Where|Which|How|Is|Was|Did|Does|Do|Give|Tell|List|Name|Show|Find|I|The|A|Can|Could|Please)('s|'re)?$/;
  for (const m of q.matchAll(/\b([A-Z0-9][\w'&:.-]*(?:\s+(?:(?:of|the|and|a|an|in|on|to|for|&)\b|[A-Z0-9][\w'&:.-]*))*)/g)) {
    const run = m[1].split(/\s+/); while (run.length && STOP.test(run[0])) run.shift();
    while (run.length && /^(of|the|and|a|an|in|on|to|for|&)$/i.test(run[run.length - 1])) run.pop();
    if (run.length) add(run.join(" "));
  }
  return out.slice(0, 5);
}

let cache = new Map(); // question text -> result, for a few minutes
/** Finds the film a question is about on Wikidata, adds it to the catalogue, and returns its /films detail. */
export async function lookupFilm(question, { title = false, hint = "" } = {}) {
  question = String(question).replace(/[‘’ʼ′]/g, "'"); hint = String(hint).replace(/[‘’ʼ′]/g, "'");
  // The concierge's own reply often names the title it couldn't find: "…a film called Dogma."
  // …or a corrected one: asked about "Monarch Mysteries", it replies "…the main actors of Murdoch Mysteries".
  const named = (/\b(?:film|movie|series|show|title)\s+(?:called|named|titled)\s+["“]?([^".,?!”]{2,90})/i.exec(hint) || [])[1]
    || (/\b(?:of|about|for|in|on)\s+["“]?((?:The\s+)?[A-Z0-9][\w'&:-]*(?:\s+(?:(?:of|the|and|a|an|in|on|to|for|&)\b|[A-Z0-9][\w'&:-]*))*)/.exec(hint.replace(/\b(?:I|I'm|I don't|Please|Let's Talk|Branded to Film|B2F|Den Mother Crimson|Doom Boogie|Kingston|Ontario|Canada)\b/g, "~")) || [])[1] || "";
  const key = (title ? "t:" : "q:") + question.toLowerCase().trim() + "|" + named.toLowerCase();
  const hit = cache.get(key); if (hit && Date.now() - hit.at < 10 * 60_000) return hit.value;
  let value = null;
  try { value = await find(question, title, named.trim()); } catch (e) { console.error("[films] lookup failed:", e.message); }
  cache.set(key, { at: Date.now(), value }); if (cache.size > 500) cache = new Map([...cache].slice(-250));
  return value;
}

/** Only questions about who made or starred in a title, or when it came out. */
export const isFilmQuestion = (q) => /\b(tell me about|know about|info\w*|where|filmed|shot|locations?|direct\w*|produc\w*|writ\w*|screenplay|cast|star\w*|actors?|actress|played|compos\w*|score|cinematograph\w*|edit\w*|credits?|who made|released?|came out|movie|film|series|show)\b/i.test(q);

const GENERIC = /^(canadian|canada|kingston|ontario|toronto|top|best|films?|movies?|series|shows?|studio|b2f|branded to film|cast|crew|director|producer|locations?)$/i;
async function find(question, title, named) {
  if (!title && !named && !isFilmQuestion(question)) return null;
  const c = catalog();
  const cands = [...new Set([named, ...(title ? [question.trim().slice(0, 90)] : []), ...titleCandidates(question)].filter((x) => x && !GENERIC.test(x.trim())))];
  for (const cand of cands.slice(0, 5)) {
    const s = await get(`${API}?action=wbsearchentities&format=json&language=en&uselang=en&type=item&limit=7&search=${encodeURIComponent(cand)}`);
    const ids = (s.search || []).map((x) => x.id);
    if (!ids.length) continue;
    const j = await get(`${API}?action=wbgetentities&format=json&ids=${ids.join("|")}&props=labels|descriptions|claims|sitelinks&languages=en|mul|fr`);
    // Only a title that matches the words asked about (ignoring "the" and punctuation); the best-known wins.
    const n = (t) => String(t || "").toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, " ").trim();
    const exact = (e) => [e.labels?.en?.value, e.labels?.mul?.value, e.labels?.fr?.value].some((l) => l && n(l) === n(cand));
    const films = ids.map((id) => j.entities?.[id]).filter((e) => e && !e.missing && exact(e) && kindOf((e.claims?.P31 || []).map((x) => x.mainsnak?.datavalue?.value?.id)));
    if (!films.length) continue;
    films.sort((a, b) => Object.keys(b.sitelinks || {}).length - Object.keys(a.sitelinks || {}).length);
    const e = films[0], q = e.id;
    if (!c.films[q]) {
      const f = parseEntity(e, ["lookup"], e.modified || "");
      const need = new Set();
      for (const [p, , ch] of f.credits) { need.add(p); if (ch && /^Q\d+$/.test(ch)) need.add(ch); }
      [...f.genres, ...f.countries, ...f.filmedIn].forEach((x) => need.add(x));
      const missing = [...need].filter((x) => !c.labels[x]);
      const labels = missing.length ? await readLabels(missing, () => {}) : {};
      if (f.genres.some((g) => ADULT.test((labels[g] || c.labels[g])?.l || ""))) return null;
      const fresh = catalog(); // the daily update may have saved meanwhile
      fresh.films[q] = { ...f, lookedUpAt: new Date().toISOString() };
      Object.assign(fresh.labels, labels);
      saveCatalog(fresh);
    }
    return titleDetail(`x-${q.toLowerCase()}`);
  }
  return null;
}

const list = (a) => (a.length <= 1 ? a.join("") : a.length === 2 ? `${a[0]} and ${a[1]}` : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
/** A short spoken answer about a title, led by what the question asked for. */
export function describe(d, question) {
  const people = (r, n) => (d.credits.find((c) => c.role === r)?.people || []).slice(0, n).map((p) => p.name);
  const name = `${d.title}${d.year ? ` (${d.year})` : ""}`;
  const dir = people("director", 3), cast = people("cast", 5);
  const asks = String(question).toLowerCase();
  if (/\b(where|filmed|shot|locations?)\b/.test(asks) && !/\bwho\b/.test(asks)) {
    const place = d.filmedIn || (d.countries || []).join(" and ");
    const lead = d.filmedIn ? `${name} was filmed in ${list(d.filmedIn.split(/,\s*/))}.` : place ? `Wikidata doesn't list where ${name} was filmed, only its country of origin: ${place}.` : `Wikidata doesn't list where ${name} was filmed.`;
    return `${lead}${dir.length ? ` It was directed by ${list(dir)}.` : ""} The full details are on our Film & crew page (source: Wikidata).`;
  }
  const want = /produc/.test(asks) ? "producer" : /writ|screenplay|script/.test(asks) ? "writer" : /\b(cast|stars?|starred|starring|actors?|actress|played|who (is|was) in)\b/.test(asks) ? "cast"
    : /compos|music|score/.test(asks) ? "composer" : /cinematograph|dop|director of photography/.test(asks) ? "cinematographer" : /edit/.test(asks) ? "editor" : "director";
  const found = want === "producer" ? [...people("executive-producer", 3), ...people("producer", 5)] : people(want, want === "cast" ? 5 : 4);
  const verb = { producer: "was produced by", writer: "was written by", cast: "stars", composer: "has music by", cinematographer: "was shot by", editor: "was edited by", director: "was directed by" }[want];
  const what = { producer: "the producers", writer: "the writers", cast: "the cast", composer: "the composer", cinematographer: "the cinematographer", editor: "the editor", director: "a director" }[want];
  const lines = [found.length ? `${name} ${verb} ${list(found)}.` : `Wikidata doesn't list ${what} of ${name}.`];
  if (want !== "director" && dir.length) lines.push(`It was directed by ${list(dir)}.`);
  else if (want === "director" && cast.length) lines.push(`It stars ${list(cast.slice(0, 3))}.`);
  return `${lines.join(" ")} The full cast and crew are on our Film & crew page (source: Wikidata).`;
}

// ---------- a person's films: "Give me a list of Quentin Tarantino movies" ----------
export const isPersonQuestion = (q) => /\b(who('s| is| was)|whos|tell me about|know about|biography|bio|movies|films|filmography|works?|career|credits|projects|roles|shows|series|directed by|starring|starred in|acted in|been in|worked on|(all|everything) (his|her|their|they|he|she)|(movies?|films?) (by|with|of|from))\b/i.test(q);
const PERSON_STOP = /^(canadian|canada|kingston|ontario|top|best|the|list|movies?|films?)$/i;

/** Likely names in a question, plus the one the concierge's reply corrected it to. */
function nameCandidates(question, hint) {
  const out = [];
  const add = (x) => { x = String(x || "").replace(/'s$/i, "").replace(/^[\s,]+|[\s?!.,]+$/g, "").trim(); if (x.length >= 3 && x.length <= 60 && !PERSON_STOP.test(x) && !out.includes(x)) out.push(x); };
  const cap = /((?:[A-Z][\w'.-]+)(?:\s+(?:de|da|van|von|del|la|le|[A-Z][\w'.-]+)){1,3})/g;
  const h = String(hint || "").replace(/\b(?:I|I'm|I don't|Please|Let's Talk|Branded to Film|B2F|Den Mother Crimson|Doom Boogie|Kingston|Ontario|Canada|Canadian)\b/g, "~");
  for (const m of h.matchAll(cap)) add(m[1]);
  const q = String(question || "").replace(/^(uh+|um+|so|no|ok|okay|please|give me|show me|list|tell me|what are)\b[\s,]*/gi, "");
  for (const re of [/\b(?:by|with|starring|of|from)\s+([^?.,]+?)(?:\s+(?:movies|films|shows))?$/i, /^(?:a\s+)?(?:list of\s+)?(?:all\s+)?(.+?)(?:'s)?\s+(?:movies|films|shows|filmography)\b/i, /\b(?:has|did|does)\s+(.+?)\s+(?:direct|make|star|act|appear)/i]) {
    const m = re.exec(q); if (m) add(m[1].replace(/^(?:a\s+)?(?:list of\s+)?(?:all\s+)?(?:the\s+)?/i, ""));
  }
  for (const m of q.matchAll(cap)) add(m[1]);
  return out.slice(0, 4);
}

async function sparqlQuick(query) {
  const r = await fetch(SPARQL, { method: "POST", headers: { "User-Agent": UA, Accept: "application/sparql-results+json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ query, format: "json" }), signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`Wikidata Query Service answered ${r.status}`);
  return (await r.json()).results?.bindings || [];
}

let pcache = new Map();
/** Finds the person, adds their films (up to 40) to the catalogue, and returns { person, role, films }. */
export async function lookupPerson(question, { hint = "" } = {}) {
  question = String(question).replace(/[‘’ʼ′]/g, "'"); hint = String(hint).replace(/[‘’ʼ′]/g, "'");
  const key = question.toLowerCase().trim() + "|" + hint.slice(0, 80).toLowerCase();
  const hit = pcache.get(key); if (hit && Date.now() - hit.at < 10 * 60_000) return hit.value;
  let value = null;
  try { value = await findPerson(question, hint); } catch (e) { console.error("[films] person lookup failed:", e.message); }
  pcache.set(key, { at: Date.now(), value }); if (pcache.size > 300) pcache = new Map([...pcache].slice(-150));
  return value;
}

async function findPerson(question, hint) {
  if (!isPersonQuestion(question) && !isPersonQuestion(hint)) return null;
  const types = Object.keys({ ...TYPE_KIND, ...EXTRA_TYPES }).filter((q) => q !== "Q21191270").map((q) => "wd:" + q).join(" "); // not single TV episodes
  const n = (t) => String(t || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  for (const cand of nameCandidates(question, hint)) {
    const s = await get(`${API}?action=wbsearchentities&format=json&language=en&uselang=en&type=item&limit=7&search=${encodeURIComponent(cand)}`);
    const ids = (s.search || []).map((x) => x.id); if (!ids.length) continue;
    const j = await get(`${API}?action=wbgetentities&format=json&ids=${ids.join("|")}&props=labels|descriptions|claims|sitelinks&languages=en|mul|fr`);
    const people = ids.map((id) => j.entities?.[id]).filter((e) => e && !e.missing
      && (e.claims?.P31 || []).some((x) => x.mainsnak?.datavalue?.value?.id === "Q5")
      && [e.labels?.en?.value, e.labels?.mul?.value].some((l) => l && n(l) === n(cand)));
    if (!people.length) continue;
    people.sort((a, b) => Object.keys(b.sitelinks || {}).length - Object.keys(a.sitelinks || {}).length);
    const pq = people[0].id;
    const acting = /\b(act|actor|actress|star|starring|starred|appear|been in|cast)\w*/i.test(question);
    const rows = await sparqlQuick(`SELECT ?film ?p (MIN(?d) AS ?date) (MAX(?l) AS ?links) WHERE {
  VALUES ?p { wdt:P57 wdt:P161 } ?film ?p wd:${pq} .
  VALUES ?type { ${types} } ?film wdt:P31 ?type .
  OPTIONAL { ?film wdt:P577 ?d } OPTIONAL { ?film wikibase:sitelinks ?l }
} GROUP BY ?film ?p`);
    const by = { director: [], cast: [] };
    for (const r of rows) (r.p.value.endsWith("P57") ? by.director : by.cast).push({ q: r.film.value.split("/").pop(), d: r.date?.value || "", links: Number(r.links?.value || 0) });
    if (!by.director.length && !by.cast.length) return null; // not a film person: leave it to the concierge
    const role = acting ? (by.cast.length ? "cast" : "director") : by.director.length ? "director" : "cast";
    const picked = by[role].sort((a, b) => (a.d || "9999").localeCompare(b.d || "9999")).slice(0, 40); // oldest first, undated (often unreleased) last
    if (!picked.length) return { person: { qid: pq, name: people[0].labels?.en?.value || people[0].labels?.mul?.value }, role, films: [] };
    // Add the films we don't have yet.
    const c = catalog(); const todo = picked.map((x) => x.q).filter((q) => !c.films[q]);
    const added = {};
    for (let i = 0; i < todo.length; i += 40) {
      const e = await get(`${API}?action=wbgetentities&format=json&ids=${todo.slice(i, i + 40).join("|")}&props=labels|descriptions|claims|sitelinks&languages=en|mul|fr&sitefilter=enwiki`);
      for (const [q, ent] of Object.entries(e.entities || {})) if (!ent.missing) added[q] = parseEntity(ent, ["lookup"], ent.modified || "");
    }
    if (Object.keys(added).length) {
      const need = new Set();
      for (const f of Object.values(added)) { for (const [p, , ch] of f.credits) { need.add(p); if (ch && /^Q\d+$/.test(ch)) need.add(ch); } [...f.genres, ...f.countries, ...f.filmedIn].forEach((x) => need.add(x)); }
      const missing = [...need].filter((x) => !c.labels[x]);
      const labels = missing.length ? await readLabels(missing, () => {}) : {};
      const fresh = catalog();
      for (const [q, f] of Object.entries(added)) {
        if (f.genres.some((g) => ADULT.test((labels[g] || fresh.labels[g])?.l || ""))) continue;
        fresh.films[q] = { ...f, lookedUpAt: new Date().toISOString() };
      }
      Object.assign(fresh.labels, labels); saveCatalog(fresh);
    }
    const films = picked.map((x) => { const d = titleDetail(`x-${x.q.toLowerCase()}`); return d && { ...d, links: x.links }; }).filter(Boolean);
    const person = personDetail(`x-${pq.toLowerCase()}`) || { name: people[0].labels?.en?.value || people[0].labels?.mul?.value, url: "" };
    const about = people[0].descriptions?.en?.value || "";
    const bio = /\b(who('s| is| was)|whos|tell me about|know about|biography|bio)\b/i.test(question) && !/\b(movies|films|filmography|works?|career|credits)\b/i.test(question);
    return { person, role, films, about, bio, both: { directed: by.director.length, acted: by.cast.length } };
  }
  return null;
}

/** "Quentin Tarantino directed Reservoir Dogs (1992), Pulp Fiction (1994) …" */
export function describePerson(r) {
  const name = r.person.name;
  if (r.bio && r.films.length) {
    const top = [...r.films].sort((a, b) => b.links - a.links).slice(0, 4).sort((a, b) => (a.year || 0) - (b.year || 0)).map((f) => `${f.title}${f.year ? ` (${f.year})` : ""}`); // best known
    const what = r.about ? `${name} is ${/^(a|an|the)\b/i.test(r.about) ? "" : /^[aeiou]/i.test(r.about) ? "an " : "a "}${r.about}.` : `${name} works in film.`;
    return `${what} Best-known films ${r.role === "director" ? "as director" : "on screen"}: ${list(top)}. Full credits are on our Film & crew page (source: Wikidata).`;
  }
  if (!r.films.length) return `Wikidata doesn't list any films for ${name}.`;
  const titles = r.films.map((f) => `${f.title}${f.year ? ` (${f.year})` : ""}`);
  const shown = titles.slice(0, 12);
  const more = titles.length > shown.length ? `, and ${titles.length - shown.length} more` : "";
  return `${name} ${r.role === "director" ? "directed" : "appears in"} ${more ? shown.join(", ") : list(shown)}${more}. Each one has full credits on our Film & crew page (source: Wikidata).`;
}
