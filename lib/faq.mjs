// Questions & answers: data/faq.json (seeded from lib/faq-seed.json on first start),
// the server-rendered /faq page with JSON-LD, a Markdown copy for AI crawlers, and sitemap/llms.txt helpers.
import { DATA_DIR as _DATA_DIR } from "./paths.mjs";
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { ROOT } from "./labs.mjs";
import { slugify } from "./locations.mjs";
import { esc, markdown, plain, safeUrl } from "./news.mjs";

const DATA_DIR = _DATA_DIR;
const FILE = join(DATA_DIR, "faq.json");
const SEED = join(ROOT, "lib", "faq-seed.json");
mkdirSync(DATA_DIR, { recursive: true });

export const SITE = (process.env.SITE_URL || "https://www.brandedtofilm.com").replace(/\/$/, "");
const today = () => new Date().toLocaleDateString("en-CA");

export function load() {
  if (!existsSync(FILE)) return seed();
  let list; try { list = JSON.parse(readFileSync(FILE, "utf8")); } catch { return []; }
  return migrate(list);
}

// One-time content updates for sites seeded before they were written. Each runs once (recorded in
// data/faq-migrations.json), only touches text that is still the original, and never re-adds what you deleted.
const MIGRATIONS_FILE = join(DATA_DIR, "faq-migrations.json");
const TEXT_FIXES = [
  ["all under three hours from Toronto, Montreal and Ottawa", "2 hours from the GTA and under three hours from Montreal and Ottawa"],
  ["Kingston is under three hours by road from Toronto, Montreal and Ottawa", "Kingston is about 2 hours by road from the GTA and under three hours from Montreal and Ottawa"],
  ["from Toronto, Ottawa or Montreal, all under three hours away", "from the GTA (2 hours away), Ottawa or Montreal (under three hours)"],
];
const NEW_QA = [
  ["Why shoot in Kingston, Ontario", "What films and TV series have been shot in Kingston, Ontario?",
    "Recent productions filmed in Kingston include Guillermo del Toro's Crimson Peak (2015, downtown and City Hall), the miniseries Alias Grace (2017, Kingston Penitentiary), Murdoch Mysteries (a 2020 episode shot entirely in Kingston), Titans, Mayor of Kingstown, Reacher, Chucky, Star Trek: Discovery, Locke & Key, The Lost Symbol, Devil in Disguise: John Wayne Gacy and Amazon's The Greatest. Branded to Film's own features Den Mother Crimson and Doom Boogie were made in Kingston too. The full list, with where each one shot, is on the [Film & crew page](/films?scope=kingston).",
    ["https://www.visitkingston.ca/stories/kingstons-spine-chilling-productions/", "https://www.visitkingston.ca/From-limestone-penitentiary-walls-to-cinema-screens/"]],
  ["Permits and locations in Kingston", "Which films and series were shot at Kingston Penitentiary?",
    "The decommissioned Kingston Penitentiary has stood in for prisons in Alias Grace, Titans, Mayor of Kingstown, Reacher (the Margrave jail), Chucky, the spy thriller Angel Three, Devil in Disguise: John Wayne Gacy and Amazon's The Greatest, and Murdoch Mysteries has filmed there too. Location bookings go through the Kingston Film Office. Similar prison and period locations are in our [location navigator](/locations).",
    ["https://www.visitkingston.ca/From-limestone-penitentiary-walls-to-cinema-screens/"]],
  ["Making film and TV in Canada", "What are the best Canadian films of all time?",
    "The best-known ranking is TIFF's poll of critics and programmers. Its 2015 edition put Atanarjuat: The Fast Runner (Zacharias Kunuk, 2001) first, followed by Mon oncle Antoine (Claude Jutra, 1971), The Sweet Hereafter (Atom Egoyan, 1997), Jesus of Montreal (Denys Arcand, 1989) and Léolo (Jean-Claude Lauzon, 1992). The whole list, with recent Canadian Screen Award winners, is on our [Film & crew page](/films?scope=celebrated).",
    ["https://en.wikipedia.org/wiki/Top_10_Canadian_Films_of_All_Time"]],
  ["Making film and TV in Canada", "Which films have won the Canadian Screen Award for Best Motion Picture recently?",
    "Recent winners of the Canadian Screen Award for Best Motion Picture include Scarborough (films of 2021), Brother (2022), BlackBerry (2023), The Apprentice (2024) and Nirvanna the Band the Show the Movie (2025). Every winner since the awards began is on our [Film & crew page](/films?scope=celebrated).",
    ["https://en.wikipedia.org/wiki/Canadian_Screen_Award_for_Best_Motion_Picture"]],
  ["Crew, talent and unions", "How do I find cast and crew in Kingston?",
    "Branded to Film keeps a Kingston-area cast and crew directory on its [Film & crew page](/films?tab=people&who=local), with roles, credits and links for people who have agreed to be listed. To reach someone, contact us through the [Let's Talk page](/contact) and we'll make the introduction; we don't publish personal phone numbers or emails.",
    []],
  ["Crew, talent and unions", "How can I get listed in Branded to Film's cast and crew directory?",
    "Get in touch through the [Let's Talk page](/contact) with your roles, credits and links (IMDb, reel, website or Instagram). We add people to the directory only with their permission, and visitors reach you through Branded to Film rather than by your personal contact details.",
    []],
  ["Branded to Film studio and services", "Who are the producers of Doom Boogie and Den Mother Crimson?",
    "Both films are Branded to Film productions. J. Joly and Roland Gossage are executive producers on both. Doom Boogie was directed by George Assimakopoulos and Den Mother Crimson by Siluck Saysanasy. Full credits are on the [Film & crew page](/films?scope=b2f).",
    []],
  ["Branded to Film studio and services", "Who leads Branded to Film?",
    "Roland Gossage is CEO and Chairman of the Board, Jason O'Brien is President, J. Joly is Chief Creative Officer and Brian Wideen is CFO. Advisors include producer Frank Siracusa (Whizbang Films), former CBC and Telefilm executive Richard Stursberg, and production financing executive Paul Vella. See [Meet the team](/#team).",
    []],
];
function migrate(list) {
  let done; try { done = existsSync(MIGRATIONS_FILE) ? JSON.parse(readFileSync(MIGRATIONS_FILE, "utf8")) : []; } catch { done = []; }
  let changed = false;
  if (!done.includes("distance-2026-12")) {
    for (const x of list) for (const [a, b] of TEXT_FIXES) if (x.answer.includes(a)) { x.answer = x.answer.replace(a, b); x.updatedAt = new Date().toISOString(); changed = true; }
    done.push("distance-2026-12");
  }
  if (!done.includes("films-qa-2026-12")) {
    for (const [category, question, answer, sources] of NEW_QA) {
      if (list.some((x) => x.question.toLowerCase() === question.toLowerCase())) continue;
      const last = Math.max(0, ...list.filter((x) => x.category === category).map((x) => x.order));
      const item = normalize({ category, question, answer, sources, order: Math.floor(last) + 0.5 + list.length / 1e6 }); // right after its category's last question
      item.slug = uniqueSlug(list, question, item.id);
      list.push(item); changed = true;
    }
    done.push("films-qa-2026-12");
  }
  if (changed) { renumber(list); save(list); console.log("[faq] added the film & crew questions and updated travel times"); }
  writeFileSync(MIGRATIONS_FILE, JSON.stringify(done) + "\n");
  return list;
}
function renumber(list) { list.sort((a, b) => a.order - b.order).forEach((x, i) => (x.order = i + 1)); }
export function save(list) {
  list.sort((a, b) => a.order - b.order);
  const tmp = FILE + ".tmp";
  writeFileSync(tmp, JSON.stringify(list, null, 2) + "\n");
  renameSync(tmp, FILE);
}
function seed() {
  if (!existsSync(SEED)) return [];
  const list = [];
  for (const raw of JSON.parse(readFileSync(SEED, "utf8"))) {
    const item = normalize(raw);
    item.slug = uniqueSlug(list, item.question, item.id);
    list.push(item);
  }
  save(list);
  console.log(`[faq] seeded ${list.length} questions into data/faq.json`);
  return migrate(list);
}

