// Lists recent calls to the B2F telephone receptionist and prints what was said. Free.
//   node phone-calls.mjs          the last 10 calls
//   node phone-calls.mjs 25       the last 25
import { labs, dataOf } from "./lib/labs.mjs";

const AGENT = process.env.PHONE_AGENT_ID;
if (!AGENT) { console.error("No PHONE_AGENT_ID in .env. Run: node phone-setup.mjs"); process.exit(1); }
const n = Math.min(100, Number(process.argv[2]) || 10);
const BASE = "/agents/conversational-agents/telephone-receptionist";

const d = await dataOf(labs("GET", `${BASE}/list-session?agentId=${encodeURIComponent(AGENT)}&pageSize=${n}`), "Could not list calls");
const calls = Array.isArray(d) ? d : d.items || d.sessions || [];
if (!calls.length) { console.log("No completed calls yet."); process.exit(0); }
for (const c of calls) {
  const id = c.id || c.sessionId;
  console.log(`\n=== ${c.endedAt || c.startedAt || c.createdAt || ""}  ${c.from || c.caller || ""}  (${id})`);
  const t = await labs("GET", `${BASE}/session-transcript?sessionId=${encodeURIComponent(id)}`);
  if (!t.ok) { console.log("  (no transcript yet)"); continue; }
  const msgs = (await t.json()).data?.messages || [];
  for (const m of msgs) console.log(`  ${m.role === "user" ? "Caller" : "B2F   "}: ${m.content}`);
}
