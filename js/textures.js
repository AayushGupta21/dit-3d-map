// Procedural facade textures drawn on canvases: per style a colour map, a night-glow map
// (rgb = lit window colour, alpha = glass mask used for glass reflections/roughness) and a normal map.
import * as THREE from "three";

export const BAY = 3.2;     // metres per window bay
export const FLOOR = 3.6;   // metres per storey
export const TILE_BAYS = 8; // texture covers 8 bays x 8 floors so lit windows look random
export const TILE_FLOORS = 8;

// Sizes are in metres. mat: brick | plaster | stone. winW is a fraction of the bay, winH of the storey.
export const STYLES = {
  modern:     { mat: "plaster", wall: "#e3e6ea", band: "#c9ced6", glass: "#3f5a78", frame: "#f4f6f8", roof: "#b9c0c9", winW: 0.78, winH: 0.55, ribbon: true, bandH: 0.35, litP: 0.5, cool: 0.6 },
  brick:      { mat: "brick", wall: "#b0553c", band: "#e6dccc", glass: "#33414f", frame: "#efe6da", roof: "#9f4a33", winW: 0.42, winH: 0.5, bandH: 0.35, chajja: true, lintel: true, litP: 0.45, cool: 0.5 },
  // DIT look from the campus videos: red-brick piers, tall glass, white slab bands
  brickglass: { mat: "brick", wall: "#a84f37", band: "#ebe4d8", glass: "#3a4f68", frame: "#d9dcde", roof: "#bdb6ab", winW: 0.66, winH: 0.66, mull: 3, bandH: 0.45, litP: 0.45, cool: 0.6 },
  vedanta: { mat: "brick", wall: "#a65b47", band: "#dfcfb6", glass: "#324650", frame: "#e2d9c7", roof: "#bbb3a6", winW: 0.92, winH: 0.35, ribbon: true, bandH: 0.16, litP: 0.38, cool: 0.58 },
  brickround: { mat: "brick", wall: "#ad5239", band: "#ece5da", glass: "#3c5470", frame: "#e5e6e4", roof: "#c4bdb2", winW: 0.7, winH: 0.55, mull: 3, bandH: 0.5, litP: 0.45, cool: 0.6 },
  concrete:   { mat: "plaster", wall: "#dcd3c2", band: "#c8bea9", glass: "#3b4b5c", frame: "#ece6da", roof: "#c4bcae", winW: 0.55, winH: 0.5, bandH: 0.35, chajja: true, litP: 0.45, cool: 0.5 },
  hostel:     { mat: "brick", wall: "#b45a40", band: "#efe8dc", glass: "#3d4c5d", frame: "#f2ece2", roof: "#cfc6b6", winW: 0.42, winH: 0.5, balcony: true, bandH: 0.5, litP: 0.62, cool: 0.25 },
  // From the campus videos:
  stone:      { mat: "stone", wall: "#6e5a50", band: "#8a796d", glass: "#2c3845", frame: "#5a4a40", roof: "#7a3b30", winW: 0.36, winH: 0.74, piers: "#5c4a42", pierW: 0.55, bandH: 0.3, quoins: true, litP: 0.4, cool: 0.5 },      // Chanakya
  brickcream: { mat: "plaster", wall: "#eadfc6", band: "#f1e9d8", glass: "#3c4b5c", frame: "#f5efe2", roof: "#c9c0b0", winW: 0.42, winH: 0.5, piers: "#ad5038", pierW: 0.6, bandH: 0.4, chajja: true, litP: 0.5, cool: 0.45 },  // Visvesvaraya
  hostelyellow: { mat: "plaster", wall: "#ecd9a3", band: "#f1e5c2", glass: "#3f4d5d", frame: "#f7efd8", roof: "#d3c7a8", winW: 0.4, winH: 0.48, piers: "#b45a3f", pierW: 0.5, balcony: true, bandH: 0.4, litP: 0.62, cool: 0.25 }, // boys hostels
  brickgrid:  { mat: "brick", wall: "#b3573d", band: "#f1ebe1", glass: "#3a4859", frame: "#efe8dc", roof: "#c7beb0", winW: 0.42, winH: 0.48, grid: true, bandH: 0.35, balcony: true, litP: 0.62, cool: 0.3 }, // Kasturba
  creamstep:  { mat: "plaster", wall: "#efe3cf", band: "#d9a9a0", glass: "#45525f", frame: "#f6efe4", roof: "#d8cfc0", winW: 0.44, winH: 0.5, balcony: true, bandH: 0.3, chajja: true, litP: 0.62, cool: 0.25 }, // Raman / Bhabha
  house:      { mat: "plaster", wall: "#f1ece3", band: "#ddd3c2", glass: "#4a5a6c", frame: "#f6f1e6", roof: "#c9c2b5", winW: 0.4, winH: 0.42, bandH: 0.3, chajja: true, litP: 0.5, cool: 0.3 },
  round:      { mat: "plaster", wall: "#e8e3da", band: "#d3ccbf", glass: "#41566d", frame: "#f6f3ee", roof: "#c7c1b6", winW: 0.6, winH: 0.35, bandH: 0.35, litP: 0.45, cool: 0.5 },
};

