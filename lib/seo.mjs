// Site-wide SEO & AEO: page defaults, admin overrides (data/seo.json), and the <head> every HTML page is served with:
// title, description, keywords, canonical, robots, Open Graph / Twitter cards, verification tags, structured data (JSON-LD)
// and any custom head code. Also robots.txt rules and sitemap entries.
import { DATA_DIR as _DATA_DIR } from "./paths.mjs";
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./labs.mjs";

const DATA_DIR = _DATA_DIR;
const FILE = join(DATA_DIR, "seo.json");
mkdirSync(DATA_DIR, { recursive: true });

export const SITE = (process.env.SITE_URL || "https://www.brandedtofilm.com").replace(/\/$/, "");
const STUDIO_GEO = { latitude: 44.2327479, longitude: -76.4860677 };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const abs = (u) => (!u ? "" : /^https?:\/\//.test(u) ? u : SITE + (u.startsWith("/") ? u : "/" + u));
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length <= n ? s : s.slice(0, s.lastIndexOf(" ", n - 1)).replace(/[,;:.]$/, "") + "…"; };

// ---------- defaults for the fixed pages ----------
export const PAGES = {
  "/": {
    label: "Home", group: "Main pages", priority: 1.0,
    title: "Kingston, Ontario Film Studio & Production | Branded to Film",
    description: "Kingston's independent film studio and production company: production services, an owned genre film slate and a downtown soundstage in Kingston, Ontario.",
    keywords: ["film studio", "Kingston film production", "Ontario production services", "Canadian film tax credits"],
    image: "/building-hero.jpg",
  },
  "/studio.html": {
    label: "The Studio", group: "Main pages", priority: 0.9,
    title: "Kingston Soundstage at 170 Queen Street | Branded to Film",
    description: "A 19,167 sq ft former broadcast centre at 170 Queen Street with a 23 ft clear-span Kingston soundstage, production offices, courtyard and the Grey Stage.",
    keywords: ["Kingston soundstage", "film studio Ontario", "Grey Stage", "virtual production Kingston"],
    image: "/building.jpg",
  },
  "/den-mother-crimson.html": {
    label: "Den Mother Crimson", group: "Films", priority: 0.7,
    title: "Den Mother Crimson: A One-Room AI Thriller | Branded to Film",
    description: "Den Mother Crimson is a one-room AI thriller written by J. Joly and J. Hirschfield and made in Kingston, Ontario, starring Daniel Kash and Enuka Okuma.",
    keywords: ["Den Mother Crimson", "Kingston film", "AI thriller", "Canadian genre film"],
    image: "https://brandedtofilm.com/wp-content/uploads/2024/01/DMC-POSTER-PRINT-FINAL.jpg",
  },
  "/doom-boogie.html": {
    label: "Doom Boogie", group: "Films", priority: 0.7,
    title: "Doom Boogie: Rock-and-Roll Horror Made in Kingston | B2F",
    description: "Doom Boogie is a rock-and-roll horror film directed by George Assimakopoulos, shot in 15 days in Kingston, Ontario with more than 85% local cast and crew.",
    keywords: ["Doom Boogie", "Kingston horror film", "Canadian horror", "George Assimakopoulos"],
    image: "https://brandedtofilm.com/wp-content/uploads/2025/01/DOOM-BOOGIE-11x17-1-663x1024.png",
  },
  "/locations": {
    label: "Location navigator", group: "Main pages", priority: 0.9,
    title: "360+ Film Locations in Kingston & Eastern Ontario | B2F",
    description: "Browse 360+ film locations in Kingston and South Eastern Ontario on a map: historic prisons, limestone streets, waterfronts, farms, forts and more.",
    keywords: ["film locations", "Kingston filming locations", "Ontario film locations", "location scouting Kingston"],
    image: "/kingston-map.jpg",
  },
  "/films": {
    label: "Films, cast & crew", group: "Main pages", priority: 0.8,
    title: "Films, Cast & Crew Shot in Ontario & Canada | Branded to Film",
    description: "Search Branded to Film productions, Kingston-area cast and crew, and thousands of films and series shot in Ontario or made in Canada, with full credits.",
    keywords: ["Kingston film crew", "Ontario film cast and crew", "films shot in Ontario", "Canadian films", "Kingston actors"],
    image: "/kingston-map.jpg",
  },
  "/news": {
    label: "News & Events", group: "Main pages", priority: 0.8,
    title: "Kingston Film News, Press & Events | Branded to Film",
    description: "Kingston film news: press releases, stories, screenings and coverage of Branded to Film and the city's growing film and television industry.",
    keywords: ["Kingston film news", "Branded to Film press releases", "film events Kingston"],
  },
  "/faq": {
    label: "FAQ", group: "Main pages", priority: 0.9,
    title: "Canadian Film Tax Credits & Kingston Filming Q&A | B2F",
    description: "Canadian film tax credits explained: CPTC, PSTC, Ontario's OFTTC and regional bonus, plus Kingston permits, locations, financing, crew and virtual production.",
    keywords: ["Canadian film tax credits", "Ontario regional bonus", "film permits Kingston", "OFTTC", "PSTC"],
  },
  "/investors": {
    label: "Investor Relations", group: "Main pages", priority: 0.7,
    title: "Investor Relations | Branded to Film, Kingston, Ontario",
    description: "Branded to Film investor relations: services as the floor, an owned film slate as the ceiling and a downtown Kingston studio as the anchor.",
    keywords: ["investor relations", "film studio investment Canada", "Branded to Film investors"],
  },
  "/contact": {
    label: "Let's Talk (contact)", group: "Main pages", priority: 0.8,
    title: "Contact Branded to Film | 170 Queen Street, Kingston, ON",
    description: "Contact Branded to Film about production services, the studio, locations or investing. 170 Queen Street, Kingston, Ontario. info@brandedtofilm.com.",
    keywords: ["contact Branded to Film", "film production Kingston contact"],
  },
};
const FILE_FOR = { "/": "index.html", "/studio.html": "studio.html", "/den-mother-crimson.html": "den-mother-crimson.html", "/doom-boogie.html": "doom-boogie.html", "/locations": "locations.html", "/films": "films.html", "/news": "news.html", "/faq": "faq.html", "/investors": "investors.html", "/contact": "contact.html" };
/** Canonical form of a request path ("/index.html" -> "/", "/contact/" -> "/contact"). */
export function canonicalPath(p) {
  p = (p || "/").split("?")[0].split("#")[0];
  if (p === "/index.html") return "/";
  if (p.length > 1) p = p.replace(/\/+$/, "");
  if (p === "/contact.html") return "/contact";
  if (p === "/locations.html") return "/locations";
  if (p === "/films.html") return "/films";
  return p || "/";
}

