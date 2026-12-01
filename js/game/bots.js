// AI bots for solo / mixed games. Host side only: bots live in the host's state buffer like any
// other player (api.pushState), decide hits statistically and broadcast the same "fx" messages a
// human shot does, so everyone sees tracers, impacts and hears the gun.
//
// Coordinates: data space [x east, y north]; scene space Vector3(x, height, -y).
// Yaw 0 looks north, forward = (-sin yaw, cos yaw).
import * as THREE from "three";
import { WEAPONS, falloff } from "./weapons.js";

export const BOT_NAMES = ["Aarav", "Vihaan", "Ishaan", "Kabir", "Rohan", "Arjun", "Priya", "Ananya",
  "Diya", "Meera", "Kavya", "Aditya", "Neha", "Rahul", "Tanvi", "Siddh"];

const SURF = ["none", "brick", "concrete", "metal", "ground", "player"];
const FLOOR = 3.6;
const PISTOL = 0, RIFLE = 1, SHOTGUN = 2, SNIPER = 3;

// difficulty presets
const DIFF = {
  easy:   { react: 0.85, hit: 0.28, dmg: 0.5,  vision: 55,  fov: 1.9, head: 0.06, turn: 3.2, speed: 3.4, fuzz: 20, pause: 1.5, strafe: 0.5, crouch: false, retreat: false, hear: 55 },
  normal: { react: 0.5,  hit: 0.45, dmg: 0.75, vision: 75,  fov: 2.2, head: 0.12, turn: 5,   speed: 4.0, fuzz: 15, pause: 1.0, strafe: 0.8, crouch: false, retreat: true,  hear: 70 },
  hard:   { react: 0.28, hit: 0.62, dmg: 0.95, vision: 100, fov: 2.6, head: 0.22, turn: 8,   speed: 4.5, fuzz: 10, pause: 0.75, strafe: 1,  crouch: true,  retreat: true,  hear: 80 },
  insane: { react: 0.18, hit: 0.72, dmg: 1.1,  vision: 120, fov: 3.0, head: 0.3,  turn: 12,  speed: 4.9, fuzz: 6,  pause: 0.55, strafe: 1,  crouch: true,  retreat: true,  hear: 90 },
};
// weapon pick weights [pistol, rifle, shotgun, sniper]
const PICK = { easy: [3, 4, 2, 1], normal: [2, 5, 2, 2], hard: [1, 5, 2, 2.5], insane: [1, 5, 2, 3] };
const PREF_DIST = [16, 26, 6, 70];   // preferred fighting distance per weapon
const EFF_RANGE = [30, 55, 12, 220];  // distance where accuracy starts to drop

const TAU = Math.PI * 2;
const wrap = (a) => { a %= TAU; if (a > Math.PI) a -= TAU; else if (a < -Math.PI) a += TAU; return a; };
const angDiff = (a, b) => wrap(a - b);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);
const r2 = (v) => Math.round(v * 100) / 100;
const yawTo = (dx, dy) => Math.atan2(-dx, dy);

