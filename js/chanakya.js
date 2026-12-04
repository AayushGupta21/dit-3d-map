// Chanakya Block: the DIT University front block on the flag lawn, modelled after a photo from the lawn.
// Full-height dark brick piers between recessed cream bays (three rows of dark glass), cream spandrel bands and parapet,
// a lower brick corner tower with a tall glass strip and "CHANAKYA" lettering, and a central entrance portico:
// black slatted columns, a cream "DIT UNIVERSITY" fascia over a dark recessed entrance.
// Draw calls: facade (walls + piers + tower + sign, one atlas material), detail (vertex coloured), flat roof.
import * as THREE from "three";
import { CHK, makeChanakyaFacade } from "./textures.js?v=1796158332";
import { Builder, cleanPoly, edgeList, offsetPoly } from "./buildingdetail.js?v=1796158332";

export const isChanakya = (b) => b.id === "B3" || /chanakya/i.test(b.name || "");

const PIER_W = 1.5, PIER_D = 0.45, PIER_UP = 0.3;           // brick piers: width, projection, rise above the parapet
const TOWER_P = 0.7, TOWER_D = 7.0;                          // corner tower: projection past both faces, depth back
const PORT_D = 4.2;                                          // portico depth
const S3 = (p, y) => [p[0], y, -p[1]];
const EP = (e, s, o, y) => [e.a[0] + e.tx * s + e.nx * o, y, -(e.a[1] + e.ty * s + e.ny * o)];
const NRM = (e, k = 1) => [e.nx * k, 0, -e.ny * k];
const TAN = (e, k = 1) => [e.tx * k, 0, -e.ty * k];

/** Non-indexed geometry for the facade atlas: quads with explicit atlas UVs (metres -> uv). */
class AtlasGeo {
  constructor(tint) { this.p = []; this.n = []; this.u = []; this.c = []; this.t = tint; }
  /** P = 4 scene points (bottom-left, bottom-right, top-right, top-left as seen from outside), uv rect in atlas metres. */
  quad(P, [x0, y0, x1, y1], want) {
    const U = (x) => x / CHK.AW, V = (y) => y / CHK.AH;
    const uv = [[U(x0), V(y0)], [U(x1), V(y0)], [U(x1), V(y1)], [U(x0), V(y1)]];
    const [a, b, c] = P;
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n) || 1; n = n.map((v) => v / l);
    let order = [0, 1, 2, 0, 2, 3];
    if (want && n[0] * want[0] + n[1] * want[1] + n[2] * want[2] < 0) { n = n.map((v) => -v); order = [0, 2, 1, 0, 3, 2]; }
    for (const i of order) { this.p.push(...P[i]); this.n.push(...n); this.u.push(...uv[i]); this.c.push(this.t.r, this.t.g, this.t.b); }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}

function ringWall(B, poly, y0, y1, col, inward = false) {
  for (const e of edgeList(poly)) B.quad(S3(e.a, y0), S3(e.b, y0), S3(e.b, y1), S3(e.a, y1), col, 0, 0, NRM(e, inward ? -1 : 1));
}
function ringCap(B, inner, outer, y, col, up = true) {
  for (let i = 0; i < inner.length; i++) {
    const j = (i + 1) % inner.length;
    B.quad(S3(inner[i], y), S3(inner[j], y), S3(outer[j], y), S3(outer[i], y), col, 0, 0, [0, up ? 1 : -1, 0]);
  }
}
function polyCap(B, poly, y, col, uvTile = 0) {
  const tris = THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p[0], p[1])), []);
  for (const [i, j, k] of tris) {
    const uvs = uvTile ? [poly[i], poly[j], poly[k]].map((p) => [p[0] / uvTile, -p[1] / uvTile]) : null;
    B.tri(S3(poly[i], y), S3(poly[j], y), S3(poly[k], y), col, 0, 0, [0, 1, 0], uvs);
  }
}

/** The footprint edge facing the lawn (or the longest edge). */
export function chanakyaFront(b, lawnC) {
  const E = edgeList(cleanPoly(b.pts));
  let best = null, bs = -Infinity;
  for (const e of E) {
    if (e.len < 8) continue;
    const mx = e.a[0] + e.tx * e.len / 2, my = e.a[1] + e.ty * e.len / 2;
    let sc = e.len * 0.01;
    if (lawnC) { const dx = lawnC[0] - mx, dy = lawnC[1] - my, d = Math.hypot(dx, dy) || 1; sc += (dx * e.nx + dy * e.ny) / d; }
    if (sc > bs) { bs = sc; best = e; }
  }
  return { E, front: best };
}