// Material families visible in the campus tours. Wings share an atlas so the
// long hostel rows retain a continuous rhythm and cost one material per family.
Object.assign(STYLES, {
  bhabha: { ...STYLES.creamstep, wall: "#efe4d6", band: "#d6b8ac", winW: 0.49, chajja: false },
  raman: { ...STYLES.creamstep, wall: "#e7e4d7", band: "#c9c3b7", winW: 0.52, chajja: false },
  mess: { ...STYLES.concrete, wall: "#eadbc4", band: "#995441", bandH: 0.86, winW: 0.70, winH: 0.36, chajja: false },
  visvesvaraya: { ...STYLES.brickcream, pierW: 1.12, winW: 0.58, wall: "#e8d7b6", chajja: false },
  sarabhai: { ...STYLES.brick, wall: "#9c5845", band: "#a2604f", winW: 0.62, winH: 0.40, bandH: 0.09, chajja: false, lintel: false },
  campusBrick: { ...STYLES.brick, wall: "#a05b43", band: "#ddcdb9", winH: 0.49, bandH: 0.16 },
});
export function campusStyle(b) {
  if (/^H(?:[1-5])$/.test(b.id)) return "bhabha";
  if (/^H(?:[6-9]|10|11)$/.test(b.id)) return "raman";
  const styles = { SAR: "hostel", VED: "vedanta", MESS: "mess", B1: "visvesvaraya", R1: "sarabhai", R2: "sarabhai" };
  return styles[b.id] || (b.style === "brick" ? "campusBrick" : STYLES[b.style] ? b.style : "concrete");
}

