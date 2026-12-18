// Films, cast & crew.
//   data/productions.json   B2F's own productions (seeded with Den Mother Crimson and Doom Boogie)
//   data/crew.json          the local cast & crew directory, managed in /admin/films
//   data/films-catalog.json titles, cast and crew from Wikidata (CC0), kept current by lib/filmsync.mjs
//   data/film-settings.json what the Wikidata sync covers, and when it runs
// The /films navigator reads all three through the search functions at the bottom.
import { DATA_DIR as _DATA_DIR } from "./paths.mjs";
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { ROOT } from "./labs.mjs";
import { slugify, summarize } from "./locations.mjs";
import { safeUrl } from "./news.mjs";

const DATA_DIR = _DATA_DIR;
mkdirSync(DATA_DIR, { recursive: true });
const F = {
  productions: join(DATA_DIR, "productions.json"),
  crew: join(DATA_DIR, "crew.json"),
  catalog: join(DATA_DIR, "films-catalog.json"),
  settings: join(DATA_DIR, "film-settings.json"),
  kingston: join(DATA_DIR, "kingston-titles.json"),
};

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const line = (v, max) => str(v, max).replace(/\s+/g, " ");
const list = (v, max, n) => (Array.isArray(v) ? v : String(v || "").split(",")).map((x) => line(String(x), max)).filter(Boolean).slice(0, n);
const year = (v) => { const n = Number(String(v || "").slice(0, 4)); return n >= 1880 && n <= 2100 ? n : null; };
function readJson(file, fallback) { try { return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : fallback; } catch { return fallback; } }
function writeJson(file, data, pretty = true) { const tmp = file + ".tmp"; writeFileSync(tmp, JSON.stringify(data, null, pretty ? 2 : 0) + "\n"); renameSync(tmp, file); }

// ---------- roles ----------
export const ROLES = {
  director: "Director", writer: "Writer", "executive-producer": "Executive producer", producer: "Producer", cast: "Cast", cinematographer: "Director of photography",
  editor: "Editor", composer: "Composer", "production-designer": "Production designer", "costume-designer": "Costume designer",
  "makeup-hair": "Makeup & hair", sound: "Sound", "first-ad": "Assistant director", "production-manager": "Production manager",
  "location-manager": "Locations", "art-department": "Art department", camera: "Camera", grip: "Grip", electric: "Electric",
  vfx: "Visual effects", stunts: "Stunts", casting: "Casting", "post-production": "Post-production", crew: "Crew",
};
export const ROLE_ORDER = Object.keys(ROLES);
const roleOf = (r) => { const k = slugify(r); if (ROLES[k]) return k; const hit = Object.entries(ROLES).find(([, v]) => v.toLowerCase() === String(r).toLowerCase()); return hit ? hit[0] : "crew"; };
export const KINDS = { film: "Feature film", "tv-film": "TV movie", series: "Series", short: "Short", documentary: "Documentary" };
export const STATUSES = { development: "In development", "pre-production": "Pre-production", production: "In production", post: "Post-production", festival: "Festival run", released: "Released" };

// ---------- settings ----------
export const SETTING_DEFAULTS = {
  enabled: true,            // the daily sync
  hour: 3,                  // local hour it runs
  ontario: true,            // titles with a filming location in Ontario (any year)
  canada: true,             // Canadian titles (country of origin: Canada)
  canadaFrom: 2010,         // ...released in or after this year
  kinds: ["film", "tv-film", "series", "documentary", "short"],
  extra: [],                // Wikidata IDs always included (e.g. a B2F title once it is on Wikidata)
  maxTitles: 20000,
};
export function settings() { return { ...SETTING_DEFAULTS, ...readJson(F.settings, {}) }; }
export function saveSettings(input) {
  const cur = settings();
  const n = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : d; };
  const next = {
    enabled: input.enabled === undefined ? cur.enabled : Boolean(input.enabled),
    hour: n(input.hour ?? cur.hour, 0, 23, 3),
    ontario: input.ontario === undefined ? cur.ontario : Boolean(input.ontario),
    canada: input.canada === undefined ? cur.canada : Boolean(input.canada),
    canadaFrom: n(input.canadaFrom ?? cur.canadaFrom, 1900, new Date().getFullYear(), 2010),
    kinds: Array.isArray(input.kinds) ? input.kinds.filter((k) => KINDS[k]) : cur.kinds,
    extra: input.extra === undefined ? cur.extra : list(input.extra, 20, 200).map((q) => (q.match(/Q\d+/i) || [""])[0].toUpperCase()).filter(Boolean),
    maxTitles: n(input.maxTitles ?? cur.maxTitles, 100, 100000, 20000),
  };
  if (!next.kinds.length) next.kinds = ["film"];
  writeJson(F.settings, next);
  return next;
}