// ---------- store ----------
const EMPTY = { global: {}, pages: {} };
export function load() {
  if (!existsSync(FILE)) return structuredClone(EMPTY);
  try { const d = JSON.parse(readFileSync(FILE, "utf8")); return { global: d.global || {}, pages: d.pages || {} }; } catch { return structuredClone(EMPTY); }
}
function save(d) { const tmp = FILE + ".tmp"; writeFileSync(tmp, JSON.stringify(d, null, 2) + "\n"); renameSync(tmp, FILE); }

export const GLOBAL_DEFAULTS = {
  siteName: "Branded to Film",
  defaultImage: "/building-hero.jpg",
  twitter: "",
  sameAs: ["https://www.instagram.com/wearebrandedtofilm/", "https://www.facebook.com/Branded2Film/", "https://www.linkedin.com/company/branded-to-film/"],
  googleVerification: "",
  bingVerification: "",
  headHtml: "",
  noindexSite: false,
  allowAiCrawlers: true,
};
export const globalSettings = (d = load()) => ({ ...GLOBAL_DEFAULTS, ...d.global });

const str = (v, n) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const url = (v) => { const s = str(v, 600); if (!s) return ""; if (/^\/(?!\/)/.test(s)) return s; try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.href : ""; } catch { return ""; } };
export function validPath(p) { return typeof p === "string" && /^\/[A-Za-z0-9\-._~/%]*$/.test(p) && !p.includes("..") && p.length < 300; }

export function saveGlobal(input) {
  const d = load();
  d.global = {
    siteName: str(input.siteName, 80) || GLOBAL_DEFAULTS.siteName,
    defaultImage: url(input.defaultImage) || GLOBAL_DEFAULTS.defaultImage,
    twitter: str(input.twitter, 40).replace(/^@?/, input.twitter ? "@" : "").replace(/^@$/, ""),
    sameAs: (Array.isArray(input.sameAs) ? input.sameAs : String(input.sameAs || "").split(/\s+/)).map(url).filter((u) => /^https?:/.test(u)).slice(0, 12),
    googleVerification: str(input.googleVerification, 120).replace(/[^A-Za-z0-9_\-=]/g, ""),
    bingVerification: str(input.bingVerification, 120).replace(/[^A-Za-z0-9_\-=]/g, ""),
    headHtml: typeof input.headHtml === "string" ? input.headHtml.slice(0, 20_000) : "",
    noindexSite: Boolean(input.noindexSite),
    allowAiCrawlers: input.allowAiCrawlers !== false,
  };
  save(d); return d.global;
}

