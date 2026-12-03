// 3D models of apartment layouts, traced from the floor-plan pictures.
// Coordinates are pixels on the plan picture (x right, y down); the scale is set so the
// interior matches the listed size. Heights are in metres.
const V = "/vendor/three-0.170.0/";

export const MODELS = {
  "plan-p3-1bed-d": {
    title: "1 bedroom · Type D",
    img: "/img/plan-p3-1bed-d.webp",
    interiorM2: 54.2,              // 674 sq ft listed, less the 90 sq ft balcony
    // Inside face of the outer walls (clockwise from the top-left of the living room)
    shell: [[290, 490], [1265, 490], [1265, 990], [1190, 990], [1190, 1205], [850, 1205], [850, 1400], [670, 1400], [670, 1300], [255, 1300], [255, 760], [290, 760]],
    entry: [[700, 1400], [820, 1400]],          // front door opening on the shell
    facade: [[290, 490], [1265, 490]],          // floor-to-ceiling glass along the view side
    balcony: [[335, 482], [335, 390], [455, 215], [920, 280], [920, 482]],
    rooms: [
      { name: "Living & dining", poly: [[290, 490], [850, 490], [850, 1220], [670, 1220], [670, 1300], [255, 1300], [255, 760], [290, 760]], floor: "wood" },
      { name: "Kitchen", poly: [[255, 975], [330, 975], [330, 1220], [670, 1220], [670, 1300], [255, 1300]], floor: "tile", label: false },
      { name: "Bedroom", poly: [[850, 490], [1265, 490], [1265, 990], [975, 990], [975, 1005], [850, 1005]], floor: "wood" },
      { name: "Bathroom", poly: [[850, 1005], [1190, 1005], [1190, 1205], [850, 1205]], floor: "tile" },
      { name: "Entrance", poly: [[670, 1220], [850, 1220], [850, 1400], [670, 1400]], floor: "wood", label: false },
      { name: "Balcony", poly: [[335, 482], [335, 390], [455, 215], [920, 280], [920, 482]], floor: "deck", out: true },
    ],
    // Inner walls: [x1,y1,x2,y2]
    walls: [
      [850, 490, 850, 865],      // living | bedroom, up to the bedroom door
      [850, 965, 850, 1220],     // living | lobby and bathroom
      [975, 990, 1265, 990],     // behind the wardrobe
      [965, 1005, 1190, 1005],   // bathroom, after its door
      [850, 1005, 880, 1005],
      [850, 1205, 1190, 1205],
    ],
    doors: [[850, 865, 850, 965], [880, 1005, 965, 1005], [700, 1400, 820, 1400]],
    furniture: [
      // Living
      { k: "sofa", x: 295, y: 620, w: 120, d: 240, h: .82, rot: 90 },
      { k: "chair", x: 470, y: 515, w: 110, d: 85, h: .8, rot: 180 },
      { k: "roundT", x: 365, y: 557, r: 28, h: .5 },
      { k: "roundT", x: 365, y: 915, r: 28, h: .5 },
      { k: "coffee", x: 482, y: 668, w: 78, d: 145, h: .38 },
      { k: "tv", x: 805, y: 610, w: 40, d: 230, h: .5, face: -1 },
      { k: "dining", x: 568, y: 1020, r: 68, h: .75 },
      { k: "rug", x: 440, y: 600, w: 280, d: 300 },
      // Kitchen
      { k: "counter", x: 255, y: 1050, w: 75, d: 250, h: .9 },
      { k: "counter", x: 330, y: 1220, w: 235, d: 80, h: .9, hob: [405, 1260], sink: [495, 1260] },
      { k: "tall", x: 255, y: 975, w: 75, d: 75, h: 2.2 },
      { k: "tall", x: 565, y: 1220, w: 105, d: 80, h: 2.0 },
      // Bedroom
      { k: "bed", x: 1025, y: 580, w: 190, d: 185, h: .5, head: "right" },
      { k: "night", x: 1218, y: 525, w: 44, d: 50, h: .5 },
      { k: "night", x: 1218, y: 765, w: 44, d: 50, h: .5 },
      { k: "tv", x: 858, y: 560, w: 40, d: 225, h: .5, face: 1 },
      { k: "wardrobe", x: 1045, y: 915, w: 220, d: 75, h: 2.3 },
      // Bathroom
      { k: "vanity", x: 860, y: 1135, w: 115, d: 70, h: .85 },
      { k: "wc", x: 1010, y: 1110, w: 55, d: 95 },
      { k: "shower", x: 1090, y: 1010, w: 100, d: 195 },
      // Balcony
      { k: "chair", x: 630, y: 350, w: 75, d: 75, h: .75, rot: 35 },
      { k: "chair", x: 780, y: 350, w: 75, d: 75, h: .75, rot: -35 },
      { k: "roundT", x: 742, y: 395, r: 22, h: .5 },
    ],
    view: "Skyline & partial Burj Khalifa view",
  },
};