export function createBots(api) {
  const walk = api.walk, data = api.data, inCampus = api.inCampus;
  const bots = new Map();
  const ptTmp = [0, 0];
  const inC = (x, y) => { ptTmp[0] = x; ptTmp[1] = y; return inCampus(ptTmp); };

  // ---------- cached clearance grid (1 m cells, computed lazily); 0 outside campus ----------
  const ext = data.extent || { minX: -500, minY: -500, maxX: 500, maxY: 500 };
  const GW = Math.ceil(ext.maxX - ext.minX) + 1, GH = Math.ceil(ext.maxY - ext.minY) + 1;
  const clrGrid = new Float32Array(GW * GH).fill(-1);
  function clr(x, y) {
    const i = Math.floor(x - ext.minX), j = Math.floor(y - ext.minY);
    if (i < 0 || j < 0 || i >= GW || j >= GH) return 0;
    const k = j * GW + i;
    let v = clrGrid[k];
    if (v < 0) {
      const cx = ext.minX + i + 0.5, cy = ext.minY + j + 0.5;
      v = inC(cx, cy) ? Math.min(walk.clearance(cx, cy), 1e4) : 0;
      clrGrid[k] = v;
    }
    return v;
  }
  /** Straight walkable line: open ground every ~1.5 m and inside campus. */
  function clearLine(ax, ay, bx, by, need = 0.9) {
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
    const n = Math.max(1, Math.ceil(L / 1.5));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      if (clr(ax + dx * t, ay + dy * t) <= need) return false;
    }
    return true;
  }
  function randOpen(x, y, rmin, rmax) {
    for (let k = 0; k < 14; k++) {
      const a = Math.random() * TAU, r = rnd(rmin, rmax);
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (clr(px, py) > 1.3) return [px, py];
    }
    return null;
  }

  // ---------- navigation graph ----------
  let NAV = null;
  const CELL = 16;
  function buildNav() {
    const xs = [], ys = [];
    const gcols = Math.ceil((ext.maxX - ext.minX) / CELL) + 1, grows = Math.ceil((ext.maxY - ext.minY) / CELL) + 1;
    const cells = new Map();
    const cellOf = (x, y) => clamp(Math.floor((y - ext.minY) / CELL), 0, grows - 1) * gcols + clamp(Math.floor((x - ext.minX) / CELL), 0, gcols - 1);
    const near = (x, y, r) => {
      const out = [];
      const ci = Math.floor((x - ext.minX) / CELL), cj = Math.floor((y - ext.minY) / CELL), rc = Math.ceil(r / CELL);
      for (let j = cj - rc; j <= cj + rc; j++) for (let i = ci - rc; i <= ci + rc; i++) {
        if (i < 0 || j < 0 || i >= gcols || j >= grows) continue;
        const a = cells.get(j * gcols + i); if (!a) continue;
        for (const n of a) if (Math.hypot(xs[n] - x, ys[n] - y) <= r) out.push(n);
      }
      return out;
    };
    const addNode = (x, y) => {
      const o = walk.findOpen(x, y, 1.2);
      if (!inC(o[0], o[1]) || clr(o[0], o[1]) < 0.9) return -1;
      const ex = near(o[0], o[1], 1.5);
      if (ex.length) return ex[0];
      const id = xs.length; xs.push(o[0]); ys.push(o[1]);
      const c = cellOf(o[0], o[1]); let a = cells.get(c); if (!a) cells.set(c, (a = [])); a.push(id);
      return id;
    };
    const edgeSet = new Set(), ea = [], eb = [];
    const addEdge = (a, b) => {
      if (a < 0 || b < 0 || a === b) return;
      const k = a < b ? a * 100000 + b : b * 100000 + a;
      if (edgeSet.has(k)) return;
      if (!clearLine(xs[a], ys[a], xs[b], ys[b])) return;
      edgeSet.add(k); ea.push(a); eb.push(b);
    };
    for (const r of data.roads || []) {
      const P = r.pts || [];
      let prev = -1;
      for (let i = 0; i < P.length; i++) {
        const p = P[i];
        if (i > 0) {
          const q = P[i - 1], L = Math.hypot(p[0] - q[0], p[1] - q[1]), n = Math.ceil(L / 12);
          for (let k = 1; k < n; k++) {
            const x = q[0] + (p[0] - q[0]) * (k / n), y = q[1] + (p[1] - q[1]) * (k / n);
            if (!inC(x, y)) { prev = -1; continue; }
            const id = addNode(x, y); addEdge(prev, id); if (id >= 0) prev = id;
          }
        }
        if (!inC(p[0], p[1])) { prev = -1; continue; }
        const id = addNode(p[0], p[1]); addEdge(prev, id); if (id >= 0) prev = id;
      }
    }
    // also seed the open lawns / fields / CTF bases so they are reachable
    for (const f of data.features || []) if (f.c) addNode(f.c[0], f.c[1]);
    for (const t of ["r", "b"]) if (api.bases && api.bases[t]) addNode(api.bases[t][0], api.bases[t][1]);
    // a coarse grid over the open campus ground, so lawns, fields and courtyards off the roads are
    // reachable and the graph is (nearly) one connected piece
    const GS = 9;
    for (let y = ext.minY + GS / 2; y < ext.maxY; y += GS) for (let x = ext.minX + GS / 2; x < ext.maxX; x += GS) {
      let px = x, py = y;
      if (clr(px, py) <= 1.3) {
        let ok = false;
        for (let k = 0; k < 8 && !ok; k++) { const a = (k / 8) * TAU; px = x + Math.cos(a) * 3; py = y + Math.sin(a) * 3; ok = clr(px, py) > 1.3; }
        if (!ok) continue;
      }
      if (near(px, py, 3.5).length) continue;
      const id = xs.length; xs.push(px); ys.push(py);
      const c = cellOf(px, py); let a = cells.get(c); if (!a) cells.set(c, (a = [])); a.push(id);
    }
    const N = xs.length;
    for (let a = 0; a < N; a++) for (const b of near(xs[a], ys[a], 13.5)) if (b > a) addEdge(a, b);
    // CSR adjacency
    const deg = new Int32Array(N + 1);
    for (let i = 0; i < ea.length; i++) { deg[ea[i] + 1]++; deg[eb[i] + 1]++; }
    for (let i = 0; i < N; i++) deg[i + 1] += deg[i];
    const adj = new Int32Array(ea.length * 2), wgt = new Float32Array(ea.length * 2), fill = deg.slice(0, N);
    for (let i = 0; i < ea.length; i++) {
      const a = ea[i], b = eb[i], w = Math.hypot(xs[a] - xs[b], ys[a] - ys[b]);
      adj[fill[a]] = b; wgt[fill[a]++] = w; adj[fill[b]] = a; wgt[fill[b]++] = w;
    }
    // connected components
    const comp = new Int32Array(N).fill(-1), stack = new Int32Array(N);
    let nc = 0;
    for (let s = 0; s < N; s++) {
      if (comp[s] >= 0) continue;
      let sp = 0; stack[sp++] = s; comp[s] = nc;
      while (sp) { const n = stack[--sp]; for (let e = deg[n]; e < deg[n + 1]; e++) { const m = adj[e]; if (comp[m] < 0) { comp[m] = nc; stack[sp++] = m; } } }
      nc++;
    }
    const cap = ea.length * 2 + N + 16;
    NAV = {
      N, x: Float32Array.from(xs), y: Float32Array.from(ys), start: deg, adj, wgt, comp, near, edges: ea.length,
      g: new Float64Array(N), prev: new Int32Array(N), seen: new Int32Array(N), closed: new Int32Array(N), stamp: 0,
      hn: new Int32Array(cap), hk: new Float64Array(cap),
    };
    return NAV;
  }
  const nav = () => NAV || buildNav();

  /** Nearest node to (x,y), preferring ones with a clear line; `comp` restricts to one component. */
  function nearestNode(x, y, comp = -1) {
    const G = nav();
    let list = null;
    for (const r of [16, 40, 90]) { list = G.near(x, y, r); if (comp >= 0) list = list.filter((n) => G.comp[n] === comp); if (list.length) break; }
    if (!list.length) {
      let best = -1, bd = Infinity;
      for (let n = 0; n < G.N; n++) { if (comp >= 0 && G.comp[n] !== comp) continue; const d = Math.hypot(G.x[n] - x, G.y[n] - y); if (d < bd) { bd = d; best = n; } }
      return best;
    }
    list.sort((a, b) => Math.hypot(G.x[a] - x, G.y[a] - y) - Math.hypot(G.x[b] - x, G.y[b] - y));
    for (let i = 0; i < Math.min(5, list.length); i++) if (clearLine(x, y, G.x[list[i]], G.y[list[i]], 0.6)) return list[i];
    return list[0];
  }
  /** A* over the road graph (euclidean heuristic, binary heap with lazy deletion). Returns node ids or null. */
  function astar(s, goal) {
    const G = nav();
    if (s < 0 || goal < 0) return null;
    if (s === goal) return [s];
    const st = ++G.stamp, gx = G.x[goal], gy = G.y[goal];
    const { hn, hk, g, prev, seen, closed, start, adj, wgt, x, y } = G;
    let size = 0;
    const push = (n, k) => {
      let i = size++;
      while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hn[i] = hn[p]; hk[i] = hk[p]; i = p; }
      hn[i] = n; hk[i] = k;
    };
    const pop = () => {
      const top = hn[0], ln = hn[--size], lk = hk[size];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1; if (c >= size) break;
        if (c + 1 < size && hk[c + 1] < hk[c]) c++;
        if (hk[c] >= lk) break;
        hn[i] = hn[c]; hk[i] = hk[c]; i = c;
      }
      hn[i] = ln; hk[i] = lk;
      return top;
    };
    g[s] = 0; prev[s] = -1; seen[s] = st;
    push(s, Math.hypot(x[s] - gx, y[s] - gy));
    let found = false;
    while (size > 0) {
      const n = pop();
      if (closed[n] === st) continue;
      closed[n] = st;
      if (n === goal) { found = true; break; }
      const gn = g[n];
      for (let e = start[n]; e < start[n + 1]; e++) {
        const m = adj[e]; if (closed[m] === st) continue;
        const nd = gn + wgt[e];
        if (seen[m] !== st || nd < g[m]) {
          seen[m] = st; g[m] = nd; prev[m] = n;
          if (size < hn.length) push(m, nd + Math.hypot(x[m] - gx, y[m] - gy));
        }
      }
    }
    if (!found) return null;
    const path = [];
    for (let n = goal; n >= 0; n = prev[n]) path.push(n);
    return path.reverse();
  }

  // ---------- scratch vectors ----------
  const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vD = new THREE.Vector3(), vO = new THREE.Vector3();

  // ---------- bot lifecycle ----------
  function pickWeapon(b) {
    const H = api.getH(), P = H && H.players[b.id];
    let wts = PICK[b.diff] || PICK.normal;
    if (H && H.mode === "hs") wts = [0, 6, 3, 0];
    const tot = wts.reduce((a, c) => a + c, 0);
    let r = Math.random() * tot, i = 0;
    for (; i < wts.length - 1; i++) { r -= wts[i]; if (r < 0) break; }
    b.primary = i; b.w = i;
    b.mags = WEAPONS.map((w) => w.mag);
    b.reload = 0; b.cd = 0; b.swap = 0; b.burst = 0; b.burstPause = 0;
    void P;
  }
  function resetMind(b) {
    b.target = null; b.vis = false; b.visT = 0; b.firstSeen = 0; b.trackT = 0; b.reactJit = rnd(0.8, 1.25);
    b.mem = null; b.hurtBy = null; b.hurtT = 0; b.ping = null;
    b.path = null; b.pi = 0; b.goalX = NaN; b.goalY = NaN; b.planT = 0; b.skipT = 0;
    b.detour = null; b.stuckT = 0; b.chkX = b.x; b.chkY = b.y;
    b.huntT = 0; b.patrol = null; b.wander = null;
    b.hs = null; b.sweep = null; b.swept = new Map(); b.flee = null;
    b.strafeDir = Math.random() < 0.5 ? -1 : 1; b.strafeT = 0; b.crouchT = 0; b.crouch = false;
    b.still = 0; b.tlx = NaN; b.tly = NaN; b.tspd = 0; b.lastNoise = 0; b.actT = 0;
  }
  function add(id, diff = "normal") {
    const b = {
      id, diff: DIFF[diff] ? diff : "normal", D: DIFF[diff] || DIFF.normal,
      x: 0, y: 0, yaw: 0, pitch: 0, floorY: 0, room: null, roomHid: null, roomFloor: 0,
      vx: 0, vy: 0, spd: 0, aiming: false, running: false, spawned: false, ctf: null,
      percT: api.now() + Math.random() * 200,
    };
    resetMind(b); pickWeapon(b);
    bots.set(id, b);
    return b;
  }
  function onSpawn(id, s) {
    const b = bots.get(id); if (!b || !s) return;
    b.x = s[0]; b.y = s[1]; b.yaw = s[2] || 0; b.pitch = 0; b.floorY = 0; b.room = null; b.roomHid = null;
    b.vx = b.vy = 0; b.spawned = true;
    resetMind(b); pickWeapon(b);
    b.percT = api.now() + 150 + Math.random() * 250;
  }
  function onRound() {
    const H = api.getH();
    for (const b of bots.values()) { resetMind(b); b.ctf = null; }
    if (H && H.mode === "ctf") assignCtf(H);
  }
  function assignCtf(H) {
    for (const team of ["r", "b"]) {
      const ids = [...bots.keys()].filter((id) => H.players[id] && H.players[id].team === team).sort(() => Math.random() - 0.5);
      const att = Math.max(1, Math.ceil(ids.length / 2));
      ids.forEach((id, i) => (bots.get(id).ctf = i < att ? "att" : "def"));
    }
  }

  // ---------- events ----------
  function hurt(botId, attackerId) {
    const b = bots.get(botId); if (!b) return;
    const now = api.now();
    b.hurtBy = attackerId; b.hurtT = now;
    const s = api.latest(attackerId);
    if (s) {
      b.mem = { x: s[0], y: s[1], t: now };
      // flinch toward the shooter
      b.yaw += angDiff(yawTo(s[0] - b.x, s[1] - b.y), b.yaw) * 0.45;
    }
    b.percT = Math.min(b.percT, now + 60);
  }
  function noise(shooterId, p) {
    if (!p) return;
    const now = api.now();
    for (const b of bots.values()) {
      if (b.id === shooterId || !b.spawned) continue;
      if (b.vis && b.target) continue;
      const d = Math.hypot(p[0] - b.x, p[1] - b.y);
      if (d > b.D.hear) continue;
      let enemy = false; try { enemy = api.isEnemy(b.id, shooterId); } catch { enemy = false; }
      if (!enemy) continue;
      const f = d * 0.12;
      b.mem = { x: p[0] + rnd(-f, f), y: p[1] + rnd(-f, f), t: now };
      if (d < 35) b.percT = Math.min(b.percT, now + 120);
    }
  }
  function ping(botId, x, y) { const b = bots.get(botId); if (b) b.ping = { x, y, t: api.now() }; }

  // ---------- perception ----------
  const candId = [], candD = [];
  function perceive(b, H, now) {
    const D = b.D;
    eyeOf(b, vA);
    let n = 0;
    for (const pid in H.players) {
      if (pid === b.id) continue;
      const P = H.players[pid];
      if (!P.alive) continue;
      if (!api.isEnemy(b.id, pid)) continue;
      const s = api.latest(pid); if (!s) continue;
      const dx = s[0] - b.x, dy = s[1] - b.y, d = Math.hypot(dx, dy);
      const hurtBy = b.hurtBy === pid && now - b.hurtT < 3000, cur = pid === b.target && b.vis;
      let range = D.vision * (hurtBy ? 1.5 : 1) * (cur ? 1.3 : 1);
      if (s[5] & 1 && !cur) range *= 0.75; // crouched targets are harder to spot
      if (d > range) continue;
      if (d >= 8 && !hurtBy && !cur && Math.abs(angDiff(yawTo(dx, dy), b.yaw)) > D.fov / 2) continue;
      let k = cur ? d * 0.6 : hurtBy ? d * 0.8 : d;
      if (P.prot > now) k += 40; // freshly spawned: shots are wasted on them
      // insertion sort by priority
      let i = n++;
      while (i > 0 && candD[i - 1] > k) { candId[i] = candId[i - 1]; candD[i] = candD[i - 1]; i--; }
      candId[i] = pid; candD[i] = k;
    }
    let found = null;
    for (let i = 0; i < Math.min(n, 3); i++) {
      const pid = candId[i], s = api.latest(pid);
      chestOf(s, vB);
      if (!api.lineBlocked(vA, vB)) { found = pid; break; }
    }
    if (found) {
      const s = api.latest(found);
      if (b.target !== found || !b.vis) {
        if (b.target !== found) b.trackT = 0;
        const quick = b.hurtBy === found && now - b.hurtT < 3000 ? 0.5 : 1;
        b.firstSeen = now - (1 - quick) * D.react * 1000;
        b.reactJit = rnd(0.8, 1.25);
      }
      b.target = found; b.vis = true; b.visT = now;
      b.mem = { x: s[0], y: s[1], t: now };
    } else {
      b.vis = false;
      if (b.target && now - b.visT > 5000) b.target = null;
    }
  }
  function eyeOf(b, v) { return v.set(b.x, b.floorY + (b.crouch ? 1.12 : 1.7), -b.y); }
  function chestOf(s, v) { return v.set(s[0], (s[6] || 0) + (s[2] || 0) + (s[5] & 1 ? 0.85 : 1.3), -s[1]); }

  // ---------- movement ----------
  /** Set b.mx/b.my toward (gx, gy) using the road graph when the straight line is blocked. Returns distance. */
  let planBudget = 2;
  function steer(b, gx, gy, now) {
    const dist = Math.hypot(gx - b.x, gy - b.y);
    if (b.room) { b.mx = (gx - b.x) / (dist || 1); b.my = (gy - b.y) / (dist || 1); return dist; }
    if (b.detour) {
      const dd = Math.hypot(b.detour[0] - b.x, b.detour[1] - b.y);
      if (dd < 1.2 || now > b.detour[2]) { b.detour = null; b.planT = 0; }
      else { b.mx = (b.detour[0] - b.x) / dd; b.my = (b.detour[1] - b.y) / dd; return dist; }
    }
    const moved = Math.hypot(gx - b.goalX, gy - b.goalY);
    if (!(moved < Math.max(6, dist * 0.2)) || now > b.planT) {
      if (planBudget > 0 || isNaN(b.goalX)) {
        planBudget--;
        b.goalX = gx; b.goalY = gy; b.planT = now + 3000 + Math.random() * 600;
        if (dist < 70 && clearLine(b.x, b.y, gx, gy)) b.path = null;
        else {
          const s = nearestNode(b.x, b.y);
          const g = s >= 0 ? nearestNode(gx, gy, nav().comp[s]) : -1;
          b.path = astar(s, g); b.pi = 0;
        }
      }
    }
    let tx = gx, ty = gy;
    const P = b.path;
    if (P && b.pi < P.length) {
      const G = nav();
      let n = P[b.pi];
      if (Math.hypot(G.x[n] - b.x, G.y[n] - b.y) < 2.2) { b.pi++; n = P[b.pi]; }
      // cut corners when the next waypoint (or the goal) is already in a straight line
      if (now > b.skipT) {
        b.skipT = now + 500;
        if (b.pi < P.length && clearLine(b.x, b.y, gx, gy) && dist < 50) b.pi = P.length;
        else if (b.pi + 1 < P.length && clearLine(b.x, b.y, G.x[P[b.pi + 1]], G.y[P[b.pi + 1]])) b.pi++;
      }
      if (b.pi < P.length) { n = P[b.pi]; tx = G.x[n]; ty = G.y[n]; }
    }
    const td = Math.hypot(tx - b.x, ty - b.y) || 1;
    b.mx = (tx - b.x) / td; b.my = (ty - b.y) / td;
    return dist;
  }
  function moveBot(b, dt, speed, now) {
    const tvx = b.mx * speed, tvy = b.my * speed;
    const k = Math.min(1, dt * 10);
    b.vx += (tvx - b.vx) * k; b.vy += (tvy - b.vy) * k;
    let nx = b.x + b.vx * dt, ny = b.y + b.vy * dt;
    if (b.room) {
      const r = b.room, c = Math.cos(r.ang), s = Math.sin(r.ang), dx = nx - r.cx, dy = ny - r.cy;
      const u = clamp(dx * c + dy * s, -r.hw + 0.45, r.hw - 0.45), v = clamp(-dx * s + dy * c, -r.hd + 0.45, r.hd - 0.45);
      nx = r.cx + u * c - v * s; ny = r.cy + u * s + v * c;
    } else if (b.vx || b.vy) {
      const o = walk.resolveWorld(nx, ny);
      if (inC(o[0], o[1])) { nx = o[0]; ny = o[1]; }
      else {
        // slide along the boundary: try each axis alone
        const ox = walk.resolveWorld(b.x + b.vx * dt, b.y), oy = walk.resolveWorld(b.x, b.y + b.vy * dt);
        if (inC(ox[0], ox[1])) { nx = ox[0]; ny = ox[1]; }
        else if (inC(oy[0], oy[1])) { nx = oy[0]; ny = oy[1]; }
        else { nx = b.x; ny = b.y; }
      }
    }
    b.spd = Math.hypot(nx - b.x, ny - b.y) / (dt || 1);
    b.x = nx; b.y = ny;
    // stuck detection
    if (speed > 0.5 && !b.room) {
      b.stuckT += dt;
      if (b.stuckT > 1.2) {
        if (Math.hypot(b.x - b.chkX, b.y - b.chkY) < 0.6 * speed / 3.4) {
          const p = randOpen(b.x, b.y, 6, 12);
          if (p) b.detour = [p[0], p[1], now + 3500];
          b.planT = 0; b.path = null;
        }
        b.stuckT = 0; b.chkX = b.x; b.chkY = b.y;
      }
    } else { b.stuckT = 0; b.chkX = b.x; b.chkY = b.y; }
  }
  function turnTo(b, yaw, pitch, rate, dt) {
    const dy = angDiff(yaw, b.yaw), m = rate * dt;
    b.yaw = wrap(b.yaw + clamp(dy, -m, m));
    b.pitch += clamp(pitch - b.pitch, -m, m);
  }

  // ---------- rooms (Hide & Seek hostels) ----------
  function roomPoint(r, u, v) { const c = Math.cos(r.ang), s = Math.sin(r.ang); return [r.cx + u * c - v * s, r.cy + u * s + v * c]; }
  function enterRoom(b, h, floor, atStairs) {
    const r = h.rects[floor]; if (!r) return false;
    const u = atStairs ? -r.hw + 1.1 : rnd(-(r.hw - 0.6), r.hw - 0.6), v = atStairs ? 0 : rnd(-(r.hd - 0.6), r.hd - 0.6);
    const p = roomPoint(r, u, v);
    b.x = p[0]; b.y = p[1]; b.vx = b.vy = 0;
    b.room = { cx: r.cx, cy: r.cy, ang: r.ang, hw: r.hw, hd: r.hd };
    b.floorY = floor * FLOOR + 0.05; b.roomHid = h.id; b.roomFloor = floor;
    b.path = null; b.detour = null;
    return true;
  }
  function exitRoom(b, hide) {
    const h = hide && hide.list.find((q) => q.id === b.roomHid);
    if (h) { b.x = h.door.x; b.y = h.door.y; b.yaw = h.door.yaw; }
    b.room = null; b.floorY = 0; b.roomHid = null; b.roomFloor = 0; b.vx = b.vy = 0; b.path = null; b.planT = 0;
  }

  // ---------- combat ----------
  function hitChance(b, w, d, ts) {
    const D = b.D;
    const eff = EFF_RANGE[b.w];
    let p = D.hit;
    p *= d <= eff ? (d < 10 ? 1.15 : 1) : Math.max(0.12, 1 - (d - eff) / (eff * 1.6));
    if (b.tspd > 1) p *= 0.7;
    if (ts[5] & 1) p *= 0.85;
    if (b.spd > 0.5) p *= 0.85;
    p *= 0.55 + 0.45 * Math.min(1, b.trackT / 1.2);
    if (b.w === SNIPER) p *= d < 12 ? 0.6 : b.still > 0.35 ? 1.25 : 0.5;
    if (b.w === PISTOL && d < 20) p *= 1.05;
    return Math.min(0.95, p);
  }
  const ends = [];
  function shoot(b, H, ts, d, now) {
    const w = WEAPONS[b.w], D = b.D;
    b.mags[b.w]--;
    eyeOf(b, vA);
    const fy = b.yaw, sx = -Math.sin(fy), sz = -Math.cos(fy), rx = Math.cos(fy), rz = -Math.sin(fy);
    vO.set(vA.x + sx * 0.6 + rx * 0.2, vA.y - 0.15, vA.z + sz * 0.6 + rz * 0.2);
    const p = hitChance(b, w, d, ts);
    const crouchT = ts[5] & 1, base = (ts[6] || 0) + (ts[2] || 0);
    ends.length = 0;
    let dmg = 0, head = false, hits = 0;
    const pellets = w.pellets;
    const pp = pellets > 1 ? Math.min(0.95, p * 1.3) * clamp(1 - d / 30, 0.08, 1) : p;
    for (let k = 0; k < pellets; k++) {
      const hit = Math.random() < pp;
      if (hit) {
        const h = Math.random() < D.head * (b.w === SNIPER ? 1.3 : 1) * (pellets > 1 ? 0.5 : 1);
        dmg += w.dmg * (h ? w.head : 1) * falloff(w, d);
        head = head || h; hits++;
        if (ends.length < 3) {
          const hy = base + (h ? (crouchT ? 1.15 : 1.6) : (crouchT ? 0.85 : 1.25)) + rnd(-0.1, 0.1);
          const ex = ts[0] + rnd(-0.15, 0.15), ez = -ts[1] + rnd(-0.15, 0.15);
          vD.set(vO.x - ex, vO.y - hy, vO.z - ez).normalize();
          ends.push([r2(ex), r2(hy), r2(ez), 5, r2(vD.x), r2(vD.y), r2(vD.z)]);
        }
      } else if (ends.length < 3) {
        // a near miss: aim at the target with some angular error, see what it hits
        chestOf(ts, vB);
        vD.subVectors(vB, vO);
        const hd = Math.hypot(vD.x, vD.z);
        const err = pellets > 1 ? w.spread.hip * 1.2 : 0.015 + Math.random() * 0.045;
        const yw = Math.atan2(-vD.x, -vD.z) + rnd(-err, err) + (Math.random() < 0.5 ? -1 : 1) * Math.min(0.5, 0.5 / Math.max(hd, 1));
        const pt = Math.atan2(vD.y, hd) + rnd(-err, err) * 0.7;
        vD.set(-Math.sin(yw) * Math.cos(pt), Math.sin(pt), -Math.cos(yw) * Math.cos(pt));
        const wh = api.worldHit(vO, vD, w.range);
        if (wh) {
          const si = Math.max(0, SURF.indexOf(wh.surf));
          ends.push([r2(vO.x + vD.x * wh.t), r2(vO.y + vD.y * wh.t), r2(vO.z + vD.z * wh.t), si, r2(wh.n.x), r2(wh.n.y), r2(wh.n.z)]);
        } else {
          const t = Math.min(w.range, d + 40);
          ends.push([r2(vO.x + vD.x * t), r2(vO.y + vD.y * t), r2(vO.z + vD.z * t), 0, 0, 1, 0]);
        }
      }
    }
    api.bc({ t: "fx", id: b.id, w: b.w, o: [r2(vO.x), r2(vO.y), r2(vO.z)], e: ends.slice() });
    if (hits && H.phase === "play") api.damage(b.id, b.target, dmg * D.dmg, head, b.w);
    if (now - b.lastNoise > 1000) { b.lastNoise = now; noise(b.id, [b.x, b.y]); }
    if (b.mags[b.w] <= 0) b.reload = w.reload * rnd(1, 1.15);
  }
  /** Aim at the visible target and shoot when ready. Returns target distance. */
  function fight(b, H, dt, now) {
    const ts = api.latest(b.target);
    if (!ts) { b.target = null; b.vis = false; return Infinity; }
    const dx = ts[0] - b.x, dy = ts[1] - b.y, d = Math.hypot(dx, dy);
    // target speed estimate
    if (!isNaN(b.tlx)) b.tspd += (Math.hypot(ts[0] - b.tlx, ts[1] - b.tly) / (dt || 0.05) - b.tspd) * Math.min(1, dt * 6);
    b.tlx = ts[0]; b.tly = ts[1];
    // sniper switches to pistol up close, and back
    if (b.primary === SNIPER) {
      const want = d < 14 ? PISTOL : SNIPER;
      if (want !== b.w && b.swap <= 0) { b.w = want; b.swap = 0.5; b.burst = 0; }
    }
    const eyeY = b.floorY + (b.crouch ? 1.12 : 1.7);
    const ty = (ts[6] || 0) + (ts[2] || 0) + (ts[5] & 1 ? 0.85 : 1.3);
    const desYaw = yawTo(dx, dy), desPitch = Math.atan2(ty - eyeY, d);
    turnTo(b, desYaw, desPitch, b.D.turn, dt);
    b.trackT += dt;
    const w = WEAPONS[b.w];
    b.aiming = b.w === SNIPER ? d > 14 : d > 12;
    if (b.cd > 0 || b.reload > 0 || b.swap > 0 || H.phase !== "play") return d;
    if (now - b.firstSeen < b.D.react * b.reactJit * 1000) return d;
    if (now - b.visT > 350) return d;
    if (Math.abs(angDiff(desYaw, b.yaw)) > Math.max(0.08, Math.min(0.25, 2 / Math.max(d, 1)))) return d;
    if (d > w.range) return d;
    if (b.w === SHOTGUN && d > 22) return d;
    if (b.w === SNIPER && b.still < 0.35) return d;
    if (b.w === RIFLE) {
      if (b.burst <= 0) {
        if (now < b.burstPause) return d;
        b.burst = 3 + Math.floor(Math.random() * 4) + (d < 15 ? 2 : 0);
      }
      b.burst--;
      b.cd = w.rate * rnd(1, 1.12);
      if (b.burst <= 0) b.burstPause = now + rnd(250, 600) * b.D.pause * (d > 50 ? 1.4 : 1);
    } else if (b.w === PISTOL) b.cd = w.rate + rnd(0.08, 0.38) * b.D.pause;
    else if (b.w === SHOTGUN) b.cd = w.rate + rnd(0, 0.25) * b.D.pause;
    else b.cd = w.rate + rnd(0.3, 0.8) * b.D.pause;
    shoot(b, H, ts, d, now);
    return d;
  }
  /** Strafe / keep distance / retreat while fighting. Sets b.mx, b.my; returns speed multiplier. */
  function fightMove(b, H, dt, now, d) {
    const ts = api.latest(b.target); if (!ts) return 0;
    const ux = (ts[0] - b.x) / (d || 1), uy = (ts[1] - b.y) / (d || 1);
    const pref = PREF_DIST[b.w];
    let fwd = d > pref * 1.3 ? 1 : d < pref * 0.7 ? -0.7 : 0;
    const hp = H.players[b.id] ? H.players[b.id].hp : 100;
    if (hp < 35 && b.D.retreat && b.w !== SHOTGUN) fwd = -1;
    if (now > b.strafeT) { b.strafeDir = -b.strafeDir; b.strafeT = now + rnd(400, 1200); if (Math.random() < 0.15) b.strafeDir = 0; }
    let st = b.strafeDir * b.D.strafe;
    if (b.w === SNIPER && b.aiming && d > 25) { fwd = 0; st = 0; }
    // crouch in bursts (hard / insane)
    if (b.D.crouch && b.w !== SHOTGUN) {
      if (now > b.crouchT) { b.crouch = !b.crouch && Math.random() < 0.45; b.crouchT = now + rnd(700, 1800); }
    } else b.crouch = false;
    let fx = ux, fy = uy;
    if (fwd > 0 && !b.room) {
      // closing in: follow the road graph in case the straight line is walled off
      steer(b, ts[0], ts[1], now);
      if (b.mx || b.my) { fx = b.mx; fy = b.my; }
    }
    let mx = fx * fwd - fy * st, my = fy * fwd + fx * st;
    const l = Math.hypot(mx, my);
    if (l < 0.05) { b.mx = 0; b.my = 0; return 0; }
    mx /= l; my /= l;
    // don't strafe into walls or out of campus
    if (!b.room && clr(b.x + mx * 1.5, b.y + my * 1.5) < 1.0) { b.strafeDir = -b.strafeDir; mx = fx * fwd; my = fy * fwd; const l2 = Math.hypot(mx, my); if (l2 < 0.05) { b.mx = b.my = 0; return 0; } mx /= l2; my /= l2; }
    b.mx = mx; b.my = my;
    return b.crouch ? 0.45 : 0.75;
  }

  // ---------- goals ----------
  function nearestEnemy(b, H, humansOnly) {
    let best = null, bd = Infinity;
    for (const pid in H.players) {
      if (pid === b.id || !H.players[pid].alive) continue;
      if (humansOnly && bots.has(pid)) continue;
      if (!api.isEnemy(b.id, pid)) continue;
      const s = api.latest(pid); if (!s) continue;
      const d = Math.hypot(s[0] - b.x, s[1] - b.y);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  function randomSpot() { const S = api.spawnSpots(); return S[Math.floor(Math.random() * S.length)]; }
  function wanderGoal(b, now) {
    if (!b.wander || now > b.wander[2] || Math.hypot(b.wander[0] - b.x, b.wander[1] - b.y) < 4) {
      const s = randomSpot(); b.wander = [s[0], s[1], now + 25000];
    }
    return b.wander;
  }
  function huntGoal(b, H, now) {
    if (b.mem && now - b.mem.t < 8000 && Math.hypot(b.mem.x - b.x, b.mem.y - b.y) > 3) return [b.mem.x, b.mem.y];
    if (H.mode === "sv") {
      const e = nearestEnemy(b, H, true) || nearestEnemy(b, H, false);
      if (e) return [e[0], e[1]];
    }
    if (!b.hunt || now > b.huntT || Math.hypot(b.hunt[0] - b.x, b.hunt[1] - b.y) < 4) {
      b.huntT = now + rnd(4000, 6000);
      // bots go after human players more often than each other, so solo games come to you
      const e = b.diff === "easy" && Math.random() < 0.35 ? null : (Math.random() < 0.6 && nearestEnemy(b, H, true)) || nearestEnemy(b, H, false);
      if (e) {
        const f = b.D.fuzz;
        const p = randOpen(e[0], e[1], 0, f) || [e[0], e[1]];
        b.hunt = p;
      } else b.hunt = wanderGoal(b, now);
    }
    return b.hunt;
  }
  function ctfGoal(b, H, now) {
    const P = H.players[b.id], F = H.flags, bases = api.bases;
    if (!F || !P) return huntGoal(b, H, now);
    if (!b.ctf) assignCtf(H);
    const team = P.team, enemy = team === "r" ? "b" : "r", own = F[team], ef = F[enemy];
    if (P.carry) return bases[team];
    // our flag dropped in the field: the closest bot of the team returns it
    if (!own.home && !own.carrier) {
      let closest = null, cd = Infinity;
      for (const ob of bots.values()) {
        const Q = H.players[ob.id];
        if (!Q || !Q.alive || Q.team !== team || Q.carry) continue;
        const d = Math.hypot(ob.x - own.x, ob.y - own.y);
        if (d < cd) { cd = d; closest = ob.id; }
      }
      if (closest === b.id) return [own.x, own.y];
    }
    // enemy has our flag: chase the carrier (defenders only when it's near)
    if (own.carrier) {
      const s = api.latest(own.carrier);
      if (s && (b.ctf === "att" || Math.hypot(s[0] - b.x, s[1] - b.y) < 60)) { b.mem = { x: s[0], y: s[1], t: now }; return [s[0], s[1]]; }
    }
    if (b.ctf === "att") {
      if (!ef.carrier) return [ef.x, ef.y];
      const s = api.latest(ef.carrier);
      if (s && H.players[ef.carrier] && H.players[ef.carrier].team === team) {
        // escort our carrier
        if (!b.esc || now > b.esc[2]) { const p = randOpen(s[0], s[1], 3, 9) || [s[0], s[1]]; b.esc = [p[0], p[1], now + 1500]; }
        return b.esc;
      }
      return [ef.x, ef.y];
    }
    // defender: patrol around the base
    if (b.mem && now - b.mem.t < 6000 && Math.hypot(b.mem.x - bases[team][0], b.mem.y - bases[team][1]) < 45) return [b.mem.x, b.mem.y];
    if (!b.patrol || now > b.patrol[2] || Math.hypot(b.patrol[0] - b.x, b.patrol[1] - b.y) < 2) {
      const p = randOpen(bases[team][0], bases[team][1], 3, 18) || bases[team];
      b.patrol = [p[0], p[1], now + rnd(6000, 9000)];
    }
    return b.patrol;
  }

  // ---------- Hide & Seek ----------
  function planHide(b, H, hide) {
    const seekStart = api.bases.r;
    const open = hide ? hide.openIds : [];
    if (open.length && Math.random() < 0.6) {
      const cands = hide.list.filter((h) => open.includes(h.id) && Math.hypot(h.door.x - b.x, h.door.y - b.y) < 140);
      if (cands.length) {
        const h = cands[Math.floor(Math.random() * cands.length)];
        b.hs = { kind: "room", hid: h.id, x: h.door.x, y: h.door.y, done: false };
        return;
      }
    }
    let best = null, bs = -Infinity;
    for (let k = 0; k < 40; k++) {
      const a = Math.random() * TAU, r = rnd(10, 110);
      const x = b.x + Math.cos(a) * r, y = b.y + Math.sin(a) * r;
      const c = clr(x, y);
      if (c < 1.1 || c > 2.5) continue;
      const ds = Math.hypot(x - seekStart[0], y - seekStart[1]);
      const sc = Math.min(ds, 110) - r * 0.4 + Math.random() * 20;
      if (ds > 40 && sc > bs) { bs = sc; best = [x, y]; }
    }
    if (!best) best = randOpen(b.x, b.y, 20, 60) || [b.x, b.y];
    b.hs = { kind: "wall", x: best[0], y: best[1], done: false };
  }
  /** Hider: returns a goal or null (stay put). Sets crouch when hidden. */
  function hiderGoal(b, H, now, hide) {
    if (b.flee) {
      if (now < b.flee[2] && Math.hypot(b.flee[0] - b.x, b.flee[1] - b.y) > 2) return b.flee;
      b.flee = null; b.hs = null;
    }
    if (b.room) { b.crouch = true; return null; }
    if (!b.hs) planHide(b, H, hide);
    const P = b.hs;
    if (P.done) { b.crouch = true; return null; }
    b.crouch = false;
    const d = Math.hypot(P.x - b.x, P.y - b.y);
    if (P.kind === "room" && d < 2.2) {
      const h = hide && hide.list.find((q) => q.id === P.hid);
      if (h && hide.openIds.includes(h.id)) { enterRoom(b, h, 1 + Math.floor(Math.random() * h.floors), false); b.yaw = Math.random() * TAU; P.done = true; return null; }
      b.hs = null; return null;
    }
    if (P.kind === "wall" && d < 1.5) { P.done = true; b.yaw = yawTo(api.bases.r[0] - b.x, api.bases.r[1] - b.y) + rnd(-0.6, 0.6); return null; }
    return [P.x, P.y];
  }
  /** Seeker: sweep hostels, chase pings, wander. */
  function seekerGoal(b, H, now, hide, dt) {
    const S = b.sweep;
    if (b.room) {
      if (!S || S.hid !== b.roomHid) b.sweep = { hid: b.roomHid, floor: b.roomFloor, t: now + 2000, look: b.yaw };
      const s = b.sweep;
      const h = hide && hide.list.find((q) => q.id === s.hid);
      // look around the room
      s.look += dt * 2.6; b.yaw = wrap(s.look);
      if (now > s.t || !h) {
        if (h && s.floor < h.floors) { s.floor++; enterRoom(b, h, s.floor, true); s.t = now + 2000; }
        else { b.swept.set(s.hid, now); exitRoom(b, hide); b.sweep = null; }
      }
      const r = b.room;
      if (r) { if (!s.pt || now > s.ptT) { s.pt = roomPoint(r, rnd(-r.hw + 0.8, r.hw - 0.8), rnd(-r.hd + 0.8, r.hd - 0.8)); s.ptT = now + 900; } return s.pt; }
      return null;
    }
    const open = hide ? hide.openIds : [];
    const unswept = (h) => open.includes(h.id) && !(b.swept.has(h.id) && now - b.swept.get(h.id) < 60000);
    if (S && S.door) {
      const h = hide && hide.list.find((q) => q.id === S.hid);
      if (h && unswept(h)) {
        if (Math.hypot(h.door.x - b.x, h.door.y - b.y) < 2.2) { enterRoom(b, h, 1, true); b.sweep = { hid: h.id, floor: 1, t: now + 2000, look: b.yaw }; return null; }
        return [h.door.x, h.door.y];
      }
      b.sweep = null;
    }
    if (b.mem && now - b.mem.t < 6000 && Math.hypot(b.mem.x - b.x, b.mem.y - b.y) > 3) return [b.mem.x, b.mem.y];
    if (b.ping && now - b.ping.t < 20000) {
      const pg = b.ping;
      if (hide) {
        let best = null, bd = 28;
        for (const h of hide.list) { if (!unswept(h)) continue; const d = Math.hypot(h.door.x - pg.x, h.door.y - pg.y); if (d < bd) { bd = d; best = h; } }
        if (best) { b.sweep = { hid: best.id, door: true }; return [best.door.x, best.door.y]; }
      }
      if (Math.hypot(pg.x - b.x, pg.y - b.y) > 5) return [pg.x, pg.y];
      b.ping = null;
    }
    if (hide && Math.random() < 0.02 || (hide && !b.wander)) {
      let best = null, bd = Infinity;
      for (const h of hide.list) { if (!unswept(h)) continue; const d = Math.hypot(h.door.x - b.x, h.door.y - b.y); if (d < bd) { bd = d; best = h; } }
      if (best && bd < 160) { b.sweep = { hid: best.id, door: true }; return [best.door.x, best.door.y]; }
    }
    return wanderGoal(b, now);
  }
  /** Hiders peek for seekers and run when one gets close. */
  function hiderWatch(b, H, now) {
    if (b.room || now < b.percT) return;
    b.percT = now + 250 + Math.random() * 100;
    eyeOf(b, vA);
    for (const pid in H.players) {
      const P = H.players[pid];
      if (pid === b.id || P.role !== "seeker" || !P.alive) continue;
      const s = api.latest(pid); if (!s) continue;
      const d = Math.hypot(s[0] - b.x, s[1] - b.y);
      if (d > 26) continue;
      chestOf(s, vB);
      if (api.lineBlocked(vA, vB)) continue;
      const a = Math.atan2(b.y - s[1], b.x - s[0]) + rnd(-0.6, 0.6);
      const p = randOpen(b.x + Math.cos(a) * 35, b.y + Math.sin(a) * 35, 0, 10) || [b.x + Math.cos(a) * 30, b.y + Math.sin(a) * 30];
      b.flee = [p[0], p[1], now + 6000]; b.crouch = false;
      return;
    }
  }

  // ---------- main update ----------
  function update(dt) {
    dt = Math.min(Math.max(dt || 0, 0), 0.25);
    const H = api.getH(); if (!H) return;
    nav();
    const now = api.now(), hide = H.mode === "hs" ? api.hide() : null;
    planBudget = 2;
    for (const b of bots.values()) {
      const P = H.players[b.id];
      if (!P || !P.alive) { b.target = null; b.vis = false; continue; }
      if (!b.spawned) { const s = api.latest(b.id); if (!s) continue; b.x = s[0]; b.y = s[1]; b.yaw = s[3] || 0; b.spawned = true; }
      tickBot(b, H, P, dt, now, hide);
      const fl = (b.crouch ? 1 : 0) | (b.aiming ? 2 : 0) | (b.running ? 4 : 0) | (b.w << 4);
      api.pushState(b.id, now, [r2(b.x), r2(b.y), 0, r2(b.yaw), r2(b.pitch), fl, b.floorY]);
    }
  }
  function tickBot(b, H, P, dt, now, hide) {
    const D = b.D;
    b.aiming = false; b.running = false; b.mx = 0; b.my = 0;
    // weapon timers
    if (b.cd > 0) b.cd -= dt;
    if (b.swap > 0) b.swap -= dt;
    if (b.reload > 0) { b.reload -= dt; if (b.reload <= 0) b.mags[b.w] = WEAPONS[b.w].mag; }
    if (H.phase === "over") { b.crouch = false; b.vx = b.vy = 0; b.spd = 0; return; }
    let speed = 0;
    const hs = H.mode === "hs" && H.phase !== "lobby";
    // ---- Hide & Seek ----
    if (hs && P.role === "seeker" && H.phase === "hide") { b.vx = b.vy = 0; b.spd = 0; b.target = null; return; }
    if (hs && P.role === "hider") {
      hiderWatch(b, H, now);
      const g = hiderGoal(b, H, now, hide);
      if (g) {
        const d = steer(b, g[0], g[1], now);
        const sprint = d > 12 || b.flee;
        speed = D.speed * (sprint ? 1.5 : 1); b.running = !!sprint;
        turnTo(b, Math.atan2(-b.mx, b.my), 0, D.turn, dt);
      } else b.pitch *= 0.9;
      moveBot(b, dt, speed, now);
      b.still = b.spd < 0.3 ? b.still + dt : 0;
      return;
    }
    // ---- perception ----
    if (now >= b.percT && H.phase !== "lobby") { b.percT = now + 170 + Math.random() * 60; perceive(b, H, now); }
    if (H.phase === "lobby") { b.target = null; b.vis = false; }
    const fighting = b.target && b.vis && now - b.visT < 600;
    // idle reload
    if (!fighting && b.reload <= 0 && b.mags[b.w] < WEAPONS[b.w].mag * 0.35 && now - b.visT > 1500) b.reload = WEAPONS[b.w].reload;
    if (!fighting && b.primary === SNIPER && b.w !== SNIPER && b.swap <= 0) { b.w = SNIPER; b.swap = 0.5; }
    // objective goal
    let goal = null;
    if (H.phase === "lobby") goal = wanderGoal(b, now);
    else if (hs) goal = seekerGoal(b, H, now, hide, dt);
    else if (H.mode === "ctf") goal = ctfGoal(b, H, now);
    else goal = huntGoal(b, H, now);
    // CTF: grab / return flags when standing on them
    if (H.mode === "ctf" && H.phase === "play" && H.flags && now > b.actT) {
      for (const t of ["r", "b"]) {
        const f = H.flags[t];
        if (!f.carrier && Math.hypot(f.x - b.x, f.y - b.y) < 3 && ((t !== P.team && !P.carry) || (t === P.team && !f.home))) { api.ctfAct(b.id); b.actT = now + 300; break; }
      }
    }
    const objectiveRun = H.mode === "ctf" && (P.carry || (goal && b.ctf === "att" && Math.hypot(goal[0] - b.x, goal[1] - b.y) < 15));
    if (fighting) {
      const d = fight(b, H, dt, now);
      if (objectiveRun && goal) { steer(b, goal[0], goal[1], now); speed = D.speed * 0.9; b.crouch = false; }
      else { const m = fightMove(b, H, dt, now, d); speed = D.speed * m; }
    } else {
      b.crouch = false; b.trackT = Math.max(0, b.trackT - dt * 2);
      if (goal) {
        const d = steer(b, goal[0], goal[1], now);
        if (d > 1.2) {
          const sprint = d > 25 && H.phase !== "lobby";
          speed = D.speed * (sprint ? 1.5 : H.phase === "lobby" ? 0.7 : 1);
          b.running = sprint;
        }
        // look where we're going, or toward the remembered threat when close to it
        let ly = Math.atan2(-b.mx, b.my);
        if (b.mem && now - b.mem.t < 3000) { ly = yawTo(b.mem.x - b.x, b.mem.y - b.y); b.running = false; speed = Math.min(speed, D.speed); }
        if (speed > 0 || (b.mem && now - b.mem.t < 3000)) turnTo(b, ly, 0, D.turn * 0.7, dt);
        else b.pitch *= 0.9;
      }
    }
    moveBot(b, dt, speed, now);
    b.still = b.spd < 0.3 ? b.still + dt : 0;
  }

  return {
    add: (id, diff) => { add(id, diff); },
    remove: (id) => { bots.delete(id); },
    has: (id) => bots.has(id),
    clear: () => bots.clear(),
    list: () => [...bots.keys()],
    setDifficulty: (id, diff) => { const b = bots.get(id); if (b && DIFF[diff]) { b.diff = diff; b.D = DIFF[diff]; } },
    onSpawn, onRound, hurt, noise, ping, update,
    // exposed for testing / debugging
    _nav: () => nav(), _astar: astar, _nearestNode: nearestNode,
  };
}