export function savePage(input) {
  const path = canonicalPath(input.path);
  if (!validPath(path)) throw new Error("That page address isn't valid. It must start with /.");
  let jsonLd = typeof input.jsonLd === "string" ? input.jsonLd.trim().slice(0, 50_000) : "";
  if (jsonLd) { try { const j = JSON.parse(jsonLd); if (typeof j !== "object" || j === null) throw 0; jsonLd = JSON.stringify(j, null, 2); } catch { throw new Error("The structured data isn't valid JSON. Check brackets, quotes and commas."); } }
  const pr = Number(input.priority);
  const o = {
    title: str(input.title, 120), description: str(input.description, 320),
    keywords: (Array.isArray(input.keywords) ? input.keywords : String(input.keywords || "").split(",")).map((k) => str(k, 60)).filter(Boolean).slice(0, 20),
    canonical: url(input.canonical), ogTitle: str(input.ogTitle, 120), ogDescription: str(input.ogDescription, 320),
    image: url(input.image), imageAlt: str(input.imageAlt, 200),
    noindex: Boolean(input.noindex), nofollow: Boolean(input.nofollow), excludeFromSitemap: Boolean(input.excludeFromSitemap),
    priority: Number.isFinite(pr) && pr >= 0 && pr <= 1 && input.priority !== "" ? Math.round(pr * 10) / 10 : null,
    autoJsonLd: input.autoJsonLd !== false, jsonLd, headHtml: typeof input.headHtml === "string" ? input.headHtml.slice(0, 20_000) : "",
    updatedAt: new Date().toISOString(),
  };
  const d = load(); d.pages[path] = o; save(d); return { path, ...o };
}
export function deletePage(path) { const d = load(); path = canonicalPath(path); const had = Boolean(d.pages[path]); delete d.pages[path]; save(d); return had; }

// ---------- structured data ----------
function orgNode(g) {
  return {
    "@type": ["Organization", "LocalBusiness"], "@id": `${SITE}/#org`, name: g.siteName, alternateName: ["B2F", "B2F Media Inc."],
    url: `${SITE}/`, logo: { "@type": "ImageObject", url: `${SITE}/logo-320.png` }, image: abs(g.defaultImage), email: "info@brandedtofilm.com",
    description: "Independent film and television production company and studio in Kingston, Ontario: production services, an owned genre film slate and a downtown soundstage.",
    address: { "@type": "PostalAddress", streetAddress: "170 Queen Street", addressLocality: "Kingston", addressRegion: "ON", addressCountry: "CA" },
    geo: { "@type": "GeoCoordinates", ...STUDIO_GEO },
    areaServed: [{ "@type": "City", name: "Kingston, Ontario" }, { "@type": "AdministrativeArea", name: "Ontario" }, { "@type": "Country", name: "Canada" }],
    knowsAbout: ["Film production", "Television production", "Production services", "Canadian film tax credits", "Virtual production", "Filming locations in Kingston, Ontario", "Films shot in Kingston, Ontario", "Kingston cast and crew"],
    ...(g.sameAs.length ? { sameAs: g.sameAs } : {}),
    // Leadership, so answer engines can say who runs the company (matches Meet the team on the home page).
    founder: { "@id": `${SITE}/#person-j-joly` },
    employee: TEAM.map(([id, name, jobTitle, sameAs]) => ({ "@type": "Person", "@id": `${SITE}/#person-${id}`, name, jobTitle, worksFor: { "@id": `${SITE}/#org` }, url: `${SITE}/#team`, ...(sameAs.length ? { sameAs } : {}) })),
  };
}
// [id, name, title, profile links] — keep in step with the team cards in public/index.html
const TEAM = [
  ["roland-gossage", "Roland Gossage", "CEO and Chairman of the Board", ["https://www.linkedin.com/in/rolandgossage/", "https://www.imdb.com/name/nm8045091/"]],
  ["jason-obrien", "Jason O'Brien", "President", ["https://www.linkedin.com/in/jasonobriengoal/"]],
  ["j-joly", "J. Joly", "Chief Creative Officer", ["https://www.imdb.com/name/nm1116485/", "https://www.instagram.com/j_dot_joly/"]],
  ["brian-wideen", "Brian Wideen", "Chief Financial Officer", []],
];
const websiteNode = (g) => ({ "@type": "WebSite", "@id": `${SITE}/#website`, url: `${SITE}/`, name: g.siteName, publisher: { "@id": `${SITE}/#org` }, inLanguage: "en-CA" });
function crumbs(list) {
  return { "@type": "BreadcrumbList", itemListElement: list.map(([name, p], i) => ({ "@type": "ListItem", position: i + 1, name, item: abs(p) })) };
}
const movie = (o) => ({ "@type": "Movie", "@id": `${SITE}${o.path}#movie`, url: `${SITE}${o.path}`, productionCompany: { "@id": `${SITE}/#org` }, countryOfOrigin: { "@type": "Country", name: "Canada" }, inLanguage: "en", ...o.data });

