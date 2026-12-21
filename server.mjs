// B2F site assistant server.
// Holds the Rezolve Labs secret key, limits each visitor, and relays chat text and speech to the browser.
//   node server.mjs        (Node 20.12+, no dependencies)
import { UPLOADS_DIR } from "./lib/paths.mjs";
import http from "node:http";
import { readFileSync, existsSync, createReadStream, createWriteStream, statSync, writeFileSync, mkdirSync, renameSync, unlinkSync } from "node:fs";
import { join, extname, normalize } from "node:path";
import { labs, dataOf, events, ROOT } from "./lib/labs.mjs";
import { randomBytes, timingSafeEqual, createHash } from "node:crypto";
import * as locs from "./lib/locations.mjs";
import { syncLocations, scheduleSync, syncState } from "./lib/locsync.mjs";
import * as news from "./lib/news.mjs";
import * as faq from "./lib/faq.mjs";
import * as seo from "./lib/seo.mjs";
import * as social from "./lib/social.mjs";
import * as films from "./lib/films.mjs";
import { makeBackup, restoreBackup } from "./lib/backup.mjs";
import { followUps, bestQa } from "./lib/followups.mjs";
import { lookupFilm, describe as describeFilm, lookupPerson, describePerson } from "./lib/filmlookup.mjs";
import { syncFilms, syncState as filmSyncState, schedule as scheduleFilmSync, isRunning as filmSyncRunning } from "./lib/filmsync.mjs";
films.productions(); films.kingstonTitles(); // seeds data/productions.json and data/kingston-titles.json on first start
faq.load(); // seeds data/faq.json on first start
import { matchLocations, isLocationQuestion } from "./lib/locmatch.mjs";
news.load(); // seeds data/news.json on first start

const PORT = Number(process.env.PORT || 8787);
const AGENT = process.env.LABS_AGENT_ID;
const VOICE = process.env.LABS_VOICE_ID;
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
const PER_MINUTE = Number(process.env.VISITOR_MESSAGES_PER_MINUTE || 6);
const PER_VISIT = Number(process.env.VISITOR_MESSAGES_PER_VISIT || 40);

// Only page addresses the setup script found on the real site are ever offered as links.
const ROUTES_FILE = join(ROOT, "routes.json");
const ROUTES = existsSync(ROUTES_FILE) ? JSON.parse(readFileSync(ROUTES_FILE, "utf8")) : {};

if (!AGENT) { console.error("Set LABS_AGENT_ID in .env (run `node setup.mjs` first)."); process.exit(1); }

// Refuse to start with anything but a secret key.
const verify = await dataOf(labs("GET", "/api-keys/verify"), "The API key was refused");
if (verify.kind !== "secret") {
  console.error("This server needs a secret (rzlb_live_sk_…) key; a publishable key cannot chat or speak.");
  process.exit(1);
}

// ---- per-visitor limits (in memory; use a shared store if you run more than one server) ----
const visitors = new Map(); // ip -> { times: number[], total: number }
const LOOPBACK = /^(127\.|::1$|::ffff:127\.)/; // you, testing on your own Mac (not visitors behind a proxy)
function allow(ip) {
  if (LOOPBACK.test(ip)) return true;
  const now = Date.now();
  const v = visitors.get(ip) || { times: [], total: 0 };
  v.times = v.times.filter((t) => now - t < 60_000);
  if (v.times.length >= PER_MINUTE || v.total >= PER_VISIT) return false;
  v.times.push(now); v.total++; visitors.set(ip, v);
  return true;
}
// Film lookups on /films have their own, looser limit, so searching never blocks the concierge.
const lookups = new Map();
function allowLookup(ip) {
  const now = Date.now(), t = (lookups.get(ip) || []).filter((x) => now - x < 60_000);
  if (t.length >= 20) return false;
  t.push(now); lookups.set(ip, t); return true;
}
setInterval(() => { visitors.clear(); lookups.clear(); }, 6 * 60 * 60 * 1000).unref(); // a "visit" lasts at most 6 h

// Chats we opened, so a browser can only continue its own chat.
const chats = new Map(); // chatId -> ip
// Rezolve sometimes answers 502/503/504 for a moment ("Try again shortly"): retry twice before giving up.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BUSY = new Set([502, 503, 504]);
async function labsRetry(method, path, body) {
  let res;
  for (const wait of [0, 1500, 4000]) {
    if (wait) await sleep(wait);
    res = await labs(method, path, body);
    if (!BUSY.has(res.status)) return res;
  }
  return res;
}
async function openChat(ip) {
  const res = await labsRetry("POST", "/developer-platform/chats", { agentId: AGENT });
  if (BUSY.has(res.status)) throw new Error("The assistant is briefly unavailable (Rezolve is busy). Please try again in a minute.");
  if (res.status === 402) throw new Error("The assistant is unavailable right now.");
  const { chatId } = await dataOf(Promise.resolve(res), "Could not open a chat");
  chats.set(chatId, ip);
  return chatId;
}

/** Splits "…answer…\n\nRead more: /path" into the text and a checked link. */
// The first concierge was set up with the old site's page names; say the new ones.
const renamePages = (t) => t.replace(/\b(the )?Connect page\b/gi, (m, the) => `${the ? (the[0] === "T" ? "The " : "the ") : ""}Let's Talk page`).replace(/\b(the )?Invest page\b/gi, (m, the) => `${the ? (the[0] === "T" ? "The " : "the ") : ""}Investor Relations page`);

