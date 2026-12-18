// Social publishing: drafts tailored per network, one-click share links that need no setup, and direct posting
// to a Facebook Page, Instagram (business account), a LinkedIn company page, X and Bluesky once their keys are in .env.
// Keys never leave the server. Every post attempt is logged to data/social.json.
import { DATA_DIR as _DATA_DIR } from "./paths.mjs";
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { ROOT } from "./labs.mjs";

const DATA_DIR = _DATA_DIR;
const LOG = join(DATA_DIR, "social.json");
mkdirSync(DATA_DIR, { recursive: true });

const env = (k) => (process.env[k] || "").trim();
export const SITE = () => (env("SITE_URL") || "https://www.brandedtofilm.com").replace(/\/$/, "");
const GRAPH = () => (env("FB_GRAPH_URL") || "https://graph.facebook.com").replace(/\/$/, "");
const LINKEDIN = () => (env("LINKEDIN_API_URL") || "https://api.linkedin.com").replace(/\/$/, "");
const XAPI = () => (env("X_API_URL") || "https://api.x.com").replace(/\/$/, "");
const BSKY = () => (env("BLUESKY_SERVICE") || "https://bsky.social").replace(/\/$/, "");
// LinkedIn wants a dated API version (YYYYMM) and supports each for about a year; default to three months ago.
const liVersion = () => env("LINKEDIN_VERSION") || (() => { const d = new Date(); d.setMonth(d.getMonth() - 3); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`; })();

export const CHANNELS = {
  facebook: { name: "Facebook Page", limit: 63206, keys: ["FB_PAGE_ID", "FB_PAGE_TOKEN"], links: true },
  instagram: { name: "Instagram", limit: 2200, keys: ["IG_USER_ID", "FB_PAGE_TOKEN"], links: false, needsImage: true },
  linkedin: { name: "LinkedIn company page", limit: 3000, keys: ["LINKEDIN_ORG_ID", "LINKEDIN_TOKEN"], links: true },
  x: { name: "X", limit: 280, keys: ["X_API_KEY", "X_API_SECRET", "X_ACCESS_TOKEN", "X_ACCESS_SECRET"], links: true },
  bluesky: { name: "Bluesky", limit: 300, keys: ["BLUESKY_HANDLE", "BLUESKY_APP_PASSWORD"], links: true },
};
export const connected = (ch) => CHANNELS[ch].keys.every((k) => env(k));
export function status() {
  return Object.fromEntries(Object.entries(CHANNELS).map(([id, c]) => [id, { name: c.name, limit: c.limit, links: c.links, needsImage: Boolean(c.needsImage), connected: connected(id), missing: c.keys.filter((k) => !env(k)) }]));
}

// ---------- drafts ----------
export function withUtm(url, channel) {
  try { const u = new URL(url, SITE()); if (u.origin === new URL(SITE()).origin) { u.searchParams.set("utm_source", channel); u.searchParams.set("utm_medium", "social"); u.searchParams.set("utm_campaign", "b2f-admin"); } return u.href; } catch { return url; }
}
const absUrl = (u) => (!u ? "" : /^https?:\/\//.test(u) ? u : SITE() + (u.startsWith("/") ? u : "/" + u));
const hashtag = (t) => "#" + String(t).replace(/&/g, "and").replace(/[^A-Za-z0-9]+(.)?/g, (m, c) => (c ? c.toUpperCase() : "")).replace(/^./, (c) => c.toUpperCase());
// X counts any link as 23 characters; Bluesky counts graphemes (close enough to characters here).
export const xLength = (t) => t.replace(/https?:\/\/\S+/g, "x".repeat(23)).length;
const fit = (text, max) => (text.length <= max ? text : text.slice(0, text.lastIndexOf(" ", max - 1)).replace(/[,;:.\s]+$/, "") + "…");

/** One post's text per network, from a title, summary, link and tags. */
export function drafts({ title = "", summary = "", url = "", tags = [] }) {
  const tagsAll = [...new Set(["BrandedToFilm", "KingstonON", ...tags].map(hashtag))].slice(0, 6);
  const u = (ch) => (url ? withUtm(absUrl(url), ch) : "");
  const body = [title, summary].filter(Boolean).join("\n\n");
  const out = {};
  out.facebook = [body, u("facebook")].filter(Boolean).join("\n\n");
  out.linkedin = [body, u("linkedin") && `Read more: ${u("linkedin")}`, tagsAll.slice(0, 4).join(" ")].filter(Boolean).join("\n\n");
  out.instagram = [body, url ? "Link in bio." : "", tagsAll.concat(["#CanadianFilm", "#FilmProduction", "#OntarioFilm"]).slice(0, 10).join(" ")].filter(Boolean).join("\n\n").slice(0, 2200);
  { // X: 280, links count 23
    const link = u("x"), tags2 = tagsAll.slice(0, 2).join(" ");
    const room = 280 - (link ? 24 : 0) - (tags2 ? tags2.length + 1 : 0);
    const lead = fit(summary && title.length < room - 20 ? `${title}: ${summary}` : title || summary, room);
    out.x = [lead, tags2, link].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  }
  { // Bluesky: 300, the link is a card, so the text stays short
    const link = u("bluesky");
    const room = 300 - (link ? link.length + 1 : 0);
    out.bluesky = [fit(summary && title.length < room - 20 ? `${title}: ${summary}` : title || summary, Math.max(60, room)), link].filter(Boolean).join(" ");
    if (out.bluesky.length > 300) out.bluesky = fit(title || summary, 300 - 1);
  }
  return out;
}

/** Links that open each network with the post filled in (nothing to set up). */
export function shareLinks({ text = {}, url = "" }) {
  const link = (ch) => (url ? withUtm(absUrl(url), ch) : "");
  const strip = (t, l) => (l ? t.replace(l, "").trim() : t);
  return {
    facebook: url ? `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link("facebook"))}` : "https://www.facebook.com/",
    linkedin: url ? `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link("linkedin"))}` : "https://www.linkedin.com/feed/",
    x: `https://x.com/intent/post?text=${encodeURIComponent(strip(text.x || "", link("x")))}${url ? `&url=${encodeURIComponent(link("x"))}` : ""}`,
    bluesky: `https://bsky.app/intent/compose?text=${encodeURIComponent(text.bluesky || "")}`,
    instagram: "https://www.instagram.com/",
  };
}

