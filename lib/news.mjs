// News & Events store: data/news.json (seeded from lib/news-seed.json on first start),
// a small safe Markdown renderer, and the server-rendered /news pages.
import { DATA_DIR as _DATA_DIR } from "./paths.mjs";
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { ROOT } from "./labs.mjs";
import { slugify, summarize } from "./locations.mjs";

const DATA_DIR = _DATA_DIR;
const FILE = join(DATA_DIR, "news.json");
const SEED = join(ROOT, "lib", "news-seed.json");
mkdirSync(DATA_DIR, { recursive: true });

export const TYPES = {
  "press-release": "Press release",
  post: "Post",
  article: "Article",
  event: "Event",
  "in-the-news": "In the news",
  "investor-update": "Investor update",
  presentation: "Presentation",
};

// ---- store ----
export function load() {
  if (!existsSync(FILE)) return seed();
  try { return JSON.parse(readFileSync(FILE, "utf8")); } catch { return []; }
}
export function save(list) {
  list.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || ""));
  const tmp = FILE + ".tmp";
  writeFileSync(tmp, JSON.stringify(list, null, 2) + "\n");
  renameSync(tmp, FILE);
}
function seed() {
  if (!existsSync(SEED)) return [];
  const list = [];
  for (const raw of JSON.parse(readFileSync(SEED, "utf8"))) {
    const item = normalize({ ...raw, seeded: true });
    item.slug = uniqueSlug(list, item.slug || item.title, item.id);
    list.push(item);
  }
  save(list);
  console.log(`[news] seeded ${list.length} past posts from brandedtofilm.com into data/news.json`);
  return list;
}

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const line = (v, max) => str(v, max).replace(/\s+/g, " ");
const localDay = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD in the server's own time zone
const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? v : "");
/** Only http(s), mailto and same-site links are kept. */
export function safeUrl(u, { allowMail = false } = {}) {
  const s = String(u || "").trim();
  if (!s) return "";
  if (/^\/(?!\/)/.test(s)) return s.slice(0, 600);
  if (allowMail && /^mailto:[^\s<>"]+$/i.test(s)) return s.slice(0, 600);
  try { const x = new URL(s); return x.protocol === "https:" || x.protocol === "http:" ? x.href.slice(0, 600) : ""; } catch { return ""; }
}

/** Video embeds from a short list of hosts, turned into their player URL. */
export function embedUrl(u) {
  const s = safeUrl(u); if (!s) return "";
  let x; try { x = new URL(s); } catch { return ""; }
  const h = x.hostname.replace(/^www\./, "");
  if (h === "youtu.be") return `https://www.youtube-nocookie.com/embed/${x.pathname.slice(1).split("/")[0]}`;
  if (h === "youtube.com" || h === "m.youtube.com" || h === "youtube-nocookie.com") {
    const id = x.searchParams.get("v") || (x.pathname.match(/\/(?:embed|shorts|live)\/([\w-]{6,})/) || [])[1];
    return id ? `https://www.youtube-nocookie.com/embed/${id}` : "";
  }
  if (h === "vimeo.com" || h === "player.vimeo.com") { const id = (x.pathname.match(/(\d{5,})/) || [])[1]; return id ? `https://player.vimeo.com/video/${id}` : ""; }
  if (h === "globalnews.ca") { const id = (x.pathname.match(/\/video\/(?:embed\/)?(\d{5,})/) || [])[1]; return id ? `https://globalnews.ca/video/embed/${id}/` : ""; }
  if (h === "facebook.com" && /\/videos\//.test(x.pathname)) return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(`https://www.facebook.com${x.pathname}`)}&show_text=false`;
  return "";
}

/** Cleans what the admin form sends into a stored item. */
export function normalize(input, existing = {}) {
  const keep = (k, v) => (input[k] === undefined ? existing[k] : v);
  const now = new Date().toISOString();
  const title = line(keep("title", input.title), 200) || existing.title || "";
  if (!title) throw new Error("A post needs a title.");
  const type = TYPES[input.type] ? input.type : existing.type || "post";
  const body = keep("body", str(input.body, 40_000)) || "";
  const tags = keep("tags", (Array.isArray(input.tags) ? input.tags : String(input.tags || "").split(","))
    .map((t) => line(t, 40)).filter(Boolean).slice(0, 12)) || [];
  return {
    id: existing.id || randomUUID(),
    slug: slugify(keep("slug", line(input.slug, 90)) || title),
    type,
    title,
    date: isoDate(keep("date", input.date)) || existing.date || localDay(),
    excerpt: keep("excerpt", line(input.excerpt, 400)) || "",
    body,
    cover: keep("cover", safeUrl(input.cover)) || "",
    coverAlt: keep("coverAlt", line(input.coverAlt, 200)) || "",
    source: keep("source", line(input.source, 120)) || "",
    sourceUrl: keep("sourceUrl", safeUrl(input.sourceUrl)) || "",
    embed: keep("embed", embedUrl(input.embed) ? safeUrl(input.embed) : "") || "",
    eventDate: isoDate(keep("eventDate", input.eventDate)) || "",
    eventTime: keep("eventTime", line(input.eventTime, 40)) || "",
    venue: keep("venue", line(input.venue, 200)) || "",
    ticketsUrl: keep("ticketsUrl", safeUrl(input.ticketsUrl)) || "",
    file: keep("file", safeUrl(input.file)) || "",
    fileLabel: keep("fileLabel", line(input.fileLabel, 80)) || "",
    tags,
    published: input.published === undefined ? existing.published !== false : Boolean(input.published),
    seeded: existing.seeded || Boolean(input.seeded),
    createdAt: existing.createdAt || now,
    updatedAt: now,
  };
}

export function uniqueSlug(list, wanted, id) {
  const base = slugify(wanted).slice(0, 80) || "post";
  let s = base, n = 2;
  while (list.some((x) => x.slug === s && x.id !== id)) s = `${base}-${n++}`;
  return s;
}

export const published = (list = load()) => list.filter((x) => x.published);
export const excerptOf = (x) => x.excerpt || summarize(plain(x.body), 220);

// ---- Markdown (small, safe subset) ----
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function inline(text) {
  // Links first, swapped for placeholders so their URLs aren't touched by the emphasis rules.
  const links = [];
  let s = text.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
    const u = safeUrl(url, { allowMail: true });
    if (!u) return label;
    const ext = /^https?:/.test(u);
    links.push(`<a href="${esc(u)}"${ext ? ' target="_blank" rel="noopener"' : ""}>${emph(esc(label))}${ext ? '<span class="vh"> (opens in a new tab)</span>' : ""}</a>`);
    return `\u0000${links.length - 1}\u0000`;
  });
  s = emph(esc(s));
  return s.replace(/\u0000(\d+)\u0000/g, (m, i) => links[+i]);
}
function emph(s) {
  return s.replace(/\*\*\*([^*\n]+?)\*\*\*/g, "<strong><em>$1</em></strong>")
    .replace(/\*\*([^*\n]+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\n]+?)\*(?!\w)/g, "$1<em>$2</em>");
}
export function markdown(src) {
  const out = [];
  for (const block of String(src || "").replace(/\r/g, "").split(/\n{2,}/)) {
    const b = block.trim(); if (!b) continue;
    const lines = b.split("\n");
    if (/^#{2,3}\s/.test(b) && lines.length === 1) { out.push(`<h${b.startsWith("###") ? 3 : 2}>${inline(b.replace(/^#+\s*/, ""))}</h${b.startsWith("###") ? 3 : 2}>`); continue; }
    if (lines.every((l) => /^\s*[-*]\s+/.test(l))) { out.push(`<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*]\s+/, ""))}</li>`).join("")}</ul>`); continue; }
    if (lines.every((l) => /^>\s?/.test(l))) { out.push(`<blockquote><p>${lines.map((l) => inline(l.replace(/^>\s?/, ""))).join("<br>")}</p></blockquote>`); continue; }
    out.push(`<p>${lines.map(inline).join("<br>")}</p>`);
  }
  return out.join("\n");
}
export const plain = (src) => String(src || "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*#>]/g, "").replace(/^\s*-\s+/gm, "• ").replace(/[ \t]+/g, " ").trim();

// ---- pages ----
const fmt = (d) => { if (!d) return ""; const [y, m, day] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }); };
export const formatDate = fmt;
const isPast = (x) => x.type === "event" && x.eventDate && x.eventDate < localDay();

function card(x) {
  const ext = x.type === "in-the-news" && !x.body && !x.embed && x.sourceUrl;
  const href = ext ? x.sourceUrl : `/news/${x.slug}`;
  const meta = [TYPES[x.type], x.type === "in-the-news" && x.source ? x.source : "", fmt(x.date)].filter(Boolean).join(" · ");
  return `<article class="card${x.cover ? " has-img" : ""}" data-type="${esc(x.type)}">
  ${x.cover ? `<a class="thumb" href="${esc(href)}" tabindex="-1" aria-hidden="true"${ext ? ' target="_blank" rel="noopener"' : ""}><img src="${esc(x.cover)}" alt="" loading="lazy"></a>` : ""}
  <div class="body">
    <p class="meta">${esc(meta)}</p>
    <h3><a href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ""}>${esc(x.title)}${ext ? ' <span aria-hidden="true">↗</span><span class="vh"> (opens ' + esc(x.source || "the source") + ' in a new tab)</span>' : ""}</a></h3>
    ${x.type === "event" && x.eventDate ? `<p class="when">${isPast(x) ? "Was " : ""}${esc(fmt(x.eventDate))}${x.eventTime ? " · " + esc(x.eventTime) : ""}${x.venue ? " · " + esc(x.venue) : ""}</p>` : ""}
    <p class="ex">${esc(excerptOf(x))}</p>
  </div>
</article>`;
}

export function renderList(template, list) {
  const items = published(list);
  const today = localDay();
  const upcoming = items.filter((x) => x.type === "event" && x.eventDate >= today).sort((a, b) => a.eventDate.localeCompare(b.eventDate));
  const counts = Object.fromEntries(Object.keys(TYPES).map((t) => [t, items.filter((x) => x.type === t).length]));
  const filters = `<button type="button" class="f" aria-pressed="true" data-f="">All <span>${items.length}</span></button>` +
    Object.entries(TYPES).filter(([t]) => counts[t]).map(([t, label]) => `<button type="button" class="f" aria-pressed="false" data-f="${t}">${esc(label)} <span>${counts[t]}</span></button>`).join("");
  const up = upcoming.length ? `<section class="upcoming" aria-labelledby="up"><p class="eyebrow" id="up">Coming up</p>${upcoming.map(card).join("")}</section>` : "";
  return template
    .replace("<!--NEWS:FILTERS-->", filters)
    .replace("<!--NEWS:UPCOMING-->", up)
    .replace("<!--NEWS:LIST-->", items.length ? items.map(card).join("\n") : '<p class="none">No news yet.</p>');
}

export function renderArticle(template, x, list) {
  const items = published(list);
  const i = items.findIndex((n) => n.id === x.id);
  const newer = i > 0 ? items[i - 1] : null, older = i >= 0 && i < items.length - 1 ? items[i + 1] : null;
  const emb = embedUrl(x.embed);
  const facts = x.type === "event" ? `<dl class="facts">
      ${x.eventDate ? `<div><dt>When</dt><dd>${esc(fmt(x.eventDate))}${x.eventTime ? ", " + esc(x.eventTime) : ""}${isPast(x) ? " (past event)" : ""}</dd></div>` : ""}
      ${x.venue ? `<div><dt>Where</dt><dd>${esc(x.venue)}</dd></div>` : ""}
      ${x.ticketsUrl && !isPast(x) ? `<div><dt>Tickets</dt><dd><a href="${esc(x.ticketsUrl)}" target="_blank" rel="noopener">Get tickets ↗</a></dd></div>` : ""}
    </dl>` : "";
  const doc = x.file ? `<p class="src"><a class="btn btn-solid" href="${esc(x.file)}" target="_blank" rel="noopener" download>${esc(x.fileLabel || (x.type === "presentation" ? "Download the presentation" : "Download the document"))}${/\.pdf$/i.test(x.file) ? " (PDF)" : ""} ↓</a></p>` : "";
  const src = x.sourceUrl ? `<p class="src"><a class="btn" href="${esc(x.sourceUrl)}" target="_blank" rel="noopener">${x.type === "in-the-news" ? "Read the full story at " + esc(x.source || "the source") : "Original source"} ↗</a></p>` : "";
  const html = `
    <p class="meta"><a href="/news?type=${esc(x.type)}">${esc(TYPES[x.type])}</a>${x.source ? " · " + esc(x.source) : ""} · <time datetime="${esc(x.date)}">${esc(fmt(x.date))}</time></p>
    <h1 class="display">${esc(x.title)}</h1>
    ${x.excerpt ? `<p class="lede">${esc(x.excerpt)}</p>` : ""}
    ${facts}
    ${x.cover ? `<figure class="cover"><img src="${esc(x.cover)}" alt="${esc(x.coverAlt)}"></figure>` : ""}
    ${emb ? `<div class="embed"><iframe src="${esc(emb)}" title="${esc(x.title)}" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>` : ""}
    <div class="prose">${markdown(x.body)}</div>
    ${doc}
    ${src}
    ${x.tags.length ? `<p class="tags">${x.tags.map((t) => `<span>${esc(t)}</span>`).join("")}</p>` : ""}
    <nav class="pager" aria-label="More news">
      ${older ? `<a href="/news/${esc(older.slug)}"><small>← Older</small>${esc(older.title)}</a>` : "<span></span>"}
      ${newer ? `<a class="r" href="/news/${esc(newer.slug)}"><small>Newer →</small>${esc(newer.title)}</a>` : "<span></span>"}
    </nav>`;
  return template
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(x.title)} — Branded to Film</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(excerptOf(x))}">`)
    .replace("<!--NEWS:ARTICLE-->", html);
}

