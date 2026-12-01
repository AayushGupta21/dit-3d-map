// Road network renderer: asphalt, shoulders, paver footpaths and lane markings, drawn so that
// roads meet seamlessly. Everything in one layer shares one material and world-space UVs, so the
// round joins / junction patches that overlap the ribbons are pixel-identical to them (no seams,
// no visible z-fighting); layers are separated by height + polygonOffset.
// Scene space: x = east, y = up, z = -north. Data space: [x east, y north] metres.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Heights (m). Feature lawns/courts sit at 0.08, kerb stones (world.js) at 0.3.
export const ROAD_Y = { verge: 0.1, path: 0.11, asphalt: 0.14, marking: 0.16 };
const FOOT_MAX_W = 2.5;   // roads this narrow are footpaths (same rule as world.js)
const MARK_MIN_W = 6;     // centre dashes + edge lines on roads at least this wide
const VERGE = 1.2;        // concrete shoulder: total extra width beyond the asphalt
const TEX_M = 8;          // texture repeat (metres)

const keyOf = (p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;
const len2 = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Accumulates flat triangles at height y into position/normal/uv arrays (UV = world metres / TEX_M). */
class Layer {
  constructor(y) { this.y = y; this.pos = []; this.uv = []; this.idx = []; this.breaks = []; }
  v(x, z) {
    this.pos.push(x, this.y, -z); this.uv.push(x / TEX_M, z / TEX_M);
    return this.pos.length / 3 - 1;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }
  /** Filled disc (round join / junction patch / end cap). */
  disc(p, r, seg) {
    const c = this.v(p[0], p[1]); const first = this.pos.length / 3;
    for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2; this.v(p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r); }
    // counter-clockwise in data space faces up (+y) in the scene (z = -north), like the strips
    for (let i = 0; i < seg; i++) this.tri(c, first + i, first + ((i + 1) % seg));
  }
  /** Mitred strip along pts (data space), half width h. Breaks at sharp bends (caller adds discs). */
  strip(pts, h) {
    const n = pts.length;
    if (n < 2) return;
    let prev = null;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      // incoming / outgoing unit directions
      const din = i > 0 ? dir(pts[i - 1], p) : dir(p, pts[1]);
      const dout = i < n - 1 ? dir(p, pts[i + 1]) : din;
      let tx = din[0] + dout[0], ty = din[1] + dout[1];
      const tl = Math.hypot(tx, ty);
      if (tl < 1e-6) { tx = dout[0]; ty = dout[1]; } else { tx /= tl; ty /= tl; }
      const cosHalf = tx * dout[0] + ty * dout[1];
      // break the strip (a round join fills the gap) at sharp turns, or where a mitre would fold
      // back over a short neighbouring segment
      let sharp = false;
      if (i > 0 && i < n - 1) {
        const tanHalf = Math.sqrt(Math.max(0, 1 - cosHalf * cosHalf)) / Math.max(cosHalf, 1e-3);
        sharp = cosHalf < 0.9 || h * tanHalf > 0.45 * Math.min(len2(pts[i - 1], p), len2(p, pts[i + 1]));
      }
      if (sharp) this.breaks.push(p);
      const pair = (nx, ny, s) => [this.v(p[0] + nx * h * s, p[1] + ny * h * s), this.v(p[0] - nx * h * s, p[1] - ny * h * s)];
      let cur;
      if (sharp) {
        const endPair = pair(-din[1], din[0], 1);
        if (prev) this.quad(prev, endPair);
        cur = pair(-dout[1], dout[0], 1);
      } else {
        const s = 1 / Math.max(cosHalf, 0.6);
        cur = pair(-ty, tx, s);
        if (prev) this.quad(prev, cur);
      }
      prev = cur;
    }
  }
  quad(p, q) {
    // p = [left, right] at start, q = [left, right] at end (left = +normal)
    this.tri(p[0], p[1], q[0]); this.tri(p[1], q[1], q[0]);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    const nrm = new Float32Array(this.pos.length);
    for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
    g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

function dir(a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}

// numeric cell keys: Map lookups on small integers are much cheaper than on "x,y" strings (kerbRuns does ~10^5)
const cellKey = (x, y) => (x + 32768) * 65536 + (y + 32768);

/** Spatial hash of road segments for "is this point on another road?" queries. */
function segIndex(roads, cell = 20) {
  const grid = new Map();
  roads.forEach((r, ri) => {
    for (let k = 0; k < r.pts.length - 1; k++) {
      const a = r.pts[k], b = r.pts[k + 1];
      const x0 = Math.floor(Math.min(a[0], b[0]) / cell), x1 = Math.floor(Math.max(a[0], b[0]) / cell);
      const y0 = Math.floor(Math.min(a[1], b[1]) / cell), y1 = Math.floor(Math.max(a[1], b[1]) / cell);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const key = cellKey(x, y);
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push([ri, k]);
      }
    }
  });
  return {
    /** Visit every segment near p: fn(roadIndex, a, b). */
    near(p, fn) {
      const cx = Math.floor(p[0] / cell), cy = Math.floor(p[1] / cell);
      for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) {
        const list = grid.get(cellKey(x, y));
        if (list) for (const [ri, k] of list) fn(ri, roads[ri].pts[k], roads[ri].pts[k + 1]);
      }
    },
  };
}

