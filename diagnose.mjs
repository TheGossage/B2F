// Checks why the assistant isn't answering from the site's pages.
//   node diagnose.mjs                 free: shows the agent, its knowledge base link, and the last test chat's tool calls
//   node diagnose.mjs --fix           free: links the knowledge base to the agent if it isn't linked
//   node diagnose.mjs --ask "..."     10 credits: asks one question and shows whether the pages were searched
import { labs, dataOf, events } from "./lib/labs.mjs";

const AGENT = process.env.LABS_AGENT_ID, KB = process.env.LABS_KB_ID;
if (!AGENT || !KB) { console.error("LABS_AGENT_ID and LABS_KB_ID must be set in .env (run setup first)."); process.exit(1); }
const short = (v, n = 160) => { const s = typeof v === "string" ? v : JSON.stringify(v); return s && s.length > n ? s.slice(0, n) + "…" : s; };

// 1. The agent as the API reports it
const agent = await dataOf(labs("GET", `/developer-platform/agents/${AGENT}`), "Could not read the agent");
console.log(`\nagent: ${agent.name} | knowledgeBaseId: ${agent.knowledgeBaseId ?? "(none)"} | voiceId: ${agent.voiceId ?? "(none)"}`);

// 2. The flow: where the knowledge base and the search tool really live
const flowRes = await dataOf(labs("GET", `/developer-platform/agents/${AGENT}/flow`), "Could not read the flow");
const flow = flowRes.flow ?? flowRes;
const version = flowRes.version ?? flow.version ?? 0;
const nodes = flow.nodes ?? flow.graph?.nodes ?? [];
const entry = nodes.find((n) => n.type === "initial") ?? nodes[0];
console.log(`flow: version ${version}, ${nodes.length} node(s)`);
for (const n of nodes) {
  const d = n.data ?? {};
  console.log(`  node ${n.id} (${n.type}) kb=${d.knowledge_base_id ?? "-"} tools=${short(d.tools ?? "-")} instructions=${d.instructions ? d.instructions.length + " chars" : "-"}`);
}
const linked = entry && entry.data?.knowledge_base_id === KB && (entry.data?.tools?.local ?? []).includes("search_knowledge");
console.log(linked ? "=> the knowledge base IS linked to the agent's entry step." : "=> the knowledge base is NOT linked (or the search tool is missing).");

// 3. The knowledge base's documents
const docs = await dataOf(labs("GET", `/unstructured-data/knowledge-bases/${KB}/documents?pageSize=100`), "Could not list documents");
const list = Array.isArray(docs) ? docs : docs.items ?? docs.documents ?? [];
console.log(`knowledge base ${KB}: ${list.length} document(s): ${list.map((d) => `${d.name ?? d.filename ?? d.id} [${d.status}]`).join(", ")}`);

// 4. The most recent conversation: did it call search_knowledge, and what came back?
const convs = await dataOf(labs("GET", `/developer-platform/conversations?agentId=${AGENT}`), "Could not list conversations");
const convList = Array.isArray(convs) ? convs : convs.items ?? convs.conversations ?? [];
if (convList[0]) {
  const id = convList[0].id ?? convList[0].conversationId;
  const t = await dataOf(labs("GET", `/developer-platform/conversations/${id}/transcript`), "Could not read the transcript");
  const turns = Array.isArray(t) ? t : t.turns ?? t.messages ?? t.items ?? [];
  console.log(`\nlast conversation ${id}:`);
  for (const turn of turns) console.log(`  ${turn.role ?? turn.type ?? "?"}: ${short(turn.text ?? turn.content ?? turn.tool ?? turn, 300)}`);
}

// 5. Optional fix: link the knowledge base on the entry step and enable the search tool.
if (process.argv.includes("--fix")) {
  if (linked) console.log("\n--fix: already linked, nothing to change.");
  else if (!entry) console.log("\n--fix: the flow has no steps; recreate the agent instead.");
  else {
    entry.data = entry.data ?? {};
    entry.data.knowledge_base_id = KB;
    const tools = (entry.data.tools = entry.data.tools ?? {});
    tools.local = tools.local ?? [];
    if (!tools.local.includes("search_knowledge")) tools.local.push("search_knowledge");
    const saved = await labs("PUT", `/developer-platform/agents/${AGENT}/flow`, { ...flow, baseVersion: version });
    console.log(saved.ok ? "\n--fix: knowledge base linked. Ask a test question with --ask." : "\n--fix: the save was refused; paste the log line above.");
  }
}

// 6. Optional test question
const i = process.argv.indexOf("--ask");
if (i > 0) {
  const q = process.argv[i + 1] || "What is Branded to Film building in Kingston?";
  const { chatId } = await dataOf(labs("POST", "/developer-platform/chats", { agentId: AGENT }), "Could not open a chat");
  const res = await labs("POST", `/developer-platform/chats/${chatId}/messages`, { text: q });
  let searched = false, answer = "";
  for await (const [event, data] of events(res)) {
    if (event === "tool.started") { searched = true; console.log(`  (tool: ${data.name ?? data.tool ?? short(data)})`); }
    if (event === "message.completed") answer = data.text;
  }
  console.log(`\nquestion: ${q}\nsearched the pages: ${searched ? "yes" : "NO"}\nanswer: ${answer}`);
}