function splitReadMore(text) {
  text = renamePages(text);
  const m = text.match(/\n*\s*Read more:\s*(\S+)\s*$/i);
  if (!m) return { text: text.trim(), link: null };
  const path = m[1].replace(/[.,;)]+$/, "");
  const loc = path.startsWith("/locations/") && locs.load().find((l) => l.published && `/locations/${l.slug}` === path);
  if (loc) return { text: text.slice(0, m.index).trim(), link: { path, title: loc.name, local: true } };
  const post = path.startsWith("/news/") && news.published().find((x) => `/news/${x.slug}` === path.replace(/\/$/, ""));
  if (post) return { text: text.slice(0, m.index).trim(), link: { path, title: post.title, local: true } };
  if (/^\/#[\w-]+$/.test(path)) return { text: text.slice(0, m.index).trim(), link: { path, title: (ROUTES[path] || "Branded to Film").split(": ").pop(), local: true } };
  if (path === "/team" || path === "/connect" || path === "/contact/") return { text: text.slice(0, m.index).trim(), link: path === "/team" ? { path: "/#team", title: "Meet the team", local: true } : { path: "/contact", title: "Let's Talk", local: true } };
  if (path === "/faq" || path === "/faq/" || path.startsWith("/faq#")) return { text: text.slice(0, m.index).trim(), link: { path, title: "Questions & answers", local: true } };
  if (path === "/investors" || path === "/investors/" || path === "/invest") return { text: text.slice(0, m.index).trim(), link: { path: "/investors", title: "Investor Relations", local: true } };
  if (path === "/locations" || path === "/locations/") return { text: text.slice(0, m.index).trim(), link: { path: "/locations", title: "the location navigator", local: true } };
  if (/^\/films\/?(#.*)?$/.test(path)) return { text: text.slice(0, m.index).trim(), link: { path: path.includes("#top-canadian") ? "/films?scope=celebrated" : path.includes("#shot-in-kingston") ? "/films?scope=kingston" : "/films", title: "Film & crew", local: true } };
  const fc = /^\/(films|crew)\/[^/]+$/.test(path) && films.seoContext(path);
  if (fc) return { text: text.slice(0, m.index).trim(), link: { path, title: fc.item.title || fc.item.name, local: true } };
  if (path === "/news" || path === "/news/") return { text: text.slice(0, m.index).trim(), link: { path: "/news", title: "News & Events", local: true } };
  const title = ROUTES[path];
  const local = path === "/" || path === "/contact" || (/^\/[a-z0-9-]+\.html$/.test(path) && existsSync(join(ROOT, "public", path)));
  return { text: text.slice(0, m.index).trim(), link: title ? { path, title, ...(local ? { local: true } : {}) } : null };
}

function readJson(req, limit = 8_000) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => { raw += c; if (raw.length > limit) { reject(new Error("too large")); req.destroy(); } });
    req.on("end", () => { try { resolve(JSON.parse(raw || "{}")); } catch { reject(new Error("bad json")); } });
  });
}

function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  }
}

function send(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(obj));
}

// ---- POST /api/chat  {text, chatId?}  → an event stream: chat, sentence…, done ----
// When the answer is about filming locations, attach the matching listings so the visitor can open them.
function withLocations(question, full) {
  const answer = splitReadMore(full);
  const aboutLocations = isLocationQuestion(question) || (answer.link && answer.link.path.startsWith("/locations")) || /\blocations?\b/i.test(answer.text);
  if (!aboutLocations) return answer;
  const m = matchLocations(locs.load(), question, answer.text);
  if (!m) return answer;
  const p = new URLSearchParams(); if (m.type) p.set("type", m.type); else if (m.query) p.set("q", m.query); if (m.place) p.set("place", m.place);
  answer.locations = m.items;
  answer.more = { path: "/locations" + (p.toString() ? "?" + p : ""), title: m.type && m.total > m.items.length ? `See all ${m.total} on the map` : "See them on the map", local: true };
  if (answer.link && (answer.link.path.startsWith("/locations") || m.items.some((i) => i.path === answer.link.path))) answer.link = null;
  return answer;
}