function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-12;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Junctions: shared vertices, plus road ends that touch another road's segment (T without a shared vertex). */
function findJunctions(roads, idx) {
  const count = new Map(), maxW = new Map(), at = new Map();
  const bump = (p, w) => {
    const k = keyOf(p);
    count.set(k, (count.get(k) || 0) + 1); maxW.set(k, Math.max(maxW.get(k) || 0, w)); at.set(k, p);
  };
  for (const r of roads) for (const p of r.pts) bump(p, r.w);
  // loose T ends (data that has not been through the build clean-up)
  roads.forEach((r, ri) => {
    for (const p of [r.pts[0], r.pts[r.pts.length - 1]]) {
      if (count.get(keyOf(p)) > 1) continue;
      let w = 0;
      idx.near(p, (rj, a, b) => { if (rj !== ri && segDist(p, a, b) < 1.0) w = Math.max(w, roads[rj].w); });
      if (w) { const k = keyOf(p); count.set(k, 2); maxW.set(k, Math.max(maxW.get(k), w)); }
    }
  });
  const out = new Map();
  for (const [k, c] of count) if (c > 1) out.set(k, { p: at.get(k), w: maxW.get(k) });
  return out;
}

// ---------- textures ----------
function canvasTex(size, draw, anisotropy) {
  const cv = document.createElement("canvas"); cv.width = cv.height = size;
  draw(cv.getContext("2d"), size);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = anisotropy;
  return t;
}

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/** Asphalt: mid grey with aggregate speckle, faint patching and tyre-polished streaks (tileable). */
function asphaltTex(size, anisotropy) {
  return canvasTex(size, (x, S) => {
    const r = rng(7);
    x.fillStyle = "#53585f"; x.fillRect(0, 0, S, S);
    const blot = (cx, cy, rad, col) => {
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {   // wrap so the tile is seamless
        const g = x.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, rad);
        g.addColorStop(0, col); g.addColorStop(1, "rgba(0,0,0,0)");
        x.fillStyle = g; x.fillRect(cx + ox - rad, cy + oy - rad, rad * 2, rad * 2);
      }
    };
    for (let i = 0; i < 10; i++) blot(r() * S, r() * S, S * (0.08 + r() * 0.18), r() < 0.5 ? "rgba(30,33,38,0.22)" : "rgba(120,124,128,0.12)");
    const n = Math.round(S * S * 0.06);
    for (let i = 0; i < n; i++) {
      const v = r(); const c = v < 0.5 ? 40 + v * 40 : 95 + v * 70;
      x.fillStyle = `rgba(${c},${c},${c + 4},${0.25 + r() * 0.45})`;
      x.fillRect(r() * S, r() * S, 1 + (r() < 0.15 ? 1 : 0), 1);
    }
  }, anisotropy);
}

/** Light concrete shoulder. */
function concreteTex(size, anisotropy) {
  return canvasTex(size, (x, S) => {
    const r = rng(11);
    x.fillStyle = "#c9cbc5"; x.fillRect(0, 0, S, S);
    for (let i = 0; i < S * S * 0.03; i++) { const c = 170 + r() * 60; x.fillStyle = `rgba(${c},${c},${c - 6},0.35)`; x.fillRect(r() * S, r() * S, 1, 1); }
    x.strokeStyle = "rgba(120,120,112,0.35)"; x.lineWidth = Math.max(1, S / 256);   // slab joints every 2 m
    for (let k = 0; k < 4; k++) { const q = (k * S) / 4; x.beginPath(); x.moveTo(q, 0); x.lineTo(q, S); x.moveTo(0, q); x.lineTo(S, q); x.stroke(); }
  }, anisotropy);
}