function autoGraph(path, ctx, meta, g) {
  const page = { "@type": "WebPage", "@id": `${meta.canonical}#webpage`, url: meta.canonical, name: meta.title, description: meta.description, isPartOf: { "@id": `${SITE}/#website` }, about: { "@id": `${SITE}/#org` }, inLanguage: "en-CA", ...(meta.image ? { primaryImageOfPage: { "@type": "ImageObject", url: meta.image } } : {}) };
  const nodes = [orgNode(g), websiteNode(g)];
  const home = ["Home", "/"];
  if (path === "/") return [...nodes, page];
  if (path === "/faq") return nodes; // the FAQ page carries its own FAQPage + breadcrumb
  if (path === "/studio.html") return [...nodes, page, crumbs([home, ["The Studio", path]]), {
    "@type": "Place", "@id": `${SITE}/studio.html#place`, name: "Branded to Film Studio, 170 Queen Street", description: meta.description,
    address: { "@type": "PostalAddress", streetAddress: "170 Queen Street", addressLocality: "Kingston", addressRegion: "ON", addressCountry: "CA" },
    geo: { "@type": "GeoCoordinates", ...STUDIO_GEO }, floorSize: { "@type": "QuantitativeValue", value: 19167, unitCode: "FTK" },
    amenityFeature: [{ "@type": "LocationFeatureSpecification", name: "Soundstage, 23 ft clear span", value: true }, { "@type": "LocationFeatureSpecification", name: "600-amp power service", value: true }, { "@type": "LocationFeatureSpecification", name: "Private courtyard for parking and load-in", value: true }],
    containedInPlace: { "@type": "City", name: "Kingston, Ontario" },
  }];
  if (path === "/den-mother-crimson.html") return [...nodes, page, crumbs([home, ["The Work", "/#slate"], ["Den Mother Crimson", path]]), movie({ path, data: {
    name: "Den Mother Crimson", description: meta.description, image: meta.image, genre: ["Thriller", "Science fiction"],
    director: { "@type": "Person", name: "Siluck Saysanasy" }, author: [{ "@type": "Person", name: "J. Joly" }, { "@type": "Person", name: "J. Hirschfield" }],
    producer: { "@type": "Person", name: "Roland Gossage" },
    actor: ["Daniel Kash", "Enuka Okuma", "Sara Mitich", "Saad Siddiqui", "Esther Vlessing", "Tom Sinclair"].map((name) => ({ "@type": "Person", name })),
    contentLocation: { "@type": "City", name: "Kingston, Ontario" }, duration: "PT90M",
  } })];
  if (path === "/doom-boogie.html") return [...nodes, page, crumbs([home, ["The Work", "/#slate"], ["Doom Boogie", path]]), movie({ path, data: {
    name: "Doom Boogie", description: meta.description, image: meta.image, genre: ["Horror", "Music"],
    director: { "@type": "Person", name: "George Assimakopoulos" }, author: { "@type": "Person", name: "J. Joly" },
    producer: { "@type": "Person", name: "Roland Gossage" },
    actor: ["Hanorah Hanley", "Ciara Roberts", "Jonas Lewis-Anthony", "Tiffany Dianne Branton", "Reece Presley"].map((name) => ({ "@type": "Person", name })),
    contentLocation: { "@type": "City", name: "Kingston, Ontario" },
  } })];
  if (path === "/contact") return [...nodes, { ...page, "@type": "ContactPage" }, crumbs([home, ["Let's Talk", path]])];
  if (path === "/investors") return [...nodes, page, crumbs([home, ["Investor Relations", path]])];
  if (path === "/news") return [...nodes, { ...page, "@type": "CollectionPage" }, crumbs([home, ["News & Events", path]])];
  if (path === "/locations") return [...nodes, { ...page, "@type": "CollectionPage" }, crumbs([home, ["Locations", path]])];
  if (path === "/films") return [...nodes, { ...page, "@type": "CollectionPage", ...(ctx.list?.length ? { mainEntity: { "@id": `${SITE}/films#list` } } : {}) }, crumbs([home, ["Films, cast & crew", path]]),
    ...(ctx.list?.length ? [{ "@type": "ItemList", "@id": `${SITE}/films#list`, name: "Branded to Film productions, films shot in Kingston and celebrated Canadian films",
      itemListElement: ctx.list.map((x, i) => ({ "@type": "ListItem", position: i + 1, url: SITE + x.url, name: x.name })) }] : [])];
  if (ctx.kind === "film" && ctx.item) {
    const t = ctx.item; const people = (r) => (t.credits.find((c) => c.role === r)?.people || []).map((p) => ({ "@type": "Person", name: p.name, ...(p.url ? { url: SITE + p.url } : {}) }));
    const sameAs = [t.links.imdb, t.links.wikidata, t.links.wikipedia].filter(Boolean);
    return [...nodes, page, crumbs([home, ["Films, cast & crew", "/films"], [t.title, path]]), {
      "@type": t.kind === "series" ? "TVSeries" : "Movie", "@id": `${meta.canonical}#title`, name: t.title, url: meta.canonical, description: meta.description,
      ...(t.date || t.year ? { datePublished: t.date || String(t.year) } : {}), ...(t.genresAll?.length ? { genre: t.genresAll } : {}),
      ...(people("director").length ? { director: people("director") } : {}), ...(people("writer").length ? { author: people("writer") } : {}),
      ...(people("cast").length ? { actor: people("cast").slice(0, 20) } : {}), ...(people("executive-producer").length + people("producer").length ? { producer: [...people("executive-producer"), ...people("producer")] } : {}),
      ...(t.runtime ? { duration: `PT${t.runtime}M` } : {}), ...(meta.image && t.poster ? { image: meta.image } : {}),
      ...(t.b2f ? { productionCompany: { "@id": `${SITE}/#org` } } : {}), ...(t.filmedIn || t.inKingston ? { contentLocation: [...(t.inKingston ? [{ "@type": "Place", name: `${t.inKingston.where}, Kingston, Ontario`, address: { "@type": "PostalAddress", addressLocality: "Kingston", addressRegion: "ON", addressCountry: "CA" } }] : []), ...(t.filmedIn ? [{ "@type": "Place", name: t.filmedIn }] : [])] } : {}),
      ...(t.recognition?.length ? { award: t.recognition.map((r) => r.text) } : {}),
      ...(sameAs.length ? { sameAs } : {}),
    }];
  }
  if (ctx.kind === "person" && ctx.item) {
    const p = ctx.item; const sameAs = Object.values(p.links).filter((u) => u && /^https?:/.test(u));
    return [...nodes, { ...page, "@type": "ProfilePage" }, crumbs([home, ["Films, cast & crew", "/films"], [p.name, path]]), {
      "@type": "Person", "@id": `${meta.canonical}#person`, name: p.name, url: meta.canonical, description: meta.description,
      ...(p.rolesAll?.length ? { jobTitle: p.rolesAll.join(", ") } : {}), ...(p.photo ? { image: meta.image } : {}),
      ...(p.location ? { homeLocation: { "@type": "Place", name: p.location } } : {}), ...(sameAs.length ? { sameAs } : {}),
      ...(p.local ? { memberOf: { "@id": `${SITE}/#org` } } : {}),
    }];
  }
  if (ctx.kind === "news" && ctx.item) {
    const x = ctx.item;
    const base = [...nodes, page, crumbs([home, ["News & Events", "/news"], [x.title, path]])];
    if (x.type === "event" && x.eventDate) return [...base, {
      "@type": "Event", "@id": `${meta.canonical}#event`, name: x.title, description: meta.description, url: meta.canonical,
      startDate: x.eventDate, eventStatus: "https://schema.org/EventScheduled", eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      ...(x.venue ? { location: { "@type": "Place", name: x.venue, address: { "@type": "PostalAddress", addressLocality: "Kingston", addressRegion: "ON", addressCountry: "CA" } } } : {}),
      ...(meta.image ? { image: meta.image } : {}), organizer: { "@id": `${SITE}/#org` },
      ...(x.ticketsUrl ? { offers: { "@type": "Offer", url: x.ticketsUrl } } : {}),
    }];
    return [...base, {
      "@type": x.type === "press-release" || x.type === "in-the-news" ? "NewsArticle" : "Article", "@id": `${meta.canonical}#article`,
      headline: x.title.slice(0, 110), description: meta.description, url: meta.canonical, mainEntityOfPage: { "@id": `${meta.canonical}#webpage` },
      datePublished: x.date, dateModified: (x.updatedAt || x.date).slice(0, 10), ...(meta.image ? { image: [meta.image] } : {}),
      author: x.type === "in-the-news" && x.source ? { "@type": "Organization", name: x.source } : { "@id": `${SITE}/#org` }, publisher: { "@id": `${SITE}/#org` },
      ...(x.sourceUrl ? { isBasedOn: x.sourceUrl } : {}), ...(x.tags?.length ? { keywords: x.tags.join(", ") } : {}),
    }];
  }
  if (ctx.kind === "location" && ctx.item) {
    const l = ctx.item;
    return [...nodes, page, crumbs([home, ["Locations", "/locations"], [l.name, path]]), {
      "@type": "Place", "@id": `${meta.canonical}#place`, name: l.name, description: meta.description, url: meta.canonical,
      ...(l.address ? { address: { "@type": "PostalAddress", streetAddress: l.address.split(",")[0], addressLocality: (l.place || "").split(",")[0], addressRegion: "ON", addressCountry: "CA" } } : {}),
      ...(l.lat != null && l.lng != null ? { geo: { "@type": "GeoCoordinates", latitude: l.lat, longitude: l.lng } } : {}),
      ...(meta.image ? { image: meta.image } : {}),
      additionalType: [...new Set((l.categories || []).map((c) => c.label))].slice(0, 6),
    }];
  }
  return [...nodes, page];
}

