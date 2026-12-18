// One-time setup (and refresh) of the B2F assistant on Rezolve Labs.
//
//   node setup.mjs --dry-run   reads brandedtofilm.com and writes out/site-pages.csv. No Labs calls, no credits.
//   node setup.mjs             also: knowledge base + upload, voice, agent, one test question. Uses credits.
//   node setup.mjs --refresh   re-reads the site and replaces the pages in the existing knowledge base.
//
// Writes LABS_KB_ID, LABS_VOICE_ID and LABS_AGENT_ID to .env, and routes.json (the pages links may point to).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./lib/labs.mjs";

// --local-only reads only the new site from your running server, not brandedtofilm.com.
const LOCAL_URL = (process.env.LOCAL_SITE_URL || `http://localhost:${process.env.PORT || 8787}`).replace(/\/$/, "");
const LOCAL_ONLY = process.argv.includes("--local-only");
const SITE = LOCAL_ONLY ? LOCAL_URL : (process.env.SITE_URL || "https://www.brandedtofilm.com").replace(/\/$/, "");
// --with-local also reads the new pages from your running server (http://localhost:8787 by default).
// Where both have the same page, the new one wins.
const LOCAL = !LOCAL_ONLY && process.argv.includes("--with-local") ? LOCAL_URL : null;
const SKIP = /^\/(admin|api|feeds|vendor|uploads|locations)(\/|\.|$)/; // the locations reach the assistant through their own feed
const SKIP_DETAIL = /^\/(films|crew)\/./; // /films lists the productions and local crew itself; the catalogue pages stay out
const MAX_PAGES = Number(process.env.MAX_PAGES || 40);
const DRY = process.argv.includes("--dry-run");
const REFRESH = process.argv.includes("--refresh");
// --replace-agent makes a new concierge with the current instructions (Rezolve can't edit an agent's instructions),
// checks it answers, switches .env to it, then deletes the old one.
const REPLACE = process.argv.includes("--replace-agent");

const INSTRUCTIONS = `You are the studio concierge for Branded to Film (B2F), a film and television production company and studio at 170 Queen Street, Kingston, Ontario.
Visitors are producers, crew, investors, press and local creators.

Rules:
- Answer only from what search_knowledge finds in the site's pages. Search again with different words before saying you don't know (for example "team", "leadership", "CEO", "President"). If the pages still don't say, say so and suggest the Let's Talk page. Never invent dates, figures, prices, people or availability.
- Two or three short sentences. Plain, warm and confident, like a producer on set. No lists, no markdown, no emoji: answers may be read aloud.
- People: the team and leadership, with their roles, are in the "Meet the team" section of the home page.
- Film tax credits, permits, financing and filming in Kingston: the Questions & answers page has detailed answers.
- Investment questions: share what the pages say, then point to the Investor Relations page. Never give financial advice or promise returns.
- Casting, job, crew or general enquiries: point to the Let's Talk page.
- End every reply with one line "Read more: <path>" naming the page the answer came from, using the page column exactly as found (for example "Read more: /#team" or "Read more: /faq").`;

const WELCOME = "Hi, I'm the Branded to Film studio concierge. Ask me about our studio, our projects, local crew or investing.";