/** Paver blocks for footpaths: light terracotta bricks in a running bond, slight per-brick tint. */
function paverTex(size, anisotropy) {
  return canvasTex(size, (x, S) => {
    const r = rng(23);
    x.fillStyle = "#8f6a58"; x.fillRect(0, 0, S, S);         // joints
    const rows = 32, bw = S / 16, bh = S / rows, gap = Math.max(1, S / 256);
    for (let j = 0; j < rows; j++) {
      const off = (j % 2) * bw / 2;
      for (let i = -1; i < 17; i++) {
        const t = r();
        const R = 196 + t * 26, G = 128 + t * 22, B = 102 + t * 16;
        x.fillStyle = `rgb(${R | 0},${G | 0},${B | 0})`;
        x.fillRect(i * bw + off + gap / 2, j * bh + gap / 2, bw - gap, bh - gap);
      }
    }
  }, anisotropy);
}

// ---------- markings ----------
/** Distances along the polyline (cumulative) for each vertex. */
function cumul(pts) { const d = [0]; for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + len2(pts[i - 1], pts[i])); return d; }

/** Point + unit direction at arc length s. `hint` (optional, { i }) remembers the segment for monotonic walks. */
function at(pts, cum, s, hint) {
  let i = hint && hint.i <= pts.length - 1 && cum[hint.i - 1] <= s ? hint.i : 1;
  while (i < pts.length - 1 && cum[i] < s) i++;
  if (hint) hint.i = i;
  const a = pts[i - 1], b = pts[i], L = cum[i] - cum[i - 1] || 1, t = Math.max(0, Math.min(1, (s - cum[i - 1]) / L));
  const d = dir(a, b);
  return [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], d];
}

/** Sub-polyline between arc lengths s0..s1, offset sideways by `off`. */
function slice(pts, cum, s0, s1, off) {
  const out = [];
  const push = (s) => { const [p, d] = at(pts, cum, s); out.push([p[0] - d[1] * off, p[1] + d[0] * off]); };
  push(s0);
  for (let i = 1; i < pts.length - 1; i++) if (cum[i] > s0 && cum[i] < s1) {
    const p = pts[i], d0 = dir(pts[i - 1], p), d1 = dir(p, pts[i + 1]);
    let nx = -(d0[1] + d1[1]), ny = d0[0] + d1[0]; const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    out.push([p[0] + nx * off, p[1] + ny * off]);
  }
  push(s1);
  return out;
}

// ---------- public API ----------
/**
 * Draw the road network.
 * @returns {{ group: THREE.Group, meshes: { asphalt, verge, paths, markings } }}
 */