// ---------- what a page ends up with ----------
function fromHtml(html) {
  const t = html.match(/<title>([\s\S]*?)<\/title>/i); const d = html.match(/<meta name="description" content="([^"]*)"/i);
  const un = (s) => s.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  return { title: t ? un(t[1].trim()) : "", description: d ? un(d[1]) : "" };
}
function dynamicDefaults(path, ctx) {
  if (ctx.kind === "news" && ctx.item) {
    const x = ctx.item;
    return { label: x.title, group: "News", title: clip(`${x.title} | Branded to Film`, 70), description: clip(ctx.excerpt || x.excerpt || "", 160), image: x.cover || "", keywords: x.tags || [], priority: 0.6 };
  }
  if (ctx.kind === "location" && ctx.item) {
    const l = ctx.item; const town = (l.place || "").split(",")[0] || "Kingston";
    const types = [...new Set((l.categories || []).map((c) => c.label))].slice(0, 2).join(", ");
    return { label: l.name, group: "Locations", title: clip(`${l.name}: Filming Location in ${town} | B2F`, 70), description: clip(l.summary || `${l.name} is a filming location in ${town}, Ontario${types ? ` (${types})` : ""}. See photos, map and details on the Branded to Film location navigator.`, 160), image: (l.photos || [])[0] || "", keywords: [l.name, `${town} filming location`, ...(l.categories || []).map((c) => c.label)].slice(0, 6), priority: 0.4 };
  }
  if (ctx.kind === "film" && ctx.item) {
    const t = ctx.item; const who = [t.directors?.length ? `directed by ${t.directors.join(" and ")}` : "", t.leads?.length ? `starring ${t.leads.slice(0, 3).join(", ")}` : ""].filter(Boolean).join(", ");
    // Titles B2F has written up (shot in Kingston, or on TIFF's list / Screen Award winners) are indexed; the rest of the catalogue is not.
    const curated = Boolean(t.kingston || t.honours?.length);
    if (!t.b2f && t.inKingston) {
      return { label: t.title, group: "Shot in Kingston", title: clip(`${t.title}${t.year ? ` (${t.year})` : ""}: Filmed in Kingston, Ontario | B2F`, 70),
        description: clip(`${t.title}${t.year ? ` (${t.year})` : ""} filmed in Kingston, Ontario at ${t.inKingston.where}. ${t.inKingston.note || ""}`, 160),
        image: "", keywords: [t.title, "filmed in Kingston Ontario", "Kingston film locations", ...(t.genresAll || []).slice(0, 2)], priority: 0.5, noindex: false };
    }
    return { label: t.title, group: t.b2f ? "Films" : "Film catalogue", title: clip(`${t.title}${t.year ? ` (${t.year})` : ""}: Cast & Crew | B2F`, 70),
      description: clip(t.b2f ? `${t.logline} ${who ? who[0].toUpperCase() + who.slice(1) + "." : ""}` : `${t.title}${t.year ? ` (${t.year})` : ""}, ${(t.kindLabel || "film").toLowerCase()}${who ? " " + who : ""}. Full cast and crew${t.filmedIn ? `; filmed in ${t.filmedIn}` : ""}.`, 160),
      image: t.poster || "", keywords: [t.title, ...(t.genresAll || []).slice(0, 3), "cast and crew", ...(t.kingston ? ["filmed in Kingston Ontario"] : [])], priority: t.b2f ? 0.6 : curated ? 0.5 : 0.3, noindex: !t.b2f && !curated };
  }
  if (ctx.kind === "person" && ctx.item) {
    const p = ctx.item; const roles = (p.rolesAll || []).slice(0, 3).join(", ").toLowerCase();
    return { label: p.name, group: p.local ? "Cast & crew" : "Film catalogue", title: clip(`${p.name}${p.local ? `: ${p.rolesAll.slice(0, 2).join(" & ")}${p.location ? `, ${p.location.split(",")[0]}` : ""}` : ": Credits"} | B2F`, 70),
      description: clip(p.local ? `${p.name}, ${roles}${p.location ? ` based in ${p.location}` : ""}. ${p.headline || ""} Credits, links and how to reach them through Branded to Film.` : `${p.name}${roles ? `, ${roles}` : ""}. Credits include ${(p.known || []).slice(0, 3).join(", ")}.`, 160),
      image: p.photo || "", keywords: [p.name, ...(p.rolesAll || []).slice(0, 3)], priority: p.local ? 0.5 : 0.3, noindex: !p.local && !p.b2f };
  }
  return null;
}

