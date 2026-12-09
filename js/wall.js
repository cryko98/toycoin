/* =====================================================================
   TOYCOIN — Christmas wall
   Holders' framed pictures (from /api/wall), and the dialog that frames a
   visitor's picture, hangs it on the wall and shares it on X.

   The picture never leaves the browser at full size: it is cropped to a
   240 × 240 JPEG for the wall; the 1080 × 1080 share card is made locally.
===================================================================== */
(() => {
  const grid = document.getElementById("wallGrid");
  const dlg = document.getElementById("hang");
  if (!grid || !dlg) return;

  const CFG = window.TOY_CONFIG || {};
  const WALL = CFG.wall || {};
  const $ = (id) => document.getElementById(id);
  const PAGE = 35, SIZE = 240, CARD = 1080, MAX_BYTES = 58 * 1024, MINE = "toyWallMine";
  // the visitor's own new frame is shown from this browser until the shared (cached) list catches up
  const MINE_FOR = 5 * 60 * 1000;
  const handle = (String((CFG.links || {}).x || "").split("/").filter(Boolean).pop() || "toycoin_toys").replace(/^@/, "");
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  /* ================= the wall ================= */
  const more = $("wallMore"), note = $("wallNote");
  let frames = [], shown = PAGE, wallOpen = true;

  // pictures come only from our own store (or the local dev server)
  const okUrl = (u) => typeof u === "string" &&
    (/^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/wall\/a\/[\w.~%-]+\.jpg$/i.test(u) || /^\/api\/wall\?dev=wall%2Fa%2F[\w.~%-]+\.jpg$/.test(u));

  const readMine = () => {
    try {
      const m = JSON.parse(localStorage.getItem(MINE) || "null");
      if (m && typeof m.id === "string" && /^data:image\/jpeg;base64,/.test(m.url) && Date.now() - m.at < MINE_FOR) return m;
    } catch { /* private mode, bad JSON */ }
    return null;
  };
  const saveMine = (m) => { try { m ? localStorage.setItem(MINE, JSON.stringify(m)) : localStorage.removeItem(MINE); } catch { /* storage unavailable */ } };

  function frameEl({ name, url }) {
    const li = el("li", "frame");
    const pic = el("span", "frame__pic");
    const img = new Image();
    img.width = img.height = SIZE; img.loading = "lazy"; img.decoding = "async";
    img.alt = name + "’s picture";
    // a picture that was taken down but is still in a cached list: drop its frame, the rest close up
    img.onerror = () => { const n = frames.length; frames = frames.filter((f) => f.url !== url); if (frames.length < n) render(); };
    img.src = url;
    pic.append(img, el("span", "frame__badge"));
    li.append(pic);
    const h = /^@([A-Za-z0-9_]{1,15})$/.exec(name);
    const cap = el(h ? "a" : "span", "frame__name", name);
    if (h) { cap.href = "https://x.com/" + h[1]; cap.target = "_blank"; cap.rel = "noopener nofollow"; }
    cap.title = name;
    li.append(cap);
    return li;
  }
  function emptyEl(label) {
    const li = el("li", "frame frame--empty");
    const b = el("button", "frame__pic");
    b.type = "button"; b.dataset.hangOpen = ""; b.setAttribute("aria-label", "Add your picture to the wall");
    b.append(el("span", "frame__ph", "+"), el("span", "frame__badge"));
    li.append(b, el("span", "frame__name", label));
    return li;
  }

  function render() {
    const items = [emptyEl("Add yours")];
    const mine = readMine();
    if (mine && frames.some((f) => f.id === mine.id)) saveMine(null);          // the shared list has it now
    else if (mine) items.push(frameEl({ name: mine.name, url: mine.url }));
    frames.slice(0, shown).forEach((f) => items.push(frameEl(f)));
    while (items.length < 6) items.push(emptyEl("Reserved"));                  // the wall never looks bare
    grid.replaceChildren(...items);
    more.hidden = frames.length <= shown;
    const n = frames.length + (items.length > 1 && mine && !frames.some((f) => f.id === mine.id) ? 1 : 0);
    note.textContent = n
      ? n + (n === 1 ? " frame" : " frames") + " on the wall so far. Yours goes up the moment you add it."
      : "Be the first one on the wall — your frame goes up the moment you add it.";
  }

  async function load() {
    try {
      const r = await fetch("/api/wall", { headers: { Accept: "application/json" } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      wallOpen = j.open !== false;
      frames = (Array.isArray(j.frames) ? j.frames : [])
        .filter((f) => f && typeof f.id === "string" && typeof f.name === "string" && okUrl(f.url))
        .map((f) => ({ id: f.id, name: f.name.slice(0, 40), url: f.url }));
    } catch (e) { console.warn("[toycoin] wall unavailable", e); }
    render();
  }

  render();
  more.addEventListener("click", () => { shown += PAGE; render(); });
  // one request, and only for visitors who get near the wall
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); load(); } }, { rootMargin: "800px 0px" });
    io.observe(grid);
  } else load();

  /* ================= add your picture ================= */
  const cv = $("hangCanvas"), g = cv.getContext("2d");
  const file = $("hangFile"), nameIn = $("hangName"), hp = $("hangWebsite"), pickText = $("hangPickText");
  const sendBtn = $("hangSend"), shareBtn = $("hangShare"), saveBtn = $("hangSave"), status = $("hangStatus");
  let photo = null;            // the visitor's picture, square, 720 px
  let shareJpg = null, sharePng = null, sending = false, sentFor = null;

  const say = (msg, bad) => { status.textContent = msg || ""; status.classList.toggle("is-bad", !!bad); };
  const displayName = () => nameIn.value.replace(/\s+/g, " ").trim().slice(0, 24);

  const logo = new Image();
  logo.onload = () => draw();
  logo.src = "assets/logo.jpg";

  /* ---------- the share card (also the preview) ---------- */
  const GOLD = [[0, "#FFEDA8"], [0.22, "#EFC25A"], [0.48, "#BE8826"], [0.7, "#F5D27A"], [1, "#A47119"]];
  const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  const fit = (text, font, size, max) => { do { g.font = font.replace("%", size); size -= 2; } while (g.measureText(text).width > max && size > 14); };

  function draw() {
    const S = CARD, C = S / 2;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    const bg = g.createRadialGradient(C, 400, 60, C, 540, 860);
    bg.addColorStop(0, "#D23A43"); bg.addColorStop(0.55, "#A81F28"); bg.addColorStop(1, "#6E141A");
    g.fillStyle = bg; g.fillRect(0, 0, S, S);

    // snow — the same flakes every time
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    g.fillStyle = "#FFF4E3";
    for (let i = 0; i < 110; i++) {
      const x = rnd() * S, y = rnd() * S, r = 1.5 + rnd() * 4.5;
      g.globalAlpha = 0.1 + rnd() * 0.45;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;

    g.textAlign = "center"; g.textBaseline = "alphabetic";
    if ("letterSpacing" in g) g.letterSpacing = "8px";
    g.fillStyle = "#F2C66B"; g.font = "600 30px 'JetBrains Mono', Consolas, monospace";
    g.fillText("I’M ON THE", C + 4, 92);
    if ("letterSpacing" in g) g.letterSpacing = "0px";
    g.fillStyle = "#FFF4E3";
    fit("Toycoin Christmas Wall", "italic 600 %px Fraunces, Georgia, serif", 86, 940);
    g.fillText("Toycoin Christmas Wall", C, 186);

    // frame: 520 px picture inside a 34 px gold moulding, hanging from a nail
    const P = 520, T = 34, O = P + T * 2, ox = C - O / 2, oy = 262;
    g.strokeStyle = "rgba(255, 244, 227, .55)"; g.lineWidth = 3; g.lineJoin = "round";
    g.beginPath(); g.moveTo(ox + 70, oy + 4); g.lineTo(C, 226); g.lineTo(ox + O - 70, oy + 4); g.stroke();
    g.fillStyle = "#F2C66B"; g.beginPath(); g.arc(C, 224, 9, 0, Math.PI * 2); g.fill();

    g.save();
    g.shadowColor = "rgba(0, 0, 0, .5)"; g.shadowBlur = 50; g.shadowOffsetY = 26;
    const gold = g.createLinearGradient(ox, oy, ox + O, oy + O);
    GOLD.forEach(([o, c]) => gold.addColorStop(o, c));
    rr(ox, oy, O, O, 16); g.fillStyle = gold; g.fill();
    g.restore();
    g.strokeStyle = "rgba(255, 255, 255, .5)"; g.lineWidth = 2; rr(ox + 4, oy + 4, O - 8, O - 8, 13); g.stroke();
    g.strokeStyle = "rgba(122, 84, 18, .55)"; g.lineWidth = 2; rr(ox + 13, oy + 13, O - 26, O - 26, 9); g.stroke();

    const px = ox + T, py = oy + T;
    g.fillStyle = "#15402B"; g.fillRect(px, py, P, P);
    if (photo) g.drawImage(photo, px, py, P, P);
    else {
      g.fillStyle = "rgba(255, 244, 227, .75)"; g.font = "italic 500 44px Fraunces, Georgia, serif";
      g.fillText("Your picture", C, py + P / 2 - 6);
      g.fillText("goes here", C, py + P / 2 + 48);
    }
    g.strokeStyle = "#573A06"; g.lineWidth = 5; g.strokeRect(px, py, P, P);

    // logo medallion on the lower edge of the frame
    const by = oy + O - 4, br = 58;
    g.save(); g.shadowColor = "rgba(0, 0, 0, .45)"; g.shadowBlur = 20; g.shadowOffsetY = 8;
    g.beginPath(); g.arc(C, by, br + 7, 0, Math.PI * 2); g.fillStyle = "#F2C66B"; g.fill();
    g.restore();
    g.save(); g.beginPath(); g.arc(C, by, br, 0, Math.PI * 2); g.clip();
    g.fillStyle = "#AB0F1D"; g.fillRect(C - br, by - br, br * 2, br * 2);
    // sized from the card, never from the image's own reported size
    if (logo.complete && logo.naturalWidth) g.drawImage(logo, C - br * 1.06, by - br * 1.06, br * 2.12, br * 2.12);
    g.restore();

    const name = displayName();
    g.fillStyle = "#FFF4E3";
    fit(name || "$TOYS holder", "600 %px Fraunces, Georgia, serif", 46, 900);
    g.fillText(name || "$TOYS holder", C, 972);
    g.fillStyle = "rgba(255, 244, 227, .86)"; g.font = "500 25px 'Inter Tight', system-ui, sans-serif";
    g.fillText("$TOYS  ·  100% of creator rewards go to Toys for Tots  ·  toycoin.fun", C, 1036);
    g.restore();
    queueExport();
  }

  let exportTimer = 0;
  function queueExport() {
    clearTimeout(exportTimer);
    if (!photo) { shareJpg = sharePng = null; return; }
    exportTimer = setTimeout(() => {
      cv.toBlob((b) => { shareJpg = b; }, "image/jpeg", 0.92);
      cv.toBlob((b) => { sharePng = b; }, "image/png");
    }, 180);
  }

  /* ---------- reading the visitor's picture ---------- */
  async function decode(f) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(f, { imageOrientation: "from-image" }); } catch { /* fall through */ }
    }
    return new Promise((res, rej) => {
      const i = new Image(), u = URL.createObjectURL(f);
      i.onload = () => { URL.revokeObjectURL(u); res(i); };
      i.onerror = () => { URL.revokeObjectURL(u); rej(new Error("unreadable")); };
      i.src = u;
    });
  }
  function square(src, size) {
    const w = src.naturalWidth || src.width, h = src.naturalHeight || src.height, s = Math.min(w, h);
    if (!s) throw new Error("empty picture");
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const x = c.getContext("2d");
    x.imageSmoothingQuality = "high";
    x.fillStyle = "#fff"; x.fillRect(0, 0, size, size);                       // transparent PNGs get a white ground
    x.drawImage(src, (w - s) / 2, (h - s) / 2, s, s, 0, 0, size, size);
    return c;
  }
  const toBlob = (c, type, q) => new Promise((res) => c.toBlob(res, type, q));
  const toDataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
  // the wall copy: exactly SIZE × SIZE, squeezed under the upload limit
  async function wallJpeg() {
    const c = square(photo, SIZE);
    for (const q of [0.84, 0.74, 0.62, 0.5, 0.36]) {
      const b = await toBlob(c, "image/jpeg", q);
      if (b && b.size <= MAX_BYTES) return b;
    }
    throw new Error("too large");
  }

  function setReady(ready) {
    shareBtn.disabled = saveBtn.disabled = !ready;
    sendBtn.disabled = !ready || !wallOpen || sending || sentFor === photo;
    sendBtn.textContent = sentFor && sentFor === photo ? "On the wall ✓" : sending ? "Hanging…" : "Hang it on the wall";
  }

  file.addEventListener("change", async () => {
    const f = file.files && file.files[0];
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) return say("That picture is too big — pick one under 25 MB.", true);
    try {
      photo = square(await decode(f), 720);
      pickText.textContent = "Choose another picture";
      say(wallOpen ? "" : "The wall opens soon — you can already share your frame.");
      draw(); setReady(true);
    } catch {
      say("That file couldn’t be read as a picture — try a JPG or PNG.", true);
    }
    file.value = "";                                                          // picking the same file again still fires
  });
  nameIn.addEventListener("input", () => requestAnimationFrame(draw));

  $("hangForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!photo || sending || sentFor === photo) return;
    const mine = photo;
    sending = true; setReady(true); say("Hanging your picture…");
    try {
      const image = await toDataUrl(await wallJpeg());
      const r = await fetch("/api/wall", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image, name: displayName(), website: hp.value })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || "The wall can’t take pictures right now — please try again later.");
      sentFor = mine;
      saveMine({ id: j.id, name: j.name || displayName() || "Toy holder", url: image, at: Date.now() });
      render();
      say("It’s on the wall! Now show it off — share it on X.");
    } catch (err) {
      say(err && err.message && !/fetch|network/i.test(err.message) ? err.message : "Couldn’t reach the wall — check your connection and try again.", true);
    }
    sending = false; setReady(true);
  });

  /* ---------- share on X ---------- */
  const shareText = () => String(WALL.shareText ||
    "My frame is up on the Toycoin Christmas Wall 🎄🧸\n\n$TOYS sends 100% of its creator rewards to Toys for Tots.\n\nHang yours 👉 toycoin.fun/wall\n@{x}").replace(/\{x\}/g, handle);
  const FILE_NAME = "toycoin-christmas-wall.jpg";

  function download() {
    if (!shareJpg) return false;
    const a = el("a"), u = URL.createObjectURL(shareJpg);
    a.href = u; a.download = FILE_NAME;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 4000);
    return true;
  }
  saveBtn.addEventListener("click", () => {
    if (download()) say("Saved to your downloads.");
    else say("One second — your frame is still being prepared.", true);
  });

  shareBtn.addEventListener("click", () => {
    if (!shareJpg) return say("One second — your frame is still being prepared.", true);
    const text = shareText();
    // phones: hand the picture and the text to the X app through the share sheet
    if (matchMedia("(pointer: coarse)").matches && navigator.canShare) {
      const f = new File([shareJpg], FILE_NAME, { type: "image/jpeg" });
      if (navigator.canShare({ files: [f] })) {
        navigator.share({ files: [f], text }).then(() => say("Thanks for sharing!"), () => {});
        return;
      }
    }
    // everywhere else X can't take a picture from a link: copy it and save it, then open the post with the text ready
    let copied = false;
    if (sharePng && navigator.clipboard && window.ClipboardItem) {
      navigator.clipboard.write([new ClipboardItem({ "image/png": sharePng })]).then(() => {
        copied = true;
        say("Your frame is copied and saved — paste it into the post (Ctrl+V), or attach the downloaded file.");
      }, () => {});
    }
    window.open("https://x.com/intent/post?text=" + encodeURIComponent(text), "_blank", "noopener");
    download();
    if (!copied) say("Your frame is saved to your downloads — attach it to the post that just opened.");
  });

  /* ---------- open / close ---------- */
  function open() {
    draw(); setReady(!!photo);
    if (!photo) say(wallOpen ? "" : "The wall opens soon — you can already make and share your frame.");
    if (dlg.showModal) { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute("open", "");
  }
  const close = () => (dlg.close ? dlg.close() : dlg.removeAttribute("open"));
  document.addEventListener("click", (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    if (t.closest("[data-hang-open]")) { e.preventDefault(); open(); }
    else if (t.closest("[data-hang-close]") || t === dlg) close();            // the dialog element itself = the backdrop
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (dlg.open) draw(); });
})();