// ---------- B2F productions ----------
const PRODUCTION_SEED = [
  {
    slug: "den-mother-crimson", title: "Den Mother Crimson", year: null, kind: "film", status: "post",
    logline: "A one-room genre thriller about AI, in the tradition of Cube, Moon and Ex Machina.",
    synopsis: "“Den Mother Crimson” (DMC) delves into the complex world of AI. This genre thriller follows in the tradition of classic one-room pot boilers, with a talented ensemble cast, a fascinating premise and compelling dialogue, set in a single tension-building location.",
    genres: ["Thriller", "Science fiction"], filmedIn: "Kingston, Ontario", page: "/den-mother-crimson.html",
    poster: "https://brandedtofilm.com/wp-content/uploads/2024/01/DMC-POSTER-PRINT-FINAL.jpg",
    credits: [
      ["Siluck Saysanasy", "director"], ["J. Joly", "writer"], ["J. Hirschfield", "writer"], ["Roland Gossage", "executive-producer"],
      ["Daniel Kash", "cast"], ["Enuka Okuma", "cast"], ["Sara Mitich", "cast"], ["Saad Siddiqui", "cast"], ["Esther Vlessing", "cast"], ["Tom Sinclair", "cast"],
    ],
  },
  {
    slug: "doom-boogie", title: "Doom Boogie", year: 2025, kind: "film", status: "festival",
    logline: "An indie band reunites at a South Frontenac cottage. Not all of them are leaving.",
    synopsis: "Doom Boogie follows an indie band confronting the reasons for their split. Two years after a messy breakup, the four members try to patch things up during a getaway at a cottage in South Frontenac, and soon discover their old resentments are the least of their worries. Shot in 15 days entirely in Kingston with more than 85% local cast and crew; it screened at the Kingston Canadian Film Festival in March 2025.",
    genres: ["Horror", "Music"], filmedIn: "Kingston and South Frontenac, Ontario", page: "/doom-boogie.html",
    poster: "https://brandedtofilm.com/wp-content/uploads/2025/01/DOOM-BOOGIE-11x17-1-663x1024.png",
    credits: [
      ["George Assimakopoulos", "director"], ["J. Joly", "writer"], ["Roland Gossage", "executive-producer"],
      ["Hanorah Hanley", "cast"], ["Ciara Roberts", "cast"], ["Jonas Lewis-Anthony", "cast"], ["Tiffany Dianne Branton", "cast"], ["Reece Presley", "cast"],
    ],
  },
];
function normCredits(v) {
  return (Array.isArray(v) ? v : []).map((c) => {
    const [name, role, character, personId] = Array.isArray(c) ? c : [c.name, c.role, c.character, c.personId];
    return { name: line(name, 120), role: roleOf(role || "crew"), character: line(character, 120), personId: line(personId, 60) };
  }).filter((c) => c.name).slice(0, 300);
}
export function normalizeProduction(input, existing = {}, all = []) {
  const keep = (k, v) => (input[k] === undefined ? existing[k] : v);
  const title = line(keep("title", input.title), 200) || existing.title || "";
  if (!title) throw new Error("A production needs a title.");
  const p = {
    id: existing.id || randomUUID(),
    slug: slugify(keep("slug", line(input.slug, 90)) || title),
    title,
    year: year(keep("year", input.year)),
    kind: KINDS[input.kind] ? input.kind : existing.kind || "film",
    status: STATUSES[input.status] ? input.status : existing.status || "development",
    logline: keep("logline", line(input.logline, 300)) || "",
    synopsis: keep("synopsis", str(input.synopsis, 6000)) || "",
    genres: keep("genres", list(input.genres, 40, 8)) || [],
    filmedIn: keep("filmedIn", line(input.filmedIn, 200)) || "",
    poster: keep("poster", safeUrl(input.poster)) || "",
    page: keep("page", safeUrl(input.page)) || "",
    trailer: keep("trailer", safeUrl(input.trailer)) || "",
    imdb: keep("imdb", (String(input.imdb || "").match(/tt\d{5,10}/) || [""])[0]) || "",
    wikidata: keep("wikidata", (String(input.wikidata || "").match(/Q\d+/i) || [""])[0].toUpperCase()) || "",
    credits: input.credits === undefined ? existing.credits || [] : normCredits(input.credits),
    published: input.published === undefined ? existing.published !== false : Boolean(input.published),
    order: Number.isFinite(Number(input.order)) ? Number(input.order) : existing.order ?? 0,
    migrations: existing.migrations || ["ep-roland"],
    updatedAt: new Date().toISOString(),
  };
  let s = p.slug, i = 2;
  while (all.some((x) => x.id !== p.id && x.slug === s)) s = `${p.slug}-${i++}`;
  p.slug = s;
  return p;
}
export function productions() {
  if (!existsSync(F.productions)) {
    const seeded = []; for (const x of PRODUCTION_SEED) seeded.push(normalizeProduction({ ...x, credits: x.credits }, {}, seeded));
    seeded.forEach((p, i) => (p.order = i)); writeJson(F.productions, seeded); return seeded;
  }
  const arr = readJson(F.productions, []);
  // One-time additions to the seeded films, for sites that started before they were added.
  // Each runs once per film, so a credit removed in the admin stays removed.
  let changed = false;
  for (const x of arr) {
    x.migrations ||= [];
    if (["den-mother-crimson", "doom-boogie"].includes(x.slug) && !x.migrations.includes("ep-roland")) {
      if (!x.credits.some((c) => c.name === "Roland Gossage" && c.role === "executive-producer")) {
        const at = x.credits.findIndex((c) => !["director", "writer"].includes(c.role));
        x.credits.splice(at < 0 ? x.credits.length : at, 0, { name: "Roland Gossage", role: "executive-producer", character: "", personId: "" });
      }
      x.migrations.push("ep-roland"); changed = true;
    }
  }
  if (changed) writeJson(F.productions, arr);
  return arr;
}
export function saveProductions(arr) { arr.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (b.year || 0) - (a.year || 0)); writeJson(F.productions, arr); invalidate(); }

