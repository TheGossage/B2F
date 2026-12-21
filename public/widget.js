/* B2F studio concierge — browser widget.
   Drop into any page:
     <link rel="stylesheet" href="https://YOUR-SERVER/widget.css">
     <div id="b2f-concierge" data-api="https://YOUR-SERVER"></div>
     <script src="https://YOUR-SERVER/widget.js" defer></script>
   The page talks only to your server; the Rezolve Labs key never reaches the browser. */
(function () {
  const root = document.getElementById("b2f-concierge");
  if (!root) return;
  const API = (root.dataset.api || "").replace(/\/$/, "");
  const SITE = (root.dataset.site || "").replace(/\/$/, ""); // where page links point; empty = this site
  const TOPICS = [
    ["Stage availability", "Do you have stages available for my production?"],
    ["Local crew & training", "How do you train and hire local crew?"],
    ["Investing in B2F", "How can I invest in the Kingston studio?"],
  ];
  let chatId = sessionStorageGet("b2f-chat");
  let asked = []; try { asked = JSON.parse(sessionStorageGet("b2f-asked") || "[]"); } catch {}
  let busy = false, speak = false, voiceAvailable = false, audio = null;

  root.classList.add("b2fc");
  root.innerHTML = `
    <span class="b2fc-tally" aria-hidden="true"><span class="b2fc-tally-lamp"></span></span>
    <div class="b2fc-topics" role="group" aria-label="Suggested questions"></div>
    <div class="b2fc-log" aria-live="polite"></div>
    <form class="b2fc-form">
      <label class="b2fc-label" for="b2fc-input">Your question</label>
      <div class="b2fc-row">
        <button type="button" class="b2fc-mic" aria-label="Ask by voice" aria-pressed="false">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>
        </button>
        <input id="b2fc-input" type="text" maxlength="1000" autocomplete="off" placeholder="e.g. Do you have sound stages available?">
        <button type="submit" class="b2fc-ask">Ask</button>
      </div>
      <label class="b2fc-speak" hidden><input type="checkbox"> Read answers aloud</label>
    </form>`;
  const $ = (s) => root.querySelector(s);
  const log = $(".b2fc-log"), input = $("#b2fc-input"), mic = $(".b2fc-mic"), speakBox = $(".b2fc-speak");

  TOPICS.forEach(([label, q]) => {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = label;
    b.addEventListener("click", () => ask(q));
    $(".b2fc-topics").appendChild(b);
  });

  fetch(API + "/api/config").then((r) => r.json()).then((c) => {
    addBubble("bot", c.welcome || "Hi, I'm the Branded to Film studio concierge. Ask me about our studio, projects, crew or investing.");
    if (c.voice) { voiceAvailable = true; speakBox.hidden = false; }
    // A question handed over from another page (e.g. "Ask about this location").
    const pending = sessionStorageGet("b2f-ask");
    if (pending) { try { sessionStorage.removeItem("b2f-ask"); } catch {} root.scrollIntoView({ block: "center" }); ask(pending); }
  }).catch(() => addBubble("bot", "Ask me about our studio, projects, crew or investing."));
  speakBox.querySelector("input").addEventListener("change", (e) => { speak = e.target.checked; if (!speak) stopAudio(); });

  $(".b2fc-form").addEventListener("submit", (e) => { e.preventDefault(); ask(input.value); });

  // Voice input: the browser's own speech recognition, where available (Chrome, Edge, Safari).
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Rec) mic.hidden = true;
  else {
    const rec = new Rec();
    rec.lang = document.documentElement.lang || "en-CA";
    rec.interimResults = true;
    let listening = false;
    rec.onresult = (e) => { input.value = Array.from(e.results).map((r) => r[0].transcript).join(""); };
    rec.onend = () => {
      listening = false; mic.setAttribute("aria-pressed", "false"); mic.classList.remove("on"); root.classList.remove("b2fc-recording");
      if (input.value.trim()) { if (voiceAvailable && !speak) { speak = true; speakBox.querySelector("input").checked = true; } ask(input.value); }
    };
    rec.onerror = () => { listening = false; mic.setAttribute("aria-pressed", "false"); mic.classList.remove("on"); root.classList.remove("b2fc-recording"); };
    mic.addEventListener("click", () => {
      stopAudio();
      if (listening) return rec.stop();
      input.value = ""; listening = true; mic.setAttribute("aria-pressed", "true"); mic.classList.add("on"); root.classList.add("b2fc-recording");
      rec.start();
    });
  }

  function addBubble(who, text) {
    const d = document.createElement("div");
    d.className = "b2fc-msg b2fc-" + who;
    d.textContent = text;
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
    return d;
  }

  async function ask(q) {
    q = (q || "").trim();
    if (!q || busy) return;
    busy = true; input.value = ""; stopAudio();
    log.querySelectorAll(".b2fc-next").forEach((n) => n.remove()); // only the latest answer offers next steps
    addBubble("you", q);
    const bubble = addBubble("bot", "…");
    bubble.classList.add("pending");
    try {
      const res = await fetch(API + "/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: q, chatId, asked }) });
      if (!res.ok || !res.body) { const e = await res.json().catch(() => ({})); throw new Error(e.error || "The assistant is unavailable right now."); }
      for await (const [event, data] of sse(res)) {
        if (event === "chat") { chatId = data.chatId; sessionStorageSet("b2f-chat", chatId); }
        else if (event === "thinking") bubble.textContent = "Checking our pages…";
        else if (event === "partial") bubble.textContent = data.text;
        else if (event === "answer") {
          bubble.classList.remove("pending");
          bubble.textContent = data.text;
          if (data.link) {
            const a = document.createElement("a");
            a.href = (data.link.local ? "" : SITE) + data.link.path; a.className = "b2fc-link";
            if (SITE && !data.link.local) { a.target = "_blank"; a.rel = "noopener"; }
            a.textContent = "Go to " + data.link.title + " →";
            bubble.appendChild(a);
          }
          if (data.locations && data.locations.length) {
            const box = document.createElement("div"); box.className = "b2fc-locs";
            const ul = document.createElement("ul");
            data.locations.forEach((l) => {
              const li = document.createElement("li"), a = document.createElement("a");
              a.href = l.path; a.textContent = l.title;
              if (l.place) { const s = document.createElement("span"); s.textContent = l.place; a.appendChild(s); }
              li.appendChild(a); ul.appendChild(li);
            });
            box.appendChild(ul);
            if (data.more) { const m = document.createElement("a"); m.href = data.more.path; m.className = "b2fc-link"; m.textContent = data.more.title + " →"; box.appendChild(m); }
            bubble.appendChild(box);
            log.scrollTop = log.scrollHeight;
          }
          if (data.next && data.next.length) {
            const next = document.createElement("div");
            next.className = "b2fc-next"; next.setAttribute("role", "group"); next.setAttribute("aria-label", "Ask next");
            const lbl = document.createElement("span"); lbl.className = "b2fc-next-label"; lbl.textContent = "Ask next";
            next.appendChild(lbl);
            data.next.slice(0, 3).forEach((s) => {
              const b = document.createElement("button");
              b.type = "button"; b.textContent = s;
              b.addEventListener("click", () => ask(s));
              next.appendChild(b);
            });
            log.appendChild(next);
          }
          log.scrollTop = log.scrollHeight;
          if (speak && data.text) play(data.text);
        } else if (event === "error") throw new Error(data.message);
      }
      asked = [...asked, q].slice(-10); sessionStorageSet("b2f-asked", JSON.stringify(asked));
    } catch (err) {
      bubble.classList.remove("pending");
      bubble.textContent = err.message || "Something went wrong. Please try again.";
    }
    busy = false;
  }

  async function play(text) {
    try {
      const res = await fetch(API + "/api/speech", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: text.slice(0, 1500) }) });
      if (!res.ok) return;
      audio = new Audio(URL.createObjectURL(await res.blob()));
      audio.play().catch(() => {});
    } catch { /* speech is optional */ }
  }
  function stopAudio() { if (audio) { audio.pause(); audio = null; } }

  async function* sse(res) {
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "", ev = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) {
        const line = buf.slice(0, i).replace(/\r$/, "");
        if (line.startsWith("event:")) ev = line.slice(6).trim();
        else if (line.startsWith("data:")) { try { yield [ev, JSON.parse(line.slice(5))]; } catch {} }
      }
    }
  }
  function sessionStorageGet(k) { try { return sessionStorage.getItem(k); } catch { return null; } }
  function sessionStorageSet(k, v) { try { sessionStorage.setItem(k, v); } catch {} }
})();
