// Suggested next questions for the concierge, shown as buttons under each answer.
// No extra AI calls: they come from what was just asked and answered, plus the site's own
// Q&A list (whose answers the concierge already knows), so every suggestion can be answered.
import { published } from "./faq.mjs";
import { slugify } from "./locations.mjs";

const STOP = new Set(("the and for are but not you your with this that what which who whom whose when where why how " +
  "can could would should will does did has have had was were been being from into about over than then them they " +
  "their there here its it's our ours out all any some more most such only own same very just also too b2f branded film " +
  "films kingston ontario canada canadian studio i'm we're it's i've don't do is in of to on at by an as or if so me my we us be").split(" "));

const words = (s) => String(s || "").toLowerCase().replace(/[’']/g, "").match(/[a-z0-9]{3,}/g)?.filter((w) => !STOP.has(w)) || [];
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

// Close enough to something already asked that suggesting it would feel like a repeat.
function similar(a, b) {
  const A = new Set(words(a)), B = new Set(words(b));
  if (!A.size || !B.size) return norm(a) === norm(b);
  let both = 0; for (const w of A) if (B.has(w)) both++;
  return both / Math.min(A.size, B.size) >= 0.75;
}

let cache = { key: null, items: [], idf: new Map() };
function index() {
  const items = published();
  const key = items.map((x) => x.id || x.question).join("|");
  if (cache.key === key) return cache;
  const df = new Map();
  const docs = items.map((x) => {
    const q = words(x.question), a = words(String(x.answer).slice(0, 400));
    for (const w of new Set([...q, ...a])) df.set(w, (df.get(w) || 0) + 1);
    return { item: x, q: new Set(q), a: new Set(a) };
  });
  const idf = new Map([...df].map(([w, n]) => [w, Math.log((items.length + 1) / n)]));
  cache = { key, items: docs, idf };
  return cache;
}

function fromQa(text, n, skip) {
  const { items, idf } = index();
  const want = new Map();
  for (const w of words(text)) want.set(w, (want.get(w) || 0) + (idf.get(w) || 0));
  if (!want.size) return [];
  const scored = items.map((d) => {
    let s = 0;
    for (const [w, v] of want) { if (d.q.has(w)) s += 2 * v; else if (d.a.has(w)) s += v; }
    return { d, s };
  }).filter((x) => x.s > 3).sort((x, y) => y.s - x.s);
  // Stay near the topic: questions from the best match's category first, then the rest.
  const top = scored[0]?.d.item.category;
  const ordered = [...scored.filter((x) => x.d.item.category === top), ...scored.filter((x) => x.d.item.category !== top)];
  const out = [];
  for (const { d } of ordered) {
    const q = d.item.question;
    if (skip(q) || out.some((o) => similar(o, q))) continue;
    out.push(q);
    if (out.length >= n) break;
  }
  return out;
}

export const STARTERS = [
  "Do you have stages available for my production?",
  "What film locations are there around Kingston?",
  "How much can a Kingston film save with Canadian and Ontario tax credits?",
];

/**
 * @param {string} question  what the visitor just asked
 * @param {{text?:string, link?:{path:string,title:string}, locations?:any[]}} answer
 * @param {string[]} asked    earlier questions in this conversation
 * @returns {string[]} up to three follow-up questions
 */
export function followUps(question, answer = {}, asked = []) {
  const history = [question, ...asked];
  const skip = (q) => history.some((h) => similar(h, q));
  const out = [];
  const add = (q) => { if (q && out.length < 3 && !skip(q) && !out.some((o) => similar(o, q))) out.push(q); };

  const text = String(answer.text || "");
  const plain = text.replace(/[‘’ʼ′]/g, "'");
  const link = answer.link || {};
  const name = String(link.title || "").replace(/\s+on Film & crew$/i, "").trim();
  const both = `${question} ${plain}`;

  if (/\b(don'?t|do not|can'?t|cannot) (know|have|find)|not sure|no information|only have information/i.test(plain)) {
    STARTERS.forEach(add);
    return out;
  }
  if (/^\/films\/[^/]+$/.test(link.path || "") && name) {
    add(`Who directed ${name}?`);
    add(`Who's in the cast of ${name}?`);
    add(`Where was ${name} filmed?`);
    add("Which films and series were shot in Kingston?");
  } else if (/^\/crew\/[^/]+$/.test(link.path || "") && name) {
    add(`What are ${name}'s best-known films?`);
    add("Which films and series were shot in Kingston?");
  }
  if (/doom boogie/i.test(both)) { add("Who's in the cast of Doom Boogie?"); add("Who directed Doom Boogie?"); add("What is Den Mother Crimson about?"); }
  else if (/den mother crimson/i.test(both)) { add("Who's in the cast of Den Mother Crimson?"); add("What is Doom Boogie about?"); }
  if ((answer.locations && answer.locations.length) || /\blocations?\b/i.test(question)) {
    add("Do I need a permit to film in Kingston?");
    add(/waterfront|shore|lake/i.test(both) ? "Do you have any historic limestone buildings?" : "Do you have any waterfront locations?");
  }
  if (/\b(invest|investor|investment|shares?|raise|funding round)\b/i.test(question)) {
    add("What is the plan for the Kingston studio?");
    add("How do I contact investor relations?");
    add("What films has Branded to Film made?");
  }
  if (/\b(team|ceo|president|founder|leadership|who runs|who leads)\b/i.test(question)) {
    add("What films has Branded to Film made?");
    add("What is the plan for the Kingston studio?");
    add("Who is on the Branded to Film team?");
  }
  if (/\b(shot|filmed|made) in kingston\b/i.test(question)) { add("What are the top Canadian films of all time?"); add("What film locations are there around Kingston?"); }
  if (/\b(stage|soundstage|studio space|grey stage)\b/i.test(both)) { add("What's the difference between the grey stage and a green screen?"); add("How do I get in touch about using the studio?"); }

  for (const q of fromQa(`${question} ${question} ${plain}`, 3, (q) => skip(q) || out.some((o) => similar(o, q)))) add(q);
  if (out.length < 2) STARTERS.forEach(add);
  return out;
}

// ---- Answer from the Q&A when the concierge says it doesn't know ----
// Visitors (and voice typing) word things loosely: "take advantage of your tax system".
const SYNONYMS = {
  tax: ["credit", "credits", "incentive", "incentives", "rebate"], taxes: ["tax", "credit", "credits"],
  incentive: ["credit", "credits", "tax"], incentives: ["credit", "credits", "tax"], rebate: ["credit", "credits", "tax"],
  shoot: ["filming", "shooting", "production"], shooting: ["filming", "shoot", "production"], filming: ["shoot", "shooting"],
  movie: ["production", "feature"], movies: ["production", "productions"], crew: ["crews", "union", "unions"],
  permit: ["permits", "permission"], permits: ["permit", "permission"], money: ["funding", "financing"],
  funding: ["financing", "finance"], financing: ["funding", "finance"], drone: ["drones"], union: ["unions"],
};
const expand = (ws) => ws.flatMap((w) => [w, ...(SYNONYMS[w] || [])]);

const plainText = (md) => String(md || "")
  .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`#>]+/g, "").replace(/^\s*[-•]\s+/gm, "").replace(/\s+/g, " ").trim();

function shortAnswer(md, max = 420) {
  const text = plainText(md);
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)/g) || [text];
  let out = "";
  for (const s of sentences) { if ((out + s).length > max && out) break; out += s; if (out.length > 220) break; }
  return out.trim();
}

// Plain words only: unlike the suggestions, domain words (tax, Ontario, film) matter here.
const GENERIC = new Set(("the and for are but not you your with this that what which who whom whose when where why how can could would " +
  "should will does did has have had was were been being from into about over than then them they their there here its our ours " +
  "all any some more most such only own same very just also too i'm we're it's i've don't is in of to on at by an as or if so me my " +
  "we us be im looking want like get got tell give know need uh um please thanks hi hello system advantage way process thing things stuff info information details").split(" "));
const terms = (s) => [...new Set(String(s || "").toLowerCase().replace(/[’']/g, "").match(/[a-z0-9]{3,}/g)?.filter((w) => !GENERIC.has(w)) || [])];

let qaCache = { key: null };
function qaIndex() {
  const items = published();
  const key = items.map((x) => x.id || x.question).join("|");
  if (qaCache.key === key) return qaCache;
  const df = new Map();
  const docs = items.map((x) => {
    const d = { item: x, q: new Set(terms(x.question)), c: new Set(terms(x.category)), a: new Set(terms(plainText(x.answer).slice(0, 600))) };
    for (const w of new Set([...d.q, ...d.c, ...d.a])) df.set(w, (df.get(w) || 0) + 1);
    return d;
  });
  qaCache = { key, docs, idf: new Map([...df].map(([w, n]) => [w, Math.log((items.length + 1) / n)])) };
  return qaCache;
}

/** The Q&A entry that best answers the question, or null if nothing is a confident match. */
export function bestQa(question, { categoryIds = [] } = {}) {
  const { docs: all, idf } = qaIndex();
  // When the knowledge-base search has already found the topic (a Q&A category), choose within it.
  const inCat = categoryIds.length ? all.filter((d) => categoryIds.includes("c-" + slugify(d.item.category))) : [];
  const docs = inCat.length ? inCat : all;
  const narrowed = inCat.length > 0;
  // Within one topic, words most of its questions share ("tax credits") say nothing about which one is meant.
  const common = new Set(), catIdf = new Map();
  if (narrowed) {
    const n = new Map(); for (const d of inCat) for (const w of d.q) n.set(w, (n.get(w) || 0) + 1);
    for (const [w, k] of n) { if (k / inCat.length >= 0.3) common.add(w); catIdf.set(w, Math.log((inCat.length + 1) / k)); }
  }
  const asked = terms(question);
  // Each word the visitor used, with the words it can stand for; a match on any of them counts once.
  const groups = asked.filter((w) => !common.has(w)).map((w) => [w, ...(SYNONYMS[w] || [])].filter((x) => !common.has(x))).filter((g) => g.some((w) => idf.has(w) || catIdf.has(w)));
  if (!groups.length && !narrowed) return null;
  const scored = docs.map((d) => {
    let s = 0, hits = 0, strong = 0;
    for (const g of groups) {
      let best = 0, where = 0;
      for (const [i, w] of g.entries()) {
        const v = ((narrowed ? catIdf.get(w) : idf.get(w)) || 0) * (i === 0 ? 1 : 0.5); // the visitor's own word counts more than a stand-in
        if (d.q.has(w) && 2 * v > best) { best = 2 * v; where = 2; }
        if (narrowed) continue; // within a topic, only the questions themselves decide
        if (!narrowed && d.c.has(w) && 1.2 * v > best) { best = 1.2 * v; where = 2; }
        if (d.a.has(w) && 0.6 * v > best) { best = 0.6 * v; where = Math.max(where, 1); }
      }
      if (best) { s += best; hits++; if (where === 2) strong++; }
    }
    return { d, s, hits, strong };
  }).filter((x) => (narrowed ? x.hits >= 1 : x.hits >= 2 && x.strong >= 1)).sort((x, y) => y.s - x.s);
  let top = scored[0];
  if (narrowed) {
    // A clear match on the visitor's own words wins; otherwise the topic's opening question, which is its overview.
    if (!top || !(top.strong >= 2 && top.s >= 4) && !(top.strong >= 1 && top.s >= 4.5)) top = { d: inCat.slice().sort((a, b) => a.item.order - b.item.order)[0], s: 0, strong: 0 };
  } else if (!top || top.s < 6) return null;
  const x = top.d.item;
  return { question: x.question, text: shortAnswer(x.answer), link: { path: `/faq#${x.slug}`, title: "Questions & answers", local: true }, score: +top.s.toFixed(1) };
}