export function modelFor(key) { return key && MODELS[key] ? MODELS[key] : null; }

// Shoelace area in px²
function area(p) { let a = 0; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; a += x1 * y2 - x2 * y1; } return Math.abs(a) / 2; }

export async function mount(el, key, opts = {}) {
  const M = MODELS[key]; if (!M) throw new Error("No 3D model for " + key);
  const T = await import(V + "three.module.min.js"), { OrbitControls } = await import(V + "OrbitControls.js");
  const dark = opts.dark ?? matchMedia("(prefers-color-scheme: dark)").matches;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Scale: px → metres, centred on the apartment
  const s = Math.sqrt(M.interiorM2 / area(M.shell));
  const xs = M.shell.map(p => p[0]), ys = M.shell.map(p => p[1]).concat(M.balcony.map(p => p[1]));
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const X = x => (x - cx) * s, Z = y => (y - cy) * s;
  const H = 2.75, WT = 0.12, OT = 0.26;

  const W = el.clientWidth || 600, Hh = el.clientHeight || 400;
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.setSize(W, Hh);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.outputColorSpace = T.SRGBColorSpace; renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  el.appendChild(renderer.domElement);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(38, W / Hh, 0.1, 200);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = .08; controls.maxPolarAngle = Math.PI * .47; controls.minDistance = 4; controls.maxDistance = 26;
  controls.enablePan = false; controls.target.set(0, .4, 0);

  // Lights: warm sun from the view side, soft sky fill
  scene.add(new T.HemisphereLight(0xfff6e6, 0xc9b79a, dark ? 1.4 : 1.7));
  const sun = new T.DirectionalLight(0xffe7c4, 2.4); sun.position.set(-6, 12, -9); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 }); sun.shadow.bias = -.0004; sun.shadow.radius = 4;
  scene.add(sun);

  // Materials in the Peninsula palette
  const mat = (c, o = {}) => new T.MeshStandardMaterial({ color: c, roughness: .82, metalness: 0, ...o });
  const tex = (draw, rep) => { const c = document.createElement("canvas"); c.width = c.height = 256; draw(c.getContext("2d")); const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rep, rep); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t; };
  const wood = tex(g => { g.fillStyle = "#d9bf98"; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 8; i++) { g.fillStyle = `hsl(34,${38 + (i * 7) % 12}%,${68 + (i * 5) % 9}%)`; g.fillRect(0, i * 32, 256, 31); g.fillStyle = "rgba(120,85,50,.10)"; for (let j = 0; j < 14; j++) g.fillRect(((i * 97 + j * 53) % 256), i * 32 + 3 + (j % 26), 40 + j * 3, 1); } g.fillStyle = "rgba(90,60,30,.18)"; for (let i = 0; i < 8; i++) { g.fillRect(0, i * 32 + 31, 256, 1); g.fillRect((i * 83) % 256, i * 32, 1, 32); } }, 1.2);
  const tile = tex(g => { g.fillStyle = "#ece6dc"; g.fillRect(0, 0, 256, 256); g.strokeStyle = "rgba(150,140,125,.45)"; g.lineWidth = 2; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, 256); g.stroke(); g.beginPath(); g.moveTo(0, i * 64); g.lineTo(256, i * 64); g.stroke(); } }, 2);
  const deck = tex(g => { g.fillStyle = "#b9a58a"; g.fillRect(0, 0, 256, 256); g.fillStyle = "rgba(70,50,30,.25)"; for (let i = 0; i < 16; i++) g.fillRect(0, i * 16 + 14, 256, 2); }, 1.5);
  const M_ = {
    wood: mat(0xffffff, { map: wood, roughness: .7 }), tile: mat(0xffffff, { map: tile, roughness: .5 }), deck: mat(0xffffff, { map: deck }),
    wall: mat(0xf6f0e6, { roughness: .95 }), wallTop: mat(0x1d4e52), shell: mat(0xe9e1d3, { roughness: .95 }),
    glass: new T.MeshPhysicalMaterial({ color: 0xbfe0de, transparent: true, opacity: .28, roughness: .05, metalness: 0, transmission: 0, depthWrite: false, side: T.DoubleSide }),
    frame: mat(0x3a4446, { roughness: .4, metalness: .6 }),
    teal: mat(0x1d4e52), tealSoft: mat(0x2f6a6e), sand: mat(0xe8dcc6), cream: mat(0xfbf7ef), gold: mat(0xa8854f, { roughness: .35, metalness: .7 }),
    dark: mat(0x2a2f30, { roughness: .4 }), stone: mat(0xf1ece4, { roughness: .35 }), oak: mat(0xc49a6c, { roughness: .6 }), linen: mat(0xf4efe6), rug: mat(0xd8cbb3, { roughness: 1 }),
    chrome: mat(0xd5d8d8, { roughness: .2, metalness: .9 }), screen: mat(0x0e1415, { roughness: .2, metalness: .3 }), plant: mat(0x5f7d4e),
  };

  const root = new T.Group(); scene.add(root);
  const add = (geo, m, x, y, z, o = {}) => { const me = new T.Mesh(geo, m); me.position.set(x, y, z); if (o.ry) me.rotation.y = o.ry; me.castShadow = o.cast !== false; me.receiveShadow = true; (o.parent || root).add(me); return me; };
  const shape = poly => { const sh = new T.Shape(); poly.forEach(([x, y], i) => { const px = X(x), pz = Z(y); i ? sh.lineTo(px, -pz) : sh.moveTo(px, -pz); }); return sh; };
  const slab = (poly, m, y, th) => { const g = new T.ExtrudeGeometry(shape(poly), { depth: th, bevelEnabled: false }); g.rotateX(-Math.PI / 2); const me = add(g, m, 0, y, 0, { cast: false }); return me; };

  // Floors
  const floorFor = { wood: M_.wood, tile: M_.tile, deck: M_.deck };
  slab(M.shell, M_.shell, -.12, .1);
  M.rooms.forEach(r => slab(r.poly, floorFor[r.floor], -.02, .02 + (r.floor === "tile" ? .004 : 0)));

  // Wall segment helper (with door/glass gaps handled by callers)
  const wallSeg = (x1, z1, x2, z2, th, h, m, y0 = 0) => {
    const L = Math.hypot(x2 - x1, z2 - z1); if (L < .01) return;
    const g = new T.BoxGeometry(L + th, h, th); const me = add(g, m, (x1 + x2) / 2, y0 + h / 2, (z1 + z2) / 2, { ry: -Math.atan2(z2 - z1, x2 - x1) });
    // Teal cap shows the cut line of the dollhouse
    const cap = new T.Mesh(new T.BoxGeometry(L + th, .015, th + .002), M_.wallTop); cap.position.y = h / 2 + .008; me.add(cap);
    return me;
  };
  const onSeg = ([ax, ay], [bx, by], [px, py]) => Math.abs((bx - ax) * (py - ay) - (by - ay) * (px - ax)) < 1 && px >= Math.min(ax, bx) - 1 && px <= Math.max(ax, bx) + 1 && py >= Math.min(ay, by) - 1 && py <= Math.max(ay, by) + 1;
  // Outer shell: solid walls, except the glass facade and the front door
  for (let i = 0; i < M.shell.length; i++) {
    const a = M.shell[i], b = M.shell[(i + 1) % M.shell.length];
    const isFacade = onSeg(M.facade[0], M.facade[1], a) && onSeg(M.facade[0], M.facade[1], b);
    if (isFacade) continue;
    const gaps = [M.entry].filter(e => onSeg(a, b, e[0]) && onSeg(a, b, e[1]));
    let pts = [a]; gaps.forEach(e => { const d0 = Math.hypot(e[0][0] - a[0], e[0][1] - a[1]), d1 = Math.hypot(e[1][0] - a[0], e[1][1] - a[1]); const [n, f] = d0 < d1 ? e : [e[1], e[0]]; pts.push(n, null, f); }); pts.push(b);
    for (let j = 0; j < pts.length - 1; j++) { if (!pts[j] || !pts[j + 1]) continue; const p = pts[j], q = pts[j + 1]; const ox = 0, oz = 0; wallSeg(X(p[0]) + ox, Z(p[1]) + oz, X(q[0]) + ox, Z(q[1]) + oz, OT, H, M_.shell); }
    gaps.forEach(e => wallSeg(X(e[0][0]), Z(e[0][1]), X(e[1][0]), Z(e[1][1]), OT, .45, M_.shell, H - .45)); // lintel
  }
  // Facade: glass with slim frames and a sliding door to the balcony
  { const [a, b] = M.facade, x1 = X(a[0]), x2 = X(b[0]), z = Z(a[1]); const L = x2 - x1;
    add(new T.BoxGeometry(L, H, .03), M_.glass, (x1 + x2) / 2, H / 2, z, { cast: false });
    const n = 7; for (let i = 0; i <= n; i++) add(new T.BoxGeometry(.05, H, .07), M_.frame, x1 + L * i / n, H / 2, z);
    add(new T.BoxGeometry(L, .06, .08), M_.frame, (x1 + x2) / 2, .03, z); add(new T.BoxGeometry(L, .06, .08), M_.frame, (x1 + x2) / 2, H - .03, z); }
  // Inner walls with gaps at doors
  M.walls.forEach(([x1, y1, x2, y2]) => wallSeg(X(x1), Z(y1), X(x2), Z(y2), WT, H, M_.wall));
  M.doors.forEach(([x1, y1, x2, y2], i) => { if (i < M.doors.length - 1) wallSeg(X(x1), Z(y1), X(x2), Z(y2), WT, .6, M_.wall, H - .6);
    // Open door leaf
    const L = Math.hypot(X(x2) - X(x1), Z(y2) - Z(y1)); const leaf = new T.Group(); leaf.position.set(X(x1), 0, Z(y1)); leaf.rotation.y = -Math.atan2(Z(y2) - Z(y1), X(x2) - X(x1)) + (i === 2 ? 1.25 : 1.2); root.add(leaf);
    add(new T.BoxGeometry(L, 2.1, .04), i === 2 ? M_.oak : M_.cream, L / 2, 1.05, 0, { parent: leaf }); add(new T.BoxGeometry(.12, .02, .03), M_.gold, L - .1, 1.02, .03, { parent: leaf }); });

  // Balcony: glass railing on the open edges, slab edge
  { const P = M.balcony; for (let i = 0; i < P.length - 1; i++) { const [a, b] = [P[i], P[i + 1]]; const x1 = X(a[0]), z1 = Z(a[1]), x2 = X(b[0]), z2 = Z(b[1]), L = Math.hypot(x2 - x1, z2 - z1), ry = -Math.atan2(z2 - z1, x2 - x1);
      add(new T.BoxGeometry(L, 1.05, .02), M_.glass, (x1 + x2) / 2, .55, (z1 + z2) / 2, { ry, cast: false }); add(new T.BoxGeometry(L + .04, .05, .06), M_.frame, (x1 + x2) / 2, 1.1, (z1 + z2) / 2, { ry }); } }

  // Furniture
  const box = (x, y, w, d, h, m, y0 = 0, parent) => add(new T.BoxGeometry(w * s, h, d * s), m, X(x + w / 2), y0 + h / 2, Z(y + d / 2), { parent });
  const cyl = (x, y, r, h, m, y0 = 0) => add(new T.CylinderGeometry(r * s, r * s, h, 40), m, X(x), y0 + h / 2, Z(y));
  const rounded = (w, h, d, r) => { const sh = new T.Shape(), x = -w / 2, y = -d / 2; sh.moveTo(x + r, y); sh.lineTo(x + w - r, y); sh.quadraticCurveTo(x + w, y, x + w, y + r); sh.lineTo(x + w, y + d - r); sh.quadraticCurveTo(x + w, y + d, x + w - r, y + d); sh.lineTo(x + r, y + d); sh.quadraticCurveTo(x, y + d, x, y + d - r); sh.lineTo(x, y + r); sh.quadraticCurveTo(x, y, x + r, y); const g = new T.ExtrudeGeometry(sh, { depth: h, bevelEnabled: true, bevelThickness: .02, bevelSize: .02, bevelSegments: 3 }); g.rotateX(-Math.PI / 2); return g; };
  M.furniture.forEach(f => {
    const cxp = f.x + (f.w || 0) / 2, cyp = f.y + (f.d || 0) / 2;
    switch (f.k) {
      case "sofa": { const g = new T.Group(); g.position.set(X(cxp), 0, Z(cyp)); root.add(g); const w = f.w * s, d = f.d * s;
        add(rounded(w, .22, d, .08), M_.tealSoft, 0, .2, 0, { parent: g }); add(rounded(w * .85, .14, d * .48, .06), M_.teal, w * .06, .42, -d * .25, { parent: g }); add(rounded(w * .85, .14, d * .48, .06), M_.teal, w * .06, .42, d * .25, { parent: g });
        add(rounded(w * .25, .5, d, .06), M_.teal, -w * .38, .4, 0, { parent: g }); add(rounded(w, .2, w * .25, .05), M_.teal, 0, .45, -d / 2 + w * .12, { parent: g }); add(rounded(w, .2, w * .25, .05), M_.teal, 0, .45, d / 2 - w * .12, { parent: g });
        add(new T.BoxGeometry(.06, .06, .06), M_.gold, 0, .05, 0, { parent: g }); break; }
      case "chair": { const g = new T.Group(); g.position.set(X(cxp), 0, Z(cyp)); g.rotation.y = (f.rot || 0) * Math.PI / 180; root.add(g); const w = f.w * s, d = f.d * s;
        add(rounded(w, .16, d, .07), M_.sand, 0, .3, 0, { parent: g }); add(rounded(w, .42, .12, .05), M_.sand, 0, .46, -d / 2 + .06, { parent: g });
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => add(new T.CylinderGeometry(.015, .015, .3, 8), M_.gold, a * (w / 2 - .06), .15, b * (d / 2 - .06), { parent: g })); break; }
      case "roundT": cyl(f.x, f.y, f.r, .03, M_.stone, f.h - .03); add(new T.CylinderGeometry(.02, .05, f.h - .03, 12), M_.gold, X(f.x), (f.h - .03) / 2, Z(f.y)); break;
      case "coffee": { const g = new T.Mesh(new T.CylinderGeometry(1, 1, .04, 48), M_.stone); g.scale.set(f.w * s / 2, 1, f.d * s / 2); g.position.set(X(cxp), f.h, Z(cyp)); g.castShadow = g.receiveShadow = true; root.add(g); const b = new T.Mesh(new T.CylinderGeometry(.7, .8, f.h, 32), M_.oak); b.scale.set(f.w * s / 2 * .6, 1, f.d * s / 2 * .6); b.position.set(X(cxp), f.h / 2, Z(cyp)); b.castShadow = true; root.add(b); break; }
      case "rug": { const g = add(new T.BoxGeometry(f.w * s, .01, f.d * s), M_.rug, X(cxp), .006, Z(cyp), { cast: false }); break; }
      case "tv": { box(f.x, f.y, f.w, f.d, f.h, M_.oak); const sx = f.face > 0 ? f.x + f.w * .25 : f.x + f.w * .75; add(new T.BoxGeometry(.04, .7, f.d * s * .85), M_.screen, X(sx), f.h + .55, Z(cyp)); break; }
      case "dining": { cyl(f.x, f.y, f.r, .04, M_.oak, f.h - .04); add(new T.CylinderGeometry(.04, .14, f.h - .04, 16), M_.dark, X(f.x), (f.h - .04) / 2, Z(f.y));
        [45, 135, 225, 315].forEach(a => { const r = (f.r + 30) * s, ang = a * Math.PI / 180; const g = new T.Group(); g.position.set(X(f.x) + Math.cos(ang) * r, 0, Z(f.y) + Math.sin(ang) * r); g.rotation.y = -ang - Math.PI / 2; root.add(g);
          add(rounded(.42, .06, .42, .08), M_.sand, 0, .42, 0, { parent: g }); add(rounded(.42, .32, .06, .03), M_.sand, 0, .62, -.2, { parent: g }); add(new T.CylinderGeometry(.02, .02, .42, 8), M_.dark, 0, .21, 0, { parent: g }); }); break; }
      case "counter": { box(f.x, f.y, f.w, f.d, f.h - .04, M_.cream); box(f.x, f.y, f.w, f.d, .04, M_.stone, f.h - .04);
        if (f.hob) { add(new T.BoxGeometry(.58, .012, .5), M_.screen, X(f.hob[0]), f.h + .006, Z(f.hob[1])); }
        if (f.sink) { add(new T.BoxGeometry(.5, .01, .4), M_.chrome, X(f.sink[0]), f.h + .005, Z(f.sink[1])); add(new T.CylinderGeometry(.015, .015, .3, 8), M_.chrome, X(f.sink[0]), f.h + .15, Z(f.sink[1]) + .16); }
        // wall cabinets above
        box(f.x, f.y, f.w, Math.min(f.d, 45), .7, M_.cream, 1.55); break; }
      case "tall": box(f.x, f.y, f.w, f.d, f.h, M_.cream); add(new T.BoxGeometry(.02, .5, .02), M_.gold, X(f.x + f.w / 2) + .1, 1.1, Z(f.y + (f.y > 1000 ? 2 : f.d - 2)), {}); break;
      case "bed": { const g = new T.Group(); g.position.set(X(cxp), 0, Z(cyp)); root.add(g); const w = f.w * s, d = f.d * s;
        add(rounded(w, .3, d, .04), M_.oak, 0, .05, 0, { parent: g }); add(rounded(w * .97, .2, d * .96, .06), M_.linen, -.02, .32, 0, { parent: g });
        add(rounded(w * .55, .06, d * .98, .04), M_.teal, -w * .2, .52, 0, { parent: g });
        add(new T.BoxGeometry(.1, 1.0, d * 1.04), M_.teal, w / 2 + .03, .55, 0, { parent: g });
        [-1, 1].forEach(sg => add(rounded(.28, .12, .55, .06), M_.cream, w / 2 - .25, .56, sg * d * .24, { parent: g })); break; }
      case "night": box(f.x, f.y, f.w, f.d, f.h, M_.oak); add(new T.CylinderGeometry(.08, .1, .25, 16), M_.gold, X(cxp), f.h + .12, Z(cyp)); break;
      case "wardrobe": box(f.x, f.y, f.w, f.d, f.h, M_.cream); for (let i = 1; i < 4; i++) add(new T.BoxGeometry(.01, f.h - .1, .01), M_.sand, X(f.x + f.w * i / 4), f.h / 2, Z(f.y) - .005); break;
      case "vanity": box(f.x, f.y, f.w, f.d, f.h - .05, M_.oak); box(f.x, f.y, f.w, f.d, .05, M_.stone, f.h - .05); add(new T.CylinderGeometry(.16, .13, .12, 32), M_.cream, X(f.x + 50), f.h + .04, Z(cyp)); add(new T.BoxGeometry(f.w * s * .9, .7, .02), M_.glass, X(cxp), 1.55, Z(f.y + f.d) - .02, { cast: false }); break;
      case "wc": { add(rounded(.38, .4, .55, .15), M_.cream, X(cxp), 0, Z(cyp) - .02); add(new T.BoxGeometry(.4, .35, .16), M_.cream, X(cxp), .6, Z(f.y + f.d) - .1); break; }
      case "shower": { box(f.x, f.y, f.w, f.d, .04, M_.stone); add(new T.BoxGeometry(.02, 2.0, f.d * s), M_.glass, X(f.x), 1.0, Z(cyp), { cast: false }); add(new T.CylinderGeometry(.11, .11, .02, 24), M_.chrome, X(f.x + f.w - 20), 2.05, Z(cyp)); break; }
    }
  });
  // A plant by the window and one on the balcony
  [[300, 510], [880, 300]].forEach(([x, y]) => { add(new T.CylinderGeometry(.14, .11, .35, 20), M_.cream, X(x + 20), .175, Z(y + 20)); add(new T.IcosahedronGeometry(.32, 1), M_.plant, X(x + 20), .7, Z(y + 20)); });

  // Room labels as HTML tags that follow the model
  const tags = [];
  const wrap = document.createElement("div"); wrap.className = "p3d-tags"; el.appendChild(wrap);
  M.rooms.filter(r => r.label !== false).forEach(r => { const c = r.poly.reduce((a, p) => [a[0] + p[0] / r.poly.length, a[1] + p[1] / r.poly.length], [0, 0]); const t = document.createElement("span"); t.textContent = r.name; wrap.appendChild(t); tags.push({ t, v: new T.Vector3(X(c[0]), H + .2, Z(c[1])) }); });

  // Cameras: dollhouse (default), top-down plan, eye-level from the entrance
  const views = { doll: [[5.2, 10, -9.5], [0, .2, .4]], top: [[0, 17, .01], [0, 0, 0]], eye: [[X(770), 1.6, Z(1215)], [X(520), 1.15, Z(640)]] };
  let anim = null;
  const go = (k, instant) => { const [p, t] = views[k]; if (instant || reduce) { camera.position.set(...p); controls.target.set(...t); controls.update(); return; }
    const p0 = camera.position.clone(), t0 = controls.target.clone(), p1 = new T.Vector3(...p), t1 = new T.Vector3(...t), st = performance.now();
    anim = now => { const k2 = Math.min(1, (now - st) / 900), e = 1 - Math.pow(1 - k2, 3); camera.position.lerpVectors(p0, p1, e); controls.target.lerpVectors(t0, t1, e); if (k2 >= 1) anim = null; }; };
  go("doll", true);
  controls.minDistance = 0.5;
  controls.autoRotate = !reduce; controls.autoRotateSpeed = .6;
  controls.addEventListener("start", () => { controls.autoRotate = false; });

  const v = new T.Vector3();
  let raf = 0, alive = true;
  const tick = now => { if (!alive) return; raf = requestAnimationFrame(tick); if (anim) anim(now); controls.update(); renderer.render(scene, camera);
    const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
    tags.forEach(({ t, v: p }) => { v.copy(p).project(camera); const vis = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1; t.style.opacity = vis ? 1 : 0; t.style.transform = `translate(-50%,-50%) translate(${(v.x + 1) / 2 * w}px,${(1 - v.y) / 2 * h}px)`; }); };
  raf = requestAnimationFrame(tick);
  const ro = new ResizeObserver(() => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }); ro.observe(el);

  return {
    view(k) { controls.autoRotate = false; camera.fov = k === "eye" ? 64 : 38; camera.updateProjectionMatrix(); go(k); if (k === "eye") { controls.minDistance = .1; controls.maxPolarAngle = Math.PI * .62; } else { controls.minDistance = 4; controls.maxPolarAngle = Math.PI * .47; } },
    dispose() { alive = false; cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); renderer.dispose(); scene.traverse(o => { o.geometry?.dispose?.(); }); el.innerHTML = ""; },
    sqm: Math.round(M.interiorM2), title: M.title,
  };
}