// ---------- read the site ----------
const decode = (s) => s
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&rsquo;|&lsquo;|&#8217;|&#8216;/g, "'")
  .replace(/&ldquo;|&rdquo;|&#8220;|&#8221;/g, '"').replace(/&ndash;|&#8211;/g, "–").replace(/&mdash;|&#8212;/g, "—")
  .replace(/&hellip;|&#8230;/g, "…").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
const clean = (s) => decode(s).replace(/\s+/g, " ").trim();

function pageOf(html) {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const body = html.match(/<main[^>]*>([\s\S]*?)<\/main>/i) || html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const text = (body ? body[1] : html)
    .replace(/<(script|style|nav|header|footer|noscript|svg|form)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  // "B2F Team - [WE ARE] BRANDED TO FILM" -> "B2F Team"; "B2F - VISION - …" -> "VISION"
  const name = title ? clean(title[1])
    .replace(/\s*[-–—|]\s*(\[WE ARE\]\s*)?(BRANDED TO FILM|B2F)\b.*$/i, "")
    .replace(/^B2F\s*[-–]\s*/i, "") : "";
  return { title: name, text: clean(text).replace(/^Skip to content\s*/i, "") };
}

function sectionsOf(html) {
  const body = (html.match(/<main[^>]*>([\s\S]*?)<\/main>/i) || html.match(/<body[^>]*>([\s\S]*?)<\/body>/i) || [, html])[1]
    .replace(/<(script|style|nav|header|footer|noscript|svg|form)\b[\s\S]*?<\/\1>/gi, " ");
  const out = [];
  const re = /<section\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/section>/gi;
  for (const [, id, inner] of body.matchAll(re)) {
    const h = inner.match(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/i);
    const text = clean(inner.replace(/<[^>]+>/g, " "));
    if (text.length > 80) out.push({ id, heading: h ? clean(h[1].replace(/<[^>]+>/g, " ")) : id, text });
  }
  // Whatever sits outside those sections stays on the page's own row.
  const rest = clean(body.replace(re, " ").replace(/<[^>]+>/g, " "));
  if (out.length && rest.length > 80) out.unshift({ id: "", heading: "", text: rest });
  return out;
}

function linksOf(html, base, site) {
  const out = new Set();
  for (const [, href] of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["']/gi)) {
    let u;
    try { u = new URL(decode(href), base); } catch { continue; }
    if (u.host.replace(/^www\./, "") !== new URL(site).host.replace(/^www\./, "")) continue;
    if (SKIP.test(u.pathname) || SKIP_DETAIL.test(u.pathname)) continue;
    if (/\/(wp-|feed|tag|author|category|comments)|\.(jpe?g|png|gif|webp|pdf|zip|xml|mp4)$/i.test(u.pathname)) continue;
    if (u.search) continue;
    out.add(u.origin + u.pathname.replace(/\/+$/, "/"));
  }
  return out;
}

const pathOf = (url) => (new URL(url).pathname.replace(/\/+$/, "") || "/");

async function readSite(site) {
  const queue = [site + "/"], seen = new Set(), pages = [];
  let fetched = 0;
  while (queue.length && fetched < MAX_PAGES) {
    const url = queue.shift();
    if (seen.has(pathOf(url))) continue;
    seen.add(pathOf(url));
    let res;
    try { res = await fetch(url, { headers: { "User-Agent": "b2f-site-assistant-setup/1.0" }, redirect: "follow" }); } catch { continue; }
    if (!res.ok || !(res.headers.get("content-type") || "").includes("text/html")) continue;
    const html = await res.text();
    const { title, text } = pageOf(html);
    const path = pathOf(res.url || url);
    // Long pages are split at their sections ("/#team", "/faq#c-…"), so a search finds the right part.
    const parts = sectionsOf(html);
    fetched++;
    // Current leadership, stated plainly, so older news (which may name past roles) doesn't win.
    const advAt = html.search(/class="group advisors"/);
    const people = [...html.matchAll(/<h3>([^<]+)<\/h3>\s*<p class="role">([^<]+)<\/p>/gi)].map((m) => ({ who: `${clean(m[1])}: ${clean(m[2])}`, adviser: advAt > 0 && m.index > advAt }));
    if (people.length >= 3) {
      const mgmt = people.filter((p) => !p.adviser).map((p) => p.who), adv = people.filter((p) => p.adviser).map((p) => p.who);
      pages.push({ page: `${path === "/" ? "" : path}/#team`.replace("//", "/"), title: "Current leadership and team of Branded to Film (who is the CEO, President, CFO)",
        text: `Current Branded to Film (B2F) management, as listed on the website on ${new Date().toLocaleDateString("en-CA")}: ${mgmt.join(". ")}.${adv.length ? ` Advisors: ${adv.join(". ")}.` : ""} Roles named in older news articles may be out of date; this list is current.` });
    }
    // Dated news: say when it was published, so it is read as history.
    const when = /^\/news\/./.test(path) && (html.match(/<time datetime="(\d{4}-\d{2}-\d{2})"/) || [])[1];
    if (parts.filter((s) => s.id).length >= 2) for (const s of parts) pages.push(s.id ? { page: `${path}#${s.id}`, title: `${title || path}: ${s.heading}`, text: s.text } : { page: path, title: title || path, text: s.text });
    else if (text.length > 80) pages.push({ page: path, title: title || path, text: when ? `News published ${when} (archive; titles and roles were correct at that date and may have changed since). ${text}` : text });
    for (const l of linksOf(html, res.url || url, site)) if (!seen.has(pathOf(l))) queue.push(l);
  }
  return pages;
}

const csvCell = (s) => `"${String(s).replace(/"/g, '""')}"`;

// ---------- .env ----------
function saveEnv(values) {
  const file = join(ROOT, ".env");
  let lines = existsSync(file) ? readFileSync(file, "utf8").split("\n") : [];
  for (const [k, v] of Object.entries(values)) {
    const i = lines.findIndex((l) => l.split("=")[0].trim() === k);
    if (i >= 0) lines[i] = `${k}=${v}`; else lines.push(`${k}=${v}`);
    process.env[k] = v;
  }
  writeFileSync(file, lines.join("\n").replace(/\n*$/, "\n"));
}

// ---------- main ----------
let pages = [];
try { pages = await readSite(SITE); } catch {}
if (LOCAL_ONLY && !pages.length) { console.error(`Couldn't read ${SITE}. Start the server (node server.mjs) in another Terminal tab, then run this again.`); process.exit(1); }
if (LOCAL) {
  let local = [];
  try { local = await readSite(LOCAL); } catch {}
  if (!local.length) { console.error(`Couldn't read ${LOCAL}. Start the server (node server.mjs) in another Terminal tab, then run this again.`); process.exit(1); }
  const byPath = new Map(pages.map((p) => [p.page, p]));
  for (const p of local) byPath.set(p.page.replace(/\.html$/, "") === "/index" ? "/" : p.page, { ...p, local: true });
  pages = [...byPath.values()];
  console.log(`new pages from ${LOCAL}: ${local.map((p) => p.page).join(", ")}`);
}
if (!pages.length) { console.error(`No pages read from ${SITE}.`); process.exit(1); }
mkdirSync(join(ROOT, "out"), { recursive: true });
const csv = "page,title,text\n" + pages.map((p) => [p.page, p.title, p.text].map(csvCell).join(",")).join("\n") + "\n";
writeFileSync(join(ROOT, "out", "site-pages.csv"), csv);
writeFileSync(join(ROOT, "routes.json"), JSON.stringify(Object.fromEntries(pages.map((p) => [p.page, p.title])), null, 2) + "\n");
console.log(`pages: ${pages.length} from ${SITE} (${Buffer.byteLength(csv)} bytes) -> out/site-pages.csv, routes.json`);
for (const p of pages) console.log(`  ${p.page.padEnd(32)} ${p.title}`);
if (DRY) { console.log("\n--dry-run: nothing sent to Rezolve Labs. Check out/site-pages.csv, then run without --dry-run."); process.exit(0); }

const { labs, dataOf, events } = await import("./lib/labs.mjs");

const keyInfo = await dataOf(labs("GET", "/api-keys/verify"), "The API key was refused");
if (keyInfo.kind !== "secret") { console.error("Setup needs a secret (rzlb_live_sk_…) key."); process.exit(1); }
// `families` may be a list of names or of objects; read the name either way.
const rawFams = Array.isArray(keyInfo.families) ? keyInfo.families : Object.keys(keyInfo.families || {});
const fams = rawFams.map((f) => String(typeof f === "string" ? f : f.slug ?? f.key ?? f.id ?? f.name ?? f.family ?? "").toLowerCase().replace(/[\s_]+/g, "-"));
console.log(`key: ${keyInfo.kind}, families: ${fams.join(", ") || "(all)"}`);
const missing = ["developer-platform", "unstructured-data", "voice-audio"].filter((f) => fams.length && !fams.includes(f));
if (missing.length) console.warn(`Note: the key's family list doesn't show ${missing.join(", ")}. Trying anyway; if a call below is refused with 403, create a key that includes them.`);

// 1. Knowledge base
let kb = process.env.LABS_KB_ID;
if (!kb) {
  kb = (await dataOf(labs("POST", "/unstructured-data/knowledge-bases", { name: "Branded to Film site pages" }), "Could not create the knowledge base")).id;
  saveEnv({ LABS_KB_ID: kb });
  console.log(`knowledge base: ${kb} (saved to .env)`);
}
const before = await dataOf(labs("GET", `/unstructured-data/knowledge-bases/${kb}/documents?pageSize=100`), "Could not list documents");
// Only older copies of the site pages are replaced; other documents (like the locations feed) are left alone.
const older = (Array.isArray(before) ? before : before.items || before.documents || []).filter((d) => (d.name || d.filename || "site-pages.csv") === "site-pages.csv").map((d) => d.id || d.documentId);

const form = new FormData();
form.append("file", new Blob([csv], { type: "text/csv" }), "site-pages.csv");
const doc = await dataOf(labs("POST", `/unstructured-data/knowledge-bases/${kb}/documents`, form), "Could not upload the pages");
const docId = doc.id || doc.documentId;
const started = Date.now();
for (;;) {
  const state = await dataOf(labs("GET", `/unstructured-data/knowledge-bases/${kb}/documents/${docId}`), "Could not read the document");
  if (state.status === "ready") {
    console.log(`ready: document ${docId} after ${Math.round((Date.now() - started) / 1000)} s`);
    // "ready" can come a little before the pages are searchable: wait until a free search finds them.
    for (let t = 0; t < 24; t++) {
      const s = await labs("POST", "/unstructured-data/search", { knowledgeBaseId: kb, query: pages[0].title || "Branded to Film", limit: 1, documentIds: [docId] });
      const hits = s.ok ? ((await s.json()).data?.hitCount ?? 0) : 0;
      if (hits > 0) { console.log("searchable: yes"); break; }
      await new Promise((r) => setTimeout(r, 5000));
    }
    break;
  }
  if (state.status === "failed") { console.error(`Indexing failed: ${state.error ?? "no reason given"}. The old pages are kept.`); process.exit(1); }
  if (Date.now() - started > 10 * 60_000) { console.error("Still indexing after 10 minutes; run again later."); process.exit(1); }
  await new Promise((r) => setTimeout(r, 5000));
}
// Delete older copies only now that the new one is ready, so answers never mix old and new pages.
for (const old of older.filter((id) => id !== docId)) await labs("DELETE", `/unstructured-data/knowledge-bases/${kb}/documents/${old}`);

if (REFRESH && !REPLACE && process.env.LABS_AGENT_ID) { console.log("refresh done: the agent now answers from the new pages."); process.exit(0); }

// 2. Voice: LABS_VOICE_ID if set, else the first ready voice (your own before public ones).
let voice = process.env.LABS_VOICE_ID;
if (!voice) {
  const list = await dataOf(labs("GET", "/voice-audio/voices/list?pageSize=100"), "Could not list voices");
  const voices = Array.isArray(list) ? list : list.items || list.voices || [];
  const ready = voices.filter((v) => (v.status || "ready") === "ready");
  console.log("voices (first 15 ready):");
  for (const v of ready.slice(0, 15)) console.log(`  ${v.id}  ${v.name}${v.isPublic ? "  (public)" : ""}`);
  const pick = ready.find((v) => !v.isPublic) || ready[0];
  if (!pick) { console.error("No ready voice found. Set LABS_VOICE_ID in .env."); process.exit(1); }
  voice = pick.id;
  saveEnv({ LABS_VOICE_ID: voice });
  console.log(`voice: ${pick.name} (${voice}) — change LABS_VOICE_ID in .env to use another, then rerun.`);
}

// 3. Agent
const oldAgent = REPLACE ? process.env.LABS_AGENT_ID : null;
let agent = REPLACE ? null : process.env.LABS_AGENT_ID;
if (!agent) {
  const created = await dataOf(labs("POST", "/developer-platform/agents", {
    name: "B2F studio concierge",
    storeName: "Branded to Film",
    instructions: INSTRUCTIONS,
    welcomeMessage: WELCOME,
    knowledgeBaseId: kb,
    voiceId: voice,
  }), REPLACE ? "Could not create the new agent (if your plan's agent limit is reached, delete the old agent in the Rezolve dashboard, remove LABS_AGENT_ID from .env and run node setup.mjs --local-only)" : "Could not create the agent");
  agent = created.id;
  saveEnv({ LABS_AGENT_ID: agent, WELCOME_MESSAGE: WELCOME });
  console.log(`agent: ${agent} (saved to .env)`);
}

// 4. One test question (10 credits)
const { chatId } = await dataOf(labs("POST", "/developer-platform/chats", { agentId: agent }), "Could not open a test chat");
const question = REPLACE ? "Who is the CEO of Branded to Film?" : "What is Branded to Film building in Kingston?";
const res = await labs("POST", `/developer-platform/chats/${chatId}/messages`, { text: question });
let answer = "";
if (res.ok) for await (const [event, data] of events(res)) if (event === "message.completed") answer = data.text;
console.log(`\ntest question: ${question}\ntest answer:\n${answer || "(none — see the log above)"}\n`);
if (oldAgent && oldAgent !== agent) {
  if (answer) {
    const del = await labs("DELETE", `/developer-platform/agents/${oldAgent}`);
    console.log(del.ok ? `old agent ${oldAgent} deleted.` : `Couldn't delete the old agent ${oldAgent} (HTTP ${del.status}); you can delete it in the Rezolve dashboard.`);
  } else console.log(`The new agent didn't answer, so the old one (${oldAgent}) was kept. To go back to it, put LABS_AGENT_ID=${oldAgent} in .env.`);
}
console.log("Setup done. Restart the server: press Ctrl+C, then run node server.mjs");
