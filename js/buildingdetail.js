// Architectural detail for campus buildings: facade walls, plinths, slab bands, parapets with coping,
// chajjas, hostel corridors/balconies, porches, stair rooms with black water tanks, AC units, rain pipes.
// Everything for one building is merged into a few vertex-coloured meshes (one draw call each).
import * as THREE from "three";
import { BAY, FLOOR, TILE_BAYS, TILE_FLOORS, winLayout } from "./textures.js?v=1796158332";

// ---------- polygon helpers (data space: [x east, y north]) ----------
export function cleanPoly(pts) {
  const out = [];
  for (const p of pts) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05) out.push(p); }
  if (out.length > 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 0.05) out.pop();
  let a = 0;
  for (let i = 0; i < out.length; i++) { const p = out[i], q = out[(i + 1) % out.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a < 0 ? out.reverse() : out; // counter-clockwise, so the right-hand normal of each edge points out
}

/** Offset a CCW polygon outward by d (negative = inset), mitred with a limit. */
export function offsetPoly(pts, d) {
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = pts[(i - 1 + n) % n], c = pts[i], q = pts[(i + 1) % n];
    let ax = c[0] - p[0], ay = c[1] - p[1], la = Math.hypot(ax, ay) || 1;
    let bx = q[0] - c[0], by = q[1] - c[1], lb = Math.hypot(bx, by) || 1;
    const n1x = ay / la, n1y = -ax / la, n2x = by / lb, n2y = -bx / lb;
    let mx = n1x + n2x, my = n1y + n2y; const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
    const k = Math.min(3, 1 / Math.max(0.33, mx * n2x + my * n2y));
    out.push([c[0] + mx * d * k, c[1] + my * d * k]);
  }
  return out;
}

export function pointIn([x, y], p) {
  let ins = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi) ins = !ins;
  }
  return ins;
}
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}
function edgeDist(p, pts) {
  let m = Infinity;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; m = Math.min(m, segDist(p[0], p[1], a[0], a[1], b[0], b[1])); }
  return m;
}

/** Whole window bays on an edge; the facade texture is stretched so each edge holds a whole number of bays. */
export const edgeBays = (len) => (len >= BAY * 0.75 ? Math.max(1, Math.round(len / BAY)) : 0);

export function edgeList(pts) {
  const E = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.05) continue;
    const tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len;
    const nb = edgeBays(len);
    E.push({ i, a, b, len, tx, ty, nx: ty, ny: -tx, rot: Math.atan2(ty, tx), nb, bw: nb ? len / nb : len });
  }
  return E;
}

