/* =====================================================================
   TOYCOIN — 3D coin (Three.js)
   Gold coin with the Toycoin logo on both faces, reeded edge, raised rims,
   engraved lettering (site + contract address). Drag to spin, reacts to scroll.
===================================================================== */
// Loaded with dynamic import() (resolved through the page's import map) so this file can ship
// inside the single classic-script bundle instead of costing an extra request as a module.
let THREE, RoomEnvironment;

const wrap = document.getElementById("coinWrap");
const canvas = document.getElementById("coin");
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}

/* ---------- canvas-painted face texture ----------
   The minted-coin logo: gold ring with the site engraved on top and the contract address below
   (read from TOY_CONFIG, so it follows the config), stars at the sides, and the original logo
   set into a recessed red medallion. The raised 3D rim covers the outer ~7% of the face. */
function paintFace(logo) {
  const S = 1024, c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d"), C = S / 2;
  const mint = (window.TOY_CONFIG || {}).mint || "";
  const INK = "#573A06", LIGHT = "rgba(255, 243, 198, .95)";

  // gold ring
  const gold = g.createLinearGradient(0, 0, S, S);
  [[0, "#FFEDA8"], [0.22, "#EFC25A"], [0.48, "#BE8826"], [0.7, "#F5D27A"], [1, "#A47119"]].forEach(([o, col]) => gold.addColorStop(o, col));
  g.fillStyle = gold; g.fillRect(0, 0, S, S);
  const line = (r, w, col) => { g.beginPath(); g.arc(C, C, C * r, 0, Math.PI * 2); g.lineWidth = w; g.strokeStyle = col; g.stroke(); };
  line(0.918, 2.5, "rgba(122, 84, 18, .65)");
  line(0.766, 2.5, "rgba(122, 84, 18, .55)");

  /* engraved lettering along the ring: a light lower edge first, then the dark letter.
     dir = 1 → reads clockwise over the top (glyph tops point outwards);
     dir = -1 → reads left-to-right along the bottom (glyph tops point to the centre). */
  const arcText = (items, r, dir) => {
    const total = items.reduce((s, it) => s + it.w, 0);
    let pos = -total / 2;
    const placed = items.map((it) => { const mid = pos + it.w / 2; pos += it.w; return { ...it, a: (dir === 1 ? -Math.PI / 2 : Math.PI / 2) + dir * (mid / r) }; });
    [[1.4, 2.3, LIGHT], [0, 0, INK]].forEach(([ox, oy, col]) => placed.forEach((it) => {
      if (!it.ch) return;
      g.save();
      g.translate(C + Math.cos(it.a) * r + ox, C + Math.sin(it.a) * r + oy);
      g.rotate(it.a + (dir === 1 ? Math.PI / 2 : -Math.PI / 2));
      g.fillStyle = col; g.fillText(it.ch, 0, 0);
      g.restore();
    }));
  };
  const glyphs = (str, track) => [...str].map((ch) => ({ ch, w: g.measureText(ch).width + track }));
  g.textAlign = "center"; g.textBaseline = "alphabetic";

  g.font = "900 77px Fraunces, Georgia, serif";
  arcText(glyphs("TOYCOIN.FUN", 7.5), C * 0.805, 1);

  g.font = "800 50px 'JetBrains Mono', Consolas, monospace";
  const gap = { ch: "", w: 12 };
  const bottom = mint
    ? [...glyphs("CA", 1.7), gap, ...glyphs("·", 1.7), gap, ...glyphs(mint.slice(0, 6) + "…" + mint.slice(-7), 1.7)]
    : [...glyphs("$TOYS", 1.7), gap, ...glyphs("·", 1.7), gap, ...glyphs("ON SOLANA", 1.7)];
  arcText(bottom, C * 0.883, -1);

  const star = (x, y, r, col) => {
    g.beginPath();
    for (let k = 0; k < 10; k++) { const rr = k % 2 ? r * 0.44 : r, a = -Math.PI / 2 + (k * Math.PI) / 5; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    g.closePath(); g.fillStyle = col; g.fill();
  };
  [-1, 1].forEach((s) => { const x = C + s * C * 0.853, y = C + 5; star(x + 1.4, y + 2.3, 25, LIGHT); star(x, y, 25, INK); });

  // lip around the medallion
  g.beginPath(); g.arc(C, C, C * 0.746, 0, Math.PI * 2); g.fillStyle = "#5E4009"; g.fill();
  const lip = g.createLinearGradient(C * 0.26, 0, C * 1.74, 0);
  [[0, "#B9831F"], [0.18, "#F3CC6C"], [0.36, "#FFF0B4"], [0.52, "#E2AE48"], [0.74, "#F8DA85"], [1, "#B07A1B"]].forEach(([o, col]) => lip.addColorStop(o, col));
  g.beginPath(); g.arc(C, C, C * 0.736, 0, Math.PI * 2); g.fillStyle = lip; g.fill();

  // the original logo, set into the recessed red medallion (its artwork is centred on 627 × 635 of 1254)
  // Sized from the canvas, never from logo.width/height: a browser that reports a different intrinsic size
  // (seen on one phone: the bear came out a few pixels wide) still gets the logo at full size.
  const MED = C * 0.718, D = 1254 * ((0.83 * C) / 614);
  g.save(); g.beginPath(); g.arc(C, C, MED, 0, Math.PI * 2); g.clip();
  g.fillStyle = "#AB0F1D"; g.fillRect(0, 0, S, S);
  g.drawImage(logo, C - D / 2, C + 2.5 - D * (635 / 1254), D, D);
  const vg = g.createRadialGradient(C, C + 22, C * 0.736 * 0.86, C, C + 22, C * 0.736);
  vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,.42)");
  g.fillStyle = vg; g.fillRect(0, 0, S, S);
  g.restore();
  return c;
}