// ---------- local cast & crew directory ----------
export function normalizeCrew(input, existing = {}, all = []) {
  const keep = (k, v) => (input[k] === undefined ? existing[k] : v);
  const name = line(keep("name", input.name), 120) || existing.name || "";
  if (!name) throw new Error("A person needs a name.");
  const handle = (v) => line(v, 60).replace(/^@/, "").replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/.*$/, "");
  const p = {
    id: existing.id || randomUUID(),
    slug: slugify(keep("slug", line(input.slug, 90)) || name),
    name,
    roles: (keep("roles", list(input.roles, 40, 8).map(roleOf)) || []).filter((r, i, a) => a.indexOf(r) === i),
    headline: keep("headline", line(input.headline, 160)) || "",
    bio: keep("bio", str(input.bio, 4000)) || "",
    location: keep("location", line(input.location, 120)) || "",
    photo: keep("photo", safeUrl(input.photo)) || "",
    imdb: keep("imdb", (String(input.imdb || "").match(/nm\d{5,10}/) || [""])[0]) || "",
    wikidata: keep("wikidata", (String(input.wikidata || "").match(/Q\d+/i) || [""])[0].toUpperCase()) || "",
    instagram: keep("instagram", handle(input.instagram)) || "",
    website: keep("website", safeUrl(input.website)) || "",
    reel: keep("reel", safeUrl(input.reel)) || "",
    unions: keep("unions", list(input.unions, 40, 6)) || [],
    credits: input.credits === undefined ? existing.credits || [] : (Array.isArray(input.credits) ? input.credits : []).map((c) => ({
      title: line(c.title, 160), year: year(c.year), role: roleOf(c.role || "crew"), note: line(c.note, 120),
    })).filter((c) => c.title).slice(0, 200),
    available: input.available === undefined ? existing.available !== false : Boolean(input.available),
    published: input.published === undefined ? Boolean(existing.published) : Boolean(input.published),
    consent: input.consent === undefined ? Boolean(existing.consent) : Boolean(input.consent),
    updatedAt: new Date().toISOString(),
  };
  if (p.published && !p.consent) throw new Error("Confirm this person agreed to be listed before publishing their profile.");
  const twin = p.wikidata && all.find((x) => x.id !== p.id && x.wikidata === p.wikidata);
  if (twin) throw new Error(`That Wikidata ID isn't valid here: it is already on ${twin.name}'s profile.`);
  let s = p.slug, i = 2;
  while (all.some((x) => x.id !== p.id && x.slug === s)) s = `${p.slug}-${i++}`;
  p.slug = s;
  return p;
}
export function crew() { return readJson(F.crew, []); }
export function saveCrew(arr) { arr.sort((a, b) => a.name.localeCompare(b.name)); writeJson(F.crew, arr); invalidate(); }

// ---------- titles shot in Kingston (curated: Wikidata has almost no Kingston filming locations) ----------
// Each entry says where in Kingston it shot, with a source. Entries with a Wikidata ID are also read into the
// catalogue by the daily update, so they show full cast and crew.
const KINGSTON_SEED = [
  ["Crimson Peak", 2015, "film", "Q15729025", "Downtown Kingston: City Hall, Springer Market Square and King Street", "Guillermo del Toro's gothic romance shot its downtown scenes here in spring 2014.", "https://www.visitkingston.ca/stories/kingstons-spine-chilling-productions/"],
  ["Alias Grace", 2017, "series", "Q25209813", "Kingston Penitentiary", "The CBC and Netflix miniseries, based on Margaret Atwood's novel about a woman held at Kingston Pen in the 1840s, did most of its filming there.", "https://www.queensjournal.ca/?p=103205"],
  ["Murdoch Mysteries", 2020, "series", "Q1326701", "City Hall, Springer Market Square, Kingston Penitentiary and Cataraqui Conservation Area", "Season 13, episode 14 was filmed entirely in Kingston, with more than 300 cast and crew.", "https://globalnews.ca/news/6499321/kingston-film-office-2019-record-year"],
  ["Titans", 2019, "series", "Q38542856", "Kingston Penitentiary", "Season 2, episode 10 used the Pen as the Kane County Correctional Facility; the series filmed there twice.", "https://www.visitkingston.ca/From-limestone-penitentiary-walls-to-cinema-screens/"],
  ["Star Trek: Discovery", 2020, "series", "Q21296543", "Kingston", "Listed among notable Kingston productions by Tourism Kingston's film office.", "https://www.visitkingston.ca/wp-content/uploads/2022/09/filmmedialookbook-web-2022-09-05.pdf"],
  ["Locke & Key", 2021, "series", "Q56274745", "Kingston", "Listed among notable Kingston productions by Tourism Kingston's film office.", "https://www.visitkingston.ca/wp-content/uploads/2022/09/filmmedialookbook-web-2022-09-05.pdf"],
  ["The Lost Symbol", 2021, "series", "Q97577197", "Kingston", "Listed among notable Kingston productions by Tourism Kingston's film office.", "https://www.visitkingston.ca/wp-content/uploads/2022/09/filmmedialookbook-web-2022-09-05.pdf"],
  ["Mayor of Kingstown", 2021, "series", "Q108392632", "Kingston Penitentiary and downtown Kingston", "Season 1 used the Pen for three weeks as the Kingstown prison. Co-creator and star Hugh Dillon is from Kingston.", "https://ctvnews.ca/ottawa/article/kingston-ont-shines-on-the-big-screen"],
  ["Reacher", 2022, "series", "Q109901438", "Kingston Penitentiary", "Season 1, episode 1: the Pen plays the Margrave jail, after 11 days of filming in 2021.", "https://archive.visitkingston.ca/?p=438006"],
  ["Chucky", 2023, "series", "Q106824359", "Kingston Penitentiary", "Season 3, episode 8 turned the Pen into a women's prison over three days in June 2022.", "https://www.visitkingston.ca/From-limestone-penitentiary-walls-to-cinema-screens/"],
  ["Angel Three", 2022, "film", "", "Kingston Penitentiary", "A spy thriller shot inside the former prison in July 2022.", "https://globalnews.ca/news/9004860/spy-thriller-one-of-a-series-of-films-shooting-inside-kingston-penitentiary"],
  ["Kill Victoria", 2023, "film", "", "In and around Kingston", "A horror film set at a cottage, shot in summer 2023.", "https://www.visitkingston.ca/stories/kingstons-spine-chilling-productions/"],
  ["Still Alive in Kingston", 2025, "documentary", "", "Kingston", "A feature about Kingston musicians, shown at the Kingston Canadian Film Festival in March 2025.", "https://www.visitkingston.ca/stories/kcff-movies-made-in-kingston/"],
  ["Devil in Disguise: John Wayne Gacy", 2025, "series", "Q136500407", "Kingston Penitentiary", "Peacock's true-crime miniseries filmed on location at the Pen.", "https://www.visitkingston.ca/stories/2025-productions-in-kingston"],
  ["The Greatest", 2025, "series", "", "Kingston Penitentiary", "Amazon MGM Studios' series about Muhammad Ali filmed at the Pen in July 2025.", "https://www.visitkingston.ca/stories/2025-productions-in-kingston"],
];
// ---------- celebrated Canadian films (two published, sourced lists) ----------
export const CANON_LISTS = {
  tiff: { label: "TIFF's Top 10 Canadian Films of All Time (2015 poll)", short: "TIFF all-time Top 10", source: "https://en.wikipedia.org/wiki/Top_10_Canadian_Films_of_All_Time",
    about: "The Toronto International Film Festival polls critics, programmers and academics about once a decade; the latest all-time list is from 2015." },
  csa: { label: "Canadian Screen Award for Best Motion Picture", short: "Canadian Screen Award, Best Motion Picture", source: "https://en.wikipedia.org/wiki/Canadian_Screen_Award_for_Best_Motion_Picture",
    about: "The Academy of Canadian Cinema & Television's top film award, given each year since the Canadian Screen Awards began." },
};
// [list, title, year, director, rank or award year]
const CANON = [
  ["tiff", "Atanarjuat: The Fast Runner", 2001, "Zacharias Kunuk", 1], ["tiff", "Mon oncle Antoine", 1971, "Claude Jutra", 2],
  ["tiff", "The Sweet Hereafter", 1997, "Atom Egoyan", 3], ["tiff", "Jesus of Montreal", 1989, "Denys Arcand", 4],
  ["tiff", "Léolo", 1992, "Jean-Claude Lauzon", 5], ["tiff", "Goin' Down the Road", 1970, "Don Shebib", 6],
  ["tiff", "Dead Ringers", 1988, "David Cronenberg", 7], ["tiff", "C.R.A.Z.Y.", 2005, "Jean-Marc Vallée", 8],
  ["tiff", "My Winnipeg", 2007, "Guy Maddin", 9], ["tiff", "Stories We Tell", 2012, "Sarah Polley", 10], ["tiff", "Orders", 1974, "Michel Brault", 10],
  ["csa", "War Witch", 2012, "Kim Nguyen", 2012], ["csa", "Gabrielle", 2013, "Louise Archambault", 2013], ["csa", "Mommy", 2014, "Xavier Dolan", 2014],
  ["csa", "Room", 2015, "Lenny Abrahamson", 2015], ["csa", "It's Only the End of the World", 2016, "Xavier Dolan", 2016],
  ["csa", "Maudie", 2017, "Aisling Walsh", 2017], ["csa", "A Colony", 2018, "Geneviève Dulude-De Celles", 2018], ["csa", "Antigone", 2019, "Sophie Deraspe", 2019],
  ["csa", "Beans", 2020, "Tracey Deer", 2020], ["csa", "Scarborough", 2021, "Shasha Nakhai and Rich Williamson", 2021], ["csa", "Brother", 2022, "Clement Virgo", 2022],
  ["csa", "BlackBerry", 2023, "Matt Johnson", 2023], ["csa", "The Apprentice", 2024, "Ali Abbasi", 2024],
  ["csa", "Nirvanna the Band the Show the Movie", 2025, "Matt Johnson", 2025],
];
const honourText = (h) => h.list === "tiff" ? `No. ${h.rank} on ${CANON_LISTS.tiff.label}` : `${CANON_LISTS.csa.label} (films of ${h.rank})`;
const honourShort = (h) => h.list === "tiff" ? `TIFF all-time Top 10, No. ${h.rank}` : `Canadian Screen Award, Best Picture`;