/** Outer facade walls (FrontSide, facing out) with UVs in metres; bays restart cleanly at corners. */
export function facadeWalls(ptsIn, h0, h1, { uOff = 0, vOff = 0, tint = null } = {}) {
  const pts = cleanPoly(ptsIn);
  const pos = [], uv = [], col = [];
  const U = BAY * TILE_BAYS, V = FLOOR * TILE_FLOORS;
  let u = uOff * BAY;
  const v0 = h0 / V + vOff / TILE_FLOORS, v1 = h1 / V + vOff / TILE_FLOORS;
  const r = tint ? tint.r : 1, g = tint ? tint.g : 1, b = tint ? tint.b : 1;
  for (const e of edgeList(pts)) {
    const { a, b: q } = e;
    const span = e.nb ? e.nb * BAY : e.len;
    const u0 = u / U, u1 = (u + span) / U;
    pos.push(a[0], h0, -a[1], q[0], h0, -q[1], q[0], h1, -q[1], a[0], h0, -a[1], q[0], h1, -q[1], a[0], h1, -a[1]);
    uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    for (let k = 0; k < 6; k++) col.push(r, g, b);
    u = Math.ceil((u + span) / BAY - 1e-6) * BAY;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

// ---------- merged vertex-coloured geometry builder ----------
const colCache = new Map();
const C = (hex) => { if (hex && hex.isColor) return hex; let c = colCache.get(hex); if (!c) colCache.set(hex, (c = new THREE.Color(hex))); return c; };
const UNITS = {};
function unit(name) {
  if (!UNITS[name]) {
    let g;
    if (name === "box") g = new THREE.BoxGeometry(1, 1, 1);
    else if (name.startsWith("cyl")) g = new THREE.CylinderGeometry(0.5, 0.5, 1, +name.slice(3));
    else if (name === "ico") g = new THREE.IcosahedronGeometry(0.5, 0);
    else if (name.startsWith("cone")) g = new THREE.ConeGeometry(0.5, 1, +name.slice(4));
    if (g.index) g = g.toNonIndexed();
    UNITS[name] = { p: g.attributes.position.array, n: g.attributes.normal.array };
  }
  return UNITS[name];
}
const _m = new THREE.Matrix4(), _nm = new THREE.Matrix3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

export class Builder {
  constructor(uvTile = 4) { this.p = []; this.n = []; this.c = []; this.f = []; this.u = []; this.s = 1 / uvTile; }
  get empty() { return this.p.length === 0; }
  _v(x, y, z, nx, ny, nz, c, shine, glow, uu, vv) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(c.r, c.g, c.b); this.f.push(shine, glow);
    if (uu == null) {
      const s = this.s, ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
      if (ay > 0.6) this.u.push(x * s, z * s); else if (ax > az) this.u.push(z * s, y * s); else this.u.push(x * s, y * s);
    } else this.u.push(uu, vv);
  }
  /** Triangle (scene-space points) with a flat normal, flipped to face `want` when given. */
  tri(a, b, c, col, shine = 0, glow = 0, want = null, uvs = null, cols = null) {
    let e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2], e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const l = Math.hypot(nx, ny, nz); if (l < 1e-9) return;
    nx /= l; ny /= l; nz /= l;
    let B = b, Cc = c, ub = uvs && uvs[1], uc = uvs && uvs[2], cb = cols && cols[1], cc = cols && cols[2];
    if (want && nx * want[0] + ny * want[1] + nz * want[2] < 0) { nx = -nx; ny = -ny; nz = -nz; B = c; Cc = b; [ub, uc] = [uc, ub]; [cb, cc] = [cc, cb]; }
    const k0 = C(cols ? cols[0] : col), k1 = C(cols ? cb : col), k2 = C(cols ? cc : col);
    this._v(a[0], a[1], a[2], nx, ny, nz, k0, shine, glow, uvs && uvs[0][0], uvs && uvs[0][1]);
    this._v(B[0], B[1], B[2], nx, ny, nz, k1, shine, glow, ub && ub[0], ub && ub[1]);
    this._v(Cc[0], Cc[1], Cc[2], nx, ny, nz, k2, shine, glow, uc && uc[0], uc && uc[1]);
  }
  quad(a, b, c, d, col, shine, glow, want) { this.tri(a, b, c, col, shine, glow, want); this.tri(a, c, d, col, shine, glow, want); }
  /** Unit primitive (box / cylN) scaled, rotated (Y then X tilt) and placed at scene point p. */
  prim(name, p, sx, sy, sz, rotY, col, shine = 0, glow = 0, tiltX = 0) {
    const U = unit(name), k = C(col);
    _e.set(tiltX, rotY, 0, "YXZ"); _q.setFromEuler(_e);
    _m.compose(_p.set(p[0], p[1], p[2]), _q, _s.set(sx, sy, sz));
    _nm.getNormalMatrix(_m);
    const P = U.p, N = U.n;
    for (let i = 0; i < P.length; i += 3) {
      _v.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(_m);
      const x = _v.x, y = _v.y, z = _v.z;
      _v.set(N[i], N[i + 1], N[i + 2]).applyMatrix3(_nm).normalize();
      this._v(x, y, z, _v.x, _v.y, _v.z, k, shine, glow);
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute("fx", new THREE.Float32BufferAttribute(this.f, 2));
    g.computeBoundingSphere();
    return g;
  }
}

// scene point from data point
const S3 = (p, y) => [p[0], y, -p[1]];
const out3 = (e, k = 1) => [e.nx * k, 0, -e.ny * k];
/** Point on an edge: s along it, o outward from the wall, at height y. */
const EP = (e, s, o, y) => [e.a[0] + e.tx * s + e.nx * o, y, -(e.a[1] + e.ty * s + e.ny * o)];
const ebox = (B, e, s, o, y, along, hgt, dep, col, shine, glow) => B.prim("box", EP(e, s, o, y), along, hgt, dep, e.rot, col, shine, glow);

function ringWall(B, poly, y0, y1, col, inward = false) {
  for (const e of edgeList(poly)) {
    B.quad(S3(e.a, y0), S3(e.b, y0), S3(e.b, y1), S3(e.a, y1), col, 0, 0, out3(e, inward ? -1 : 1));
  }
}
function ringCap(B, inner, outer, y, col, up = true) {
  const n = inner.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    B.quad(S3(inner[i], y), S3(inner[j], y), S3(outer[j], y), S3(outer[i], y), col, 0, 0, [0, up ? 1 : -1, 0]);
  }
}
function polyCap(B, poly, y, col, up = true, uvTile = 0) {
  const tris = THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p[0], p[1])), []);
  for (const [i, j, k] of tris) {
    const uvs = uvTile ? [poly[i], poly[j], poly[k]].map((p) => [p[0] / uvTile, -p[1] / uvTile]) : null;
    B.tri(S3(poly[i], y), S3(poly[j], y), S3(poly[k], y), col, 0, 0, [0, up ? 1 : -1, 0], uvs);
  }
}

/** Hipped roof over a 4-corner outline, UVs running down-slope for clay tile rows. */
function hipRoof(B, pts, h, col, pitch = 0.32) {
  const [A, Bv, Cv, D] = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  const ab = A.distanceTo(Bv), bc = Bv.distanceTo(Cv);
  const long = ab >= bc;
  const len = long ? (ab + Cv.distanceTo(D)) / 2 : (bc + D.distanceTo(A)) / 2;
  const wid = long ? (bc + D.distanceTo(A)) / 2 : (ab + Cv.distanceTo(D)) / 2;
  const ctr = A.clone().add(Bv).add(Cv).add(D).multiplyScalar(0.25);
  const axis = (long ? Bv.clone().sub(A).add(Cv.clone().sub(D)) : Cv.clone().sub(Bv).add(D.clone().sub(A))).normalize();
  const half = Math.max(0, len / 2 - wid / 2);
  const R1 = ctr.clone().addScaledVector(axis, -half), R2 = ctr.clone().addScaledVector(axis, half);
  const top = h + (wid / 2) * pitch;
  const v = (p, y) => [p.x, y, -p.y];
  const near = (P) => (P.distanceTo(R1) < P.distanceTo(R2) ? R1 : R2);
  const corners = [A, Bv, Cv, D];
  const add = (a, b, c) => {
    // down-slope direction from the face normal -> tile rows parallel to the eave
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const ny = e1[2] * e2[0] - e1[0] * e2[2];
    if (ny < 0) { nx = -nx; nz = -nz; }
    const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    const uvp = (p) => [(p[0] * -nz + p[2] * nx) / 4, (p[0] * nx + p[2] * nz) / 4 * 1.05];
    B.tri(a, b, c, col, 0, 0, [0, 1, 0], [uvp(a), uvp(b), uvp(c)]);
  };
  for (let i = 0; i < 4; i++) {
    const P = corners[i], Q = corners[(i + 1) % 4];
    const rp = near(P), rq = near(Q);
    if (rp === rq) add(v(P, h), v(Q, h), v(rp, top));
    else { add(v(P, h), v(Q, h), v(rq, top)); add(v(P, h), v(rq, top), v(rp, top)); }
  }
  return top;
}