/** Window opening inside one bay/storey cell, in metres (y measured up from the floor level). */
export function winLayout(st) {
  const bandH = st.bandH ?? 0.35;
  const w = st.winW * BAY, h = st.winH * FLOOR;
  const y0 = bandH + Math.max(0.12, (FLOOR - bandH - h) * 0.42);
  return { w, h, y0, y1: y0 + h, bandH };
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const hash = (str) => [...str].reduce((s, ch) => (s * 31 + ch.charCodeAt(0)) >>> 0, 7);
const css = ([r, g, b], a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
const shade = (c, k) => c.map((v) => Math.max(0, Math.min(255, v * k)));
const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
function hexRGB(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }

const canvasPool = new Map();
function canvas(w, h, key) {
  // a fresh canvas per texture (CanvasTexture keeps a reference), but reuse scratch canvases by key
  if (key) { let c = canvasPool.get(key); if (!c) { c = document.createElement("canvas"); canvasPool.set(key, c); } c.width = w; c.height = h; return c; }
  const c = document.createElement("canvas"); c.width = w; c.height = h; return c;
}

function brickPattern(ctx, baseHex, lite, rnd) {
  const ch = lite ? 2 : 3, bl = lite ? 4 : 8, rows = lite ? 12 : 16, cols = lite ? 16 : 16;
  const pw = bl * cols, ph = ch * rows;
  const cv = document.createElement("canvas"); cv.width = pw; cv.height = ph;
  const x = cv.getContext("2d");
  const base = hexRGB(baseHex);
  x.fillStyle = css(mixc(base, [185, 164, 145], 0.34)); x.fillRect(0, 0, pw, ph); // mortar
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (bl / 2);
    for (let k = -1; k <= cols; k++) {
      let c = shade(base, 0.86 + rnd() * 0.26);
      c = mixc(c, [c[0] * 1.05, c[1] * 0.95, c[2] * 0.9], rnd());
      if (rnd() < 0.07) c = shade(c, 0.7);          // over-burnt bricks
      if (rnd() < 0.05) c = mixc(c, [214, 160, 120], 0.35); // pale bricks
      x.fillStyle = css(c);
      x.fillRect(k * bl + off, r * ch, bl - 0.55, ch - 0.45);
    }
  }
  return ctx.createPattern(cv, "repeat");
}

/** Facade for one style. lite = half resolution, no normal map. */
export function makeFacade(styleName, maxAniso = 4, lite = false) {
  const st = STYLES[styleName] || STYLES.concrete;
  const S = lite ? 15 : 30;                    // pixels per metre
  const W = Math.round(BAY * TILE_BAYS * S), H = Math.round(FLOOR * TILE_FLOORS * S);
  const SH = S / 2, WH = W / 2, HH = H / 2;     // height map at half resolution
  const col = canvas(W, H), glow = canvas(W, H);
  const c = col.getContext("2d"), g = glow.getContext("2d");
  const hcv = lite ? null : canvas(WH, HH, "height");
  const hc = hcv ? hcv.getContext("2d", { willReadFrequently: true }) : null;
  const rnd = seeded(hash(styleName) * 977 + 13);
  const wall = hexRGB(st.wall), band = hexRGB(st.band), frame = hexRGB(st.frame), glass = hexRGB(st.glass);
  const L = winLayout(st);

  // metre-space rect helpers (y up from tile bottom)
  const R = (x, y, w, h) => [x * S, H - (y + h) * S, w * S, h * S];
  const rect = (x, y, w, h, fill, ht) => {
    if (fill != null) { c.fillStyle = fill; c.fillRect(...R(x, y, w, h)); }
    if (hc && ht != null) { hc.fillStyle = `rgb(${ht},${ht},${ht})`; hc.fillRect(x * SH, HH - (y + h) * SH, w * SH, h * SH); }
  };
  const wrapDraw = (fn) => { for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) fn(dx, dy); };

  // ---------- wall surface ----------
  g.clearRect(0, 0, W, H);
  if (hc) { hc.fillStyle = "rgb(128,128,128)"; hc.fillRect(0, 0, WH, HH); }
  const brickFill = st.mat === "brick" ? brickPattern(c, st.wall, lite, rnd) : st.piers ? brickPattern(c, st.piers, lite, rnd) : null;
  if (st.mat === "brick") {
    c.fillStyle = brickFill; c.fillRect(0, 0, W, H);
    if (hc) { // faint coursing relief
      hc.fillStyle = "rgb(112,112,112)";
      for (let y = 0; y < HH; y += 1.5) hc.fillRect(0, Math.floor(y), WH, 0.5);
    }
  } else if (st.mat === "stone") {
    c.fillStyle = css(shade(wall, 0.7)); c.fillRect(0, 0, W, H);
    const rowH = 0.3;
    for (let y = 0; y < FLOOR * TILE_FLOORS; y += rowH) {
      let x = -rnd() * 0.8;
      while (x < BAY * TILE_BAYS) {
        const len = 0.55 + rnd() * 0.6;
        const k = 1.0 + rnd() * 0.3;
        rect(x + 0.02, y + 0.02, len - 0.04, rowH - 0.04, css(mixc(shade(wall, k), [140, 120, 100], rnd() * 0.15)), 140 + ((rnd() * 20) | 0));
        x += len;
      }
    }
  } else {
    c.fillStyle = css(wall); c.fillRect(0, 0, W, H);
    // speckle
    for (let i = 0; i < W * H / 60; i++) {
      c.fillStyle = rnd() < 0.5 ? "rgba(0,0,0,0.05)" : "rgba(255,255,255,0.07)";
      c.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 1.5, 1 + rnd() * 1.5);
    }
  }
  if (styleName === "sarabhai") {
    // Hostel annexure, p. 2: pale full-height bays between brick sections.
    for (let bay = 0; bay < TILE_BAYS; bay++) {
      if (bay % 4 !== 0) rect(bay * BAY, 0, BAY, FLOOR * TILE_FLOORS, "#e7dfcd", 130);
    }
  }
  // large soft colour blotches (weathering) on every material
  for (let i = 0; i < 36; i++) {
    const x = rnd() * W, y = rnd() * H, r = (0.8 + rnd() * 3.5) * S, dark = rnd() < 0.6;
    wrapDraw((dx, dy) => {
      const gr = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      gr.addColorStop(0, dark ? `rgba(60,45,30,${0.05 + rnd() * 0.05})` : "rgba(255,250,240,0.06)");
      gr.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = gr; c.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
    });
  }

  // ---------- brick piers between bays ----------
  if (st.piers) {
    for (let b = 0; b <= TILE_BAYS; b++) {
      const x = b * BAY - st.pierW / 2;
      if (st.mat === "stone") rect(x, 0, st.pierW, FLOOR * TILE_FLOORS, css(hexRGB(st.piers)), 165);
      else { c.fillStyle = brickFill; c.fillRect(...R(x, 0, st.pierW, FLOOR * TILE_FLOORS)); rect(x, 0, st.pierW, FLOOR * TILE_FLOORS, null, 160); }
      // pier edge shadow
      rect(x + st.pierW, 0, 0.05, FLOOR * TILE_FLOORS, "rgba(0,0,0,0.12)", null);
    }
  }

  const litWarm = [[255, 188, 108], [255, 205, 140], [255, 222, 172], [255, 214, 150]], litCool = [[214, 232, 255], [236, 243, 255], [200, 226, 250]];
  const curtains = ["#c9b38f", "#a8443c", "#6f86a6", "#ddd6c4", "#8a9a6a", "#c98a3c", "#7b5a8a", "#d8c06a", "#e7e2d6"];

  for (let f = 0; f < TILE_FLOORS; f++) {
    const fy = f * FLOOR;
    for (let b = 0; b < TILE_BAYS; b++) {
      const bx = b * BAY;
      if (st.ribbon) {
        const wy = fy + L.y0;
        rect(bx, wy, BAY, L.h, css(glass), 70);
        const gr = c.createLinearGradient(0, H - (wy + L.h) * S, 0, H - wy * S);
        gr.addColorStop(0, "rgba(200,220,240,0.55)"); gr.addColorStop(0.5, "rgba(120,150,180,0.15)"); gr.addColorStop(1, "rgba(0,0,0,0.15)");
        c.fillStyle = gr; c.fillRect(...R(bx, wy, BAY, L.h));
        rect(bx, wy, 0.08, L.h, css(frame), 150);
        g.fillStyle = "rgba(0,0,0,1)"; g.fillRect(...R(bx + 0.08, wy, BAY - 0.08, L.h));
        if (rnd() < st.litP) { const lc = rnd() < st.cool ? litCool[(rnd() * 3) | 0] : litWarm[(rnd() * 4) | 0]; g.fillStyle = css(lc); g.fillRect(...R(bx + 0.08, wy, BAY - 0.08, L.h)); }
        continue;
      }
      drawWindow(bx + (BAY - L.w) / 2, fy + L.y0, L.w, L.h);
    }
    // slab band (floor level) with a highlight on top and a drop shadow below
    const bh = L.bandH;
    rect(0, fy, BAY * TILE_BAYS, bh, css(band), 185);
    rect(0, fy + bh - 0.04, BAY * TILE_BAYS, 0.04, "rgba(255,255,255,0.25)", 200);
    if (fy > 0) {
      const y0 = H - fy * S;
      const gr = c.createLinearGradient(0, y0, 0, y0 + 0.25 * S);
      gr.addColorStop(0, "rgba(0,0,0,0.28)"); gr.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = gr; c.fillRect(0, y0, W, 0.25 * S);
    }
    // rain streaks running down from the slab band
    for (let i = 0; i < 10; i++) {
      const x = rnd() * W, len = (0.4 + rnd() * 1.6) * S, y0 = H - fy * S;
      if (fy === 0) continue;
      const gr = c.createLinearGradient(0, y0, 0, y0 + len);
      gr.addColorStop(0, `rgba(50,40,30,${0.06 + rnd() * 0.08})`); gr.addColorStop(1, "rgba(50,40,30,0)");
      c.fillStyle = gr; c.fillRect(x, y0, 1 + rnd() * 3, len);
    }
    if (st.grid) for (let b = 0; b <= TILE_BAYS; b++) rect(b * BAY - 0.11, fy, 0.22, FLOOR, css(band), 185);
  }
  // wrap the top floor's band shadow (tile seam)
  {
    const gr = c.createLinearGradient(0, 0, 0, 0.25 * S);
    gr.addColorStop(0, "rgba(0,0,0,0.28)"); gr.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = gr; c.fillRect(0, 0, W, 0.25 * S);
  }

  function drawWindow(x, y, w, h) {
    const fw = 0.07;
    // lintel: soldier course on brick, plain band on plaster, and the chajja's soft shadow
    if (st.lintel || st.mat === "brick") {
      const lc = st.mat === "brick" ? shade(wall, 0.92) : band;
      rect(x - 0.12, y + h + fw, w + 0.24, 0.16, css(lc), 150);
      if (!lite) { c.fillStyle = "rgba(0,0,0,0.18)"; for (let k = x - 0.12; k < x + w + 0.12; k += 0.09) c.fillRect(...R(k, y + h + fw, 0.012, 0.16)); }
    }
    // outer frame / reveal
    rect(x - fw, y - fw, w + fw * 2, h + fw * 2, css(frame), 150);
    // glass with a sky reflection gradient
    const gx = x, gy = y, gw = w, gh = h;
    const dark = 0.75 + rnd() * 0.35;
    const gr = c.createLinearGradient(0, H - (gy + gh) * S, 0, H - gy * S);
    gr.addColorStop(0, css(mixc(shade(glass, dark), [185, 205, 225], 0.5)));
    gr.addColorStop(0.45, css(shade(glass, dark)));
    gr.addColorStop(1, css(shade(glass, dark * 0.75)));
    c.fillStyle = gr; c.fillRect(...R(gx, gy, gw, gh));
    rect(gx, gy, gw, gh, null, 70);
    // curtains / blinds behind some windows
    const cur = rnd();
    let curRect = null, curCol = null;
    if (cur < 0.42) {
      curCol = hexRGB(curtains[(rnd() * curtains.length) | 0]);
      const side = rnd() < 0.5;
      const cw = side ? gw * (0.2 + rnd() * 0.2) : gw * (0.5 + rnd() * 0.5);
      const parts = side ? [[gx, cw], [gx + gw - cw, cw]] : [[rnd() < 0.5 ? gx : gx + gw - cw, cw]];
      curRect = parts;
      for (const [px, pw] of parts) {
        c.fillStyle = css(shade(curCol, 0.62), 0.92); c.fillRect(...R(px, gy, pw, gh));
        c.fillStyle = "rgba(0,0,0,0.18)";
        for (let k = px; k < px + pw; k += 0.12) c.fillRect(...R(k, gy, 0.04, gh));
      }
    } else if (cur < 0.55) { // venetian blinds
      c.fillStyle = "rgba(220,220,210,0.55)";
      const top = gy + gh * (0.3 + rnd() * 0.7);
      for (let k = gy + gh - 0.02; k > top - gh * 0.7 && k > gy; k -= 0.07) c.fillRect(...R(gx, k, gw, 0.035));
    }
    // reflection sheen on top of everything inside
    const sh = c.createLinearGradient(...R(gx, gy, gw, gh).slice(0, 2), (gx + gw) * S, H - gy * S);
    sh.addColorStop(0, "rgba(255,255,255,0.18)"); sh.addColorStop(0.35, "rgba(255,255,255,0.02)"); sh.addColorStop(0.5, "rgba(255,255,255,0.1)"); sh.addColorStop(0.6, "rgba(255,255,255,0)");
    c.fillStyle = sh; c.fillRect(...R(gx, gy, gw, gh));
    // recess shadow (top + left inner edge)
    rect(gx, gy + gh - 0.12, gw, 0.12, "rgba(0,0,0,0.28)", null);
    rect(gx, gy, 0.05, gh, "rgba(0,0,0,0.15)", null);
    if (st.chajja) { // soft shadow cast by the sun shade above
      const top = y + h + fw + 0.12, y0 = H - top * S;
      const gr = c.createLinearGradient(0, y0, 0, y0 + 0.6 * S);
      gr.addColorStop(0, "rgba(0,0,0,0.3)"); gr.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = gr; c.fillRect(...R(x - 0.3, top - 0.6, w + 0.6, 0.6));
    }

    // night glow (alpha = glass)
    const on = rnd() < st.litP;
    let lc = [0, 0, 0];
    if (on) {
      lc = rnd() < st.cool ? litCool[(rnd() * litCool.length) | 0] : litWarm[(rnd() * litWarm.length) | 0];
      lc = shade(lc, rnd() < 0.18 ? 0.35 : 0.75 + rnd() * 0.25); // some dim rooms / corridors
      if (rnd() < 0.04) lc = [90, 120, 230]; // a television
      const lg = g.createLinearGradient(0, H - (gy + gh) * S, 0, H - gy * S);
      lg.addColorStop(0, css(lc)); lg.addColorStop(1, css(shade(lc, 0.62)));
      g.fillStyle = lg;
    } else g.fillStyle = "rgba(0,0,0,1)";
    g.fillRect(...R(gx, gy, gw, gh));
    if (on && curRect) for (const [px, pw] of curRect) { g.fillStyle = css(mixc(shade(curCol, 0.9), lc, 0.4).map((v, i) => v * (lc[i] / 255) * 0.85)); g.fillRect(...R(px, gy, pw, gh)); }

    // mullions + transom
    const n = st.mull || (w > 1.6 ? 3 : 2);
    const mw = 0.05;
    for (let k = 1; k < n; k++) {
      const mx = gx + (gw * k) / n - mw / 2;
      rect(mx, gy, mw, gh, css(frame), 140);
      g.clearRect(...R(mx, gy, mw, gh));
    }
    if (gh > 1.3) {
      const ty = gy + gh * 0.74;
      rect(gx, ty, gw, mw, css(frame), 140);
      g.clearRect(...R(gx, ty, gw, mw));
    }
    // sill + grime streaks below it
    const sl = mixc(band, [235, 232, 225], 0.3);
    rect(x - 0.12, y - fw - 0.08, w + 0.24, 0.08, css(sl), 210);
    const sy0 = H - (y - fw - 0.08) * S;
    const sg = c.createLinearGradient(0, sy0, 0, sy0 + 0.14 * S);
    sg.addColorStop(0, "rgba(0,0,0,0.25)"); sg.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = sg; c.fillRect(...R(x - 0.12, y - fw - 0.22, w + 0.24, 0.14));
    const streaks = 1 + ((rnd() * 4) | 0);
    for (let k = 0; k < streaks; k++) {
      const sx = (x + rnd() * w) * S, len = (0.3 + rnd() * 1.4) * S;
      const gr2 = c.createLinearGradient(0, sy0, 0, sy0 + len);
      gr2.addColorStop(0, `rgba(45,38,30,${0.07 + rnd() * 0.1})`); gr2.addColorStop(1, "rgba(45,38,30,0)");
      c.fillStyle = gr2; c.fillRect(sx, sy0, (0.03 + rnd() * 0.08) * S, len);
    }
  }

  const mk = (cv, srgb) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = maxAniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const out = { map: mk(col, true), emissiveMap: mk(glow, true), style: st, normalMap: null };
  if (hc) out.normalMap = mk(heightToNormal(hc, WH, HH, 5), false);
  return out;
}