export function normalizeKingston(input, existing = {}, all = []) {
  const keep = (k, v) => (input[k] === undefined ? existing[k] : v);
  const title = line(keep("title", input.title), 200) || existing.title || "";
  if (!title) throw new Error("A title needs a title.");
  const x = {
    id: existing.id || randomUUID(), title,
    year: year(keep("year", input.year)),
    kind: KINDS[input.kind] ? input.kind : existing.kind || "film",
    wikidata: keep("wikidata", (String(input.wikidata || "").match(/Q\d+/i) || [""])[0].toUpperCase()) || "",
    imdb: keep("imdb", (String(input.imdb || "").match(/tt\d{5,10}/) || [""])[0]) || "",
    where: keep("where", line(input.where, 200)) || "",
    note: keep("note", str(input.note, 600)) || "",
    source: keep("source", safeUrl(input.source)) || "",
    published: input.published === undefined ? existing.published !== false : Boolean(input.published),
    updatedAt: new Date().toISOString(),
  };
  const twin = x.wikidata && all.find((y) => y.id !== x.id && y.wikidata === x.wikidata);
  if (twin) throw new Error(`That Wikidata ID isn't valid here: ${twin.title} already uses it.`);
  return x;
}
export function kingstonTitles() {
  if (!existsSync(F.kingston)) {
    const seeded = []; for (const [title, yr, kind, wikidata, where, note, source] of KINGSTON_SEED) seeded.push(normalizeKingston({ title, year: yr, kind, wikidata, where, note, source }, {}, seeded));
    writeJson(F.kingston, seeded); return seeded;
  }
  return readJson(F.kingston, []);
}
export function saveKingston(arr) { arr.sort((a, b) => (b.year || 0) - (a.year || 0) || a.title.localeCompare(b.title)); writeJson(F.kingston, arr); invalidate(); }

// ---------- Wikidata catalogue ----------
// { films: { Q…: film }, labels: { Q…: { l, d, imdb } }, updatedAt }
let catalogCache = null, catalogMtime = 0;
const mtime = (f) => { try { return statSync(f).mtimeMs; } catch { return 0; } };
export function catalog() {
  const m = mtime(F.catalog);
  if (!catalogCache || m !== catalogMtime) { catalogCache = readJson(F.catalog, { films: {}, labels: {} }); catalogMtime = m; IDX = null; }
  catalogCache.films ||= {}; catalogCache.labels ||= {};
  return catalogCache;
}
export function saveCatalog(c) { c.updatedAt = new Date().toISOString(); writeJson(F.catalog, c, false); catalogCache = c; catalogMtime = mtime(F.catalog); invalidate(); }

// ---------- one index over everything, rebuilt when anything changes ----------
let IDX = null;
function invalidate() { IDX = null; }
const qslug = (name, qid) => `${slugify(name)}-${qid.toLowerCase()}`;
const norm = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();