/**
 * Builds Chanakya's meshes. Returns { meshes, facadeMat, front } — the caller tags the meshes and adds them to the group.
 * The footprint walls (0..h, FrontSide, no holes) stay in the facade mesh; piers, tower and portico protrude from them.
 */
export function buildChanakya(b, h, { lite = false, anisotropy = 4, rnd = Math.random, lawnC = null, facadeOBC, detailMat }) {
  const { E, front } = chanakyaFront(b, lawnC);
  const tint = new THREE.Color(1, 1, 1);
  const A = new AtlasGeo(tint);
  const D = new Builder(4);
  const K = CHK;
  const fi = E.indexOf(front);
  const side = E[(fi - 1 + E.length) % E.length]; // edge that ends at the tower corner (front.a)
  const nbF = Math.max(1, front.nb), bwF = front.len / nbF;
  const TW = Math.max(3.5, Math.min(front.len * 0.3, 2 * bwF - PIER_W / 2 - 0.3)); // tower width from the corner along the front
  const top = h + PIER_UP;
  const creamC = "#ecd3a0", creamHi = "#f2e2bf", blackC = "#18191b";

  // brick faces: split into chunks no wider than the brick swatch, UVs 1:1 in metres
  const brickFace = (e, s0, s1, o, y0, y1, nrm) => { // face parallel to edge e at offset o
    for (let s = s0; s < s1 - 1e-3; s += 2.0) {
      const s2 = Math.min(s1, s + 2.0), w = s2 - s, bx = K.brickX + 0.15 + rnd() * Math.max(0, K.BR - 0.3 - w);
      A.quad([EP(e, s, o, y0), EP(e, s2, o, y0), EP(e, s2, o, y1), EP(e, s, o, y1)], [bx, y0, bx + w, y1], nrm);
    }
  };
  const brickSide = (e, s, o0, o1, y0, y1, nrm) => { // face across edge e (normal along the tangent) at s
    for (let o = o0; o < o1 - 1e-3; o += 2.0) {
      const o2 = Math.min(o1, o + 2.0), w = o2 - o, bx = K.brickX + 0.15 + rnd() * Math.max(0, K.BR - 0.3 - w);
      A.quad([EP(e, s, o, y0), EP(e, s, o2, y0), EP(e, s, o2, y1), EP(e, s, o, y1)], [bx, y0, bx + w, y1], nrm);
    }
  };
  const brickTop = (e, s0, s1, o0, o1, y) => {
    const bx = K.brickX + 0.2;
    A.quad([EP(e, s0, o0, y), EP(e, s1, o0, y), EP(e, s1, o1, y), EP(e, s0, o1, y)], [bx, 5, bx + Math.min(2, s1 - s0), 5 + Math.min(2, o1 - o0)], [0, 1, 0]);
  };
  const inTower = (e, s, r = 0) => (e === front && s < TW + r) || (e === side && s > e.len - TOWER_D - r);

  // ---- footprint walls: one quad per bay, each mapped to one of the atlas bay cells ----
  for (const e of E) {
    const nb = Math.max(1, e.nb), bw = e.len / nb;
    for (let j = 0; j < nb; j++) {
      const k = (rnd() * K.cells) | 0, hid = inTower(e, (j + 0.5) * bw);
      const [x0, x1] = hid ? [K.creamX + 0.1, K.AW - 0.1] : [k * K.cellW, (k + 1) * K.cellW]; // plain cream behind the tower
      A.quad([EP(e, j * bw, 0, 0), EP(e, (j + 1) * bw, 0, 0), EP(e, (j + 1) * bw, 0, h), EP(e, j * bw, 0, h)], [x0, 0, x1, h], NRM(e));
      // cream spandrel boxes between the piers
      if (!lite && !inTower(e, (j + 0.5) * bw, bw * 0.5)) {
        const s0 = j * bw + PIER_W / 2 - 0.05, s1 = (j + 1) * bw - PIER_W / 2 + 0.05, m = (s0 + s1) / 2;
        for (const [y0, y1] of [[K.win[1][1] + 0.07, K.win[2][0] - 0.07], [K.win[2][1] + 0.07, K.win[2][1] + 1.05]]) {
          D.prim("box", EP(e, m, 0.11, (y0 + y1) / 2), s1 - s0, y1 - y0, 0.22, e.rot, creamC);
          D.prim("box", EP(e, m, 0.12, y1 + 0.02), s1 - s0, 0.04, 0.24, e.rot, creamHi);
        }
      }
    }
  }

  // ---- brick piers: square corner columns and full-height piers at every bay line ----
  for (const e of E) {
    const nb = Math.max(1, e.nb), bw = e.len / nb;
    if (!(e === front)) { // corner column at this edge's start (the tower takes the front's start corner)
      const s0 = -PIER_D, s1 = PIER_W - PIER_D, o0 = -(PIER_W - PIER_D), o1 = PIER_D;
      brickFace(e, s0, s1, o1, 0, top, NRM(e));
      brickSide(e, s0, o0, o1, 0, top, TAN(e, -1));
      brickSide(e, s1, 0, o1, 0, top, TAN(e));
      brickFace(e, s0, 0, o0, 0, top, NRM(e, -1));
      brickTop(e, s0, s1, o0, o1, top);
    }
    for (let j = 1; j < nb; j++) {
      const s = j * bw;
      if (inTower(e, s, PIER_W / 2 + 0.2)) continue;
      const s0 = s - PIER_W / 2, s1 = s + PIER_W / 2;
      brickFace(e, s0, s1, PIER_D, 0, top, NRM(e));
      brickSide(e, s0, 0, PIER_D, 0, top, TAN(e, -1));
      brickSide(e, s1, 0, PIER_D, 0, top, TAN(e));
      brickTop(e, s0, s1, 0, PIER_D, top);
    }
  }

  // ---- corner tower (lower than the block, projects past both faces) ----
  const TH = K.towerTop;
  A.quad([EP(front, -TOWER_P, TOWER_P, 0), EP(front, TW, TOWER_P, 0), EP(front, TW, TOWER_P, TH), EP(front, -TOWER_P, TOWER_P, TH)], [K.towerX, 0, K.towerX + K.TW, TH], NRM(front));
  brickSide(front, -TOWER_P, -TOWER_D, TOWER_P, 0, TH, TAN(front, -1));
  brickSide(front, TW, 0, TOWER_P, 0, TH, TAN(front));
  D.prim("box", EP(front, (TW - TOWER_P) / 2, (TOWER_P - TOWER_D) / 2 + 0.03, TH + 0.08), TW + TOWER_P + 0.12, 0.16, TOWER_D + TOWER_P + 0.12, front.rot, creamHi);
  if (!lite) D.prim("box", EP(front, (TW - TOWER_P) / 2, TOWER_P + 0.05, TH - 0.05), TW + TOWER_P + 0.12, 0.1, 0.12, front.rot, creamC);

  // ---- plinth ----
  const pts = cleanPoly(b.pts);
  const pl = offsetPoly(pts, 0.12);
  ringWall(D, pl, 0, 0.45, "#8a7e72");
  ringCap(D, pts, pl, 0.45, "#a99d90");

  // Campus-tour aerials 001 and 038 show red roof fields between pale
  // transverse ribs, behind a light perimeter fascia. Interpolate the actual
  // four-corner footprint so the roof cannot drift outside the traced block.
  const pin = offsetPoly(pts, -0.24);
  const corners = [...pin.slice(fi), ...pin.slice(0, fi)];
  const at = (u, v, y) => {
    const [a,b,c,d] = corners;
    return [ (1-v)*((1-u)*a[0]+u*b[0])+v*((1-u)*d[0]+u*c[0]), y,
            -((1-v)*((1-u)*a[1]+u*b[1])+v*((1-u)*d[1]+u*c[1])) ];
  };
  const eave = h - 0.76, ridge = h - 0.18;
  const slopes = [[0,0.5,eave,ridge],[0.5,1,ridge,eave]];
  if (corners.length === 4) {
    for (const [v,w,lo,hi] of slopes) {
      D.quad(at(0,v,lo),at(1,v,lo),at(1,w,hi),at(0,w,hi),"#aa4437",0.15,0,[0,1,0]);
      for (let i=1; i<4; i++) {
        const u=i/4, r=0.004;
        D.quad(at(u-r,v,lo+0.07),at(u+r,v,lo+0.07),at(u+r,w,hi+0.07),at(u-r,w,hi+0.07),"#dfcfba",0,0,[0,1,0]);
      }
    }
  } else {
    polyCap(D, pin, eave, "#aa4437");
  }
  ringWall(D, pin, eave, h, "#a45643", true);
  ringCap(D, pin, offsetPoly(pts, 0.04), h, creamHi);

  // ---- entrance portico at the middle of the front ----
  const span = Math.max(3, Math.min(nbF - 3, Math.round(nbF * 0.55)));
  const ps0 = ((nbF - span) / 2 | 0) * bwF, ps1 = ps0 + span * bwF, pm = (ps0 + ps1) / 2, pw = ps1 - ps0;
  const colW = 1.3, colD = 1.1, colH = 7.45, fy0 = 4.8, fy1 = 7.2;
  for (const s of [ps0, ps1]) {
    ebox(D, front, s, PORT_D - colD / 2, colH / 2, colW, colH, colD, blackC, 0.35);
    if (!lite) for (let k = -3; k <= 3; k++) ebox(D, front, s + k * 0.17, PORT_D + 0.02, colH / 2, 0.06, colH - 0.1, 0.06, "#2c2d30", 0.4); // slats
    ebox(D, front, s, colD / 2 + 0.2, colH / 2, colW - 0.1, colH, PORT_D - colD, blackC, 0.35);                                           // side wall to the facade
  }
  const fs0 = ps0 + colW / 2, fs1 = ps1 - colW / 2, fw = fs1 - fs0;
  ebox(D, front, (fs0 + fs1) / 2, PORT_D / 2, (fy0 + fy1) / 2, fw, fy1 - fy0, PORT_D, creamC);                   // fascia box
  ebox(D, front, (fs0 + fs1) / 2, PORT_D / 2, fy1 + 0.04, fw + 0.06, 0.08, PORT_D + 0.06, creamHi);            // its top
  ebox(D, front, pm, PORT_D - 0.2, 4.55, pw, 0.5, 0.35, blackC, 0.3);                                            // black band under the fascia
  ebox(D, front, pm, PORT_D / 2, 4.25, pw, 0.1, PORT_D, "#2b2724");                                              // soffit
  for (let k = 0; k < 4; k++) for (const o of [1.3, PORT_D - 1.1]) ebox(D, front, ps0 + pw * (k + 0.5) / 4, o, 4.18, 0.5, 0.04, 0.5, "#fff1d6", 0, 1.0); // downlights
  ebox(D, front, pm, (PIER_D + 0.1) / 2, 2.38, pw - 1.4, 3.85, PIER_D + 0.1, "#14171b", 0.85, 0);               // dark recessed entrance (hides the piers)
  if (!lite) {
    for (const d of [-1.7, 0, 1.7]) ebox(D, front, pm + d, PIER_D + 0.12, 1.65, 1.5, 2.4, 0.04, "#2e3c47", 0.9, 0.3);    // glass doors
    ebox(D, front, pm, PIER_D + 0.12, 2.95, 5.2, 0.08, 0.06, "#9a9fa3", 0.6);
  }
  ebox(D, front, pm, (PORT_D + 0.4) / 2, 0.24, pw + 1.2, 0.48, PORT_D + 0.4, "#a59d92");                        // podium
  for (let k = 0; k < 3; k++) ebox(D, front, pm, PORT_D + 0.6 + k * 0.35, 0.08 * (3 - k), pw - 2.6 - k * 0.2, 0.16 * (3 - k), 0.4, k % 2 ? "#b3ab9f" : "#aaa296"); // front steps
  // fascia sign (atlas), centred on the "DIT UNIVERSITY" panel
  {
    const sw = Math.min(fw, K.FW), u0 = (K.FW - sw) / 2, o = PORT_D + 0.006;
    A.quad([EP(front, fs0, o, fy0), EP(front, fs1, o, fy0), EP(front, fs1, o, fy1), EP(front, fs0, o, fy1)], [u0, K.fasY, u0 + sw, K.fasY + K.FH], NRM(front));
  }
  // potted palms flanking the portico
  if (!lite) {
    for (const s of [ps0 - 1.4, ps1 + 1.4, ps0 + 1.6, ps1 - 1.6]) {
      const o = s > ps0 && s < ps1 ? PORT_D + 2.3 : PORT_D - 0.4;
      plant(D, EP(front, s, o, 0), 1.0, rnd);
    }
  }

  // ---- materials / meshes ----
  const f = makeChanakyaFacade(anisotropy, lite);
  const facadeMat = new THREE.MeshStandardMaterial({
    map: f.map, emissiveMap: f.emissiveMap, emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0,
    normalMap: f.normalMap, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.9, metalness: 0.02, vertexColors: true,
  });
  if (facadeOBC) facadeMat.onBeforeCompile = facadeOBC;
  const meshes = [];
  // A campus directory beside the entrance. Placement is approximate and arrows
  // are omitted because the photographed board's orientation has not been surveyed.
  const sw = 2.25, sh = 1.54, ss = ps1 + 2.7, off = PORT_D + 0.65;
  for (const dx of [-sw/2, sw/2]) D.prim("cyl8", EP(front, ss + dx, off, 1.12), 0.07, 2.24, 0.07, 0, "#9da6a7", 0.6);
  ebox(D, front, ss, off, 1.47, sw + 0.08, sh + 0.08, 0.10, "#798991", 0.5);
  const canvas = document.createElement("canvas");
  canvas.width = lite ? 512 : 1024; canvas.height = lite ? 352 : 704;
  const ctx = canvas.getContext("2d"); ctx.scale(canvas.width / 512, canvas.height / 352);
  ctx.fillStyle = "#f6f4eb"; ctx.fillRect(0, 0, 512, 352);
  ctx.fillStyle = "#18335a"; ctx.font = "bold 32px Georgia"; ctx.fillText("DIT UNIVERSITY", 20, 46);
  ctx.font = "14px sans-serif"; ctx.fillText("CAMPUS DIRECTORY", 22, 74);
  const rows = [["CHANAKYA", "Administration"], ["VIVEKANANDA", "Career services  /  Café"],
    ["VISHWAKARMA", "Applied & social sciences"], ["BOYS HOSTELS", "Sarabhai · Bose · Raman · Bhabha"]];
  rows.forEach(([name, use], i) => {
    const y = 98 + 58 * i;
    ctx.fillStyle = "#203e68"; ctx.fillRect(16, y, 185, 52);
    ctx.fillStyle = "#ffffff"; ctx.font = "bold 18px sans-serif"; ctx.fillText(name, 26, y + 33);
    ctx.fillStyle = "#243b53"; ctx.font = "17px sans-serif"; ctx.fillText(use, 216, y + 33, 280);
  });
  const directory = new THREE.CanvasTexture(canvas); directory.colorSpace = THREE.SRGBColorSpace;
  directory.anisotropy = anisotropy;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), new THREE.MeshStandardMaterial({map: directory, roughness: 0.8}));
  board.rotation.y = front.rot; board.position.fromArray(EP(front, ss, off + 0.055, 1.47));
  board.receiveShadow = true; meshes.push(board);
  const walls = new THREE.Mesh(A.build(), facadeMat);
  walls.castShadow = walls.receiveShadow = true;
  meshes.push(walls);
  const dm = new THREE.Mesh(D.build(), detailMat);
  dm.castShadow = dm.receiveShadow = true;
  meshes.push(dm);
  return { meshes, facadeMat, front };
}