// ---------- the log ----------
export function history() { if (!existsSync(LOG)) return []; try { return JSON.parse(readFileSync(LOG, "utf8")); } catch { return []; } }
function record(entry) { const list = history(); list.unshift(entry); const tmp = LOG + ".tmp"; writeFileSync(tmp, JSON.stringify(list.slice(0, 500), null, 2) + "\n"); renameSync(tmp, LOG); }

// ---------- network calls ----------
async function json(res, what) {
  const txt = await res.text(); let j = {}; try { j = JSON.parse(txt); } catch {}
  if (!res.ok) {
    const msg = j.error?.message || j.message || j.detail || j.errors?.[0]?.message || j.title || txt.slice(0, 200) || `HTTP ${res.status}`;
    throw new Error(`${what}: ${msg} (HTTP ${res.status})`);
  }
  return j;
}

async function facebook({ text, url, image }) {
  const page = env("FB_PAGE_ID"), token = env("FB_PAGE_TOKEN");
  const body = new URLSearchParams({ access_token: token });
  let path;
  if (url) { path = `/${page}/feed`; body.set("message", text); body.set("link", withUtm(absUrl(url), "facebook")); }
  else if (image) { path = `/${page}/photos`; body.set("caption", text); body.set("url", absUrl(image)); }
  else { path = `/${page}/feed`; body.set("message", text); }
  const j = await json(await fetch(GRAPH() + path, { method: "POST", body }), "Facebook refused the post");
  const id = j.post_id || j.id;
  return { id, url: id ? `https://www.facebook.com/${id}` : "" };
}

