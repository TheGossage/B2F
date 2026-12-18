/* B2F film player: play/pause, sound (on by default), clip arrows; nothing plays until Play is pressed. */
(function () {
  const boxes = [...document.querySelectorAll(".keyart")];
  boxes.forEach((box) => {
    const vids = [...box.querySelectorAll("video")], b = box.querySelector(".sound"), pp = box.querySelector(".playpause");
    if (!vids.length || !b || !pp) return;
    let i = Math.max(0, vids.findIndex((v) => v.classList.contains("active")));
    vids.forEach((v, n) => v.classList.toggle("active", n === i));
    const cur = () => vids[i];
    const name = (v => v.replace(/^Turn sound (on|off) for /, ""))(b.getAttribute("aria-label") || "");
    let wantPlay = false, wantSound = true; // nothing plays until Play is pressed; sound is on by default
    const paint = () => {
      const playing = !cur().paused;
      pp.setAttribute("aria-pressed", String(playing));
      pp.setAttribute("aria-label", (playing ? "Pause " : "Play ") + name);
      pp.querySelector(".i-pause").style.display = playing ? "" : "none";
      pp.querySelector(".i-play").style.display = playing ? "none" : "";
      b.setAttribute("aria-pressed", String(wantSound));
      b.setAttribute("aria-label", (wantSound ? "Turn sound off for " : "Turn sound on for ") + name);
      b.querySelector(".x").style.display = wantSound ? "none" : "";
      b.querySelector(".wave").style.display = wantSound ? "" : "none";
      const c = box.querySelector(".count"); if (c) c.textContent = (i + 1) + " / " + vids.length;
    };
    const apply = () => {
      vids.forEach((v, n) => {
        v.muted = !wantSound;
        if (n !== i || !wantPlay) { v.pause(); return; }
        v.play().catch(() => { wantPlay = false; paint(); });
      });
      paint();
    };
    const START = 2; // every clip starts (and loops back) 2 seconds in
    const toStart = (v) => { try { if (v.duration > START) v.currentTime = START; } catch (e) {} };
    vids.forEach((v) => {
      v.addEventListener("loadedmetadata", () => { if (v.currentTime < START) toStart(v); });
      v.addEventListener("ended", () => { toStart(v); if (v === cur() && wantPlay) v.play().catch(() => {}); });
      v.addEventListener("play", paint); v.addEventListener("pause", paint);
      v.addEventListener("error", () => { if (vids.every((x) => x.error)) box.textContent = box.dataset.fallback || ""; });
    });
    box._stop = () => { if (wantPlay) { wantPlay = false; apply(); } };
    pp.addEventListener("click", () => {
      wantPlay = cur().paused;
      if (wantPlay) boxes.forEach((o) => { if (o !== box && o._stop) o._stop(); }); // one film plays at a time
      apply();
    });
    b.addEventListener("click", () => { wantSound = !wantSound; apply(); });
    const go = (d) => {
      i = (i + d + vids.length) % vids.length;
      toStart(cur());
      vids.forEach((v, n) => v.classList.toggle("active", n === i));
      apply();
    };
    const prev = box.querySelector(".prev"), next = box.querySelector(".next");
    if (prev) prev.addEventListener("click", () => go(-1));
    if (next) next.addEventListener("click", () => go(1));
    apply();
  });
})();