// Which Q&A topics (categories) the knowledge base thinks a question is about, best first.
// Uses Rezolve's knowledge-base search, which costs no credits.
async function qaTopics(question) {
  const kb = process.env.LABS_KB_ID;
  if (!kb) return [];
  try {
    const r = await labs("POST", "/unstructured-data/search", { knowledgeBaseId: kb, query: question.slice(0, 300), searchMode: "hybrid", limit: 3 });
    if (!r.ok) return [];
    const results = (await r.json()).data?.results ?? [];
    const ids = [];
    for (const hit of results) for (const m of JSON.stringify(hit).matchAll(/\/faq#(c-[a-z0-9-]+)/g)) if (!ids.includes(m[1])) ids.push(m[1]);
    return ids.slice(0, 1);
  } catch { return []; }
}
// When the concierge says it doesn't know, answer from the site's own Q&A if it covers the question.
async function answerFromQa(question) {
  const categoryIds = await qaTopics(question);
  const qa = bestQa(question, { categoryIds });
  if (!qa) return null;
  return { text: qa.text, link: { ...qa.link, title: "the full answer" }, fromQa: qa.question };
}

async function chat(req, res, ip) {
  const { text, chatId: given, asked: askedRaw } = await readJson(req);
  const asked = Array.isArray(askedRaw) ? askedRaw.filter((q) => typeof q === "string").slice(-10).map((q) => q.slice(0, 300)) : [];
  if (typeof text !== "string" || !text.trim() || text.length > 1000) return send(res, 400, { error: "Ask a question of up to 1,000 characters." });
  if (!allow(ip)) return send(res, 429, { error: "That's a lot of questions at once. Please wait a minute." });

  let chatId = given && chats.get(given) === ip ? given : null;
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  const emit = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  try {
    if (!chatId) chatId = await openChat(ip);
    emit("chat", { chatId });

    let upstream = await labs("POST", `/developer-platform/chats/${chatId}/messages`, { text: text.trim() });
    if (BUSY.has(upstream.status)) { // the chat outgrew what the agent can read, or Rezolve was busy: start a fresh one
      chatId = await openChat(ip);
      emit("chat", { chatId });
      upstream = await labsRetry("POST", `/developer-platform/chats/${chatId}/messages`, { text: text.trim() });
    }
    if (BUSY.has(upstream.status)) throw new Error("The assistant is briefly unavailable (Rezolve is busy). Please try again in a minute.");
    if (upstream.status === 425) throw new Error("The assistant is still learning the site. Try again in a minute.");
    if (upstream.status === 402) throw new Error("The assistant is unavailable right now.");
    if (!upstream.ok) throw new Error("The assistant couldn't answer just now.");

    let full = "";
    for await (const [event, data] of events(upstream)) {
      if (event === "tool.started") emit("thinking", {});
      else if (event === "message.delta" && data.text) emit("partial", { text: splitReadMore(data.text).text });
      else if (event === "message.completed") full = data.text || full;
      else if (event === "error") throw new Error("The assistant couldn't finish that answer. Please ask again.");
    }
    let answer = withLocations(text, full);
    // Any film: when the site doesn't cover it, look the title up on Wikidata and answer from that.
    // Rezolve may write curly apostrophes ("don’t"), so straighten them before matching.
    const plain = String(answer.text || "").replace(/[‘’ʼ′]/g, "'");
    if (/\b(don'?t|do not|didn'?t|can'?t|cannot) (know|have|find|tell|help)|not sure|couldn'?t find|no information|only have information|only (know|cover|answer|help with)|not (in|on) (the|our)|isn'?t (on|in) (the|our)|unable to/i.test(plain)) {
      // A bare title ("Dogma") is looked up as a title; a question needs to be about a film's people or release.
      const short = text.trim().split(/\s+/).length <= 6 && !/[?]/.test(text) && !/\b(who|what|when|where|how|why|which|can|do|does|is|are)\b/i.test(text);
      // "Tarantino movies" asks for a person's films; "Who starred in Titanic" asks about one film.
      const plural = /\b(movies|films|filmography|works|career|credits|projects|roles)\b|\b(all|everything) (his|her|their)\b/i.test(text);
      const asPerson = async () => { const p = await lookupPerson(text, { hint: plain }); return p && { text: describePerson(p), link: p.person.url ? { path: p.person.url, title: `${p.person.name} on Film & crew`, local: true } : null }; };
      const asFilm = async () => { const d = await lookupFilm(text, { title: short, hint: plain }); return d && { text: describeFilm(d, text), link: { path: d.url, title: `${d.title} on Film & crew`, local: true } }; };
      const found = plural ? (await asPerson()) || (await asFilm()) : (await asFilm()) || (await asPerson());
      console.log(`[films] concierge didn't know "${text.slice(0, 80)}"; Wikidata lookup ${found ? "answered" : "found nothing"}`);
      if (found) answer = found;
      else {
        const qa = await answerFromQa(text);
        console.log(`[qa] concierge didn't know "${text.slice(0, 80)}"; ${qa ? `answered from the Q&A: "${qa.fromQa}"` : "no Q&A match"}`);
        // "Yes."/"No." only makes sense next to the question it answers, so name that question first.
        if (qa) answer = { text: /^(yes|no)\b/i.test(qa.text) ? `${qa.fromQa} ${qa.text}` : qa.text, link: qa.link, fromQa: qa.fromQa };
      }
    }
    // Suggested next questions, shown as buttons under the answer (never read aloud).
    try { answer.next = followUps(text, answer, answer.fromQa ? [...asked, answer.fromQa] : asked); } catch (err) { console.error("[followups]", err.message); }
    delete answer.fromQa;
    emit("answer", answer);
  } catch (err) {
    console.error("[chat]", err.message);
    emit("error", { message: err.message.startsWith("The assistant") ? err.message : "Something went wrong. Please try again." });
  }
  emit("done", {});
  res.end();
}

// ---- POST /api/speech  {text}  → audio/mpeg ----
async function speech(req, res, ip) {
  if (!VOICE) return send(res, 404, { error: "No voice configured." });
  const { text } = await readJson(req);
  if (typeof text !== "string" || !text.trim() || text.length > 1500) return send(res, 400, { error: "Text of up to 1,500 characters." });
  if (!allow(ip)) return send(res, 429, { error: "Please wait a minute." });
  const upstream = await labs("POST", `/voice-audio/voices/${VOICE}/speech`, { text: text.trim(), outputFormat: "mp3_44100_64" });
  if (!upstream.ok) return send(res, 502, { error: "Speech is unavailable right now." });
  res.writeHead(200, { "Content-Type": upstream.headers.get("Content-Type") || "audio/mpeg", "Cache-Control": "no-store" });
  for await (const chunk of upstream.body) res.write(chunk);
  res.end();
}

// ---- locations: public list and feeds ----
function sendText(res, status, type, body, extra = {}) {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-cache", ...extra });
  res.end(body);
}
function publicLocations() { return locs.load().filter((l) => l.published).map(locs.publicView); }

// ---- admin: password login, session cookie ----
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const sessions = new Map(); // token -> expires
const loginTries = new Map(); // ip -> { n, until }
const hash = (s) => createHash("sha256").update(String(s)).digest();
function isAdmin(req) {
  const m = /(?:^|;\s*)b2f_admin=([a-f0-9]{64})/.exec(req.headers.cookie || "");
  const exp = m && sessions.get(m[1]);
  if (!exp || exp < Date.now()) { if (m) sessions.delete(m[1]); return false; }
  return true;
}
async function login(req, res, ip) {
  if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 10) return send(res, 503, { error: "Set ADMIN_PASSWORD (10+ characters) in .env and restart the server." });
  const t = loginTries.get(ip) || { n: 0, until: 0 };
  if (t.until > Date.now()) return send(res, 429, { error: "Too many tries. Wait 15 minutes." });
  const { password } = await readJson(req);
  if (!timingSafeEqual(hash(password), hash(ADMIN_PASSWORD))) {
    t.n++; if (t.n >= 5) { t.until = Date.now() + 15 * 60_000; t.n = 0; }
    loginTries.set(ip, t);
    return send(res, 401, { error: "Wrong password." });
  }
  loginTries.delete(ip);
  const token = randomBytes(32).toString("hex");
  sessions.set(token, Date.now() + 12 * 60 * 60_000);
  const secure = (req.headers["x-forwarded-proto"] || "") === "https" ? "; Secure" : "";
  res.writeHead(200, { "Content-Type": "application/json", "Set-Cookie": `b2f_admin=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secure}` });
  res.end(JSON.stringify({ ok: true }));
}
function logout(req, res) {
  const m = /(?:^|;\s*)b2f_admin=([a-f0-9]{64})/.exec(req.headers.cookie || "");
  if (m) sessions.delete(m[1]);
  res.writeHead(200, { "Content-Type": "application/json", "Set-Cookie": "b2f_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0" });
  res.end('{"ok":true}');
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on("data", (c) => { size += c.length; if (size > limit) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

function renumber(list) { list.sort((a, b) => a.order - b.order).forEach((x, i) => { x.order = i + 1; }); }

async function adminApi(req, res, url) {
  try { return await adminRoutes(req, res, url); }
  catch (err) {
    const known = /needs a name|needs a title|too large|bad json|isn't valid|agreed to be listed/.test(err.message);
    if (!known) throw err;
    return send(res, 400, { error: err.message === "bad json" ? "That request wasn't valid." : err.message === "too large" ? "That's too large." : err.message });
  }
}
async function adminRoutes(req, res, url) {
  // Same-origin only: a cross-site page can't drive the admin with the cookie.
  const origin = req.headers.origin;
  if (req.method !== "GET" && origin && new URL(origin).host !== req.headers.host) return send(res, 403, { error: "Cross-site request refused." });
  if (!isAdmin(req)) return send(res, 401, { error: "Sign in first." });
  const parts = url.pathname.split("/").filter(Boolean); // api admin <thing> [id]
  const thing = parts[2], id = parts[3] && decodeURIComponent(parts[3]);
  if (thing === "backup" && req.method === "GET") {
    const day = new Date().toISOString().slice(0, 10);
    res.writeHead(200, { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="b2f-backup-${day}.json"`, "Cache-Control": "no-store" });
    return res.end(JSON.stringify(makeBackup()));
  }
  if (thing === "media" && req.method === "POST" && id) {
    if (!VIDEO_NAME.test(id)) return send(res, 400, { error: "Video names must be letters, numbers, - or _, ending .mp4, .webm or .mov." });
    const dir = join(UPLOADS_DIR, "media"); mkdirSync(dir, { recursive: true });
    const final = join(dir, id), tmp = final + ".part";
    const LIMIT = 1024 * 1024 * 1024; let size = 0, tooBig = false;
    const out = createWriteStream(tmp);
    await new Promise((resolve, reject) => {
      req.on("data", (c) => { size += c.length; if (size > LIMIT && !tooBig) { tooBig = true; req.unpipe(out); out.destroy(); req.destroy(); resolve(); } });
      req.pipe(out); out.on("finish", resolve); out.on("error", reject); req.on("error", reject);
    });
    if (tooBig) { try { unlinkSync(tmp); } catch {} return; }
    renameSync(tmp, final);
    return send(res, 201, { url: `/${id}`, bytes: size });
  }
  if (thing === "restore" && req.method === "POST") {
    const done = restoreBackup(await readBody(req, 400 * 1024 * 1024));
    // On Render the server restarts itself so every page picks up the restored data.
    const restarting = Boolean(process.env.RENDER);
    send(res, 200, { ...done, restarting });
    if (restarting) setTimeout(() => process.exit(0), 800);
    return;
  }

  if (thing === "locations" && req.method === "GET" && !id) return send(res, 200, { locations: locs.load(), sync: syncState() });
  if (thing === "locations" && req.method === "POST" && !id) {
    const list = locs.load();
    const loc = locs.normalize(await readJson(req, 64_000));
    loc.slug = locs.uniqueSlug(list, loc.slug, loc.id);
    list.unshift(loc); locs.save(list); scheduleSync();
    return send(res, 201, { location: loc });
  }
  if (thing === "locations" && id) {
    const list = locs.load(); const i = list.findIndex((l) => l.id === id);
    if (i < 0) return send(res, 404, { error: "No such location." });
    if (req.method === "PUT") {
      const loc = locs.normalize(await readJson(req, 64_000), list[i]);
      if (loc.source === "kfmc") loc.editedInAdmin = true; // keep these edits on the next import
      list[i] = loc; locs.save(list); scheduleSync();
      return send(res, 200, { location: loc });
    }
    if (req.method === "DELETE") {
      const [gone] = list.splice(i, 1); locs.save(list); scheduleSync();
      if (gone.rid) locs.rememberDeleted(gone.rid);
      return send(res, 200, { deleted: gone.id });
    }
  }
  if (thing === "news" && req.method === "GET" && !id) return send(res, 200, { news: news.load(), types: news.TYPES });
  if (thing === "news" && req.method === "POST" && !id) {
    const list = news.load();
    const item = news.normalize(await readJson(req, 80_000));
    item.slug = news.uniqueSlug(list, item.slug, item.id);
    list.push(item); news.save(list);
    return send(res, 201, { item });
  }
  if (thing === "news" && id) {
    const list = news.load(); const i = list.findIndex((x) => x.id === id);
    if (i < 0) return send(res, 404, { error: "No such post." });
    if (req.method === "PUT") {
      const item = news.normalize(await readJson(req, 80_000), list[i]);
      item.slug = news.uniqueSlug(list, item.slug, item.id);
      list[i] = item; news.save(list);
      return send(res, 200, { item });
    }
    if (req.method === "DELETE") { const [gone] = list.splice(i, 1); news.save(list); return send(res, 200, { deleted: gone.id }); }
  }
  if (thing === "seo" && req.method === "GET" && !id) {
    const all = locs.load();
    return send(res, 200, { site: seo.SITE, global: seo.globalSettings(), pages: seo.adminList(news.published(), (slug) => all.find((l) => l.slug === slug)) });
  }
  if (thing === "seo" && id === "page" && req.method === "GET") {
    const p = seo.canonicalPath(url.searchParams.get("path") || "");
    if (!seo.validPath(p)) return send(res, 400, { error: "That page address isn't valid. It must start with /." });
    const all = locs.load(); const n = p.startsWith("/news/") && news.published().find((x) => `/news/${x.slug}` === p);
    const l = p.startsWith("/locations/") && all.find((x) => `/locations/${x.slug}` === p);
    let html = ""; if (!n && !l) { try { const f = join(ROOT, "public", p.replace(/^\//, "")); if (/\.html$/.test(f) && existsSync(f)) html = readFileSync(f, "utf8"); } catch {} }
    const { global, ...page } = seo.resolve(p, n ? { kind: "news", item: n } : l ? { kind: "location", item: l } : {}, html);
    return send(res, 200, { page });
  }
  if (thing === "seo" && id === "global" && req.method === "PUT") return send(res, 200, { global: seo.saveGlobal(await readJson(req, 60_000)) });
  if (thing === "seo" && id === "page" && req.method === "PUT") {
    const saved = seo.savePage(await readJson(req, 120_000));
    const all = locs.load(); const n = saved.path.startsWith("/news/") && news.published().find((x) => `/news/${x.slug}` === saved.path);
    const l = saved.path.startsWith("/locations/") && all.find((x) => `/locations/${x.slug}` === saved.path);
    const { global, ...page } = seo.resolve(saved.path, n ? { kind: "news", item: n } : l ? { kind: "location", item: l } : {});
    return send(res, 200, { page });
  }
  if (thing === "seo" && id === "page" && req.method === "DELETE") return send(res, 200, { reset: seo.deletePage(url.searchParams.get("path") || "") });
  if (thing === "social" && req.method === "GET" && !id) {
    const plainText = (t) => news.plain(t || "").replace(/\s+/g, " ").trim();
    const sources = {
      news: news.published().map((x) => ({ id: x.id, kind: "news", label: x.title, title: x.title, summary: news.excerptOf(x), url: `/news/${x.slug}`, image: x.cover || "", tags: x.tags || [], date: x.date })),
      faq: faq.published().map((x) => ({ id: x.id, kind: "faq", label: x.question, title: x.question, summary: plainText(x.answer).slice(0, 280), url: `/faq#${x.slug}`, image: "", tags: [x.category], date: "" })),
      pages: Object.keys(seo.PAGES).map((p) => { const r = seo.resolve(p); return { id: p, kind: "page", label: r.label, title: r.ogTitle.replace(/\s*\|.*$/, ""), summary: r.ogDescription, url: p, image: seo.PAGES[p].image || "", tags: [] }; }),
    };
    return send(res, 200, { site: social.SITE(), channels: social.status(), history: social.history().slice(0, 100), sources });
  }
  if (thing === "social" && id === "drafts" && req.method === "POST") {
    const b = await readJson(req, 40_000);
    const text = social.drafts({ title: String(b.title || ""), summary: String(b.summary || ""), url: String(b.url || ""), tags: Array.isArray(b.tags) ? b.tags.map(String) : [] });
    return send(res, 200, { text, share: social.shareLinks({ text, url: String(b.url || "") }) });
  }
  if (thing === "social" && id === "share-links" && req.method === "POST") {
    const b = await readJson(req, 60_000);
    return send(res, 200, { share: social.shareLinks({ text: b.text || {}, url: String(b.url || "") }) });
  }
  if (thing === "social" && id === "publish" && req.method === "POST") {
    const b = await readJson(req, 80_000);
    const channels = (Array.isArray(b.channels) ? b.channels : []).filter((c) => social.CHANNELS[c]);
    if (!channels.length) return send(res, 400, { error: "Choose at least one channel." });
    const entry = await social.publish({ channels, text: b.text || {}, url: String(b.url || ""), image: String(b.image || ""), title: String(b.title || ""), summary: String(b.summary || ""), source: String(b.source || "") });
    return send(res, 200, { entry });
  }
  if (thing === "social" && id === "shared" && req.method === "POST") {
    const b = await readJson(req, 8_000);
    if (!social.CHANNELS[b.channel]) return send(res, 400, { error: "Unknown channel." });
    return send(res, 200, { entry: social.logShare({ channel: b.channel, title: String(b.title || ""), url: String(b.url || ""), source: String(b.source || "") }) });
  }
  if (thing === "social" && id === "test" && req.method === "POST") {
    const b = await readJson(req, 2_000);
    if (!social.CHANNELS[b.channel]) return send(res, 400, { error: "Unknown channel." });
    return send(res, 200, await social.test(b.channel));
  }
  if (thing === "faq" && req.method === "GET" && !id) return send(res, 200, { faq: faq.load() });
  if (thing === "faq" && req.method === "POST" && !id) {
    const list = faq.load();
    const body = await readJson(req, 40_000);
    const inCat = list.filter((x) => x.category === (body.category || "General"));
    const item = faq.normalize({ ...body, order: inCat.length ? Math.max(...inCat.map((x) => x.order)) + 0.5 : list.length + 1 });
    item.slug = faq.uniqueSlug(list, item.question, item.id);
    list.push(item); renumber(list); faq.save(list);
    return send(res, 201, { item });
  }
  if (thing === "faq-order" && req.method === "POST") {
    const { ids } = await readJson(req, 40_000);
    const list = faq.load();
    if (!Array.isArray(ids)) return send(res, 400, { error: "That request wasn't valid." });
    ids.forEach((qid, i) => { const x = list.find((y) => y.id === qid); if (x) x.order = i + 1; });
    renumber(list); faq.save(list);
    return send(res, 200, { faq: list });
  }
  if (thing === "faq" && id) {
    const list = faq.load(); const i = list.findIndex((x) => x.id === id);
    if (i < 0) return send(res, 404, { error: "No such question." });
    if (req.method === "PUT") {
      const body = await readJson(req, 40_000);
      const item = faq.normalize(body, list[i]);
      if (body.slug !== undefined) item.slug = faq.uniqueSlug(list, body.slug || item.question, item.id);
      list[i] = item; faq.save(list);
      return send(res, 200, { item });
    }
    if (req.method === "DELETE") { const [gone] = list.splice(i, 1); renumber(list); faq.save(list); return send(res, 200, { deleted: gone.id }); }
  }
  // ---- Film & crew: B2F productions, the local directory, and the Wikidata catalogue ----
  if (thing === "films" && req.method === "GET") {
    return send(res, 200, { settings: films.settings(), sync: { ...filmSyncState(), running: filmSyncRunning() }, stats: films.stats(),
      productions: films.productions(), crew: films.crew(), kingston: films.kingstonTitles(), roles: films.ROLES, kinds: films.KINDS, statuses: films.STATUSES });
  }
  if (thing === "films-settings" && req.method === "PUT") { const s = films.saveSettings(await readJson(req, 16_000)); scheduleFilmSync(); return send(res, 200, { settings: s, sync: filmSyncState() }); }
  if (thing === "films-sync" && req.method === "POST") {
    const body = await readJson(req, 1000).catch(() => ({}));
    if (!filmSyncRunning()) syncFilms({ full: Boolean(body.full), log: (m) => console.log(`[films] ${m}`) }).catch((e) => console.error("[films] sync failed:", e.message)).finally(() => scheduleFilmSync());
    return send(res, 202, { sync: { ...filmSyncState(), running: true } });
  }
  for (const [kind, load, save, norm, label] of [["productions", films.productions, films.saveProductions, films.normalizeProduction, "production"], ["crew", films.crew, films.saveCrew, films.normalizeCrew, "person"], ["kingston", films.kingstonTitles, films.saveKingston, films.normalizeKingston, "title"]]) {
    if (thing !== kind) continue;
    const all = load();
    if (req.method === "POST" && !id) { const x = norm(await readJson(req, 120_000), {}, all); all.push(x); save(all); return send(res, 201, { item: x }); }
    const i = id ? all.findIndex((x) => x.id === id) : -1;
    if (id && i < 0) return send(res, 404, { error: `No such ${label}.` });
    if (req.method === "PUT" && id) { all[i] = norm(await readJson(req, 120_000), all[i], all); save(all); return send(res, 200, { item: all[i] }); }
    if (req.method === "DELETE" && id) { const [gone] = all.splice(i, 1); save(all); return send(res, 200, { deleted: gone.id }); }
  }
  if (thing === "news-files" && req.method === "POST") {
    const buf = await readBody(req, 25 * 1024 * 1024);
    if (buf.slice(0, 5).toString() !== "%PDF-") return send(res, 415, { error: "Upload a PDF (25 MB max)." });
    const dir = join(UPLOADS_DIR, "news"); mkdirSync(dir, { recursive: true });
    const name = `${Date.now().toString(36)}-${randomBytes(6).toString("hex")}.pdf`;
    writeFileSync(join(dir, name), buf);
    return send(res, 201, { url: `/uploads/news/${name}` });
  }
  if ((thing === "photos" || thing === "news-images" || thing === "crew-images" || thing === "film-images") && req.method === "POST") {
    const folder = { "news-images": "news", "crew-images": "crew", "film-images": "films" }[thing] || "locations";
    const buf = await readBody(req, 8 * 1024 * 1024);
    const ext = buf[0] === 0xff && buf[1] === 0xd8 ? "jpg" : buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? "png"
      : buf.slice(0, 4).toString() === "RIFF" && buf.slice(8, 12).toString() === "WEBP" ? "webp" : null;
    if (!ext) return send(res, 415, { error: "Upload a JPEG, PNG or WebP image (8 MB max)." });
    const dir = join(UPLOADS_DIR, folder); mkdirSync(dir, { recursive: true });
    const name = `${Date.now().toString(36)}-${randomBytes(6).toString("hex")}.${ext}`;
    writeFileSync(join(dir, name), buf);
    return send(res, 201, { url: `/uploads/${folder}/${name}` });
  }
  if (thing === "sync" && req.method === "POST") {
    syncLocations().catch((e) => console.error("[locations sync]", e.message));
    return send(res, 202, { sync: { ...syncState(), status: "starting" } });
  }
  if (thing === "sync" && req.method === "GET") return send(res, 200, { sync: syncState() });
  // Phone receptionist: recent calls and their transcripts (read from Rezolve with the secret key).
  if (thing === "calls" && req.method === "GET") {
    const agent = process.env.PHONE_AGENT_ID;
    if (!agent) return send(res, 200, { calls: [], configured: false });
    const R = "/agents/conversational-agents/telephone-receptionist";
    if (!id) {
      const r = await labs("GET", `${R}/list-session?agentId=${encodeURIComponent(agent)}&pageSize=30`);
      if (!r.ok) return send(res, 502, { error: "Couldn't read the call list from Rezolve." });
      const d = (await r.json()).data; const calls = Array.isArray(d) ? d : d?.items || d?.sessions || [];
      return send(res, 200, { configured: true, number: process.env.PHONE_NUMBER || "", calls: calls.map((c) => ({ id: c.id || c.sessionId, from: c.from || c.caller || "", startedAt: c.startedAt || c.createdAt || "", endedAt: c.endedAt || "", duration: c.duration ?? c.durationSeconds ?? null })) });
    }
    const r = await labs("GET", `${R}/session-transcript?sessionId=${encodeURIComponent(id)}`);
    if (!r.ok) return send(res, r.status === 404 ? 404 : 502, { error: r.status === 404 ? "No transcript for this call yet." : "Couldn't read the transcript." });
    return send(res, 200, { messages: ((await r.json()).data?.messages || []).map((m) => ({ role: m.role, content: m.content })) });
  }
  return send(res, 404, { error: "Not found." });
}

// ---- news pages (rendered on the server so search engines and the assistant's crawl can read them) ----
function page(res, status, html, path, ctx) {
  if (path && status === 200) html = seo.apply(html, path, ctx);
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
  res.end(html);
}
const tpl = (name) => readFileSync(join(ROOT, "public", name), "utf8");
function newsPage(req, res, url) {
  const list = news.load();
  const slug = decodeURIComponent(url.pathname.replace(/^\/news\/?/, "").replace(/\/+$/, ""));
  if (!slug) return page(res, 200, news.renderList(tpl("news.html"), list), "/news");
  const item = list.find((x) => x.slug === slug);
  const admin = isAdmin(req);
  if (!item || (!item.published && !admin)) {
    return page(res, 404, tpl("news-article.html").replace("<title>", "<title>Not found — ").replace("<!--NEWS:ARTICLE-->", '<h1 class="display">That story isn&#39;t here</h1><p class="lede">It may have moved. <a href="/news">See all news and events</a>.</p>'));
  }
  let html = news.renderArticle(tpl("news-article.html"), item, list);
  if (!item.published) html = html.replace("<!--NEWS:DRAFT-->", '<p class="draft">Draft preview: only signed-in admins can see this page.</p>');
  page(res, 200, html, `/news/${item.slug}`, { kind: "news", item, excerpt: news.excerptOf(item) });
}
function homePage(req, res) {
  const html = tpl("index.html").replace(/<!--NEWS:LATEST-->[\s\S]*?<!--\/NEWS:LATEST-->/, (m) => {
    const latest = news.renderLatest(3);
    return latest ? `<!--NEWS:LATEST-->${latest}<!--/NEWS:LATEST-->` : m;
  }).replace(/<!--FAQ:TEASER-->[\s\S]*?<!--\/FAQ:TEASER-->/, (m) => {
    const t = faq.renderTeaser(faq.load());
    return t ? `<!--FAQ:TEASER-->${t}<!--/FAQ:TEASER-->` : m;
  });
  page(res, 200, html, "/");
}

// ---- static files from ./public ----
const VIDEO_NAME = /^[A-Za-z0-9_-]+\.(mp4|webm|mov)$/;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".pdf": "application/pdf" };
function serveStatic(req, res) {
  const url = new URL(req.url, "http://x");
  const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (rel.includes("..")) return send(res, 400, { error: "bad path" });
  let file = rel.startsWith("uploads/") ? join(UPLOADS_DIR, rel.slice(8)) : join(ROOT, "public", rel);
  // Videos too big for GitHub live on the persistent disk (uploads/media) and are served from the site root.
  if (!existsSync(file) && VIDEO_NAME.test(rel)) file = join(UPLOADS_DIR, "media", rel);
  if (!existsSync(file) || !statSync(file).isFile()) return send(res, 404, { error: "not found" });
  const type = TYPES[extname(file).toLowerCase()] || "application/octet-stream";
  // Public HTML pages get their <head> from the SEO settings; the admin pages don't.
  if (type.startsWith("text/html") && !/admin\.html$/.test(rel)) {
    const seoPath = req.seoPath || url.pathname;
    const m = /^\/locations\/([^/]+)$/.exec(seoPath);
    const loc = m && locs.load().find((l) => l.published && l.slug === decodeURIComponent(m[1]));
    return page(res, 200, readFileSync(file, "utf8"), seoPath, loc ? { kind: "location", item: loc } : {});
  }
  const size = statSync(file).size;
  // Byte ranges, so video can stream and seek (Safari won't play video without them).
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
  if (m && (m[1] || m[2])) {
    let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    let end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start > end || start >= size) { res.writeHead(416, { "Content-Range": `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { "Content-Type": type, "Content-Length": end - start + 1, "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes" });
    return createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { "Content-Type": type, "Content-Length": size, "Accept-Ranges": "bytes" });
  createReadStream(file).pipe(res);
}

http.createServer(async (req, res) => {
  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress;
  cors(req, res);
  try {
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
    if (req.method === "POST" && req.url === "/api/chat") return await chat(req, res, ip);
    if (req.method === "POST" && req.url === "/api/speech") return await speech(req, res, ip);
    if (req.method === "GET" && req.url === "/api/config") return send(res, 200, { voice: Boolean(VOICE), welcome: process.env.WELCOME_MESSAGE || "", mapKey: process.env.MAP_KEY || "" });
    const url = new URL(req.url, "http://x");
    req.seoPath = url.pathname;
    if (url.pathname === "/api/admin/login" && req.method === "POST") return await login(req, res, ip);
    if (url.pathname === "/api/admin/logout" && req.method === "POST") return logout(req, res);
    if (url.pathname.startsWith("/api/admin/")) return await adminApi(req, res, url);
    if (req.method === "GET" && url.pathname === "/api/locations") return send(res, 200, { locations: publicLocations() });
    if (req.method === "GET" && url.pathname === "/feeds/locations.json") return send(res, 200, { generated: new Date().toISOString(), locations: publicLocations() });
    if (req.method === "GET" && url.pathname === "/feeds/locations.csv") return sendText(res, 200, "text/csv; charset=utf-8", locs.feedCsv(locs.load()));
    if (req.method === "GET" && url.pathname === "/feeds/locations.md") return sendText(res, 200, "text/markdown; charset=utf-8", locs.feedMarkdown(locs.load()));
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) return homePage(req, res);
    if (req.method === "GET" && (url.pathname === "/news" || url.pathname.startsWith("/news/"))) return newsPage(req, res, url);
    if (req.method === "GET" && (url.pathname === "/faq" || url.pathname === "/faq/")) return page(res, 200, faq.renderPage(tpl("faq.html"), faq.load()), "/faq");
    if (req.method === "GET" && url.pathname === "/faq.html") return send(res, 404, { error: "not found" });
    if (req.method === "GET" && url.pathname === "/faq.md") return sendText(res, 200, "text/markdown; charset=utf-8", faq.markdownFeed(faq.load()));
    if (req.method === "GET" && url.pathname === "/llms.txt") return sendText(res, 200, "text/plain; charset=utf-8", faq.llmsTxt(news.published()));
    if (req.method === "GET" && url.pathname === "/robots.txt") return sendText(res, 200, "text/plain; charset=utf-8", seo.robotsTxt());
    if (req.method === "GET" && url.pathname === "/sitemap.xml") return sendText(res, 200, "application/xml; charset=utf-8", seo.sitemapXml([
      { path: "/" }, { path: "/faq", lastmod: faq.published().reduce((m, x) => (x.updatedAt > m ? x.updatedAt : m), "") }, { path: "/studio.html" }, { path: "/den-mother-crimson.html" }, { path: "/doom-boogie.html" },
      { path: "/locations" }, { path: "/films" }, { path: "/news" }, { path: "/investors" }, { path: "/contact" },
      ...films.sitemapEntries(),
      ...news.published().map((x) => ({ path: `/news/${x.slug}`, lastmod: x.updatedAt, priority: 0.6 })),
      ...locs.load().filter((l) => l.published).map((l) => ({ path: `/locations/${l.slug}`, lastmod: l.updatedAt, priority: 0.4 })),
    ]));
    if (req.method === "GET" && (url.pathname === "/admin/social" || url.pathname === "/admin/social/")) { req.url = "/social-admin.html"; res.setHeader("X-Frame-Options", "DENY"); res.setHeader("Cache-Control", "no-store"); return serveStatic(req, res); }
    if (req.method === "GET" && (url.pathname === "/admin/seo" || url.pathname === "/admin/seo/")) { req.url = "/seo-admin.html"; res.setHeader("X-Frame-Options", "DENY"); res.setHeader("Cache-Control", "no-store"); return serveStatic(req, res); }
    if (req.method === "GET" && (url.pathname === "/admin/faq" || url.pathname === "/admin/faq/")) { req.url = "/faq-admin.html"; res.setHeader("X-Frame-Options", "DENY"); res.setHeader("Cache-Control", "no-store"); return serveStatic(req, res); }
    if (req.method === "GET" && (url.pathname === "/investors" || url.pathname === "/investors/")) return page(res, 200, news.renderInvestors(tpl("investors.html"), news.load()), "/investors");
    if (req.method === "GET" && url.pathname === "/investors.html") return send(res, 404, { error: "not found" });
    if (req.method === "GET" && url.pathname === "/api/news") return send(res, 200, { news: news.published().map(({ seeded, createdAt, ...x }) => x) });
    if (req.method === "GET" && url.pathname === "/feeds/news.md") return sendText(res, 200, "text/markdown; charset=utf-8", news.feedMarkdown(news.load()));
    if (req.method === "GET" && (url.pathname === "/admin/news" || url.pathname === "/admin/news/")) { req.url = "/news-admin.html"; res.setHeader("X-Frame-Options", "DENY"); res.setHeader("Cache-Control", "no-store"); return serveStatic(req, res); }
    if (req.method === "GET" && (url.pathname === "/news.html" || url.pathname === "/news-article.html")) return send(res, 404, { error: "not found" });
    if (req.method === "GET" && url.pathname === "/api/films") return send(res, 200, films.searchTitles(Object.fromEntries(url.searchParams)));
    if (req.method === "GET" && url.pathname === "/api/films-lookup") {
      const q = (url.searchParams.get("q") || "").trim();
      if (q.length < 2 || q.length > 90) return send(res, 400, { error: "Search for a title." });
      if (!allowLookup(ip)) return send(res, 429, { error: "Too many lookups. Please wait a minute." });
      const d = await lookupFilm(q, { title: true });
      return d ? send(res, 200, { item: films.searchTitles({ q: d.title, size: 96 }).items.find((x) => x.url === d.url) || null, detail: d }) : send(res, 404, { error: "Not found." });
    }
    if (req.method === "GET" && url.pathname === "/api/people") return send(res, 200, films.searchPeople(Object.fromEntries(url.searchParams)));
    if (req.method === "GET" && /^\/api\/(films|people)\/[^/]+$/.test(url.pathname)) {
      const [, , what, slug] = url.pathname.split("/");
      const d = what === "films" ? films.titleDetail(decodeURIComponent(slug)) : films.personDetail(decodeURIComponent(slug));
      return d ? send(res, 200, d) : send(res, 404, { error: "Not found." });
    }
    if (req.method === "GET" && url.pathname === "/feeds/films.md") return sendText(res, 200, "text/markdown; charset=utf-8", films.feedMarkdown());
    if (req.method === "GET" && (url.pathname === "/films" || url.pathname === "/films/" || /^\/(films|crew)\/[^/]+$/.test(url.pathname))) {
      const path = url.pathname.replace(/\/+$/, "") || "/films";
      const ctx = path === "/films" ? { list: films.featuredList() } : films.seoContext(path);
      if (path !== "/films" && !ctx) return page(res, 404, films.renderPage(tpl("films.html")).replace("<title>", "<title>Not found — "));
      return page(res, 200, films.renderPage(tpl("films.html")), path, ctx);
    }
    if (req.method === "GET" && url.pathname === "/films.html") return send(res, 404, { error: "not found" });
    if (req.method === "GET" && (url.pathname === "/admin/films" || url.pathname === "/admin/films/")) { req.url = "/films-admin.html"; res.setHeader("X-Frame-Options", "DENY"); res.setHeader("Cache-Control", "no-store"); return serveStatic(req, res); }
    if (req.method === "GET" && (url.pathname === "/contact" || url.pathname === "/contact/")) { req.url = "/contact.html"; return serveStatic(req, res); }
    if (req.method === "GET" && (url.pathname === "/locations" || url.pathname.startsWith("/locations/"))) { req.url = "/locations.html"; return serveStatic(req, res); }
    if (req.method === "GET" && (url.pathname === "/admin" || url.pathname === "/admin/")) { req.url = "/admin.html"; res.setHeader("X-Frame-Options", "DENY"); res.setHeader("Cache-Control", "no-store"); return serveStatic(req, res); }
    if (req.method === "GET") return serveStatic(req, res);
    send(res, 405, { error: "method not allowed" });
  } catch (err) {
    console.error("[server]", err.message);
    if (!res.headersSent) send(res, 500, { error: "Something went wrong." });
    else res.end();
  }
}).listen(PORT, () => { scheduleFilmSync((m) => console.log(m)); console.log(`B2F assistant on http://localhost:${PORT} (key: secret, plan: ${verify.plan?.name ?? verify.plan ?? "?"})`); });