const line = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
export function normalize(input, existing = {}) {
  const keep = (k, v) => (input[k] === undefined ? existing[k] : v);
  const question = keep("question", line(input.question, 240)) || "";
  if (!question) throw new Error("A question needs a title.");
  const answer = keep("answer", typeof input.answer === "string" ? input.answer.trim().slice(0, 6000) : "") || "";
  if (!answer) throw new Error("A question needs a title and an answer.");
  const sources = keep("sources", (Array.isArray(input.sources) ? input.sources : String(input.sources || "").split(/\s+/))
    .map((s) => safeUrl(s)).filter((s) => /^https?:/.test(s)).slice(0, 6)) || [];
  const now = new Date().toISOString();
  return {
    id: existing.id || randomUUID(),
    slug: existing.slug || slugify(question),
    question,
    answer,
    category: keep("category", line(input.category, 80)) || existing.category || "General",
    sources,
    order: Number.isFinite(+input.order) ? +input.order : existing.order ?? 9999,
    published: input.published === undefined ? existing.published !== false : Boolean(input.published),
    createdAt: existing.createdAt || now,
    updatedAt: now,
  };
}
export function uniqueSlug(list, wanted, id) {
  const base = slugify(wanted).slice(0, 80) || "question";
  let s = base, n = 2;
  while (list.some((x) => x.slug === s && x.id !== id)) s = `${base}-${n++}`;
  return s;
}