async function instagram({ text, image }) {
  if (!image) throw new Error("Instagram needs an image.");
  const img = absUrl(image);
  if (/^https?:\/\/(localhost|127\.|\[::1\])/.test(img)) throw new Error("Instagram fetches the image from the public internet, so it needs your live site address (set SITE_URL) or an image link that's online.");
  const ig = env("IG_USER_ID"), token = env("FB_PAGE_TOKEN");
  const c = await json(await fetch(`${GRAPH()}/${ig}/media`, { method: "POST", body: new URLSearchParams({ image_url: img, caption: text, access_token: token }) }), "Instagram refused the image");
  // The container can take a moment to be ready.
  for (let i = 0; i < 10; i++) {
    const s = await json(await fetch(`${GRAPH()}/${c.id}?fields=status_code&access_token=${encodeURIComponent(token)}`), "Instagram status");
    if (!s.status_code || s.status_code === "FINISHED") break;
    if (s.status_code === "ERROR") throw new Error("Instagram couldn't process the image.");
    await new Promise((r) => setTimeout(r, 2000));
  }
  const p = await json(await fetch(`${GRAPH()}/${ig}/media_publish`, { method: "POST", body: new URLSearchParams({ creation_id: c.id, access_token: token }) }), "Instagram refused to publish");
  let link = "";
  try { link = (await json(await fetch(`${GRAPH()}/${p.id}?fields=permalink&access_token=${encodeURIComponent(token)}`), "")).permalink || ""; } catch {}
  return { id: p.id, url: link };
}