/** Sobel normal map from a grey height canvas (tiles seamlessly). Returns a new canvas. */
function heightToNormal(hc, w, h, k) {
  const src = hc.getImageData(0, 0, w, h).data;
  const cv = canvas(w, h), x = cv.getContext("2d");
  const img = x.createImageData(w, h), d = img.data;
  const H = (i, j) => src[(((j + h) % h) * w + ((i + w) % w)) * 4] / 255;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const dx = (H(i + 1, j - 1) + 2 * H(i + 1, j) + H(i + 1, j + 1) - H(i - 1, j - 1) - 2 * H(i - 1, j) - H(i - 1, j + 1)) / 4;
    const dy = (H(i - 1, j - 1) + 2 * H(i, j - 1) + H(i + 1, j - 1) - H(i - 1, j + 1) - 2 * H(i, j + 1) - H(i + 1, j + 1)) / 4; // +v is up (canvas rows go down)
    let nx = -dx * k, ny = -dy * k, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const o = (j * w + i) * 4;
    d[o] = (nx * 0.5 + 0.5) * 255; d[o + 1] = (ny * 0.5 + 0.5) * 255; d[o + 2] = (nz * 0.5 + 0.5) * 255; d[o + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return cv;
}

/** Neutral-grey weathered concrete for flat roof terraces (multiplied by vertex colour). 1 tile = 12 m. */
export function makeRoofTexture(maxAniso = 4, lite = false) {
  const N = lite ? 256 : 512, cv = canvas(N, N), x = cv.getContext("2d");
  const rnd = seeded(91);
  x.fillStyle = "#f2f2f2"; x.fillRect(0, 0, N, N);
  // square terrace tiles 0.6 m with tonal variation
  const t = N / 20;
  for (let j = 0; j < 20; j++) for (let i = 0; i < 20; i++) {
    const v = 225 + ((rnd() * 30) | 0);
    x.fillStyle = `rgb(${v},${v},${v - 4})`; x.fillRect(i * t + 0.5, j * t + 0.5, t - 1, t - 1);
  }
  // water stains and dark patches
  for (let i = 0; i < 26; i++) {
    const px = rnd() * N, py = rnd() * N, r = (0.06 + rnd() * 0.22) * N;
    for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) {
      const gr = x.createRadialGradient(px + dx, py + dy, 0, px + dx, py + dy, r);
      gr.addColorStop(0, `rgba(40,40,36,${0.08 + rnd() * 0.12})`); gr.addColorStop(1, "rgba(40,40,36,0)");
      x.fillStyle = gr; x.fillRect(px + dx - r, py + dy - r, r * 2, r * 2);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = maxAniso; tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Clay roof tiles in rows (v = down-slope). 1 tile = 4 m. */
export function makeTileTexture(maxAniso = 4, lite = false) {
  const N = lite ? 128 : 256, cv = canvas(N, N), x = cv.getContext("2d");
  const rnd = seeded(57);
  const rows = 14, rh = N / rows, cols = 16, cw = N / cols;
  x.fillStyle = "#a0a0a0"; x.fillRect(0, 0, N, N);
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * cw / 2;
    for (let k = -1; k <= cols; k++) {
      const v = 200 + ((rnd() * 55) | 0);
      const gr = x.createLinearGradient(0, r * rh, 0, (r + 1) * rh);
      gr.addColorStop(0, `rgb(${v * 0.82 | 0},${v * 0.82 | 0},${v * 0.82 | 0})`); gr.addColorStop(0.85, `rgb(${v},${v},${v})`); gr.addColorStop(1, `rgb(${v * 0.55 | 0},${v * 0.55 | 0},${v * 0.55 | 0})`);
      x.fillStyle = gr; x.fillRect(k * cw + off + 0.5, r * rh, cw - 1, rh);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = maxAniso; tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Subtle plaster grain for details (white-ish so vertex colours show through). 1 tile = 4 m. */
export function makeGrainTexture(lite = false) {
  const N = lite ? 64 : 128, cv = canvas(N, N), x = cv.getContext("2d");
  const rnd = seeded(5);
  x.fillStyle = "#f4f4f4"; x.fillRect(0, 0, N, N);
  for (let i = 0; i < N * N / 6; i++) { const v = 215 + ((rnd() * 40) | 0); x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(rnd() * N, rnd() * N, 1, 1); }
  for (let i = 0; i < 10; i++) {
    const px = rnd() * N, py = rnd() * N, r = (0.1 + rnd() * 0.25) * N;
    for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) {
      const gr = x.createRadialGradient(px + dx, py + dy, 0, px + dx, py + dy, r);
      gr.addColorStop(0, "rgba(60,55,50,0.08)"); gr.addColorStop(1, "rgba(60,55,50,0)");
      x.fillStyle = gr; x.fillRect(px + dx - r, py + dy - r, r * 2, r * 2);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft round glow used for street-lamp light pools. */
export function makeGlow() {
  const cv = document.createElement("canvas"); cv.width = cv.height = 128;
  const c = cv.getContext("2d");
  const gr = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, "rgba(255,214,150,1)");
  gr.addColorStop(0.35, "rgba(255,190,110,0.45)");
  gr.addColorStop(1, "rgba(255,170,80,0)");
  c.fillStyle = gr; c.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------- Chanakya Block (the DIT University front block) ----------
// One atlas, sampled with explicit UVs (no wrapping), in metres from the bottom-left:
//   4 bay cells (cream recess between brick piers, three window rows) | corner tower front | brick swatch | cream swatch
//   and, along the top, the "DIT UNIVERSITY" portico fascia.
export const CHK = (() => {
  const cellW = 3.4, cells = 4, cellH = 19.2, TW = 5.6, BR = 2.4, CR = 0.8;
  const towerX = cells * cellW, brickX = towerX + TW, creamX = brickX + BR;
  const FW = 17.6, FH = 2.4;
  return {
    cellW, cells, cellH, TW, BR, CR, towerX, brickX, creamX, AW: creamX + CR, AH: cellH + FH + 0.2, fasY: cellH, FW, FH,
    winW: 1.36, win: [[1.3, 4.3], [6.8, 9.4], [10.6, 14.6]], // ground, first, second floor glass (y0, y1)
    towerTop: 16.0, strip: [1.45, 4.15, 0.9, 13.7],               // tower glass strip x0, x1, y0, y1 (inside the tower panel)
    cream: "#ecd3a0", brick: "#7a4a4c",
  };
})();

export function makeChanakyaFacade(maxAniso = 4, lite = false) {
  const K = CHK, S = lite ? 20 : 48;
  const W = Math.round(K.AW * S), H = Math.round(K.AH * S);
  const col = canvas(W, H), glow = canvas(W, H);
  const c = col.getContext("2d"), g = glow.getContext("2d");
  const SH = S / 2, WH = Math.round(W / 2), HH = Math.round(H / 2);
  const hcv = lite ? null : canvas(WH, HH, "height");
  const hc = hcv ? hcv.getContext("2d", { willReadFrequently: true }) : null;
  const rnd = seeded(4242);
  const R = (x, y, w, h) => [x * S, H - (y + h) * S, w * S, h * S];
  const rect = (x, y, w, h, fill, ht) => {
    if (fill != null) { c.fillStyle = fill; c.fillRect(...R(x, y, w, h)); }
    if (hc && ht != null) { hc.fillStyle = `rgb(${ht},${ht},${ht})`; hc.fillRect(x * SH, HH - (y + h) * SH, w * SH, h * SH); }
  };
  const vgrad = (x, y, w, h, stops) => { // vertical gradient, stops listed top -> bottom
    const gr = c.createLinearGradient(0, H - (y + h) * S, 0, H - y * S);
    stops.forEach(([t, cc]) => gr.addColorStop(t, cc));
    c.fillStyle = gr; c.fillRect(...R(x, y, w, h));
  };
  const cream = hexRGB(K.cream), brickBase = hexRGB(K.brick);
  g.clearRect(0, 0, W, H);
  if (hc) { hc.fillStyle = "rgb(128,128,128)"; hc.fillRect(0, 0, WH, HH); }

  // ---- surfaces ----
  const stucco = (x0, y0, w, h, base) => {
    rect(x0, y0, w, h, css(base), 128);
    const n = (w * h * S * S) / (lite ? 90 : 45);
    for (let i = 0; i < n; i++) {
      c.fillStyle = rnd() < 0.5 ? "rgba(60,45,25,0.06)" : "rgba(255,250,235,0.08)";
      c.fillRect((x0 + rnd() * w) * S, H - (y0 + rnd() * h) * S, 1 + rnd() * 1.5, 1 + rnd() * 1.5);
    }
    for (let i = 0; i < w * h / 6; i++) { // weathering blotches and rain streaks
      const x = (x0 + rnd() * w) * S, y = H - (y0 + rnd() * h) * S, r = (0.4 + rnd() * 1.2) * S;
      const gr = c.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(90,70,40,${0.04 + rnd() * 0.05})`); gr.addColorStop(1, "rgba(90,70,40,0)");
      c.save(); c.beginPath(); c.rect(...R(x0, y0, w, h)); c.clip();
      c.fillStyle = gr; c.fillRect(x - r, y - r, r * 2, r * 2);
      c.restore();
    }
  };
  const BH = 0.09, BLn = 0.25, MO = lite ? 0 : 0.014;
  const bricks = (x0, y0, w, h) => {
    rect(x0, y0, w, h, css(mixc(brickBase, [182, 172, 164], 0.6)), 100); // mortar
    c.save(); c.beginPath(); c.rect(...R(x0, y0, w, h)); c.clip();
    if (hc) { hc.save(); hc.beginPath(); hc.rect(x0 * SH, HH - (y0 + h) * SH, w * SH, h * SH); hc.clip(); }
    let r = 0;
    for (let y = y0; y < y0 + h; y += BH, r++) {
      for (let x = x0 - (r % 2) * BLn / 2; x < x0 + w; x += BLn) {
        let k = shade(brickBase, 0.8 + rnd() * 0.38);
        k = mixc(k, [k[0] * 1.08, k[1] * 0.92, k[2] * 0.95], rnd());
        if (rnd() < 0.08) k = shade(k, 0.68);
        if (rnd() < 0.05) k = mixc(k, [150, 120, 112], 0.45);
        rect(x + MO / 2, y + MO / 2, BLn - MO, BH - MO, css(k), 150 + ((rnd() * 16) | 0));
      }
    }
    c.restore(); if (hc) hc.restore();
  };
  const glass = (x, y, w, h, light) => {
    const t = 0.85 + rnd() * 0.3;
    vgrad(x, y, w, h, [[0, css(shade([150, 160, 168], light * t))], [0.3, css(shade([78, 88, 96], t))], [0.5, css(shade([30, 37, 45], t))], [1, css(shade([22, 27, 33], t))]]);
    const sx = x + rnd() * w * 0.6; // diagonal sheen
    c.fillStyle = "rgba(255,255,255,0.06)"; c.fillRect(...R(sx, y, w * 0.25, h));
    rect(x, y, w, h, null, 64);
  };
  const litWarm = [[255, 206, 140], [255, 222, 172], [255, 214, 150]], litCool = [[214, 232, 255], [236, 243, 255]];
  const glowRect = (x, y, w, h, p = 0.5) => {
    if (rnd() < p) {
      let lc = rnd() < 0.55 ? litCool[(rnd() * 2) | 0] : litWarm[(rnd() * 3) | 0];
      lc = shade(lc, 0.7 + rnd() * 0.3);
      const lg = g.createLinearGradient(0, H - (y + h) * S, 0, H - y * S);
      lg.addColorStop(0, css(lc)); lg.addColorStop(1, css(shade(lc, 0.6)));
      g.fillStyle = lg;
    } else g.fillStyle = "rgba(0,0,0,1)";
    g.fillRect(...R(x, y, w, h));
  };

  // ---- bay cells: cream recess with three window rows (brick piers are geometry and hide the cell edges) ----
  for (let k = 0; k < K.cells; k++) {
    const x0 = k * K.cellW;
    stucco(x0, 0, K.cellW, K.cellH, cream);
    // ambient occlusion against the piers either side of the recess
    for (const [xa, dir] of [[x0 + 0.75, 1], [x0 + K.cellW - 0.75, -1]]) {
      const gr = c.createLinearGradient(xa * S, 0, (xa + dir * 0.35) * S, 0);
      gr.addColorStop(0, "rgba(40,28,15,0.28)"); gr.addColorStop(1, "rgba(40,28,15,0)");
      c.fillStyle = gr; c.fillRect(...R(Math.min(xa, xa + dir * 0.35), 0, 0.35, K.cellH));
    }
    vgrad(x0, K.cellH - 0.6, K.cellW, 0.6, [[0, "rgba(50,40,25,0.25)"], [1, "rgba(50,40,25,0)"]]); // parapet top grime
    const wx = x0 + (K.cellW - K.winW) / 2;
    K.win.forEach(([y0, y1], f) => {
      const fw = 0.07;
      rect(wx - fw, y0 - fw, K.winW + fw * 2, y1 - y0 + fw * 2, "#2e2c2b", 110);
      glass(wx, y0, K.winW, y1 - y0, f === 0 ? 0.75 : 1);
      if (rnd() < 0.3) { // pale vertical blinds behind the lower part of the glass
        const bt = y0 + (y1 - y0) * (0.35 + rnd() * 0.4);
        c.fillStyle = "rgba(200,198,190,0.55)"; c.fillRect(...R(wx, y0, K.winW, bt - y0));
        c.fillStyle = "rgba(0,0,0,0.12)"; for (let x = wx; x < wx + K.winW; x += 0.1) c.fillRect(...R(x, y0, 0.025, bt - y0));
      }
      glowRect(wx, y0, K.winW, y1 - y0, f === 0 ? 0.55 : 0.45);
      if (f === 2) { rect(wx, y1 - 1.35, K.winW, 0.06, "#2e2c2b", 110); g.clearRect(...R(wx, y1 - 1.35, K.winW, 0.06)); } // transom
      rect(wx + K.winW / 2 - 0.025, y0, 0.05, y1 - y0, "#2e2c2b", 110); g.clearRect(...R(wx + K.winW / 2 - 0.025, y0, 0.05, y1 - y0));
      vgrad(wx, y1 - 0.25, K.winW, 0.25, [[0, "rgba(0,0,0,0.35)"], [1, "rgba(0,0,0,0)"]]); // reveal shadow
      rect(wx - 0.1, y0 - fw - 0.07, K.winW + 0.2, 0.07, css(shade(cream, 1.08)), 190); // sill
      vgrad(wx - 0.1, y0 - fw - 0.35, K.winW + 0.2, 0.28, [[0, "rgba(60,45,25,0.18)"], [1, "rgba(60,45,25,0)"]]);
    });
  }

  // ---- corner tower front: brick, tall glass strip, CHANAKYA lettering ----
  {
    const x0 = K.towerX, [sx0, sx1, sy0, sy1] = K.strip;
    bricks(x0, 0, K.TW, K.cellH);
    const gx = x0 + sx0, gw = sx1 - sx0, gh = sy1 - sy0;
    rect(gx - 0.16, sy0 - 0.16, gw + 0.32, gh + 0.32, "#2a2624", 70); // deep reveal
    glass(gx, sy0, gw, gh, 1.15);
    vgrad(gx, sy1 - 0.5, gw, 0.5, [[0, "rgba(0,0,0,0.4)"], [1, "rgba(0,0,0,0)"]]);
    const rows = [];
    for (let y = sy0; y < sy1 - 0.2; y += 1.06) rows.push(y);
    for (const y of rows) for (let p = 0; p < 3; p++) glowRect(gx + (p * gw) / 3, y, gw / 3, Math.min(1.06, sy1 - y), 0.5);
    for (let p = 1; p < 3; p++) { const mx = gx + (p * gw) / 3 - 0.035; rect(mx, sy0, 0.07, gh, "#2a2a2c", 120); g.clearRect(...R(mx, sy0, 0.07, gh)); }
    for (const y of rows.slice(1)) { rect(gx, y - 0.03, gw, 0.06, "#2a2a2c", 120); g.clearRect(...R(gx, y - 0.03, gw, 0.06)); }
    for (const fy of [4.6, 9.15]) { rect(gx, fy, gw, 0.45, "#3a3a3d", 100); g.clearRect(...R(gx, fy, gw, 0.45)); } // floor spandrels
    // lettering
    const cap = 0.6;
    c.save();
    c.fillStyle = "#ebe0c6"; c.textAlign = "center"; c.textBaseline = "alphabetic";
    c.font = `600 ${Math.round(cap * 1.38 * S)}px "Trebuchet MS", "Segoe UI", Arial, sans-serif`;
    if ("letterSpacing" in c) c.letterSpacing = `${Math.round(0.06 * S)}px`;
    c.shadowColor = "rgba(0,0,0,0.35)"; c.shadowOffsetX = 1; c.shadowOffsetY = 1;
    c.fillText("CHANAKYA", (x0 + K.TW / 2) * S, H - 14.75 * S, (K.TW - 0.6) * S);
    c.restore();
    if (hc) rect(x0 + 0.4, 14.7, K.TW - 0.8, cap + 0.1, null, 140);
  }
  bricks(K.brickX, 0, K.BR, K.AH);
  stucco(K.creamX, 0, K.CR, K.AH, cream);

  // ---- portico fascia: "DIT ✓ UNIVERSITY" in black on cream ----
  {
    const y0 = K.fasY, fc = shade(cream, 1.03);
    stucco(0, y0, K.FW, K.FH, fc);
    vgrad(0, y0, K.FW, 0.5, [[0, "rgba(60,45,25,0)"], [1, "rgba(60,45,25,0.2)"]]);
    rect(0, y0 + K.FH - 0.05, K.FW, 0.05, "rgba(255,255,255,0.3)", 170);
    const capH = 0.62, px = Math.round(capH * 1.38 * S);
    c.save();
    c.fillStyle = "#1e1e20"; c.textBaseline = "alphabetic";
    c.font = `bold ${px}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
    if ("letterSpacing" in c) c.letterSpacing = `${Math.round(0.05 * S)}px`;
    const wD = c.measureText("DIT").width, wU = c.measureText("UNIVERSITY").width, gap = 0.95 * S;
    const total = wD + gap + wU;
    let x = (K.FW * S - total) / 2 - 0.6 * S;
    const base = H - (y0 + K.FH / 2 - capH / 2) * S;
    c.fillText("DIT", x, base);
    // logo mark: teal hook rising out of the T, like the DIT emblem
    const lx = x + wD + 0.12 * S, top = base - capH * 1.15 * S;
    c.strokeStyle = "#1f8c97"; c.lineWidth = 0.11 * S; c.lineCap = "round";
    c.beginPath(); c.moveTo(lx, base - capH * 0.15 * S); c.quadraticCurveTo(lx + 0.1 * S, top + 0.05 * S, lx + 0.62 * S, top); c.stroke();
    c.strokeStyle = "#1e1e20"; c.lineWidth = 0.09 * S;
    c.beginPath(); c.moveTo(lx + 0.5 * S, top + 0.1 * S); c.lineTo(lx + 0.5 * S, base); c.stroke();
    c.fillText("UNIVERSITY", x + wD + gap, base);
    c.restore();
  }

  const mk = (cv, srgb) => {
    const t = new THREE.CanvasTexture(cv);
    t.anisotropy = maxAniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const out = { map: mk(col, true), emissiveMap: mk(glow, true), normalMap: null };
  if (hc) out.normalMap = mk(heightToNormal(hc, WH, HH, 4), false);
  return out;
}