function build() {
  const c = catalog(), L = c.labels;
  const lab = (q) => L[q]?.l || "";
  const titles = [], byTitle = new Map(), people = new Map(); // people key -> person

  const person = (key, base) => { let p = people.get(key); if (!p) { p = { key, credits: [], roles: new Set(), ...base }; people.set(key, p); } return p; };

  // Local directory first, so B2F credits and Wikidata IDs can attach to these profiles.
  const local = crew().filter((x) => x.published);
  const localByName = new Map(local.map((x) => [norm(x.name), x]));
  const localByQ = new Map(local.filter((x) => x.wikidata).map((x) => [x.wikidata, x]));
  for (const x of local) {
    const p = person("l:" + x.id, { slug: x.slug, name: x.name, local: true, profile: x, imdb: x.imdb, qid: x.wikidata || "" });
    x.roles.forEach((r) => p.roles.add(r));
    for (const cr of x.credits) p.credits.push({ title: cr.title, year: cr.year, role: cr.role, note: cr.note, own: true });
  }
  const keyForName = (name) => { const l = localByName.get(norm(name)); return l ? "l:" + l.id : "n:" + slugify(name); };

  // B2F productions
  for (const x of productions().filter((p) => p.published)) {
    const t = { key: "b:" + x.id, slug: x.slug, title: x.title, year: x.year, kind: x.kind, b2f: true, prod: x, genres: x.genres, ontario: true, canadian: true, kingston: /kingston/i.test(x.filmedIn) ? { where: x.filmedIn } : null, people: [] };
    for (const cr of x.credits) {
      const k = cr.personId ? "l:" + cr.personId : keyForName(cr.name);
      const p = person(k, { slug: slugify(cr.name), name: cr.name, b2f: true });
      p.b2f = true; p.roles.add(cr.role);
      p.credits.push({ tkey: t.key, role: cr.role, character: cr.character });
      t.people.push({ pkey: p.key, role: cr.role, character: cr.character });
    }
    titles.push(t);
  }

  // Wikidata
  const ADULT = /porn|erotic|hentai|sexploitation/i; // adult titles stay out of a studio's public catalogue
  for (const [q, f] of Object.entries(c.films)) {
    if (!f.title) continue;
    if ((f.genres || []).some((g) => ADULT.test(lab(g))) || ADULT.test(f.description || "")) continue;
    const t = { key: "w:" + q, qid: q, slug: `${slugify(f.title)}${f.year ? "-" + f.year : ""}-${q.toLowerCase()}`, title: f.title, year: f.year, kind: f.kind, wd: f,
      genres: (f.genres || []).map(lab).filter(Boolean), ontario: (f.scopes || []).includes("ontario"), canadian: (f.scopes || []).includes("canada") || (f.countries || []).includes("Q16"), people: [] };
    for (const [pq, role, ch] of f.credits || []) {
      const local = localByQ.get(pq);
      const k = local ? "l:" + local.id : "w:" + pq;
      const name = lab(pq); if (!name && !local) continue;
      const p = person(k, { slug: qslug(name, pq), name, qid: pq, imdb: L[pq]?.imdb || "", desc: L[pq]?.d || "" });
      if (local && !p.imdb) p.imdb = L[pq]?.imdb || "";
      p.roles.add(role);
      const character = ch ? (ch.startsWith("Q") ? lab(ch) : ch) : "";
      p.credits.push({ tkey: t.key, role, character });
      t.people.push({ pkey: k, role, character });
    }
    titles.push(t);
  }
  // Celebrated Canadian films: flag the catalogue title (same title, year within one), or list it on its own.
  const byNorm = new Map(); for (const t of titles) { const k = norm(t.title).replace(/[^a-z0-9]/g, ""); (byNorm.get(k) || byNorm.set(k, []).get(k)).push(t); }
  const canonByKey = new Map();
  for (const [list, title, yr, director, rank] of CANON) {
    const k = norm(title).replace(/[^a-z0-9]/g, "");
    let t = (byNorm.get(k) || []).find((x) => !x.year || Math.abs(x.year - yr) <= 1) || canonByKey.get(k);
    if (!t) {
      t = { key: "c:" + slugify(title), slug: slugify(`${title}-${yr}`), title, year: yr, kind: "film", genres: [], ontario: false, canadian: true, people: [], canonDirector: director };
      titles.push(t); canonByKey.set(k, t);
    }
    (t.honours ||= []).push({ list, rank }); t.canadian = true; t.canonDirector ||= director;
  }

  // Shot in Kingston: flag the catalogue title when it is there, or list the entry on its own.
  for (const k of kingstonTitles().filter((x) => x.published)) {
    const info = { where: k.where, note: k.note, source: k.source };
    const hit = k.wikidata && titles.find((t) => t.qid === k.wikidata);
    if (hit) { hit.kingston = info; hit.ontario = true; hit.alias = slugify(`${k.title}${k.year ? "-" + k.year : ""}`); continue; }
    titles.push({ key: "k:" + k.id, slug: slugify(`${k.title}${k.year ? "-" + k.year : ""}`), title: k.title, year: k.year, kind: k.kind, kentry: k, kingston: info,
      genres: [], ontario: true, canadian: false, people: [] });
  }
  for (const t of titles) byTitle.set(t.key, t);

  // People sort and search text
  const peopleArr = [...people.values()].filter((p) => p.name);
  for (const p of peopleArr) {
    p.roleList = ROLE_ORDER.filter((r) => p.roles.has(r));
    const known = p.credits.filter((cr) => cr.tkey).map((cr) => byTitle.get(cr.tkey)).filter(Boolean).sort((a, b) => (b.year || 0) - (a.year || 0));
    p.known = [...new Set(known.map((t) => t.title))];
    p.count = known.length + p.credits.filter((cr) => cr.own).length;
    p.hay = norm([p.name, p.profile?.location, p.profile?.headline, ...p.roleList.map((r) => ROLES[r]), ...p.known.slice(0, 12)].join(" "));
  }
  for (const t of titles) {
    const names = t.people.map((x) => people.get(x.pkey)?.name).filter(Boolean);
    t.hay = norm([t.title, t.year, KINDS[t.kind], ...t.genres, t.kingston ? "kingston " + t.kingston.where : "", ...names.slice(0, 40), t.prod?.logline, t.wd?.description].join(" "));
    t.directors = t.people.filter((x) => x.role === "director").map((x) => people.get(x.pkey)?.name).filter(Boolean);
    if (!t.directors.length && t.canonDirector) t.directors = [t.canonDirector];
    if (t.honours) t.hay += " " + norm(t.honours.map(honourText).join(" ") + " top best canadian award");
    t.leads = t.people.filter((x) => x.role === "cast").slice(0, 4).map((x) => people.get(x.pkey)?.name).filter(Boolean);
  }
  titles.sort((a, b) => (b.b2f ? 1 : 0) - (a.b2f ? 1 : 0) || (b.kingston ? 1 : 0) - (a.kingston ? 1 : 0) || (b.year || 0) - (a.year || 0) || a.title.localeCompare(b.title));
  const bySlug = new Map(titles.map((t) => [t.slug, t]));
  for (const t of titles) if (t.alias && !bySlug.has(t.alias)) bySlug.set(t.alias, t); // a Kingston title's address from before the catalogue had it
  const peopleBySlug = new Map();
  // Local profiles keep their own slug; Wikidata people carry their ID; name-only B2F credits use the name.
  for (const p of peopleArr.sort((a, b) => (b.local ? 1 : 0) - (a.local ? 1 : 0) || (b.b2f ? 1 : 0) - (a.b2f ? 1 : 0))) {
    let s = p.slug, i = 2; while (peopleBySlug.has(s)) s = `${p.slug}-${i++}`; p.slug = s; peopleBySlug.set(s, p);
  }
  peopleArr.sort((a, b) => (b.local ? 1 : 0) - (a.local ? 1 : 0) || (b.b2f ? 1 : 0) - (a.b2f ? 1 : 0) || b.count - a.count || a.name.localeCompare(b.name));
  IDX = { titles, byTitle, bySlug, people: peopleArr, peopleMap: people, peopleBySlug, catalogCount: titles.filter((t) => t.wd).length, updatedAt: c.updatedAt || null };
  return IDX;
}
const idx = () => { catalog(); return IDX || build(); }; // catalog() notices a sync run from the command line