/** Latest few for the home page. */
export function renderLatest(n = 3, list) {
  return published(list).slice(0, n).map((x) => {
    const ext = x.type === "in-the-news" && !x.body && !x.embed && x.sourceUrl;
    return `<a href="${esc(ext ? x.sourceUrl : "/news/" + x.slug)}"${ext ? ' target="_blank" rel="noopener"' : ""}><span class="tag">${esc(TYPES[x.type])}</span><span class="t">${esc(x.title)}</span><span class="arrow" aria-hidden="true">${ext ? "↗" : "→"}</span></a>`;
  }).join("\n      ");
}

/** Plain text for the assistant (feeds and the site crawl). */
export function feedMarkdown(list) {
  return "# Branded to Film: news, press releases and events\n\n" + published(list).map((x) =>
    `## ${x.title}\n${TYPES[x.type]} · ${x.date}${x.source ? " · " + x.source : ""}\n${x.type === "event" && x.eventDate ? `Event: ${x.eventDate} ${x.eventTime} ${x.venue}\n` : ""}Page: /news/${x.slug}\n\n${[excerptOf(x), plain(x.body)].filter(Boolean).join("\n\n")}\n`).join("\n");
}

// ---- investor relations page ----
function irRow(x) {
  const href = x.type === "in-the-news" && !x.body && !x.embed && x.sourceUrl ? x.sourceUrl : `/news/${x.slug}`;
  const ext = href.startsWith("http");
  const when = x.type === "event" && x.eventDate ? `${fmt(x.eventDate)}${x.eventTime ? " · " + x.eventTime : ""}${x.venue ? " · " + x.venue : ""}` : fmt(x.date);
  return `<li><a href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ""}><span class="d">${esc(when)}</span><span class="t">${esc(x.title)}</span>${x.file ? '<span class="f">PDF</span>' : ""}<span class="ar" aria-hidden="true">${ext ? "↗" : "→"}</span></a></li>`;
}
export function renderInvestors(template, list) {
  const items = published(list);
  const today = localDay();
  const pick = (type, n) => items.filter((x) => x.type === type).slice(0, n);
  const block = (rows, empty) => rows.length ? `<ul class="ir-list">${rows.map(irRow).join("")}</ul>` : `<p class="ir-empty">${empty}</p>`;
  const upcoming = items.filter((x) => x.type === "event" && x.eventDate >= today).sort((a, b) => a.eventDate.localeCompare(b.eventDate)).slice(0, 4);
  return template
    .replace("<!--IR:UPDATES-->", block(pick("investor-update", 4), "Our first investor update is on its way. Request investor materials below to receive it."))
    .replace("<!--IR:PRESS-->", block(pick("press-release", 4), "No press releases yet."))
    .replace("<!--IR:PRESENTATIONS-->", block(pick("presentation", 4), "The current investor presentation is shared with qualified investors on request."))
    .replace("<!--IR:EVENTS-->", block(upcoming, "No upcoming events right now. Past screenings and events are in <a href=\"/news?type=event\">News &amp; Events</a>."));
}
