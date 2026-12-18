// Where the site keeps the things it saves: admin data and uploaded pictures.
// On your Mac these are ./data and ./public/uploads. On Render they point at the
// persistent disk (DATA_DIR and UPLOADS_DIR), so updates never wipe your edits.
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const DATA_DIR = process.env.DATA_DIR || join(ROOT, "data");
export const UPLOADS_DIR = process.env.UPLOADS_DIR || join(ROOT, "public", "uploads");
mkdirSync(DATA_DIR, { recursive: true });
mkdirSync(UPLOADS_DIR, { recursive: true });