// ---------- public views ----------
const titleUrl = (t) => `/films/${t.slug}`;
const personUrl = (p) => `/crew/${p.slug}`;
function titleCard(t) {
  return {
    slug: t.slug, url: titleUrl(t), title: t.title, year: t.year, kind: t.kind, kindLabel: KINDS[t.kind] || "Film", b2f: Boolean(t.b2f),
    status: t.prod ? STATUSES[t.prod.status] : undefined, poster: t.prod?.poster || "", logline: t.prod?.logline || t.wd?.description || "",
    directors: t.directors.slice(0, 2), leads: t.leads.slice(0, 3), genres: t.genres.slice(0, 3), ontario: t.ontario, canadian: t.canadian,
    kingston: Boolean(t.kingston), kingstonWhere: t.kingston?.where || "",
    honours: (t.honours || []).map(honourShort),
  };
}
function personCard(p) {
  return {
    slug: p.slug, url: personUrl(p), name: p.name, local: Boolean(p.local), b2f: Boolean(p.b2f), roles: p.roleList.slice(0, 3).map((r) => ROLES[r]),
    known: p.known.slice(0, 3), count: p.count, photo: p.profile?.photo || "", location: p.profile?.location || "", headline: p.profile?.headline || p.desc || "",
  };
}
const words = (q) => norm(q).split(/\s+/).filter(Boolean);
const decadeOf = (y) => (y ? Math.floor(y / 10) * 10 : null);

