// Backup and restore of everything the admin saves: the data files and uploaded pictures/PDFs.
// Used to move your edits from your Mac to Render (download on one, upload on the other).
import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { DATA_DIR, UPLOADS_DIR } from "./paths.mjs";

const DATA_NAME = /^[a-z0-9-]+\.json$/;
const UPLOAD_NAME = /^(news|crew|films|locations)\/[a-z0-9-]+\.(jpg|png|webp|pdf)$/;

export function makeBackup() {
  const data = {}, uploads = {};
  for (const f of existsSync(DATA_DIR) ? readdirSync(DATA_DIR) : []) {
    if (DATA_NAME.test(f) && statSync(join(DATA_DIR, f)).isFile()) data[f] = readFileSync(join(DATA_DIR, f), "utf8");
  }
  for (const dir of existsSync(UPLOADS_DIR) ? readdirSync(UPLOADS_DIR) : []) {
    const full = join(UPLOADS_DIR, dir);
    if (!statSync(full).isDirectory()) continue;
    for (const f of readdirSync(full)) {
      const rel = `${dir}/${f}`;
      if (UPLOAD_NAME.test(rel)) uploads[rel] = readFileSync(join(full, f)).toString("base64");
    }
  }
  return { kind: "b2f-backup", version: 1, created: new Date().toISOString(), data, uploads };
}

export function restoreBackup(buf) {
  let b;
  try { b = JSON.parse(buf.toString("utf8")); } catch { throw new Error("That file isn't valid — choose a b2f-backup file."); }
  if (b?.kind !== "b2f-backup" || typeof b.data !== "object" || typeof b.uploads !== "object") throw new Error("That file isn't valid — choose a b2f-backup file.");
  const data = Object.entries(b.data), uploads = Object.entries(b.uploads);
  for (const [name, text] of data) {
    if (!DATA_NAME.test(name) || typeof text !== "string") throw new Error(`That file isn't valid (${String(name).slice(0, 40)}).`);
    try { JSON.parse(text); } catch { throw new Error(`That file isn't valid (${name}).`); }
  }
  for (const [rel, b64] of uploads) if (!UPLOAD_NAME.test(rel) || typeof b64 !== "string") throw new Error(`That file isn't valid (${String(rel).slice(0, 40)}).`);
  mkdirSync(DATA_DIR, { recursive: true });
  for (const [name, text] of data) writeFileSync(join(DATA_DIR, name), text);
  for (const [rel, b64] of uploads) { const f = join(UPLOADS_DIR, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, Buffer.from(b64, "base64")); }
  return { dataFiles: data.length, uploads: uploads.length };
}