function findSpot(pts, r, rnd, c) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let best = null, bd = -1;
  for (let i = 0; i < 60; i++) {
    const p = i === 0 && c ? c : [x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0)];
    if (!pointIn(p, pts)) continue;
    const d = edgeDist(p, pts);
    if (d > r + 1.2) return p;
    if (d > bd) { bd = d; best = p; }
  }
  return bd > r * 0.7 ? best : null;
}

const hexMix = (a, b, t) => "#" + C(a).clone().lerp(C(b), t).getHexString();
const CLOTHES = ["#d23a3a", "#2f62b8", "#f2c230", "#ffffff", "#3a9a55", "#e07a2e", "#7a3fa0", "#1d1f24", "#e86aa8", "#5fb6d8"];

/**
 * Detail geometry for one campus building.
 * Returns { detail: BufferGeometry, roof: BufferGeometry|null, roofKind: "flat"|"tile"|null }.
 */
export function buildingDetail(b, h, st, { lite = false, rnd, roads = [], porticos = [], entrance = null } = {}) {
  const pts = cleanPoly(b.pts);
  const E = edgeList(pts);
  const D = new Builder(4);
  const R = lite ? D : new Builder(12);
  const L = winLayout(st);
  const brickish = st.mat === "brick";
  const levels = b.levels;
  const sarabhai = b.id === "R1" || b.id === "R2";
  const hostel = b.cat === "hostel" && !sarabhai;
  const pitched = b.roof === "red" && pts.length === 4;
  const wallC = st.wall, bandC = st.band;
  const parC = b.id === "B1" ? "#9b5846" : brickish ? bandC : st.mat === "stone" ? hexMix(wallC, "#000000", 0.1) : wallC;
  const copeC = hexMix(bandC, "#ffffff", 0.35);
  const plinthC = st.mat === "stone" ? "#5a4b42" : "#8c857a";
  const pilC = st.piers || (brickish ? hexMix(wallC, "#3a1a10", 0.15) : bandC);

  // ---- plinth ----
  const pl = offsetPoly(pts, 0.14);
  ringWall(D, pl, 0, 0.55, plinthC);
  ringCap(D, pts, pl, 0.55, hexMix(plinthC, "#ffffff", 0.25));

  // ---- floor slab bands (projecting edge of each floor slab) ----
  if (!lite) {
    const bo = offsetPoly(pts, 0.07);
    for (let k = 1; k < levels; k++) {
      const y = k * FLOOR;
      ringWall(D, bo, y, y + L.bandH, bandC);
      ringCap(D, pts, bo, y + L.bandH, hexMix(bandC, "#ffffff", 0.2));
      ringCap(D, pts, bo, y, hexMix(bandC, "#000000", 0.3), false);
    }
  }

  // ---- corner pilasters / stone quoins at square convex corners ----
  if (!lite) {
    for (let k = 0; k < E.length; k++) {
      const e1 = E[(k - 1 + E.length) % E.length], e2 = E[k];
      if (e1.len < 3 || e2.len < 3) continue;
      const cross = e1.tx * e2.ty - e1.ty * e2.tx, dot = e1.tx * e2.tx + e1.ty * e2.ty;
      if (cross < 0.94 || Math.abs(dot) > 0.35) continue; // convex, roughly square
      const P = e2.a;
      const top = pitched ? h : h + 1.05;
      if (st.quoins) {
        for (let y = 0.6, i = 0; y < top - 0.3; y += 0.4, i++) {
          const big = i % 2 === 0, w = big ? 1.0 : 0.7;
          const cx = P[0] + (e1.nx + e2.nx) * (0.06 - w / 2), cy = P[1] + (e1.ny + e2.ny) * (0.06 - w / 2);
          D.prim("box", [cx, y + 0.18, -cy], w, 0.36, w, e2.rot, hexMix(wallC, "#d8c8b8", 0.35 + (i % 3) * 0.05));
        }
      } else {
        const w = 0.8, o = 0.1;
        const cx = P[0] + (e1.nx + e2.nx) * (o - w / 2), cy = P[1] + (e1.ny + e2.ny) * (o - w / 2);
        D.prim("box", [cx, (0.55 + top) / 2, -cy], w, top - 0.55, w, e2.rot, pilC);
      }
    }
  }

  // ---- roof ----
  let roofKind = null;
  if (pitched) {
    const ov = offsetPoly(pts, 0.7);
    roofKind = lite ? null : "tile";
    const shallowRoof = b.id === "VASTU" || b.id === "VA2";
    hipRoof(R, ov, h - 0.15, lite ? "#a8472f" : "#b5553a", shallowRoof ? 0.15 : 0.32);
    polyCap(D, ov, h - 0.15, copeC, false);
    ringWall(D, ov, h - 0.4, h - 0.15, copeC);
    ringCap(D, ov, offsetPoly(pts, 0.6), h - 0.4, copeC, false);
  } else {
    roofKind = lite ? null : "flat";
    const roofC = b.roof === "red" ? "#a8472f" : st.roof;
    polyCap(R, pts, h + 0.02, roofC, true, lite ? 0 : 12);
    // parapet with coping
    const pin = offsetPoly(pts, -0.22), cOut = offsetPoly(pts, 0.06), cIn = offsetPoly(pts, -0.28);
    ringWall(D, pts, h, h + 0.95, parC);
    ringWall(D, pin, h, h + 0.95, hexMix(parC, "#000000", 0.08), true);
    ringWall(D, cOut, h + 0.95, h + 1.08, copeC);
    ringWall(D, cIn, h + 0.95, h + 1.08, copeC, true);
    ringCap(D, cIn, cOut, h + 1.08, copeC);
    ringCap(D, pts, cOut, h + 0.95, hexMix(copeC, "#000000", 0.3), false);
  }

  // ---- stair room (mumty) with black Sintex water tanks ----
  const longest = E.reduce((m, e) => (e.len > m.len ? e : m), E[0]);
  const area = Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  const roofY = pitched ? null : h;
  const taken = [];
  if (roofY != null && b.id !== "AUD") {
    const spot = findSpot(pts, 3.2, rnd, b.c);
    if (spot) {
      taken.push([spot, 4]);
      const rot = longest.rot, ca = Math.cos(rot), sa = Math.sin(rot);
      const mw = 4.4, md = 3.4, mh = 3.0;
      D.prim("box", [spot[0], roofY + mh / 2, -spot[1]], mw, mh, md, rot, parC);
      D.prim("box", [spot[0], roofY + mh + 0.06, -spot[1]], mw + 0.3, 0.12, md + 0.3, rot, copeC);
      // door on the long side, with a bulb above it
      const dx = spot[0] + ca * 0.8, dy = spot[1] + sa * 0.8;
      const ox = sa * (md / 2 + 0.03), oy = -ca * (md / 2 + 0.03); // outward of the long side (right-hand normal)
      D.prim("box", [dx + ox, roofY + 1.05, -(dy + oy)], 1.0, 2.1, 0.06, rot, "#3a3f46", 0.3);
      D.prim("box", [dx + ox * 1.05, roofY + 2.35, -(dy + oy * 1.05)], 0.25, 0.12, 0.12, rot, "#fff1cc", 0, 1.0);
      // tanks on the mumty roof
      const nT = 2 + ((rnd() * 2) | 0);
      for (let i = 0; i < nT; i++) {
        const t = (i - (nT - 1) / 2) * 1.35;
        const x = spot[0] + ca * t, y = spot[1] + sa * t;
        D.prim(lite ? "cyl8" : "cyl12", [x, roofY + mh + 0.12 + 0.7, -y], 1.15, 1.4, 1.15, 0, "#1b1c1f", 0.25);
        D.prim("cyl8", [x, roofY + mh + 0.12 + 1.45, -y], 0.42, 0.12, 0.42, 0, "#2a2b2f", 0.25);
      }
    }
    if (!lite) {
      // a second tank stand on large roofs, and a few AC condensers
      if (area > 1200) {
        const s2 = findSpot(pts, 2.2, rnd);
        if (s2 && (!spot || Math.hypot(s2[0] - spot[0], s2[1] - spot[1]) > 7)) {
          taken.push([s2, 3]);
          const rot = longest.rot, ca = Math.cos(rot), sa = Math.sin(rot);
          D.prim("box", [s2[0], roofY + 1.0, -s2[1]], 3.6, 0.15, 1.8, rot, "#5b5e63", 0.5);
          for (const [u, v] of [[-1.6, -0.75], [1.6, -0.75], [-1.6, 0.75], [1.6, 0.75]]) D.prim("box", [s2[0] + ca * u + sa * v, roofY + 0.5, -(s2[1] + sa * u - ca * v)], 0.1, 1.0, 0.1, rot, "#4b4e53", 0.5);
          for (const u of [-0.9, 0.9]) {
            D.prim("cyl12", [s2[0] + ca * u, roofY + 1.08 + 0.7, -(s2[1] + sa * u)], 1.25, 1.4, 1.25, 0, "#1b1c1f", 0.25);
            D.prim("cyl8", [s2[0] + ca * u, roofY + 1.08 + 1.45, -(s2[1] + sa * u)], 0.45, 0.12, 0.45, 0, "#2a2b2f", 0.25);
          }
        }
      }
      const nAC = 1 + ((rnd() * 3) | 0);
      for (let i = 0; i < nAC; i++) {
        const s = findSpot(pts, 1.4, rnd);
        if (!s || taken.some(([p, r]) => Math.hypot(s[0] - p[0], s[1] - p[1]) < r + 1.5)) continue;
        taken.push([s, 1.5]);
        D.prim("box", [s[0], roofY + 0.55, -s[1]], 1.8, 1.1, 1.1, longest.rot, "#c9ccd0", 0.3);
        D.prim("cyl12", [s[0], roofY + 1.11, -s[1]], 0.8, 0.04, 0.8, 0, "#2e3236", 0.2);
      }
      // solar panel rows tilted to the south
      if (b.solar) {
        let n = 0;
        const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
        for (let y = Math.min(...ys) + 3; y < Math.max(...ys) - 2 && n < 48; y += 3.2) {
          for (let x = Math.min(...xs) + 2.5; x < Math.max(...xs) - 2 && n < 48; x += 2.3) {
            const p = [x, y];
            if (!pointIn(p, pts) || edgeDist(p, pts) < 2.2 || taken.some(([q, r]) => Math.hypot(x - q[0], y - q[1]) < r + 1.5)) continue;
            D.prim("box", [x, roofY + 0.75, -y], 2.1, 0.06, 1.2, 0, "#1e2d48", 0.9, 0, 0.38);
            D.prim("box", [x, roofY + 0.38, -(y + 0.4)], 1.9, 0.75, 0.06, 0, "#8a8f96", 0.4);
            n++;
          }
        }
      }
    }
  }

  if (b.id === "AUD") {
    // Open-sided rooftop dining shelter, cinematic tour frames 145–151.
    const [x,north] = b.c, z = -north, floor = h+0.15, steel = "#414649";
    for (const dx of [-6,0,6]) for (const dz of [-3.5,3.5])
      D.prim("box",[x+dx,floor+1.7,z+dz],0.14,3.4,0.14,0,steel);
    D.prim("box",[x,floor+3.47,z],13.2,0.17,8.1,0,"#777e7c");
    for (const dx of [-4,0,4]) {
      D.prim("cyl12",[x+dx,floor+0.83,z],1.4,0.09,1.4,0,"#998a72");
      D.prim("cyl8",[x+dx,floor+0.4,z],0.12,0.8,0.12,0,steel);
    }
  }

  // ---- which edge is the front? (nearest a road) ----
  let front = null, fd = Infinity;
  for (const e of E) {
    if (e.len < 10) continue;
    const mx = e.a[0] + e.tx * e.len / 2 + e.nx * 8, my = e.a[1] + e.ty * e.len / 2 + e.ny * 8;
    if (pointIn([mx, my], pts)) continue;
    let d = Infinity;
    for (const r of roads) for (let i = 0; i < r.length - 1; i++) d = Math.min(d, segDist(mx, my, r[i][0], r[i][1], r[i + 1][0], r[i + 1][1]));
    d -= e.len * 0.15; // prefer long edges
    if (entrance) d = segDist(...entrance, ...e.a, ...e.b);
    if (d < fd) { fd = d; front = e; }
  }

  // Aerials show groups of wings sharing a finish. Keep each traced outline
  // (several Raman footprints already contain the setbacks).
  const steppedHostel = /^H[0-9]+$/.test(b.id);
  if (steppedHostel) {
    const e = longest, width = Math.min(3.5, e.len * 0.22);
    // Pale projecting stair bay and small landing windows, cinematic frames 073–085.
    ebox(D, e, e.len / 2, 0.16, h / 2, width, h, 0.34, "#e1d9c8");
    for (let f = 0; f < levels; f++)
      ebox(D, e, e.len / 2, 0.35, (f + 0.56) * FLOOR, width * 0.39, 0.95, 0.04, "#52534d", 0.4);
  }
  const girlsResidence = b.id === "KAS1" || b.id === "SAR";
  const hasHostelCourt = ["H1","H6","KAS1","SAR"].includes(b.id);
  const entryEdge = hasHostelCourt ? (front || longest) : null;
  // ---- hostel corridors / balconies ----
  const corridorEdges = new Set();
  if (hostel && (!lite || steppedHostel || girlsResidence)) {
    const corr = E.filter((e) => e.nb >= 3).sort((p, q) => q.len - p.len)[0];
    for (const e of E) {
      if (e.nb < 3 || (lite && e !== corr && e !== entryEdge)) continue;
      const isCorr = e === corr;
      if (isCorr) corridorEdges.add(e);
      const baseDepth = isCorr ? 1.7 : 1.05;
      const pc = hexMix(bandC, "#ffffff", 0.15);
      const balC = brickish ? bandC : wallC;
      for (let f = isCorr ? 0 : 1; f < levels; f++) {
        const dep = baseDepth + (steppedHostel ? 0.19 * (levels - f - 1) : 0);
        const y = f * FLOOR + 0.02;
        if (isCorr) {
          if (f > 0) {
            ebox(D, e, e.len / 2, dep / 2, y + 0.09, e.len - 0.3, 0.2, dep, pc);                     // slab
            ebox(D, e, e.len / 2, dep - 0.06, y + 0.2 + 0.48, e.len - 0.3, 0.96, 0.12, balC);     // parapet wall
            ebox(D, e, e.len / 2, dep - 0.06, y + 1.2, e.len - 0.3, 0.06, 0.18, copeC);            // its coping
          }
          for (let j = 0; j <= e.nb; j++) {                                                       // columns
            const s = Math.min(e.len - 0.25, Math.max(0.25, j * e.bw));
            ebox(D, e, s, dep - 0.2, y + FLOOR / 2, 0.32, FLOOR, 0.32, pilC);
          }
          for (let j = 0; j < e.nb; j++) {
            const s = (j + 0.5) * e.bw;
            if (f > 0 && rnd() < 0.3) for (let k = 0, n = 1 + ((rnd() * 3) | 0); k < n; k++) { // washing on the parapet
              const cw = 0.35 + rnd() * 0.35, ch = 0.45 + rnd() * 0.4;
              ebox(D, e, s + (k - n / 2) * 0.75 + rnd() * 0.2, dep + 0.03, y + 1.22 - ch / 2, cw, ch, 0.03, CLOTHES[(rnd() * CLOTHES.length) | 0]);
            }
            if (rnd() < 0.35) ebox(D, e, s, 0.25, (f + 1) * FLOOR - 0.06, 0.7, 0.06, 0.14, "#fff4d8", 0, 1.0); // tube light
          }
          if (f === levels - 1) ebox(D, e, e.len / 2, dep / 2, h - 0.12, e.len - 0.1, 0.24, dep + 0.15, pc); // top canopy
        } else {
          for (let j = 0; j < e.nb; j++) {
            // The courtyard balconies stack in vertical bays in frames 073–085.
            if (j % 2 !== (steppedHostel || girlsResidence ? 0 : f % 2)) continue;
            const s = (j + 0.5) * e.bw, bw = e.bw - 0.5;
            ebox(D, e, s, dep / 2, y + 0.08, bw, 0.16, dep, pc);
            const openRail = steppedHostel || b.id === "SAR";
            const parapet = openRail ? 0.45 : 0.9;
            ebox(D, e, s, dep - 0.05, y + 0.16 + parapet/2, bw, parapet, 0.1, balC);
            if (openRail) {
              for (const t of [-0.45,0,0.45])
                ebox(D,e,s+t*bw,dep-0.05,y+0.86,0.05,0.52,0.05,"#606765");
              ebox(D,e,s,dep-0.05,y+0.85,bw,0.04,0.05,"#777d76");
            }
            ebox(D, e, s, dep - 0.02, y + 0.3, bw + 0.02, 0.14, 0.1, bandC);
            for (const sd of [-1, 1]) ebox(D, e, s + sd * (bw / 2 - 0.05), dep / 2, y + 0.16 + 0.45, 0.1, 0.9, dep, balC);
            ebox(D, e, s, dep - 0.05, y + 1.1, bw + 0.04, 0.05, 0.14, "#3b3f45", 0.6);
            if (rnd() < 0.35) {
              const cw = 0.4 + rnd() * 0.3, ch = 0.5 + rnd() * 0.35;
              ebox(D, e, s + (rnd() - 0.5) * (bw - cw), dep + 0.02, y + 1.12 - ch / 2, cw, ch, 0.03, CLOTHES[(rnd() * CLOTHES.length) | 0]);
            }
          }
        }
      }
    }
  }

  // ---- chajjas (sun shades) over windows, AC units, rain-water pipes ----
  if (!lite) {
    for (const e of E) {
      if (!e.nb) continue;
      const corr = corridorEdges.has(e);
      const ww = L.w * (e.bw / BAY);
      for (let f = 0; f < levels; f++) {
        for (let j = 0; j < e.nb; j++) {
          const s = (j + 0.5) * e.bw;
          if (st.chajja && !corr && !(hostel && e.nb >= 3 && f > 0 && j % 2 === f % 2)) {
            ebox(D, e, s, 0.27, f * FLOOR + L.y1 + 0.16, ww + 0.45, 0.08, 0.55, copeC);
          }
          if (!corr && st.mat !== "stone" && rnd() < (hostel ? 0.06 : 0.1)) { // split-AC outdoor unit under a window
            const ax = s + ww / 2 - 0.2, ay = f * FLOOR + L.y0 - 0.5;
            if (ay > 0.8) {
              ebox(D, e, ax, 0.2, ay, 0.82, 0.58, 0.3, "#e4e5e1");
              ebox(D, e, ax - 0.1, 0.36, ay, 0.42, 0.42, 0.02, "#45494e");
            }
          }
        }
      }
      if (e.nb >= 4 && !corr) for (let j = 2; j < e.nb; j += 4) { // down pipes between bays
        const s = j * e.bw;
        const top = pitched ? h - 0.45 : h + 0.7;
        ebox(D, e, s, 0.12, (0.55 + top) / 2, 0.12, top - 0.55, 0.12, "#6a6c6d");
        ebox(D, e, s, 0.15, top - 0.1, 0.3, 0.3, 0.22, "#6a6c6d");
      }
    }
  }

  // ---- entrance porch: canopy on two columns, steps, glass door with a lit lobby ----
  let nameplate = null;
  // Tour frames 028, 031 and 067 identify the buildings by their signage.
  // Each assembly uses local edge coordinates and the building's own footprint.
  if (front && ["VA2", "VASTU", "MESS", "FRK"].includes(b.id)) {
    const e = front, mid = e.len / 2;
    const width = Math.min(e.len * 0.64, 11);
    if (b.id === "FRK") {
      const w = Math.min(3.8, e.len * 0.68);
      ebox(D,e,mid,0.17,1.55,w,1.2,0.36,"#39413a");
      ebox(D,e,mid,0.45,0.98,w+0.25,0.13,0.85,"#bcad91");
      ebox(D,e,mid,0.46,2.32,w+0.42,0.16,1.00,"#865447");
    } else {
      const isMess = b.id === "MESS", isArch = b.id === "VASTU";
      const depth = isMess ? 1.8 : 2.3;
      const beam = isMess ? 5.3 : 4.3;
      const brick = isMess ? "#984a34" : "#985641";
      for (const side of [-1, 1])
        ebox(D,e,mid + side*(width/2-0.45),depth-0.36,beam/2,0.9,beam,0.78,isMess ? brick : "#e6dec8");
      ebox(D,e,mid,depth/2,beam,width,1.12,depth,brick);
      nameplate = {p:EP(e,mid,depth+0.015,beam),rot:e.rot,color:"#eee7d8",
                   text:isMess ? "ANNAPURNA" : isArch ? "VASTU" : "CHARAK"};
      if (isMess) {
        // Brick stair tower and clipped planting beside the entrance (hostel annexure, p. 3).
        for (const side of [-1,1]) {
          ebox(D,e,mid+side*(width/2-0.45),0.49,h/2,1.05,h+0.65,1.02,brick);
          const garden = mid + side * (width/2 + 3);
          D.prim("cyl16",EP(e,garden,1.65,0.14),5.1,0.28,2.4,e.rot,"#cfc7b6");
          D.prim("cyl16",EP(e,garden,1.65,0.30),4.87,0.10,2.20,e.rot,"#788643");
          for (let j=-1;j<=1;j++)
            D.prim("ico",EP(e,garden+j*1.32,1.65,0.67),1.45,0.80,1.02,e.rot,"#476b37");
        }
      } else {
        // Potted palms and a pale continuous sill outside the studios (tour frames 028–031).
        for (const side of [-1,1]) for (const k of [0,1]) {
          const pos = mid + side * (width/2 + 0.65 + k*1.02);
          D.prim("cyl12",EP(e,pos,1.23,0.36),0.63,0.72,0.63,0,"#346948");
          D.prim("cyl12",EP(e,pos,1.23,0.70),0.68,0.08,0.68,0,"#b29546");
          for(let j=0;j<7;j++) {
            const a=j*2.4;
            const base=EP(e,pos,1.23,0.73), tip=[base[0]+Math.cos(a)*0.69,1.62,base[2]+Math.sin(a)*0.69];
            const l=[base[0]+Math.cos(a)*0.42-Math.sin(a)*0.12,1.40,base[2]+Math.sin(a)*0.42+Math.cos(a)*0.12];
            const r=[l[0]+Math.sin(a)*0.24,l[1],l[2]-Math.cos(a)*0.24];
            D.quad(base,l,tip,r,j%2 ? "#678142" : "#456d40",0,0,[0,1,0]);
          }
        }
      }
      // The two academic blocks have tall stairwell glazing. VASTU's
      // distinctive turquoise window turns the corner and has an arched head.
      if (!isMess) {
        const glazed = isArch ? [e, E[(E.indexOf(e)+1)%E.length]] : [e];
        for (const face of glazed) {
          const w = isArch ? Math.min(9, face.len * 0.33) : Math.min(4, face.len * 0.19);
          const half = w / 2;
          const center = face === e ? face.len-w*0.75 : w*0.75;
          const sill = isArch ? h * 0.43 : 0.62;
          const spring = h - (isArch ? half + 0.65 : 0.8);
          const glass = isArch ? "#598889" : "#5c7478";
          ebox(D,face,center,0.19,(sill+spring)/2,w,spring-sill,0.42,glass,0.78);
          if (isArch) for (let k=0;k<16;k++) {
            const arc = n => EP(face,center+half*Math.cos(n*Math.PI/16),0.41,spring+half*Math.sin(n*Math.PI/16));
            D.tri(EP(face,center,0.41,spring),arc(k),arc(k+1),glass,0.78,0,out3(face));
          }
          if (isArch) {
            // Cream arch trim and the projecting sill visible around both glass faces.
            for (let k=0;k<16;k++) {
              const rim=(j,r)=>EP(face,center+r*Math.cos(j*Math.PI/16),0.44,spring+r*Math.sin(j*Math.PI/16));
              D.quad(rim(k,half),rim(k+1,half),rim(k+1,half+0.16),rim(k,half+0.16),"#dfd8c3",0,0,out3(face));
            }
            ebox(D,face,center,0.28,sill-0.10,w+0.55,0.20,0.63,"#e3dac3");
          }
          for (let k=-2;k<=2;k++) {
            const dx=k*w/6, top=spring+(isArch ? Math.sqrt(half*half-dx*dx) : 0);
            ebox(D,face,center+dx,0.43,(sill+top)/2,0.055,top-sill,0.045,"#b6b4a2");
          }
          for(let y=sill+1.45;y<spring;y+=1.45)
            ebox(D,face,center,0.43,y,w,0.055,0.045,"#b6b4a2");
        }
      }
    }
  } else if (front && b.id === "VED") {
    // Cinematic tour frame 025: ribbon glazing over a deep cream fascia,
    // square arcade piers, a brick landing and stainless-steel guard rails.
    const e = front, mid = e.len / 2, width = e.len - 1, dep = 3.1;
    const span = width / 3;
    for (let j = 0; j < 4; j++)
      ebox(D,e,mid-width/2+j*span,dep-0.4,1.8,0.7,3.6,0.7,"#e5d8bb");
    ebox(D,e,mid,dep/2,3.85,width+0.7,1.05,dep,"#efdfc1");
    nameplate = { p: EP(e,mid,dep+0.012,3.85), rot:e.rot };
    const deck = Math.min(13,width*0.65);
    ebox(D,e,mid,dep+0.32,0.32,deck,0.64,1.5,"#9d5949");
    ebox(D,e,mid,dep+0.32,0.65,deck+0.08,0.08,1.55,"#c5b9a6");
    for (let i=0;i<=6;i++)
      ebox(D,e,mid+deck*(i/6-0.5),dep+1.02,1.13,0.055,0.95,0.055,"#c2c4bd",0.7);
    for (const y of [0.96,1.23,1.59])
      ebox(D,e,mid,dep+1.02,y,deck,0.05,0.05,"#c2c4bd",0.7);
    for (let f=1;f<levels;f++) for(let j=0;j<3;j++) {
      const s=mid+span*(j-1), base=f*FLOOR, w=span*0.88;
      ebox(D,e,s,0.24,base+L.y1+0.10,w,0.20,0.52,"#efe2c9");
      ebox(D,e,s,0.09,base+L.y0-0.06,w,0.12,0.22,"#ddd2bd");
    }
  } else if (entryEdge) {
    const e = entryEdge, mid = e.len/2, width = Math.min(6,e.len*0.47);
    const rose = b.id === "H1", brick = girlsResidence;
    const accent = brick ? "#994f40" : rose ? "#c39182" : "#c6c1b2";
    const canopy = rose ? "cyl16" : "box";
    // Recessed lobby, canopy and continuous landing across the courtyard side.
    ebox(D,e,mid,0.27,1.62,width*0.65,2.84,0.57,"#364347",0.45);
    ebox(D,e,mid,0.585,1.62,0.07,2.84,0.06,"#bcc1b7");
    D.prim(canopy,EP(e,mid,0.95,3.38),width+0.55,0.34,3.6,e.rot,accent);
    for(const side of [-1,1])
      ebox(D,e,mid+side*width*0.38,1.89,1.72,0.28,3.28,0.28,"#e2dacf");
    ebox(D,e,mid,1.12,0.16,width+0.35,0.32,2.3,"#bdb7aa");
    ebox(D,e,mid,2.52,0.08,width+0.65,0.16,0.52,"#cfc8b9");
    // Confine paving and planted pockets to the apron immediately outside the lobby.
    ebox(D,e,mid,2.22,0.105,width+3,0.045,4.46,brick ? "#c5afa2" : "#b9b6a9");
    for(const side of [-1,1]) {
      const along = mid+side*(width/2+0.87);
      ebox(D,e,along,1.85,0.18,1.12,0.23,3.1,"#d2c9bb");
      ebox(D,e,along,1.85,0.31,0.97,0.04,2.9,"#737d50");
      for(const offset of [1.0,2.6])
        D.prim("ico",EP(e,along,offset,0.73),0.89,0.96,0.89,e.rot,"#516c40");
    }
    if (b.id === "KAS1") {
      // DIT view book, p. 6: white lettering on brick beside a dark vertical section.
      const stripe = Math.min(width*0.62,e.len*0.12);
      ebox(D,e,mid-stripe,0.35,h/2,0.86,h,0.74,"#555954");
      ebox(D,e,mid,0.46,h*0.72,Math.min(6,e.len*0.55),1.52,0.96,"#984e3e");
      nameplate={p:EP(e,mid,0.96,h*0.72),rot:e.rot,text:"KASTURBA",color:"#f6f0df"};
    }
  } else if (front && !(hostel && corridorEdges.has(front))) {
    const e = front;
    const mid = [e.a[0] + e.tx * e.len / 2, e.a[1] + e.ty * e.len / 2];
    const nearPortico = porticos.some((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1]) < 30);
    if (!nearPortico) {
      const j = e.nb ? Math.floor(e.nb / 2) : 0;
      const s = e.nb ? (j + 0.5) * e.bw : e.len / 2;
      const pw = Math.min(hostel ? 6 : 8.5, e.len * 0.6), dep = hostel ? 3.2 : 4.2, ch = hostel ? 3.2 : 3.9;
      const stoneC = "#b9b2a6";
      ebox(D, e, s, dep / 2, 0.28, pw, 0.56, dep, stoneC);                           // podium
      ebox(D, e, s, dep + 0.2, 0.19, pw, 0.38, 0.4, stoneC);                         // steps
      ebox(D, e, s, dep + 0.6, 0.1, pw, 0.2, 0.4, stoneC);
      ebox(D, e, s, dep / 2 + 0.1, ch + 0.2, pw + 0.4, 0.4, dep + 0.2, copeC);        // canopy slab
      ebox(D, e, s, dep + 0.21, ch + 0.2, pw + 0.4, 0.42, 0.02, bandC);              // fascia
      ebox(D, e, s, dep / 2, ch - 0.02, 0.6, 0.04, 0.6, "#fff4dc", 0, 1.0);          // ceiling lamp
      for (const sd of [-1, 1]) {
        const p = EP(e, s + sd * (pw / 2 - 0.35), dep - 0.35, (ch + 0.56) / 2);
        D.prim(lite ? "cyl8" : "cyl12", p, 0.5, ch - 0.56, 0.5, 0, st.piers || copeC);
      }
      const dw = Math.min(2.6, e.bw - 0.4);
      ebox(D, e, s, 0.04, 0.56 + 1.25, dw + 0.24, 2.5 + 0.12, 0.06, "#d8d8d4", 0.3);  // door frame
      ebox(D, e, s, 0.08, 0.56 + 1.2, dw, 2.4, 0.04, "#26313c", 0.9, 0.55);          // glass door, lobby glows at night
      if (!lite) {
        // Divide the single sheet into two door leaves and a fixed transom above.
        ebox(D, e, s, 0.115, 1.63, 0.055, 2.14, 0.045, "#8e9699", 0.55);
        ebox(D, e, s, 0.115, 2.69, dw, 0.065, 0.045, "#879195", 0.55);
        for (const side of [-1, 1]) {
          ebox(D, e, s + side * 0.14, 0.18, 1.59, 0.038, 0.46, 0.055, "#c8c6bd", 0.7);
        }
        // Fine nosings make individual treads legible on the approach.
        for (const [offset, height] of [[dep - 0.025, 0.56], [dep + 0.375, 0.38], [dep + 0.775, 0.20]]) {
          ebox(D, e, s, offset, height + 0.005, pw - 0.12, 0.01, 0.045, "#dfd6c4");
        }
      }
    }
  }

  if (sarabhai && front) {
    const face = front, mid = face.len/2, bay = Math.min(6, face.len*0.55);
    ebox(D,face,mid,0.18,h/2,bay,h,0.4,"#975642");
    for(let floor=1;floor<levels;floor++) {
      const y=(floor+0.51)*FLOOR;
      ebox(D,face,mid,0.40,y,bay*0.68,1.22,0.10,"#597075",0.65);
      for(const k of [-1,0,1]) ebox(D,face,mid+k*bay*0.17,0.47,y,0.055,1.22,0.045,"#dfd6c3");
    }
    if(b.id==="R2") nameplate={p:EP(face,mid,0.43,3.64),rot:face.rot,text:"SARABHAI",color:"#f1e8cf"};
  }
  if (b.id === "B1") {
    // Frame 034 shows the name on the brick parapet nearest the skywalk.
    const e = longest;
    nameplate = { p: EP(e, Math.min(5, e.len / 2), 0.08, h + 0.52),
      rot: e.rot, text: "VISVESVARAYA", color: "#eee4cc" };
    for (const face of E) {
      // Low cream cornice under the long brick parapet in cinematic frame 034.
      ebox(D,face,face.len/2,0.19,h-0.12,face.len,0.22,0.62,"#e8d9bd");
      for (let j=1; j<face.nb; j++)
        ebox(D,face,j*face.bw,0.25,h/2,0.96,h,0.52,"#9f604a");
    }
  }
  if (st.grid) {
    // Project the cream frame slightly from the brickwork so it reads in
    // oblique views of the hostel wings, including lightweight rendering.
    for (const face of E) {
      for (let j=0; j<face.nb; j+=2)
        ebox(D,face,Math.max(0.14,j*face.bw),0.09,h/2,0.25,h,0.19,bandC);
    }
  }

  return { entryEdge, nameplate, detail: D.build(), roof: lite || R.empty ? null : R.build(), roofKind };
}
