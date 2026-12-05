// Anonymous visit counter for the Peninsula website and app: a random visitor id in this browser, the page,
// where the visitor came from, and the screen size. No cookies, no names, no IP addresses are stored.
(() => {
  try {
    if (/bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|whatsapp/i.test(navigator.userAgent)) return;
    let v = "na";
    try { v = localStorage.getItem("orla.vid"); if (!v) { v = Math.random().toString(36).slice(2, 12) + Date.now().toString(36); localStorage.setItem("orla.vid", v); } } catch (e) {}
    let ref = "";
    try { if (document.referrer && new URL(document.referrer).origin !== location.origin) ref = new URL(document.referrer).hostname; } catch (e) {}
    const q = new URLSearchParams(location.search), src = q.get("utm_source") || q.get("ref") || ref;
    window.orlaTrack = extra => {
      try {
        fetch("/api/track", { method: "POST", keepalive: true, credentials: "same-origin", headers: { "Content-Type": "application/json", "X-Orla": "1" },
          body: JSON.stringify(Object.assign({ vid: v, path: location.pathname, ref: src, lang: document.documentElement.lang || "", w: innerWidth }, extra || {})) }).catch(() => {});
      } catch (e) {}
    };
    window.orlaTrack();
    journey(v, src);
  } catch (e) {}
})();

// The visitor's journey (Talal, 5 Dec 2026): which parts of the page they look at and for how long, what they tap, and how far
// they scroll. Anonymous like the counter above: a random id for this visit, button labels only (never what anyone types).
function journey(vid, ref) {
  try {
    let sid = "", now = Date.now();
    try { const o = JSON.parse(sessionStorage.getItem("orla.sid") || "null"); if (o && now - o.t < 30 * 60e3) sid = o.id; } catch (e) {}
    if (!sid) sid = Math.random().toString(36).slice(2, 10) + now.toString(36);
    const keep = () => { try { sessionStorage.setItem("orla.sid", JSON.stringify({ id: sid, t: Date.now() })); } catch (e) {} };
    keep();
    const Q = [], time = {}, txt = s => String(s || "").replace(/\s+/g, " ").trim().slice(0, 60);
    let maxScroll = 0, sentScroll = 0, lastAct = Date.now();
    const push = e => { Q.push(Object.assign({ t: Date.now() }, e)); if (Q.length >= 30) flush(); };
    // Where on the page: an open pop-up first, then the app screen, then the website section in the middle of the screen.
    const DLG = "#gate,#reg,#wiz,#book,#lightbox,#present,#so,#shsheet,#more-sheet,#c3d,#hello,#vplayer";
    const areaOf = el => {
      const d = el && el.closest && el.closest(DLG); if (d) return "pop:" + d.id;
      const v = el && el.closest && el.closest('[id^="view-"]'); if (v) return "app:" + v.id.slice(5);
      const s = el && el.closest && el.closest("section[id],header[id],footer[id],[data-area]"); if (s) return "web:" + (s.dataset.area || s.id);
      return "";
    };
    const current = () => {
      const open = [...document.querySelectorAll(DLG)].find(d => !d.hidden && d.offsetParent !== null && getComputedStyle(d).display !== "none");
      if (open) return "pop:" + open.id;
      const v = [...document.querySelectorAll('[id^="view-"]')].find(x => !x.hidden && x.offsetParent !== null);
      if (v) { const det = document.querySelector("#detail"); return "app:" + v.id.slice(5) + (v.id === "view-offers" && det && det.offsetParent && det.getBoundingClientRect().top < innerHeight / 2 && document.body.classList.contains("solo") ? "-home" : ""); }
      const el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
      return areaOf(el) || (scrollY < innerHeight * 0.6 ? "web:top" : "web:other");
    };
    setInterval(() => {
      if (document.visibilityState !== "visible" || Date.now() - lastAct > 90e3) return;
      const a = current(); time[a] = (time[a] || 0) + 1000;
      const h = document.documentElement.scrollHeight - innerHeight; if (h > 0) maxScroll = Math.max(maxScroll, Math.round(scrollY / h * 100));
    }, 1000);
    ["scroll", "pointerdown", "keydown", "touchstart"].forEach(t => addEventListener(t, () => { lastAct = Date.now(); }, { passive: true, capture: true }));
    addEventListener("click", e => {
      const el = e.target.closest && e.target.closest("a,button,summary,[role=button],select,label,[data-goto],[data-id],[data-find],[data-bld]");
      if (!el || (el.tagName === "INPUT" && !/checkbox|radio/.test(el.type))) return;
      const href = el.getAttribute && el.getAttribute("href") || "";
      const label = el.dataset && el.dataset.track || el.getAttribute("aria-label") || txt(el.innerText) || txt(el.title) || (/^tel:/.test(href) ? "Call" : /wa\.me|whatsapp/.test(href) ? "WhatsApp" : href.slice(0, 60)) || el.id;
      push({ k: "click", l: txt(label), a: areaOf(el), h: /^tel:/.test(href) ? "call" : /wa\.me|whatsapp/i.test(href) ? "whatsapp" : /^mailto:/.test(href) ? "email" : "" });
    }, true);
    const send = (final) => {
      const ev = Q.splice(0, Q.length);
      for (const [a, ms] of Object.entries(time)) { if (ms >= 1000) ev.push({ k: "area", a, ms }); delete time[a]; }
      if (maxScroll > sentScroll) { ev.push({ k: "scroll", ms: maxScroll }); sentScroll = maxScroll; }
      if (!ev.length) return; keep();
      try { fetch("/api/track/events", { method: "POST", keepalive: true, credentials: "same-origin", headers: { "Content-Type": "application/json", "X-Orla": "1" },
        body: JSON.stringify({ vid, sid, ref, path: location.pathname, w: innerWidth, lang: document.documentElement.lang || "", events: ev.slice(0, 60) }) }).catch(() => {}); } catch (e) {}
    };
    const flush = () => send(false);
    push({ k: "view", l: location.pathname + (location.hash || "") });
    setInterval(flush, 20e3);
    addEventListener("pagehide", () => send(true));
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") send(true); });
  } catch (e) {}
}
