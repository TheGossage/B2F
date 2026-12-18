// Sets up the B2F telephone receptionist on Rezolve Labs and connects it to your Twilio number.
//
//   node phone-setup.mjs --check     free: checks the settings in .env and what's already set up. Changes nothing.
//   node phone-setup.mjs             creates the receptionist (once), saves your LiveKit server (once),
//                                    and points your Twilio number at the receptionist.
//   node phone-setup.mjs --disconnect  gives your Twilio number back its previous call handling.
//
// It answers from the same knowledge base as the website assistant (site pages + locations),
// speaks in the same voice, and gives callers info@brandedtofilm.com when it can't help.
// It can't transfer calls, take messages or book — Rezolve's receptionist says so honestly.
import { labs, dataOf, ROOT } from "./lib/labs.mjs";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const BASE = "/agents/conversational-agents/telephone-receptionist";
const env = process.env;
const CHECK = process.argv.includes("--check"), DISCONNECT = process.argv.includes("--disconnect");

function saveEnv(values) {
  const file = join(ROOT, ".env");
  const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n") : [];
  for (const [k, v] of Object.entries(values)) {
    const i = lines.findIndex((l) => l.split("=")[0].trim() === k);
    if (i >= 0) lines[i] = `${k}=${v}`; else lines.push(`${k}=${v}`);
    env[k] = v;
  }
  writeFileSync(file, lines.join("\n").replace(/\n*$/, "\n"));
}
const list = (d) => (Array.isArray(d) ? d : d?.items || d?.data || d?.phoneNumbers || d?.servers || []);
const say = (ok, msg) => console.log(`${ok ? "✓" : "✗"} ${msg}`);

// ---------- what the receptionist knows and says ----------
const PROFILE = {
  storeName: "Branded to Film",
  name: "B2F telephone receptionist",
  welcomeMessage: env.PHONE_WELCOME || "Thanks for calling Branded to Film, Kingston's film and television studio. How can I help you today?",
  address: env.PHONE_ADDRESS || "170 Queen Street, Kingston, Ontario, K7K 1B2",
  openingHours: env.PHONE_HOURS || "",
  services: env.PHONE_SERVICES || "A film and television production company building a full-stack studio in downtown Kingston: production services, crew and gear for visiting productions, our own film slate, and a soundstage with a Grey Stage for virtual production.",
  escalationContact: env.PHONE_ESCALATION || "info@brandedtofilm.com",
  extraInstructions: [
    "Keep every answer to one or two short sentences: this is a phone call.",
    "For stage bookings, tours, crew or casting, take no details yourself; give the escalation contact and say the team will reply.",
    "Never discuss investment terms, valuations or returns. For investor questions give the escalation contact.",
    "Spell out the email address slowly when you give it: info at branded to film dot com.",
  ].join(" "),
};