export function searchTitles({ q = "", scope = "", kind = "", decade = "", genre = "", sort = "", page = 1, size = 36, nob2f = "" } = {}) {
  const I = idx(); const w = words(q);
  let rows = I.titles.filter((t) =>
    (!scope || (scope === "b2f" ? t.b2f : scope === "kingston" ? Boolean(t.kingston) : scope === "celebrated" ? Boolean(t.honours) : scope === "ontario" ? t.ontario : scope === "canada" ? t.canadian : true)) &&
    (!nob2f || !t.b2f) && (!kind || t.kind === kind) && (!decade || decadeOf(t.year) === Number(decade)) && w.every((x) => t.hay.includes(x)));
  const gcount = {}; for (const t of rows) for (const g of t.genres) gcount[g] = (gcount[g] || 0) + 1;
  if (genre) rows = rows.filter((t) => t.genres.includes(genre));
  if (scope === "celebrated" && !sort) {
    const r = (t) => { const h = t.honours.find((x) => x.list === "tiff"); return h ? h.rank : 100 + (3000 - (t.honours[0].rank || 0)); };
    rows = [...rows].sort((a, b) => r(a) - r(b));
  } else if (sort === "oldest") rows = [...rows].sort((a, b) => (a.year || 9999) - (b.year || 9999));
  else if (sort === "title") rows = [...rows].sort((a, b) => a.title.localeCompare(b.title));
  else if (w.length) rows = [...rows].sort((a, b) => (b.b2f ? 1 : 0) - (a.b2f ? 1 : 0) || (norm(b.title).startsWith(w.join(" ")) ? 1 : 0) - (norm(a.title).startsWith(w.join(" ")) ? 1 : 0) || (b.year || 0) - (a.year || 0));
  size = Math.min(96, Math.max(6, Number(size) || 36)); page = Math.max(1, Number(page) || 1);
  return {
    total: rows.length, all: I.titles.length, page, size, items: rows.slice((page - 1) * size, page * size).map(titleCard),
    facets: { genres: Object.entries(gcount).sort((a, b) => b[1] - a[1]).slice(0, 40), decades: [...new Set(I.titles.map((t) => decadeOf(t.year)).filter(Boolean))].sort((a, b) => b - a), kinds: KINDS },
  };
}
export function searchPeople({ q = "", role = "", who = "", page = 1, size = 48 } = {}) {
  const I = idx(); const w = words(q);
  const rows = I.people.filter((p) => (!role || p.roles.has(role)) && (!who || (who === "local" ? p.local : who === "b2f" ? p.b2f || p.local : true)) && w.every((x) => p.hay.includes(x)));
  size = Math.min(120, Math.max(6, Number(size) || 48)); page = Math.max(1, Number(page) || 1);
  return { total: rows.length, all: I.people.length, local: I.people.filter((p) => p.local).length, page, size, items: rows.slice((page - 1) * size, page * size).map(personCard), roles: ROLES };
}
export function titleDetail(slug) {
  const I = idx(); let t = I.bySlug.get(slug);
  if (!t) { const m = /-(q\d+)$/i.exec(slug); if (m) t = I.byTitle.get("w:" + m[1].toUpperCase()); }
  if (!t) return null;
  const groups = {};
  for (const x of t.people) { const p = I.peopleMap.get(x.pkey); if (!p) continue; (groups[x.role] ||= []).push({ name: p.name, url: personUrl(p), character: x.character, local: Boolean(p.local) }); }
  const L = catalog().labels;
  const wd = t.wd || {};
  return {
    ...titleCard(t),
    synopsis: t.prod?.synopsis || "", description: wd.description || "",
    inKingston: t.kingston && !t.b2f ? t.kingston : null,
    recognition: (t.honours || []).map((h) => ({ text: honourText(h), source: CANON_LISTS[h.list].source })),
    filmedIn: t.prod ? t.prod.filmedIn : (wd.filmedIn || []).map((q) => L[q]?.l).filter(Boolean).join(", "),
    countries: (wd.countries || []).map((q) => L[q]?.l).filter(Boolean), runtime: wd.runtime || null, date: wd.date || null,
    genresAll: t.genres,
    credits: !Object.keys(groups).length && t.canonDirector ? [{ role: "director", label: ROLES.director, people: [{ name: t.canonDirector, url: "", character: "", local: false }] }]
      : ROLE_ORDER.filter((r) => groups[r]).map((r) => ({ role: r, label: ROLES[r], people: groups[r] })),
    links: {
      page: t.prod?.page || "", trailer: t.prod?.trailer || "",
      imdb: (t.prod?.imdb || wd.imdb || t.kentry?.imdb) ? `https://www.imdb.com/title/${t.prod?.imdb || wd.imdb || t.kentry.imdb}/` : "",
      wikidata: t.qid || t.prod?.wikidata || t.kentry?.wikidata ? `https://www.wikidata.org/wiki/${t.qid || t.prod?.wikidata || t.kentry.wikidata}` : "",
      wikipedia: wd.enwiki ? `https://en.wikipedia.org/wiki/${encodeURIComponent(wd.enwiki.replace(/ /g, "_"))}` : "",
    },
    source: t.b2f ? "b2f" : t.kentry ? "kingston" : t.key.startsWith("c:") ? "canon" : "wikidata", canonical: titleUrl(t),
  };
}
export function personDetail(slug) {
  const I = idx(); let p = I.peopleBySlug.get(slug);
  if (!p) { const m = /-(q\d+)$/i.exec(slug); if (m) p = I.peopleMap.get("w:" + m[1].toUpperCase()); }
  if (!p) return null;
  const pr = p.profile || {};
  const credits = p.credits.map((cr) => {
    if (cr.own) return { title: cr.title, year: cr.year, role: ROLES[cr.role], note: cr.note || "" };
    const t = I.byTitle.get(cr.tkey); if (!t) return null;
    return { title: t.title, year: t.year, url: titleUrl(t), role: ROLES[cr.role], character: cr.character || "", b2f: Boolean(t.b2f) };
  }).filter(Boolean).sort((a, b) => (b.b2f ? 1 : 0) - (a.b2f ? 1 : 0) || (b.year || 0) - (a.year || 0));
  return {
    ...personCard(p), bio: pr.bio || "", unions: pr.unions || [], available: p.local ? pr.available !== false : undefined, rolesAll: p.roleList.map((r) => ROLES[r]),
    credits,
    links: {
      imdb: p.imdb ? `https://www.imdb.com/name/${p.imdb}/` : "", wikidata: p.qid ? `https://www.wikidata.org/wiki/${p.qid}` : "",
      instagram: pr.instagram ? `https://www.instagram.com/${pr.instagram}/` : "", website: pr.website || "", reel: pr.reel || "",
    },
    source: p.local ? "local" : p.b2f ? "b2f" : "wikidata", canonical: personUrl(p),
  };
}
/** The titles B2F has written up, for the ItemList on /films. */
export function featuredList() {
  const I = idx();
  return I.titles.filter((t) => t.b2f || t.kingston || t.honours).slice(0, 60).map((t) => ({ name: `${t.title}${t.year ? ` (${t.year})` : ""}`, url: titleUrl(t) }));
}
export function stats() { const I = idx(); return { titles: I.titles.length, catalog: I.catalogCount, people: I.people.length, local: I.people.filter((p) => p.local).length, updatedAt: I.updatedAt }; }
export function sitemapEntries() {
  const I = idx();
  return [
    ...I.titles.filter((t) => t.b2f).map((t) => ({ path: titleUrl(t), lastmod: t.prod.updatedAt, priority: 0.6 })),
    ...I.titles.filter((t) => !t.b2f && (t.kingston || t.honours)).map((t) => ({ path: titleUrl(t), priority: 0.5 })),
    ...I.people.filter((p) => p.local).map((p) => ({ path: personUrl(p), lastmod: p.profile.updatedAt, priority: 0.5 })),
  ];
}