/* reeded edge bump map */
function paintEdge() {
  const c = document.createElement("canvas"); c.width = 512; c.height = 8;
  const g = c.getContext("2d");
  for (let x = 0; x < 512; x += 4) { g.fillStyle = x % 8 ? "#222" : "#fff"; g.fillRect(x, 0, 4, 8); }
  return c;
}

async function init() {
  THREE = await import("three");
  ({ RoomEnvironment } = await import("three/addons/environments/RoomEnvironment.js"));
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  } catch (e) { wrap.classList.add("no-webgl"); return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  camera.position.set(0, 0, 6.2);

  // lights: warm key, red rim, gold fill
  const key = new THREE.DirectionalLight(0xfff1d6, 2.4); key.position.set(3, 4, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0xff5560, 2.2); rim.position.set(-4, -1, -3); scene.add(rim);
  const fill = new THREE.PointLight(0xf2c66b, 18, 12); fill.position.set(-3, 2, 3); scene.add(fill);
  scene.add(new THREE.AmbientLight(0xffffff, 0.25));

  try { await Promise.all([document.fonts.load("900 77px Fraunces", "TOYCOIN.FUN"), document.fonts.load("800 50px 'JetBrains Mono'", "CA")]); } catch { /* fallback fonts */ }
  const logo = await loadImage("assets/logo.jpg");
  const faceCanvas = paintFace(logo);

  // Both cylinder caps share the same UV orientation once the coin faces the
  // camera, so the same un-mirrored texture reads correctly on each side.
  const mkFaceTex = () => {
    const t = new THREE.CanvasTexture(faceCanvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    t.center.set(0.5, 0.5);
    t.rotation = Math.PI / 2;
    return t;
  };
  const faceMat = (tex) => new THREE.MeshPhysicalMaterial({
    // lower metalness than the rim: keeps the engraved lettering readable instead
    // of being washed out by environment reflections
    // The painted face carries its own gold shading, so most of it is shown as painted (emissive, not
    // tone-mapped — ACES washes the logo's red, green and gold out) and the lights only add the moving sheen.
    map: tex, color: 0x8a8a8a, metalness: 0.2, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35,
    emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.68, toneMapped: false,
  });

  const edgeTex = new THREE.CanvasTexture(paintEdge());
  edgeTex.wrapS = THREE.RepeatWrapping; edgeTex.repeat.set(14, 1);
  const goldMat = new THREE.MeshPhysicalMaterial({ color: 0xd9a441, metalness: 1, roughness: 0.26, bumpMap: edgeTex, bumpScale: 2.2, clearcoat: 0.4 });
  const rimMat = new THREE.MeshPhysicalMaterial({ color: 0xe2b252, metalness: 1, roughness: 0.2, clearcoat: 0.8 });

  const R = 1.3, T = 0.2;
  const coin = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(R, R, T, 160, 1), [goldMat, faceMat(mkFaceTex()), faceMat(mkFaceTex())]);
  body.geometry.rotateX(Math.PI / 2);
  coin.add(body);
  [1, -1].forEach((s) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R - 0.045, 0.05, 24, 160), rimMat);
    ring.position.z = s * T / 2; coin.add(ring);
  });
  scene.add(coin);

  // orbiting gold sparkles
  const N = 140, pos = new Float32Array(N * 3), seeds = [];
  for (let i = 0; i < N; i++) seeds.push({ r: 1.7 + Math.random() * 1.1, a: Math.random() * Math.PI * 2, y: (Math.random() - 0.5) * 2.8, s: 0.15 + Math.random() * 0.35 });
  const pGeo = new THREE.BufferGeometry(); pGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const sprite = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, "rgba(255,240,200,1)"); gr.addColorStop(0.3, "rgba(242,198,107,.8)"); gr.addColorStop(1, "rgba(242,198,107,0)"); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const sparkles = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.09, map: sprite, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(sparkles);

  // contact shadow
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1.2, 48), new THREE.MeshBasicMaterial({ color: 0x3a0007, transparent: true, opacity: 0.28 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = -1.95; shadow.scale.set(1, 0.32, 1);
  scene.add(shadow);

  /* ---------- sizing ---------- */
  const resize = () => {
    const w = wrap.clientWidth, h = wrap.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  resize(); new ResizeObserver(resize).observe(wrap);

  /* ---------- interaction ---------- */
  // Click / touch + drag rotates the coin freely on both axes (with inertia).
  // Released, it eases back into its idle spin.
  const IDLE = reduce ? 0.003 : 0.012;
  let spin = 0.4, spinVel = IDLE, flipVel = 0, flip = 0, dragging = false, lastX = 0, lastY = 0, lastT = 0;
  let tiltX = 0, tiltY = 0, targetTX = 0, targetTY = 0;
  const hint = wrap.querySelector(".coin-hint");
  // never let the browser start a native image/text drag here — it swallows the
  // pointer events (ghost image appears, coin freezes mid-turn)
  wrap.addEventListener("dragstart", (e) => e.preventDefault());
  wrap.addEventListener("pointerdown", (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    dragging = true; lastX = e.clientX; lastY = e.clientY; lastT = performance.now();
    spinVel = 0; flipVel = 0;
    wrap.setPointerCapture(e.pointerId);
    wrap.classList.add("is-dragging");
    if (hint) hint.style.opacity = "0";
  });
  wrap.addEventListener("pointermove", (e) => {
    const r = wrap.getBoundingClientRect();
    if (dragging) {
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      const k = 3.2 / r.width; // a full drag across ≈ half a turn
      spin += dx * k; flip += dy * k;
      const now = performance.now(), dt = Math.max(16, now - lastT);
      spinVel = (dx * k) * (16 / dt); flipVel = (dy * k) * (16 / dt);
      lastX = e.clientX; lastY = e.clientY; lastT = now;
    } else {
      targetTX = ((e.clientY - r.top) / r.height - 0.5) * 0.5;
      targetTY = ((e.clientX - r.left) / r.width - 0.5) * 0.5;
    }
  });
  const end = (e) => {
    if (!dragging) return;
    dragging = false;
    wrap.classList.remove("is-dragging");
    try { wrap.releasePointerCapture(e.pointerId); } catch { /* already released */ }
  };
  wrap.addEventListener("pointerup", end); wrap.addEventListener("pointercancel", end);
  wrap.addEventListener("lostpointercapture", end);
  addEventListener("blur", () => end({}));
  wrap.addEventListener("pointerleave", () => { if (!dragging) targetTX = targetTY = 0; });

  let visible = true;
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(wrap);

  const clock = new THREE.Clock();
  const loop = () => {
    requestAnimationFrame(loop);
    if (!visible) return;
    const t = clock.getElapsedTime();
    if (!dragging) {
      const sv = (window.__scrollVelocity || 0) * 0.0035;
      spinVel += (IDLE - spinVel) * 0.025;          // inertia → idle spin
      flipVel *= 0.94;
      spin += spinVel + sv;
      flip += flipVel;
      // once momentum dies, roll the flip axis back to the nearest full turn so
      // the logo always ends upright (a half turn on X would leave it upside down)
      if (Math.abs(flipVel) < 0.004) {
        const target = Math.round(flip / (Math.PI * 2)) * Math.PI * 2;
        flip += (target - flip) * 0.05;
      }
    }
    tiltX += (targetTX - tiltX) * 0.06; tiltY += (targetTY - tiltY) * 0.06;
    coin.rotation.set(flip + tiltX + Math.sin(t * 0.8) * 0.06, spin + tiltY, Math.sin(t * 0.6) * 0.05);
    coin.position.y = Math.sin(t * 1.3) * 0.08 + 0.15;
    shadow.scale.x = 1 - Math.sin(t * 1.3) * 0.06;

    for (let i = 0; i < N; i++) {
      const s = seeds[i]; s.a += s.s * 0.01;
      pos[i * 3] = Math.cos(s.a) * s.r; pos[i * 3 + 1] = s.y + Math.sin(t + i) * 0.05; pos[i * 3 + 2] = Math.sin(s.a) * s.r * 0.6;
    }
    pGeo.attributes.position.needsUpdate = true;
    sparkles.material.opacity = 0.65 + Math.sin(t * 2) * 0.25;
    renderer.render(scene, camera);
  };
  loop();
}

init().catch((e) => { console.error(e); wrap.classList.add("no-webgl"); });