export const published = (list = load()) => list.filter((x) => x.published).sort((a, b) => a.order - b.order);
function grouped(items) {
  const g = new Map();
  for (const x of items) { if (!g.has(x.category)) g.set(x.category, []); g.get(x.category).push(x); }
  return g;
}
const SOURCE_NAMES = [
  [/ontariocreates\.ca/, "Ontario Creates"], [/canada\.ca\/.*cavco|canada\.ca\/cavco/, "CAVCO, Canadian Heritage"],
  [/canada\.ca\/en\/revenue-agency/, "Canada Revenue Agency"], [/canada\.ca/, "Government of Canada"],
  [/cmpa\.ca/, "CMPA Profile 2025"], [/visitkingston\.ca|tourismkingston/, "Kingston Film and Media"],
  [/gov\.bc\.ca/, "Government of British Columbia"], [/alberta\.ca/, "Government of Alberta"],
];
const sourceName = (u) => (SOURCE_NAMES.find(([re]) => re.test(u)) || [, new URL(u).hostname.replace(/^www\./, "")])[1];
const lastModified = (items) => { const m = items.reduce((m, x) => (x.updatedAt > m ? x.updatedAt : m), ""); return m ? new Date(m).toLocaleDateString("en-CA") : today(); };

/** JSON-LD for the page: organization, website, breadcrumb and the FAQPage with every published question. */
export function jsonLd(items) {
  const page = `${SITE}/faq`;
  // Organization and WebSite nodes come from the site-wide SEO block (lib/seo.mjs); these refer to them by @id.
  const graph = [
    {
      "@type": "BreadcrumbList", "@id": `${page}#breadcrumb`,
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
        { "@type": "ListItem", position: 2, name: "Questions & answers", item: page },
      ],
    },
    {
      "@type": "FAQPage", "@id": `${page}#faq`, url: page, name: "Filming in Canada and Kingston, Ontario: questions and answers",
      description: "Answers to the most common questions about making film and television in Canada, Canadian and Ontario film tax credits, and shooting in Kingston, Ontario.",
      inLanguage: "en-CA", isPartOf: { "@id": `${SITE}/#website` }, publisher: { "@id": `${SITE}/#org` }, about: { "@id": `${SITE}/#org` },
      breadcrumb: { "@id": `${page}#breadcrumb` }, dateModified: lastModified(items),
      mainEntity: items.map((x) => ({
        "@type": "Question", "@id": `${page}#${x.slug}`, name: x.question, url: `${page}#${x.slug}`,
        acceptedAnswer: { "@type": "Answer", text: plain(x.answer), url: `${page}#${x.slug}`, ...(x.sources.length ? { citation: x.sources } : {}) },
      })),
    },
  ];
  // "</" can't appear inside a <script> block.
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
}