function ebox(B, e, s, o, y, along, hgt, dep, col, shine = 0, glow = 0) {
  B.prim("box", EP(e, s, o, y), along, hgt, dep, e.rot, col, shine, glow);
}

const POTS = ["#2a9d9a", "#b8432f", "#e3b93a", "#2a9d9a", "#c75b2c", "#3f8a4a"];
/** A pot with a leafy plant (palm-ish when big). p = scene point on the ground. */
function plant(B, p, size, rnd, potCol = null) {
  const pc = potCol || POTS[(rnd() * POTS.length) | 0];
  B.prim("cyl8", [p[0], 0.28 * size, p[2]], 0.55 * size, 0.56 * size, 0.55 * size, 0, pc);
  const g = ["#3f7a2e", "#4d8c36", "#5a9b3c", "#356b28"][(rnd() * 4) | 0];
  if (size > 0.8) { // palm: a fan of leaves
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + rnd();
      const L = 1.3 * size, t = 0.75;
      B.prim("box", [p[0] + Math.cos(a) * Math.sin(t) * L * 0.5, 0.56 * size + Math.cos(t) * L * 0.5, p[2] + Math.sin(a) * Math.sin(t) * L * 0.5], 0.28 * size, L, 0.04, -a + Math.PI / 2, g, 0, 0, t);
    }
    B.prim("ico", [p[0], 0.75 * size, p[2]], 0.6 * size, 0.6 * size, 0.6 * size, 0, g);
  } else {
    B.prim("ico", [p[0], (0.56 + 0.3) * size, p[2]], 0.75 * size, 0.7 * size, 0.75 * size, rnd() * 6, g);
  }
}

