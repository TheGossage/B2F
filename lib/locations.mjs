// Location store: data/locations.json, plus the feeds built from it (JSON, CSV for Rezolve, Markdown).
import { DATA_DIR as _DATA_DIR } from "./paths.mjs";
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { ROOT } from "./labs.mjs";

export const DATA_DIR = _DATA_DIR;
const FILE = join(DATA_DIR, "locations.json");
mkdirSync(DATA_DIR, { recursive: true });

export const slugify = (s) =>
  String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "location";

/** First sentence(s) up to ~max characters, cut at a sentence or word end. */
export function summarize(text, max = 240) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  if (end > 80) return cut.slice(0, end + 1);
  return cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:]$/, "") + "…";
}

export function load() {
  if (!existsSync(FILE)) return [];
  try { return JSON.parse(readFileSync(FILE, "utf8")); } catch { return []; }
}

export function save(list) {
  const tmp = FILE + ".tmp";
  writeFileSync(tmp, JSON.stringify(list, null, 2) + "\n");
  renameSync(tmp, FILE); // atomic: a crash never leaves half a file
}

const str = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const num = (v) => (v === "" || v === null || v === undefined || !isFinite(+v) ? null : +v);

/** Cleans what the admin form sends into a stored location. */
export function normalize(input, existing = {}) {
  const name = str(input.name, 160);
  if (!name) throw new Error("A location needs a name.");
  const categories = Array.isArray(input.categories)
    ? input.categories.map((c) => ({ group: str(c.group, 60).toUpperCase(), label: str(c.label, 80) })).filter((c) => c.label).slice(0, 40)
    : existing.categories || [];
  const styles = Array.isArray(input.styles) ? input.styles.map((s) => str(s, 60)).filter(Boolean).slice(0, 20) : existing.styles || [];
  const photos = Array.isArray(input.photos)
    ? input.photos.filter((p) => typeof p === "string" && /^\/uploads\/locations\/[a-z0-9-]+\.(jpg|png|webp)$/.test(p)).slice(0, 40)
    : existing.photos || [];
  // A field the request leaves out keeps its stored value.
  const keep = (k, max) => (input[k] === undefined ? existing[k] ?? "" : str(input[k], max));
  const description = keep("description", 6000);
  const lat = input.lat === undefined ? existing.lat ?? null : num(input.lat);
  const lng = input.lng === undefined ? existing.lng ?? null : num(input.lng);
  return {
    ...existing,
    id: existing.id || "b2f-" + randomUUID().slice(0, 8),
    slug: existing.slug || slugify(name),
    name,
    place: keep("place", 120),
    region: keep("region", 80),
    address: keep("address", 240),
    lat: lat !== null && lat >= -90 && lat <= 90 ? lat : null,
    lng: lng !== null && lng >= -180 && lng <= 180 ? lng : null,
    categories,
    styles,
    summary: keep("summary", 400) || summarize(description),
    description,
    notes: keep("notes", 2000),
    contact: keep("contact", 240),
    photos,
    photoCredit: keep("photoCredit", 200),
    sourceUrl: /^https:\/\//.test(input.sourceUrl || "") ? str(input.sourceUrl, 400) : existing.sourceUrl || "",
    source: existing.source || "b2f",
    published: input.published === undefined ? existing.published !== false : Boolean(input.published),
    createdAt: existing.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

/** Keeps slugs unique across the list. */
export function uniqueSlug(list, slug, id) {
  let s = slug, n = 2;
  while (list.some((l) => l.slug === s && l.id !== id)) s = `${slug}-${n++}`;
  return s;
}

/** What the public page and the public feed show: no private notes. */
export const publicView = (l) => {
  const { notes, ...rest } = l;
  return rest;
};

const groupsOf = (l) => [...new Set(l.categories.map((c) => c.group))];

/** One line of plain text per location, for the assistant. */
export function feedText(l) {
  const cats = l.categories.map((c) => `${c.label} (${c.group.toLowerCase()})`).join("; ");
  return [
    `${l.name} is a film location${l.place ? ` in ${l.place.replace(/, CA$/, "")}` : ""}.`,
    cats && `Location types: ${cats}.`,
    l.styles.length && `Architectural style: ${l.styles.join(", ")}.`,
    l.address && `Address: ${l.address}.`,
    l.summary,
    l.photos.length ? "Photos are on the B2F Locations page." : l.sourceUrl ? "Photos are on Kingston Film & Media's listing, linked from the B2F Locations page." : "",
    "To scout or book it, contact B2F on the Let's Talk page (/contact, info@brandedtofilm.com), or Kingston Film & Media (613-328-4857).",
  ].filter(Boolean).join(" ");
}

export const csvCell = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;

/** CSV for a Rezolve knowledge base: page, title, text, plus filterable columns. */
export function feedCsv(list) {
  const rows = list.filter((l) => l.published).map((l) => [
    `/locations/${l.slug}`, l.name, feedText(l), groupsOf(l).join("; "), l.categories.map((c) => c.label).join("; "), l.place, l.address,
  ].map(csvCell).join(","));
  return "page,title,text,category_group,category,place,address\n" + rows.join("\n") + "\n";
}

export function feedMarkdown(list) {
  return "# Branded to Film — Kingston film locations\n\n" + list.filter((l) => l.published).map((l) =>
    `## ${l.name}\n\n- Page: /locations/${l.slug}\n- Place: ${l.place}\n- Address: ${l.address}\n- Types: ${l.categories.map((c) => c.label).join(", ")}\n${l.styles.length ? `- Style: ${l.styles.join(", ")}\n` : ""}\n${l.summary}\n`
  ).join("\n");
}

// Imported listings deleted in the admin stay deleted on the next import.
const DELETED = join(DATA_DIR, "deleted-imports.json");
export function deletedImports() { try { return new Set(JSON.parse(readFileSync(DELETED, "utf8"))); } catch { return new Set(); } }
export function rememberDeleted(rid) { const s = deletedImports(); s.add(String(rid)); writeFileSync(DELETED, JSON.stringify([...s], null, 2) + "\n"); }