// ---------- 0. check settings ----------
const need = { TWILIO_ACCOUNT_SID: /^AC[0-9a-f]{32}$/i, TWILIO_AUTH_TOKEN: /^[0-9a-f]{32}$/i, PHONE_NUMBER: /^\+[1-9]\d{7,14}$/, LIVEKIT_URL: /^wss:\/\//, LIVEKIT_API_KEY: /.+/, LIVEKIT_API_SECRET: /.+/ };
let missing = [];
for (const [k, re] of Object.entries(need)) {
  const v = (env[k] || "").trim();
  if (!v) { missing.push(k); say(false, `${k} is not set in .env`); }
  else if (!re.test(v)) { missing.push(k); say(false, `${k} doesn't look right (${k === "PHONE_NUMBER" ? "use +1 and 10 digits, e.g. +16135550123" : k === "LIVEKIT_URL" ? "must start with wss://" : "check you copied all of it"})`); }
  else say(true, `${k} is set`);
}
if (!PROFILE.openingHours) say(false, "PHONE_HOURS is not set: the receptionist won't know your opening hours (optional, but callers ask)");
if (!env.LABS_KB_ID) say(false, "LABS_KB_ID is not set: the receptionist won't know the site pages or locations");

const key = await dataOf(labs("GET", "/api-keys/verify"), "The Rezolve key was refused");
if (key.kind !== "secret") { console.error("A secret (rzlb_live_sk_…) key is needed."); process.exit(1); }

if (env.PHONE_AGENT_ID) {
  const phones = list(await dataOf(labs("GET", `${BASE}/list-phone?agentId=${encodeURIComponent(env.PHONE_AGENT_ID)}`), "Could not list phone numbers"));
  say(true, `receptionist exists (${env.PHONE_AGENT_ID}); numbers connected: ${phones.map((p) => p.phoneNumber || p.number || p.id).join(", ") || "none"}`);
}
if (CHECK) { console.log(missing.length ? "\nFill in the ✗ items in .env, then run: node phone-setup.mjs" : "\nAll set. Run: node phone-setup.mjs"); process.exit(0); }

// ---------- disconnect ----------
if (DISCONNECT) {
  if (!env.PHONE_AGENT_ID) { console.error("No PHONE_AGENT_ID in .env: nothing is connected."); process.exit(1); }
  const phones = list(await dataOf(labs("GET", `${BASE}/list-phone?agentId=${encodeURIComponent(env.PHONE_AGENT_ID)}`), "Could not list phone numbers"));
  for (const p of phones) {
    const id = p.id || p.phoneNumberId;
    const r = await labs("DELETE", `${BASE}/disconnect-phone?agentId=${encodeURIComponent(env.PHONE_AGENT_ID)}&phoneNumberId=${encodeURIComponent(id)}`);
    say(r.ok, `disconnected ${p.phoneNumber || id}${r.ok ? ": calls go back to what your number did before" : ""}`);
  }
  process.exit(0);
}
if (missing.length) { console.error("\nFill in the ✗ items in .env first (run with --check to see them)."); process.exit(1); }

// ---------- 1. the receptionist ----------
if (!env.PHONE_AGENT_ID) {
  const body = { ...PROFILE };
  if (!body.openingHours) delete body.openingHours;
  if (env.LABS_VOICE_ID) body.voiceId = env.LABS_VOICE_ID;
  if (env.LABS_KB_ID) body.knowledgeBaseId = env.LABS_KB_ID;
  const created = await dataOf(labs("POST", `${BASE}/create`, body), "Could not create the receptionist");
  saveEnv({ PHONE_AGENT_ID: created.id || created.agentId });
  say(true, `receptionist created: ${env.PHONE_AGENT_ID} (saved to .env)`);
}

// ---------- 2. your LiveKit server (once per account) ----------
if (!env.LIVEKIT_SERVER_ID) {
  const servers = list(await dataOf(labs("GET", `${BASE}/list-livekit`), "Could not list LiveKit servers"));
  const same = servers.find((s) => s.url === env.LIVEKIT_URL.trim());
  if (same) saveEnv({ LIVEKIT_SERVER_ID: same.id });
  else {
    const saved = await dataOf(labs("POST", `${BASE}/save-livekit`, { url: env.LIVEKIT_URL.trim(), apiKey: env.LIVEKIT_API_KEY.trim(), apiSecret: env.LIVEKIT_API_SECRET.trim(), label: "B2F" }), "LiveKit refused these credentials (check URL, key and secret)");
    saveEnv({ LIVEKIT_SERVER_ID: saved.id });
  }
  say(true, `LiveKit server saved: ${env.LIVEKIT_SERVER_ID}`);
}

// ---------- 3. the phone number ----------
const phones = list(await dataOf(labs("GET", `${BASE}/list-phone?agentId=${encodeURIComponent(env.PHONE_AGENT_ID)}`), "Could not list phone numbers"));
if (phones.some((p) => (p.phoneNumber || p.number) === env.PHONE_NUMBER.trim())) {
  say(true, `${env.PHONE_NUMBER} is already connected`);
} else {
  const r = await labs("POST", `${BASE}/connect-phone?agentId=${encodeURIComponent(env.PHONE_AGENT_ID)}`, {
    provider: "twilio", phoneNumber: env.PHONE_NUMBER.trim(), accountSid: env.TWILIO_ACCOUNT_SID.trim(), authToken: env.TWILIO_AUTH_TOKEN.trim(),
  });
  if (!r.ok) {
    const t = await r.text();
    console.error(/PHONE_NUMBER_IN_USE/.test(t) ? "That number is already connected to another agent. Disconnect it there first." : "Twilio refused: check the Account SID, auth token, and that the number belongs to that Twilio account.");
    process.exit(1);
  }
  say(true, `${env.PHONE_NUMBER} now rings the receptionist`);
}
console.log(`\nCall ${env.PHONE_NUMBER} to try it. Calls and transcripts appear in /admin under "Phone calls", or run: node phone-calls.mjs`);
