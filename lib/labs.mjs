// Rezolve Labs client: one function for every call. The secret key never leaves the server.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// Settings: ./.env on your Mac; on Render, the secret file .env (kept in /etc/secrets).
// Values already set in the host's environment always win over the file.
for (const f of [join(ROOT, ".env"), "/etc/secrets/.env"]) {
  if (!existsSync(f)) continue;
  try {
    process.loadEnvFile(f);
    if (f.startsWith("/etc/")) console.log(`[env] read settings from ${f}`);
    break;
  } catch (err) { console.error(`[env] couldn't read ${f}: ${err.message}`); }
}
{
  const need = ["LABS_API_KEY", "LABS_AGENT_ID", "ADMIN_PASSWORD"].filter((k) => !process.env[k]);
  if (need.length) console.error(`[env] missing settings: ${need.join(", ")} (names only; values are never logged)`);
}

export const API = process.env.LABS_BASE_URL || "https://api.rezolvelabs.com/api/v1";
const UA = "b2f-site-assistant/1.0";

export function key() {
  const k = process.env.LABS_API_KEY;
  if (!k) throw new Error("Set LABS_API_KEY in .env (copy env.example).");
  return k;
}

/** One Labs call, logged: method, path, status, credits charged. Never logs the key or a full body. */
export async function labs(method, path, body, extraHeaders = {}) {
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const headers = { "X-API-KEY": key(), "User-Agent": UA, ...extraHeaders };
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";
  const res = await fetch(API + path, {
    method,
    headers,
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  let line = `[labs] ${method} ${path} -> ${res.status} credits=${res.headers.get("X-Credits-Charged") ?? "-"}`;
  if (!res.ok) line += " body=" + (await res.clone().text()).slice(0, 300).replace(/\n/g, " ");
  console.log(line);
  return res;
}

/** The `data` of a JSON answer, or throw with a clear message. */
export async function dataOf(resPromise, what) {
  const res = await resPromise;
  if (res.status >= 300) throw new Error(`${what} (HTTP ${res.status}; see the log line above)`);
  const json = await res.json();
  return json.data ?? json;
}

/** Server-sent events from a Labs stream, as [event, data] pairs. Buffers partial lines. */
export async function* events(res) {
  let buffer = "", event = "";
  for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    for (let i; (i = buffer.indexOf("\n")) >= 0; buffer = buffer.slice(i + 1)) {
      const line = buffer.slice(0, i).replace(/\r$/, "");
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) {
        try { yield [event, JSON.parse(line.slice(5))]; } catch { /* ignore a malformed line */ }
      }
    }
  }
}
