// Finds the filming locations a concierge answer is about, so the chat can link to them.
// Uses the visitor's question and the assistant's answer; nothing is sent anywhere.

const STOP = new Set(("a an and any are as at be but by can could do does for from get got have i i'm im in into is it its " +
  "like me my need of on or our some that the their there these this those to us want we what where which who with would you your " +
  "looking look find finding search searching show tell know about available have has please also more other options option " +
  "location locations place places spot spots site sites venue venues shoot shooting shoots film filming films filmed movie scene scenes " +
  "set sets setting old new good great nice best near around area local ontario canada ca kind type types sort").split(/\s+/));

// A few words people use that the listings name differently.
const SYN = {
  jail: ["jail", "prison"], prison: ["prison", "jail", "penitentiary"], penitentiary: ["penitentiary", "prison"], cell: ["prison", "jail"],
  church: ["church", "religious"], chapel: ["chapel", "church", "religious"], cathedral: ["cathedral", "church", "religious"],
  pub: ["pub", "bar", "tavern"], bar: ["bar", "pub", "tavern"], tavern: ["tavern", "pub", "bar"],
  hospital: ["hospital", "medical"], asylum: ["asylum", "hospital"], castle: ["castle", "fort"], fort: ["fort", "military", "castle"],
  courtroom: ["courtroom", "courthouse"], courthouse: ["courthouse", "courtroom"], cemetery: ["cemetery", "graveyard"], graveyard: ["cemetery", "graveyard"],
  farm: ["farm", "agriculture", "barn"], barn: ["barn", "farm"], beach: ["beach", "coastal"], lake: ["lake", "river", "waterfront"],
  waterfront: ["waterfront", "marina", "lake"], water: ["waterfront", "marina", "dock", "lake", "river", "beach", "coastal"], school: ["school", "university", "college"], university: ["university", "school", "college"],
  hotel: ["hotel", "inn", "accommodation"], motel: ["motel", "hotel"], diner: ["diner", "restaurant"], restaurant: ["restaurant", "eatery", "diner"],
  warehouse: ["warehouse", "industrial"], factory: ["factory", "industrial"], abandoned: ["abandoned"], mansion: ["mansion", "estate", "house"],
  train: ["train", "railroad", "rail"], railway: ["railroad", "rail", "train"], airport: ["airport", "airfield"], military: ["military", "base", "fort"],
};

const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
const stem = (w) => w.length > 4 && w.endsWith("ies") ? w.slice(0, -3) + "y" : w.length > 4 && /(ches|shes|sses|xes)$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w;
const words = (s) => norm(s).replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter(Boolean);

export const isLocationQuestion = (q) =>
  /\b(locations?|shoot|shooting|film(ing)?\s+(at|in|on)|scout(ing)?|venues?|where (can|could) (i|we)|places? to|backdrop|doubles? (as|for))\b/i.test(q);

const placeOf = (l) => (l.place || "").split(",")[0].trim();

/**
 * @returns {{ items: {path,title,place}[], total: number, type: string, query: string, place: string } | null}
 */
export function matchLocations(list, question, answer = "", { max = 6 } = {}) {
  const pub = list.filter((l) => l.published && l.slug);
  if (!pub.length) return null;
  const places = new Map(pub.map((l) => [norm(placeOf(l)), placeOf(l)]).filter(([k]) => k));

  // Keywords from the question (the answer's wording drifts, the question's doesn't).
  const qn = norm(question);
  const place = [...places.keys()].filter((p) => p && new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(qn)).sort((a, b) => b.length - a.length)[0] || "";
  const placeWords = new Set(words(place));
  const keys = [...new Set(words(question).map(stem).filter((w) => w.length > 2 && !STOP.has(w) && !placeWords.has(w)))];
  const terms = keys.map((k) => [k, SYN[k] || [k]]);

  const an = norm(answer);
  const scored = [];
  for (const l of pub) {
    if (place && norm(placeOf(l)) !== place) continue;
    const cats = norm(l.categories.flatMap((c) => [c.label, c.group]).join(" "));
    const name = norm(l.name), styles = norm(l.styles.join(" ")), text = norm(`${l.summary} ${l.description}`);
    let score = 0, hits = 0;
    for (const [, alts] of terms) {
      let s = 0;
      for (const a of alts) {
        const re = new RegExp(`\\b${a}`, "i");
        s = Math.max(s, re.test(cats) ? 6 : re.test(name) ? 5 : re.test(styles) ? 4 : re.test(text) ? 1 : 0);
      }
      if (s) { score += s; hits++; }
    }
    // Locations the answer names outright come first.
    if (l.name.length > 5 && an.includes(name)) score += 20;
    // ...then ones in the towns the answer mentions.
    if (score && placeOf(l).length > 2 && an.includes(norm(placeOf(l)))) score += 2;
    if (score >= 4 || (score && hits === terms.length && terms.length > 1)) scored.push({ l, score });
  }
  if (!scored.length) return null;
  scored.sort((a, b) => b.score - a.score || a.l.name.localeCompare(b.l.name));

  // A link to the navigator showing the same set: by location type when one type covers every match,
  // otherwise by the strongest keyword in its search box.
  const groups = new Map();
  for (const { l } of scored) for (const g of new Set(l.categories.map((c) => c.group))) groups.set(g, (groups.get(g) || 0) + 1);
  const words2 = terms.flatMap(([, alts]) => alts);
  const group = [...groups].find(([g, n]) => n === scored.length && words2.some((w) => new RegExp(`\\b${w}`, "i").test(norm(g))));
  const best = group ? null : terms.map(([k, alts]) => alts.find((a) => scored.some(({ l }) => norm([l.name, ...l.categories.flatMap((c) => [c.label, c.group]), ...l.styles].join(" ")).includes(a)))).find(Boolean);

  return {
    items: scored.slice(0, max).map(({ l }) => ({ path: `/locations/${l.slug}`, title: l.name, place: placeOf(l) })),
    total: scored.length,
    type: group ? group[0] : "",
    query: best || "",
    place: place ? places.get(place) : "",
  };
}