// ---------- server-rendered parts of /films (read by search engines and the assistant's crawl) ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export function renderPage(html) {
  const I = idx();
  const prods = I.titles.filter((t) => t.b2f);
  const kshot = I.titles.filter((t) => t.kingston).sort((a, b) => (b.year || 0) - (a.year || 0));
  const local = I.people.filter((p) => p.local);
  const block = `<section class="static" aria-label="Branded to Film productions and local cast and crew">
<section id="b2f-productions"><h2>Branded to Film's own productions (films B2F made)</h2>
<ul>${prods.map((t) => `<li><a href="${titleUrl(t)}">${esc(t.title)}</a>${t.year ? ` (${t.year})` : ""}: ${esc(t.prod.logline)}${t.directors.length ? ` Directed by ${esc(t.directors.join(" and "))}.` : ""}${t.leads.length ? ` Starring ${esc(t.leads.join(", "))}.` : ""} Status: ${esc(STATUSES[t.prod.status])}.</li>`).join("")}</ul></section>
<section id="top-canadian-films"><h2>Top Canadian films: the best Canadian movies of all time and award winners</h2>
<p>The best-known ranking of the greatest Canadian films is TIFF's all-time poll. Its top three are Atanarjuat: The Fast Runner (Zacharias Kunuk, 2001), Mon oncle Antoine (Claude Jutra, 1971) and The Sweet Hereafter (Atom Egoyan, 1997). Every title is on the Film &amp; Crew page under "Celebrated Canadian".</p>
${["tiff", "csa"].map((l) => `<h3>${esc(CANON_LISTS[l].label)}</h3><p>${esc(CANON_LISTS[l].about)}</p><ol>${CANON.filter((c) => c[0] === l).map(([, title, yr, director, rank]) => `<li>${l === "tiff" ? `No. ${rank}: ` : `Best Motion Picture for ${rank}: `}${esc(title)} (${yr}), directed by ${esc(director)}.</li>`).join("")}</ol>`).join("")}</section>
${kshot.length ? `<section id="shot-in-kingston"><h2>Films and TV series shot in Kingston, Ontario</h2>
<ul>${kshot.map((t) => `<li><a href="${titleUrl(t)}">${esc(t.title)}</a>${t.year ? ` (${t.year})` : ""}, ${esc((KINDS[t.kind] || "film").toLowerCase())}. Filmed at: ${esc(t.kingston.where)}.${t.kingston.note ? ` ${esc(t.kingston.note)}` : ""}</li>`).join("")}</ul></section>` : ""}
${local.length ? `<section id="local-crew"><h2>Kingston-area cast and crew directory</h2>
<ul>${local.map((p) => `<li><a href="${personUrl(p)}">${esc(p.name)}</a>: ${esc(p.roleList.map((r) => ROLES[r]).join(", "))}${p.profile.location ? `, ${esc(p.profile.location)}` : ""}.${p.profile.headline ? ` ${esc(p.profile.headline)}` : ""}${p.known.length ? ` Credits include ${esc(p.known.slice(0, 4).join(", "))}.` : ""}</li>`).join("")}</ul></section>` : ""}
${I.catalogCount ? `<p>The catalogue also lists ${I.catalogCount.toLocaleString("en-CA")} films and series shot in Ontario or made in Canada, with their cast and crew, from Wikidata.</p>` : ""}
</section>`;
  return html.replace(/<!--FILMS:STATIC-->[\s\S]*?<!--\/FILMS:STATIC-->/, `<!--FILMS:STATIC-->${block}<!--/FILMS:STATIC-->`);
}
/** SEO context for a /films/<slug> or /crew/<slug> address. */
export function seoContext(path) {
  let m = /^\/films\/([^/]+)$/.exec(path);
  if (m) { const d = titleDetail(decodeURIComponent(m[1])); return d ? { kind: "film", item: d } : null; }
  m = /^\/crew\/([^/]+)$/.exec(path);
  if (m) { const d = personDetail(decodeURIComponent(m[1])); return d ? { kind: "person", item: d } : null; }
  return null;
}
/** Markdown for the assistant's knowledge base: B2F productions and the published local directory. */
export function feedMarkdown() {
  const I = idx(); const out = ["# Branded to Film productions and the Kingston-area cast & crew directory", ""];
  for (const t of I.titles.filter((x) => x.b2f)) {
    const d = titleDetail(t.slug);
    out.push(`## ${d.title}${d.year ? ` (${d.year})` : ""}`, `Page: ${d.url}${d.links.page ? ` and ${d.links.page}` : ""}`, `Status: ${d.status}. ${d.logline}`, d.synopsis, ...d.credits.map((c) => `${c.label}: ${c.people.map((p) => p.name + (p.character ? ` (${p.character})` : "")).join(", ")}`), "");
  }
  out.push("## Celebrated Canadian films", "");
  for (const l of ["tiff", "csa"]) { out.push(`### ${CANON_LISTS[l].label}`, CANON_LISTS[l].about); for (const [, title, yr, director, rank] of CANON.filter((c) => c[0] === l)) out.push(`- ${l === "tiff" ? `No. ${rank}` : `Films of ${rank}`}: ${title} (${yr}), directed by ${director}`); out.push(""); }
  const ks = I.titles.filter((t) => t.kingston).sort((a, b) => (b.year || 0) - (a.year || 0));
  if (ks.length) { out.push("## Films and series shot in Kingston, Ontario", ""); for (const t of ks) out.push(`- ${t.title}${t.year ? ` (${t.year})` : ""}, ${(KINDS[t.kind] || "film").toLowerCase()}: filmed at ${t.kingston.where}. ${t.kingston.note || ""} Page: ${titleUrl(t)}`); out.push(""); }
  for (const p of I.people.filter((x) => x.local)) {
    const d = personDetail(p.slug);
    out.push(`## ${d.name} (local cast & crew)`, `Profile: ${d.url}`, `Roles: ${d.rolesAll.join(", ")}${d.location ? `. Based in ${d.location}` : ""}.`, d.headline, summarize(d.bio, 600), d.credits.length ? `Credits: ${d.credits.slice(0, 10).map((c) => `${c.title}${c.year ? ` (${c.year})` : ""}, ${c.role}`).join("; ")}` : "", "");
  }
  return out.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n") + "\n";
}
