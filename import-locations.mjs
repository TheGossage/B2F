// Imports the Kingston Film & Media location list into data/locations.json.
//   node import-locations.mjs ~/Downloads/kfmc-locations.json
// Safe to run again: locations already imported are updated in place, and anything you
// edited or added in the admin is kept (your edits win over the imported text).
import { readFileSync } from "node:fs";
import { load, save, slugify, uniqueSlug, deletedImports } from "./lib/locations.mjs";

const file = process.argv[2];
if (!file) { console.error("Usage: node import-locations.mjs <path to kfmc-locations.json>"); process.exit(1); }
const records = JSON.parse(readFileSync(file, "utf8"));
if (!Array.isArray(records)) { console.error("That file isn't a location list."); process.exit(1); }

const list = load();
const byRid = new Map(list.filter((l) => l.rid).map((l) => [l.rid, l]));
let added = 0, updated = 0, kept = 0, skipped = 0;
const deleted = deletedImports();
const now = new Date().toISOString();

for (const r of records) {
  if (!r.rid || !r.name) continue;
  if (deleted.has(String(r.rid))) { skipped++; continue; }   // you deleted it in the admin
  const city = (r.place || "").split(",")[0].trim();
  const fresh = {
    rid: String(r.rid),
    name: r.name,
    place: r.place || "",
    region: city,
    address: r.address || "",
    lat: typeof r.lat === "number" ? r.lat : null,
    lng: typeof r.lng === "number" ? r.lng : null,
    categories: (r.categories || []).map((c) => ({ group: c.group, label: c.label })),
    styles: r.styles || [],
    summary: r.summary || "",
    description: "",
    photoCount: r.photoCount || 0,
    sourceUrl: `https://kfmc.reel-scout.com/locs_detail.aspx?id=${encodeURIComponent(r.rid)}`,
    source: "kfmc",
  };
  const existing = byRid.get(fresh.rid);
  if (existing) {
    if (existing.editedInAdmin) { kept++; continue; }      // don't overwrite your own edits
    Object.assign(existing, fresh, { updatedAt: now });
    updated++;
  } else {
    const loc = { id: "kfm-" + fresh.rid, slug: "", ...fresh, notes: "", contact: "", photos: [], published: true, createdAt: now, updatedAt: now };
    loc.slug = uniqueSlug(list, slugify(loc.name), loc.id);
    list.push(loc); byRid.set(fresh.rid, loc); added++;
  }
}
list.sort((a, b) => a.name.localeCompare(b.name));
save(list);
console.log(`imported: ${added} new, ${updated} updated, ${kept} kept (edited in admin), ${skipped} skipped (deleted in admin) — ${list.length} locations in data/locations.json`);
console.log("The assistant gets them on the next sync: open /admin and press 'Sync to assistant', or run: node lib/locsync.mjs");