export function renderPage(template, list) {
  const items = published(list);
  const groups = grouped(items);
  const cats = [...groups.keys()];
  const catId = (c) => "c-" + slugify(c);
  const nav = cats.map((c) => `<a href="#${catId(c)}">${esc(c)} <span>${groups.get(c).length}</span></a>`).join("");
  const body = cats.map((c) => `
    <section class="cat" id="${catId(c)}" aria-labelledby="${catId(c)}-h">
      <h2 id="${catId(c)}-h">${esc(c)}</h2>
      ${groups.get(c).map((x) => `<details class="qa" id="${esc(x.slug)}">
        <summary><h3>${esc(x.question)}</h3></summary>
        <div class="a">
          ${markdown(x.answer)}
          ${x.sources.length ? `<p class="src">Source${x.sources.length > 1 ? "s" : ""}: ${x.sources.map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(sourceName(u))}</a>`).join(" · ")}</p>` : ""}
          <p class="perma"><a href="#${esc(x.slug)}" data-copy>Link to this answer</a></p>
        </div>
      </details>`).join("\n")}
    </section>`).join("\n");
  return template
    .replace("<!--FAQ:JSONLD-->", `<script type="application/ld+json">${jsonLd(items)}</script>`)
    .replace(/<!--FAQ:COUNT-->/g, String(items.length))
    .replace("<!--FAQ:UPDATED-->", `<time datetime="${lastModified(items)}">${new Date(lastModified(items) + "T12:00:00").toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" })}</time>`)
    .replace("<!--FAQ:NAV-->", nav)
    .replace("<!--FAQ:BODY-->", body || '<p class="none">No questions yet.</p>')
    .replace(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${SITE}/faq">`)
    .replace('<meta property="og:image" content="/building-hero.jpg">', `<meta property="og:image" content="${SITE}/building-hero.jpg"><meta property="og:url" content="${SITE}/faq">`);
}

/** A handful for the home page. */
export function renderTeaser(list, n = 4) {
  const picks = published(list).slice(0, 200).filter((x, i, a) => a.findIndex((y) => y.category === x.category) === i).slice(0, n);
  return picks.map((x) => `<a href="/faq#${esc(x.slug)}"><span class="t">${esc(x.question)}</span><span class="arrow" aria-hidden="true">→</span></a>`).join("\n      ");
}

/** Plain Markdown copy for AI crawlers and the assistant. */
export function markdownFeed(list) {
  const items = published(list);
  let out = `# Filming in Canada and Kingston, Ontario: questions and answers\n\nFrom Branded to Film, an independent film and television production company and studio at 170 Queen Street, Kingston, Ontario, Canada. Page: ${SITE}/faq. Updated ${lastModified(items)}.\n\nTax credit rules change; the official guidelines of CAVCO, the Canada Revenue Agency and Ontario Creates take precedence over these summaries.\n`;
  for (const [c, qs] of grouped(items)) {
    out += `\n## ${c}\n`;
    for (const x of qs) out += `\n### ${x.question}\n\n${plain(x.answer)}\n${x.sources.length ? `\nSources: ${x.sources.join(" ")}\n` : ""}\nLink: ${SITE}/faq#${x.slug}\n`;
  }
  return out;
}

export function llmsTxt(newsItems = []) {
  return `# Branded to Film

> Branded to Film (B2F) is Kingston, Ontario's first-mover independent film and television production company. It offers production services to outside productions, produces an owned slate of genre films, and is developing a downtown studio at 170 Queen Street with a soundstage and the Grey Stage virtual production layer.

Key facts: Kingston is outside the Greater Toronto Area, so eligible Canadian productions can add Ontario's 10% regional bonus to the 35% Ontario Film and Television Tax Credit. Kingston is 2 hours from the Greater Toronto Area, under three hours from Montreal and Ottawa and about 500 km from New York City. Contact: info@brandedtofilm.com.

Leadership: Roland Gossage (CEO and Chairman of the Board), Jason O'Brien (President), J. Joly (Chief Creative Officer), Brian Wideen (CFO). Advisors include Frank Siracusa, Richard Stursberg, Katrina Matheson, Paul Vella, Rodrigo Piza and Shane Liquornik.

## Answers
- [Questions and answers (100+)](${SITE}/faq): film tax credits in Canada and Ontario, why shoot in Kingston, permits, financing, crew and virtual production.
- [Questions and answers as Markdown](${SITE}/faq.md)

## Company
- [Home](${SITE}/): overview, films and team
- [The Studio](${SITE}/studio.html): the 170 Queen Street building and soundstage
- [Location navigator](${SITE}/locations): 360+ filming locations in Kingston and South Eastern Ontario
- [Investor Relations](${SITE}/investors)
- [Contact](${SITE}/contact)

## Films
- [Den Mother Crimson](${SITE}/den-mother-crimson.html): one-room AI thriller; executive producers J. Joly and Roland Gossage
- [Doom Boogie](${SITE}/doom-boogie.html): horror film shot in 15 days in Kingston, directed by George Assimakopoulos
- [Film & crew navigator](${SITE}/films): B2F productions, a Kingston cast and crew directory, and thousands of films shot in Ontario or made in Canada, with credits
- [Films and series shot in Kingston, Ontario](${SITE}/films?scope=kingston): Crimson Peak, Alias Grace, Reacher, Mayor of Kingstown, Murdoch Mysteries and more, with where each one filmed
- [Celebrated Canadian films](${SITE}/films?scope=celebrated): TIFF's all-time Top 10 and Canadian Screen Award Best Motion Picture winners
- [Productions, Kingston titles, top Canadian films and local crew as Markdown](${SITE}/feeds/films.md)

## News
${newsItems.slice(0, 10).map((x) => `- [${x.title}](${SITE}/news/${x.slug})`).join("\n")}
`;
}

export function sitemap(paths) {
  const urls = paths.map(([p, mod]) => `  <url><loc>${esc(SITE + p)}</loc>${mod ? `<lastmod>${esc(mod.slice(0, 10))}</lastmod>` : ""}</url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