// Arching fronds are narrow folded ribbons, with contrasting top faces.
function lawnPalm(builder, x, z, height, lite, phase) {
  builder.prim("cyl8", [x,height/2,z],0.29,height,0.29,0,"#8b7760");
  const count = lite ? 7 : 11, steps = lite ? 3 : 6;
  for (let i=0; i<count; i++) {
    const a = phase + i * 2.39996, reach = height * (0.43 + 0.13 * Math.cos(i));
    const point = (t, side) => {
      const spread = Math.sin(Math.PI*t)*0.29*side;
      return [x+Math.cos(a)*reach*t-Math.sin(a)*spread,
        height+Math.sin(Math.PI*t)*0.89-t*t*0.68-Math.abs(spread)*0.56,
        z+Math.sin(a)*reach*t+Math.cos(a)*spread];
    };
    for(let j=0;j<steps;j++) for(const side of [-1,1]) {
      const t=j/steps,u=(j+1)/steps;
      builder.quad(point(t,0),point(u,0),point(u,side),point(t,side),
        side<0 ? "#64874b" : "#496b41",0,0,[0,1,0]);
    }
  }
}

/**
 * Lawn dressing in front of Chanakya: a row of painted pots and red flower beds along the lawn edge facing the block.
 * Returns a BufferGeometry for the shared detail material (not clickable), or null.
 */