/** Everything that decides a page's head: defaults, then the admin's overrides. */
export function resolve(path, ctx = {}, html = "", d = load()) {
  path = canonicalPath(path);
  const g = globalSettings(d);
  const def = PAGES[path] || dynamicDefaults(path, ctx) || { label: path, group: "Other pages", ...fromHtml(html), priority: 0.5 };
  const o = d.pages[path] || {};
  const title = o.title || def.title || fromHtml(html).title || g.siteName;
  const description = o.description || def.description || fromHtml(html).description || "";
  const image = abs(o.image || def.image || g.defaultImage);
  return {
    path, label: def.label, group: def.group, defaults: { title: def.title || "", description: def.description || "", image: def.image || "", keywords: def.keywords || [], priority: def.priority ?? 0.5 },
    title, description, keywords: o.keywords?.length ? o.keywords : def.keywords || [],
    canonical: o.canonical ? abs(o.canonical) : SITE + (path === "/" ? "/" : path),
    ogTitle: o.ogTitle || title, ogDescription: o.ogDescription || description, image, imageAlt: o.imageAlt || title,
    noindex: g.noindexSite || Boolean(o.noindex ?? def.noindex), nofollow: g.noindexSite || Boolean(o.nofollow), excludeFromSitemap: Boolean(o.excludeFromSitemap) || Boolean(o.noindex),
    priority: o.priority ?? def.priority ?? 0.5, autoJsonLd: o.autoJsonLd !== false, jsonLd: o.jsonLd || "", headHtml: o.headHtml || "", override: d.pages[path] || null, global: g,
  };
}

