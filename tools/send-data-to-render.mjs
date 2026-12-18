// Sends everything saved on this computer (locations, film & crew, news, Q&A, SEO,
// social, uploaded pictures and PDFs, and the videos in public/) to the live site on Render.
//   node tools/send-data-to-render.mjs [https://b2f-site.onrender.com]
// It signs in with ADMIN_PASSWORD from your .env, which must match the one on Render.
import "../lib/labs.mjs"; // reads .env
import { makeBackup } from "../lib/backup.mjs";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../lib/paths.mjs";

const site = (process.argv[2] || "https://b2f-site.onrender.com").replace(/\/$/, "");
const password = process.env.ADMIN_PASSWORD;
if (!password) { console.error("No ADMIN_PASSWORD in .env."); process.exit(1); }

const backup = makeBackup();
const body = JSON.stringify(backup);
const locs = (() => { try { return JSON.parse(backup.data["locations.json"] || "[]").length; } catch { return "?"; } })();
console.log(`Packed ${Object.keys(backup.data).length} data files (${locs} locations) and ${Object.keys(backup.uploads).length} uploads, ${(body.length / 1e6).toFixed(1)} MB.`);

const login = await fetch(`${site}/api/admin/login`, { method: "POST", headers: { "Content-Type": "application/json", Origin: site }, body: JSON.stringify({ password }) });
if (!login.ok) { console.error(`Couldn't sign in to ${site}: ${(await login.json().catch(() => ({}))).error || login.status}. Is the admin password on Render the same as in .env?`); process.exit(1); }
const cookie = (login.headers.get("set-cookie") || "").split(";")[0];

// Videos first (the data restore restarts the site). Ones already there at the same size are skipped.
const VIDEO = /^[A-Za-z0-9_-]+\.(mp4|webm|mov)$/;
for (const name of readdirSync(join(ROOT, "public")).filter((f) => VIDEO.test(f))) {
  const path = join(ROOT, "public", name), bytes = statSync(path).size;
  const have = await fetch(`${site}/${name}`, { headers: { Range: "bytes=0-0" } }).catch(() => null);
  const total = Number(((have && have.headers.get("content-range")) || "").split("/")[1] || 0);
  if (have && have.status === 206 && total === bytes) { console.log(`Video ${name}: already there.`); continue; }
  console.log(`Video ${name}: sending ${(bytes / 1e6).toFixed(1)} MB …`);
  const v = await fetch(`${site}/api/admin/media/${name}`, { method: "POST", headers: { "Content-Type": "application/octet-stream", Origin: site, Cookie: cookie }, body: readFileSync(path) });
  if (!v.ok) { console.error(`  Render refused it: ${(await v.json().catch(() => ({}))).error || v.status}`); process.exit(1); }
  console.log("  done.");
}

console.log(`Sending data to ${site} …`);
const r = await fetch(`${site}/api/admin/restore`, { method: "POST", headers: { "Content-Type": "application/octet-stream", Origin: site, Cookie: cookie }, body });
const out = await r.json().catch(() => ({}));
if (!r.ok) { console.error(`Render refused it: ${out.error || r.status}`); process.exit(1); }
console.log(`Done: Render saved ${out.dataFiles} data files and ${out.uploads} uploads.${out.restarting ? " The site is restarting; it'll be back in about a minute." : ""}`);