export function buildRoads(scene, data, { lite = false, anisotropy = 4 } = {}) {
  const roads = (data.roads || []).filter((r) => r.pts && r.pts.length >= 2);
  const idx = segIndex(roads);
  const junctions = findJunctions(roads, idx);
  const SEG = lite ? 10 : 18;

  const asphalt = new Layer(ROAD_Y.asphalt), verge = new Layer(ROAD_Y.verge), paths = new Layer(ROAD_Y.path);
  const markGeos = [];

  for (const r of roads) {
    const foot = r.w <= FOOT_MAX_W;
    const P = r.pts;
    const layers = foot ? [[paths, r.w / 2]] : [[asphalt, r.w / 2], [verge, (r.w + VERGE) / 2]];
    for (const [L, h] of layers) {
      L.breaks = [];
      L.strip(P, h);
      // round caps at both ends and round joins where the strip broke (junction patches are added below)
      L.disc(P[0], h, SEG); L.disc(P[P.length - 1], h, SEG);
      for (const b of L.breaks) L.disc(b, h, SEG);
    }
  }
  // junction patches: a disc as wide as the widest road meeting there, on every layer that meets
  for (const { p } of junctions.values()) {
    let road = 0, foot = 0;
    idx.near(p, (ri, a, b) => {
      if (segDist(p, a, b) > 0.05) return;
      const rw = roads[ri].w;
      if (rw <= FOOT_MAX_W) foot = Math.max(foot, rw); else road = Math.max(road, rw);
    });
    if (road) { asphalt.disc(p, road / 2, SEG); verge.disc(p, (road + VERGE) / 2, SEG); }
    else if (foot) paths.disc(p, foot / 2, SEG);
  }

  // lane markings on wide roads, kept clear of junctions
  const markY = ROAD_Y.marking;
  const markLayer = new Layer(markY);
  for (const r of roads) {
    if (r.w < MARK_MIN_W) continue;
    const P = r.pts, cum = cumul(P), total = cum[cum.length - 1];
    // clear zones around junction vertices on this road
    const zones = [];
    P.forEach((p, i) => {
      const j = junctions.get(keyOf(p));
      if (j) {
        // width of the other roads meeting here
        let wOther = 0;
        idx.near(p, (ri, a, b) => { if (roads[ri] !== r && segDist(p, a, b) < 0.05) wOther = Math.max(wOther, roads[ri].w); });
        if (wOther) zones.push([cum[i] - wOther / 2 - 2, cum[i] + wOther / 2 + 2]);
      }
    });
    zones.push([-1e9, 1.5], [total - 1.5, 1e9]);
    const free = (s) => !zones.some(([a, b]) => s > a && s < b);
    const runs = []; // maximal free intervals
    let s0 = null;
    for (let s = 0; s <= total; s += 0.5) {
      if (free(s)) { if (s0 === null) s0 = s; } else if (s0 !== null) { runs.push([s0, s - 0.5]); s0 = null; }
    }
    if (s0 !== null) runs.push([s0, total]);
    for (const [a, b] of runs) {
      if (b - a < 2) continue;
      // edge lines
      for (const side of [-1, 1]) markLayer.strip(slice(P, cum, a, b, side * (r.w / 2 - 0.35)), 0.06);
      // centre dashes: 3 m on, 5 m off, phased by absolute arc length so they line up across runs
      for (let s = Math.ceil(a / 8) * 8; s + 3 <= b; s += 8) markLayer.strip(slice(P, cum, s, s + 3, 0), 0.075);
    }
  }
  if (markLayer.idx.length) markGeos.push(markLayer.geometry());

  // ---- materials + meshes (one draw call per layer) ----
  const texSize = lite ? 256 : 512;
  const mk = (layer, mat, name, order) => {
    if (!layer.idx.length) return null;
    const m = new THREE.Mesh(layer.geometry(), mat);
    m.name = name; m.receiveShadow = true; m.renderOrder = order;
    return m;
  };
  const off = (f) => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f * 2 });
  const meshes = {
    verge: mk(verge, new THREE.MeshStandardMaterial({ map: concreteTex(lite ? 128 : 256, anisotropy), roughness: 0.95, ...off(-1) }), "roads-verge", 1),
    paths: mk(paths, new THREE.MeshStandardMaterial({ map: paverTex(texSize, anisotropy), roughness: 0.9, ...off(-1.5) }), "roads-paths", 2),
    asphalt: mk(asphalt, new THREE.MeshStandardMaterial({ map: asphaltTex(texSize, anisotropy), roughness: 0.92, metalness: 0, ...off(-2) }), "roads-asphalt", 3),
    markings: markGeos.length
      ? Object.assign(new THREE.Mesh(mergeGeometries(markGeos), new THREE.MeshStandardMaterial({ color: "#f1f1ea", roughness: 0.7, ...off(-3) })), { name: "roads-markings", renderOrder: 4 })
      : null,
  };
  const group = new THREE.Group(); group.name = "roads";
  for (const m of Object.values(meshes)) if (m) group.add(m);
  if (meshes.markings) meshes.markings.receiveShadow = true;
  scene.add(group);
  return { group, meshes };
}

/**
 * Kerb runs for drivable roads with gaps where another road (or a footpath) meets that side,
 * so kerb stones don't run across junction mouths. Each run is { pts, side, w } in data space,
 * a piece of the road centreline: draw the kerb on `side` at offset w / 2 + 0.15 like world.js does.
 */
export function kerbRuns(data, { minLen = 1.0 } = {}) {
  const roads = (data.roads || []).filter((r) => r.pts && r.pts.length >= 2);
  const idx = segIndex(roads);
  const out = [];
  roads.forEach((r, ri) => {
    if (r.w <= FOOT_MAX_W) return;
    const P = r.pts, cum = cumul(P), total = cum[cum.length - 1];
    for (const side of [-1, 1]) {
      const off = side * (r.w / 2 + 0.3);
      const hint = { i: 1 };
      const blocked = (s) => {
        const [p, d] = at(P, cum, s, hint); const q = [p[0] - d[1] * off, p[1] + d[0] * off];
        let hit = false;
        idx.near(q, (rj, a, b) => { if (!hit && rj !== ri && segDist(q, a, b) < roads[rj].w / 2 + 0.5) hit = true; });
        return hit;
      };
      let s0 = null;
      const step = 0.5;
      for (let s = 0; s <= total + 1e-6; s += step) {
        const ss = Math.min(s, total);
        if (!blocked(ss)) { if (s0 === null) s0 = ss; }
        else if (s0 !== null) { if (ss - step - s0 >= minLen) out.push({ pts: slice(P, cum, s0, ss - step, 0), side, w: r.w }); s0 = null; }
      }
      if (s0 !== null && total - s0 >= minLen) out.push({ pts: slice(P, cum, s0, total, 0), side, w: r.w });
    }
  });
  return out;
}