export function chanakyaLawn(lawn, front, { lite = false } = {}) {
  if (!lawn || !front) return null;
  const rnd = (() => { let s = 99; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();
  const P = cleanPoly(lawn.pts);
  const fm = [front.a[0] + front.tx * front.len / 2, front.a[1] + front.ty * front.len / 2];
  const E = edgeList(P);
  const B = new Builder(4);
  // the one or two lawn edges closest to the block
  const scored = E.filter((e) => e.len > 4).map((e) => {
    const m = [e.a[0] + e.tx * e.len / 2, e.a[1] + e.ty * e.len / 2];
    return [Math.hypot(m[0] - fm[0], m[1] - fm[1]), e];
  }).sort((p, q) => p[0] - q[0]);
  const edges = scored.slice(0, 2).filter(([d], i) => i === 0 || d < scored[0][0] + 12).map(([, e]) => e);
  for (const e of edges) {
    // inward = left of a CCW edge
    const IN = (s, k) => [e.a[0] + e.tx * s - e.nx * k, e.a[1] + e.ty * s - e.ny * k];
    for (let s = 1.2; s < e.len - 1.2; s += (lite ? 2.5 : 1.25)) {
      const p = IN(s, 0.6);
      plant(B, [p[0], 0, -p[1]], 0.55 + rnd() * 0.25, rnd);
    }
    // Space the taller foliage back from the edge so the paths stay clear.
    if (e.len > 12) {
      const q=IN(e.len*0.68,3.2);
      lawnPalm(B,q[0],-q[1],4.6,lite,rnd()*Math.PI);
    }
    // flower bed strip behind the pots
    const s0 = 2, s1 = e.len - 2;
    if (s1 > s0) {
      const m = IN((s0 + s1) / 2, 1.7);
      B.prim("box", [m[0], 0.12, -m[1]], s1 - s0, 0.16, 1.0, e.rot, "#4a3a2c");
      // A continuous clipped green border backs the bands of flowering plants.
      const hedge = IN((s0+s1)/2, 2.38);
      B.prim("box",[hedge[0],0.41,-hedge[1]],s1-s0,0.62,0.62,e.rot,"#596e30");
      for (let s=s0+0.8; s<s1; s+=lite ? 3 : 1.4) {
        const q=IN(s,2.38);
        B.prim("ico",[q[0],0.67,-q[1]],1.55,0.36,0.70,e.rot,"#718738");
      }
      for (let s = s0 + 0.3; s < s1; s += (lite ? 0.82 : 0.45)) {
        const q = IN(s, 1.45 + rnd() * 0.5);
        const fc = Math.floor(s/3.2)%5 === 4 ? "#e19a3e" : "#c14440";
        B.prim("ico", [q[0], 0.32, -q[1]], 0.42, 0.34, 0.42, rnd() * 6, rnd() < 0.3 ? "#3e7b2f" : fc);
      }
    }
  }
  return B.empty ? null : B.build();
}