// LinkedIn's "little text format" treats some characters as markup: escape them, keep hashtags clickable,
// and leave the link to the article card (a URL in the text would be mangled by the escaping).
export function liCommentary(text, hasCard) {
  let t = hasCard ? text.replace(/^Read more:\s*https?:\/\/\S+\s*$/gim, "").replace(/https?:\/\/\S+/g, "").replace(/\n{3,}/g, "\n\n").trim() : text;
  t = t.replace(/[\\|{}@\[\]()<>*_~#]/g, (c) => "\\" + c);
  return t.replace(/\\#([\p{L}\p{N}_\\]+)/gu, (m, tag) => `{hashtag|\\#|${tag.replace(/\\_/g, "_")}}`);
}

async function linkedin({ text, url, title, summary }) {
  const body = {
    author: `urn:li:organization:${env("LINKEDIN_ORG_ID")}`, commentary: liCommentary(text, Boolean(url)),
    visibility: "PUBLIC", distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false,
    ...(url ? { content: { article: { source: withUtm(absUrl(url), "linkedin"), title: title || "Branded to Film", ...(summary ? { description: summary.slice(0, 250) } : {}) } } } : {}),
  };
  const res = await fetch(`${LINKEDIN()}/rest/posts`, { method: "POST", headers: { Authorization: `Bearer ${env("LINKEDIN_TOKEN")}`, "LinkedIn-Version": liVersion(), "X-Restli-Protocol-Version": "2.0.0", "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) await json(res, "LinkedIn refused the post");
  const id = res.headers.get("x-restli-id") || res.headers.get("x-linkedin-id") || "";
  return { id, url: id ? `https://www.linkedin.com/feed/update/${id}/` : "" };
}

// OAuth 1.0a (user context), which X still accepts for posting on behalf of your own account.
export function oauth1(method, url, consumerKey, consumerSecret, token, tokenSecret, extra = {}) {
  const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  const o = { oauth_consumer_key: consumerKey, oauth_nonce: randomBytes(16).toString("hex"), oauth_signature_method: "HMAC-SHA1", oauth_timestamp: String(Math.floor(Date.now() / 1000)), oauth_token: token, oauth_version: "1.0", ...extra };
  const u = new URL(url); const params = { ...o };
  for (const [k, v] of u.searchParams) params[k] = v;
  const norm = Object.keys(params).sort().map((k) => `${enc(k)}=${enc(params[k])}`).join("&");
  const base = [method.toUpperCase(), enc(u.origin + u.pathname), enc(norm)].join("&");
  o.oauth_signature = createHmac("sha1", `${enc(consumerSecret)}&${enc(tokenSecret)}`).update(base).digest("base64");
  return "OAuth " + Object.keys(o).sort().map((k) => `${enc(k)}="${enc(o[k])}"`).join(", ");
}
const xAuth = (method, url) => oauth1(method, url, env("X_API_KEY"), env("X_API_SECRET"), env("X_ACCESS_TOKEN"), env("X_ACCESS_SECRET"));

async function x({ text }) {
  if (xLength(text) > 280) throw new Error(`The X post is ${xLength(text)} characters; the limit is 280.`);
  const url = `${XAPI()}/2/tweets`;
  const j = await json(await fetch(url, { method: "POST", headers: { Authorization: xAuth("POST", url), "Content-Type": "application/json" }, body: JSON.stringify({ text }) }), "X refused the post");
  const id = j.data?.id;
  return { id, url: id ? `https://x.com/i/web/status/${id}` : "" };
}

async function bskySession() {
  return json(await fetch(`${BSKY()}/xrpc/com.atproto.server.createSession`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: env("BLUESKY_HANDLE"), password: env("BLUESKY_APP_PASSWORD") }) }), "Bluesky sign-in failed");
}
async function bluesky({ text, url, title, summary, image }) {
  if ([...text].length > 300) throw new Error(`The Bluesky post is ${[...text].length} characters; the limit is 300.`);
  const s = await bskySession();
  const auth = { Authorization: `Bearer ${s.accessJwt}` };
  // Links must be marked with byte offsets to be clickable.
  const facets = [];
  const bytes = Buffer.from(text, "utf8");
  for (const m of text.matchAll(/https?:\/\/[^\s]+/g)) {
    const start = Buffer.byteLength(text.slice(0, m.index), "utf8");
    facets.push({ index: { byteStart: start, byteEnd: start + Buffer.byteLength(m[0], "utf8") }, features: [{ $type: "app.bsky.richtext.facet#link", uri: m[0] }] });
  }
  for (const m of text.matchAll(/(^|\s)(#[\p{L}\p{N}_]+)/gu)) {
    const start = Buffer.byteLength(text.slice(0, m.index + m[1].length), "utf8");
    facets.push({ index: { byteStart: start, byteEnd: start + Buffer.byteLength(m[2], "utf8") }, features: [{ $type: "app.bsky.richtext.facet#tag", tag: m[2].slice(1) }] });
  }
  const record = { $type: "app.bsky.feed.post", text, createdAt: new Date().toISOString(), langs: ["en"], ...(facets.length ? { facets } : {}) };
  if (url) {
    const external = { uri: withUtm(absUrl(url), "bluesky"), title: title || "Branded to Film", description: (summary || "").slice(0, 300) };
    if (image) { // a thumbnail, if the image can be fetched
      try {
        const r = await fetch(absUrl(image)); const type = r.headers.get("content-type") || "image/jpeg"; const buf = Buffer.from(await r.arrayBuffer());
        if (r.ok && buf.length < 950_000 && /^image\//.test(type)) external.thumb = (await json(await fetch(`${BSKY()}/xrpc/com.atproto.repo.uploadBlob`, { method: "POST", headers: { ...auth, "Content-Type": type }, body: buf }), "Bluesky image")).blob;
      } catch {}
    }
    record.embed = { $type: "app.bsky.embed.external", external };
  }
  void bytes;
  const j = await json(await fetch(`${BSKY()}/xrpc/com.atproto.repo.createRecord`, { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ repo: s.did, collection: "app.bsky.feed.post", record }) }), "Bluesky refused the post");
  const rkey = (j.uri || "").split("/").pop();
  return { id: j.uri, url: rkey ? `https://bsky.app/profile/${s.handle || env("BLUESKY_HANDLE")}/post/${rkey}` : "" };
}

const POSTERS = { facebook, instagram, linkedin, x, bluesky };

/** Posts to each chosen, connected network and logs the outcome. */
export async function publish({ channels, text, url, image, title, summary, source }) {
  const results = {};
  for (const ch of channels) {
    if (!CHANNELS[ch]) continue;
    if (!connected(ch)) { results[ch] = { ok: false, error: "Not connected. Use its share button, or add its keys to .env." }; continue; }
    const t = String(text?.[ch] || "").trim();
    if (!t && ch !== "instagram") { results[ch] = { ok: false, error: "The post text is empty." }; continue; }
    const n = ch === "x" ? xLength(t) : ch === "bluesky" ? [...t].length : t.length;
    if (n > CHANNELS[ch].limit) { results[ch] = { ok: false, error: `Too long for ${CHANNELS[ch].name} (${n}/${CHANNELS[ch].limit}).` }; continue; }
    try { results[ch] = { ok: true, ...(await POSTERS[ch]({ text: t, url, image, title, summary })) }; }
    catch (err) { results[ch] = { ok: false, error: String(err.message || err).slice(0, 400) }; }
    console.log(`[social] ${ch} -> ${results[ch].ok ? "posted " + (results[ch].id || "") : "failed: " + results[ch].error}`);
  }
  const entry = { id: randomUUID(), at: new Date().toISOString(), title: title || "", url: url || "", image: image || "", source: source || "", text, results };
  record(entry);
  return entry;
}

/** Records a manual share (share button), so the history shows it. */
export function logShare({ channel, title, url, source }) {
  const entry = { id: randomUUID(), at: new Date().toISOString(), title: title || "", url: url || "", source: source || "", text: {}, results: { [channel]: { ok: true, manual: true } } };
  record(entry); return entry;
}

/** Checks each connected network's keys without posting anything. */
export async function test(ch) {
  if (!connected(ch)) return { ok: false, error: `Add ${CHANNELS[ch].keys.filter((k) => !env(k)).join(", ")} to .env, then restart the server.` };
  try {
    if (ch === "facebook") { const j = await json(await fetch(`${GRAPH()}/${env("FB_PAGE_ID")}?fields=name&access_token=${encodeURIComponent(env("FB_PAGE_TOKEN"))}`), "Facebook"); return { ok: true, account: j.name }; }
    if (ch === "instagram") { const j = await json(await fetch(`${GRAPH()}/${env("IG_USER_ID")}?fields=username&access_token=${encodeURIComponent(env("FB_PAGE_TOKEN"))}`), "Instagram"); return { ok: true, account: "@" + j.username }; }
    if (ch === "linkedin") { const j = await json(await fetch(`${LINKEDIN()}/rest/organizations/${env("LINKEDIN_ORG_ID")}`, { headers: { Authorization: `Bearer ${env("LINKEDIN_TOKEN")}`, "LinkedIn-Version": liVersion(), "X-Restli-Protocol-Version": "2.0.0" } }), "LinkedIn"); return { ok: true, account: j.localizedName || j.vanityName || `organization ${env("LINKEDIN_ORG_ID")}` }; }
    if (ch === "x") { const url = `${XAPI()}/2/users/me`; const j = await json(await fetch(url, { headers: { Authorization: xAuth("GET", url) } }), "X"); return { ok: true, account: "@" + (j.data?.username || "?") }; }
    if (ch === "bluesky") { const s = await bskySession(); return { ok: true, account: "@" + (s.handle || env("BLUESKY_HANDLE")) }; }
  } catch (err) { return { ok: false, error: String(err.message || err).slice(0, 300) }; }
  return { ok: false, error: "Unknown channel." };
}