/** Rewrites a page's <head>. */
export function apply(html, path, ctx = {}) {
  if (!/<head[\s>]/i.test(html)) return html;
  const d = load();
  const m = resolve(path, ctx, html, d);
  const g = m.global;
  let out = html
    .replace(/<html lang="[^"]*"/i, '<html lang="en-CA"')
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(m.title)}</title>`)
    .replace(/\s*<meta name="description" content="[^"]*">/gi, "")
    .replace(/\s*<meta name="(keywords|robots|twitter:[^"]+)" content="[^"]*">/gi, "")
    .replace(/\s*<meta property="og:[^"]+" content="[^"]*">/gi, "")
    .replace(/\s*<link rel="canonical" href="[^"]*">/gi, "");
  if (!/<title>/i.test(out)) out = out.replace(/<head>/i, `<head>\n<title>${esc(m.title)}</title>`);
  const robots = `${m.noindex ? "noindex" : "index"}, ${m.nofollow ? "nofollow" : "follow"}${m.noindex ? "" : ", max-snippet:-1, max-image-preview:large, max-video-preview:-1"}`;
  const tags = [
    `<meta name="description" content="${esc(m.description)}">`,
    m.keywords.length ? `<meta name="keywords" content="${esc(m.keywords.join(", "))}">` : "",
    `<meta name="robots" content="${robots}">`,
    `<link rel="canonical" href="${esc(m.canonical)}">`,
    `<link rel="alternate" hreflang="en-CA" href="${esc(m.canonical)}">`,
    `<link rel="alternate" hreflang="x-default" href="${esc(m.canonical)}">`,
    `<meta property="og:site_name" content="${esc(g.siteName)}">`,
    `<meta property="og:locale" content="en_CA">`,
    `<meta property="og:type" content="${ctx.kind === "news" ? "article" : ctx.kind === "film" || /\/(den-mother-crimson|doom-boogie)\.html$/.test(m.path) ? "video.movie" : ctx.kind === "person" ? "profile" : "website"}">`,
    `<meta property="og:title" content="${esc(m.ogTitle)}">`,
    `<meta property="og:description" content="${esc(m.ogDescription)}">`,
    `<meta property="og:url" content="${esc(m.canonical)}">`,
    m.image ? `<meta property="og:image" content="${esc(m.image)}">\n<meta property="og:image:alt" content="${esc(m.imageAlt)}">` : "",
    `<meta name="twitter:card" content="${m.image ? "summary_large_image" : "summary"}">`,
    g.twitter ? `<meta name="twitter:site" content="${esc(g.twitter)}">` : "",
    `<meta name="twitter:title" content="${esc(m.ogTitle)}">`,
    `<meta name="twitter:description" content="${esc(m.ogDescription)}">`,
    m.image ? `<meta name="twitter:image" content="${esc(m.image)}">` : "",
    `<meta name="theme-color" content="#0B0B0C">`,
    `<link rel="icon" href="/logo-160.png" type="image/png">`,
    `<link rel="apple-touch-icon" href="/logo-320.png">`,
    g.googleVerification ? `<meta name="google-site-verification" content="${esc(g.googleVerification)}">` : "",
    g.bingVerification ? `<meta name="msvalidate.01" content="${esc(g.bingVerification)}">` : "",
    m.autoJsonLd ? `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": autoGraph(m.path, ctx, m, g) }).replace(/</g, "\\u003c")}</script>` : "",
    m.jsonLd ? `<script type="application/ld+json">${m.jsonLd.replace(/<\/script/gi, "<\\/script")}</script>` : "",
    g.headHtml || "",
    m.headHtml || "",
  ].filter(Boolean).join("\n");
  return out.replace(/<\/head>/i, `<!-- SEO (managed in /admin/seo) -->\n${tags}\n</head>`);
}

/** robots.txt, with the AI-crawler choice from the admin. */
export function robotsTxt() {
  const g = globalSettings();
  if (g.noindexSite) return "User-agent: *\nDisallow: /\n";
  const ai = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-User", "Claude-SearchBot", "anthropic-ai", "PerplexityBot", "Perplexity-User", "Google-Extended", "Applebot-Extended", "CCBot", "Bytespider", "Amazonbot", "meta-externalagent"];
  const aiRules = ai.map((b) => `User-agent: ${b}\n${g.allowAiCrawlers ? "Allow: /\n" : "Disallow: /\n"}Disallow: /admin\nDisallow: /api/\n`).join("\n");
  return `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\n# AI search and answer engines (${g.allowAiCrawlers ? "allowed" : "blocked"} in /admin/seo)\n${aiRules}\nSitemap: ${SITE}/sitemap.xml\n`;
}

/** Sitemap entries after the admin's include/exclude and priority choices. */
export function sitemapXml(entries) {
  const d = load();
  if (globalSettings(d).noindexSite) return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>\n`;
  const rows = [];
  for (const e of entries) {
    const p = canonicalPath(e.path);
    const o = d.pages[p] || {};
    if (o.noindex || o.excludeFromSitemap) continue;
    const pr = o.priority ?? PAGES[p]?.priority ?? e.priority ?? 0.5;
    const mod = (e.lastmod || o.updatedAt || "").slice(0, 10);
    rows.push(`  <url><loc>${esc(SITE + p)}</loc>${mod ? `<lastmod>${esc(mod)}</lastmod>` : ""}<priority>${pr.toFixed(1)}</priority></url>`);
  }
  for (const [p, o] of Object.entries(d.pages)) {
    if (entries.some((e) => canonicalPath(e.path) === p) || o.noindex || o.excludeFromSitemap) continue;
    rows.push(`  <url><loc>${esc(SITE + p)}</loc><priority>${(o.priority ?? 0.5).toFixed(1)}</priority></url>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`;
}

/** The page list for the admin: fixed pages, every news story, and any page with saved settings. */
export function adminList(newsItems, locById) {
  const d = load();
  const out = [];
  for (const [p, def] of Object.entries(PAGES)) {
    let html = ""; try { html = readFileSync(join(ROOT, "public", FILE_FOR[p]), "utf8"); } catch {}
    out.push(resolve(p, {}, html, d));
  }
  for (const x of newsItems) out.push(resolve(`/news/${x.slug}`, { kind: "news", item: x }, "", d));
  for (const p of Object.keys(d.pages)) {
    if (out.some((r) => r.path === p)) continue;
    const loc = p.startsWith("/locations/") && locById(p.slice(11));
    out.push(resolve(p, loc ? { kind: "location", item: loc } : {}, "", d));
  }
  return out.map(({ global, ...r }) => r);
}
