// Google Maps 3D-style camera navigation for the campus map.
//
// State is spherical around a ground target: target (x, z on y = 0), distance, tilt (0 = straight
// down, measured from vertical) and heading (0 = looking north / -z, increasing clockwise seen
// from above, so PI/2 looks east / +x). Gestures either move the state directly (drag-pan keeps the
// grabbed ground point exactly under the pointer) or set goal values that the current state eases
// toward with frame-rate independent exponential damping. update(dt) is allocation-free and returns
// false once everything has settled, so the render loop can idle.
import * as THREE from "three";

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const wrapPI = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const damp = (k, dt) => 1 - Math.exp(-k * dt);

/** World-space bounds {minX,maxX,minZ,maxZ} from the campus data extent (data y = north = -z). */
export function boundsFromExtent(e, margin = 120) {
  return { minX: e.minX - margin, maxX: e.maxX + margin, minZ: -e.maxY - margin, maxZ: -e.minY + margin };
}

/**
 * @param {object} o
 * @param {THREE.PerspectiveCamera} o.camera
 * @param {HTMLElement} o.dom                 element that receives pointer / wheel events (the canvas)
 * @param {{minX,maxX,minZ,maxZ}} [o.bounds]  world-space box the target must stay in (soft edge)
 * @param {object} [o.home]                   {target, position} or {target, distance, tilt, heading}
 * @param {(x:number,z:number)=>number} [o.getGroundHeight]  ground height under the camera
 * @param {()=>void} [o.onChange]             called from update() whenever the camera moved
 * @param {()=>void} [o.onInteract]           called when the user starts a gesture (hide hints etc.)
 * @param {(p:number[])=>number[]} [o.toXZ]   footprint point -> [x, z] (default: data [x, y] -> [x, -y])
 * @param {boolean} [o.keyboard=true]
 */
export function createMapNav(o) {
  const { camera, dom } = o;
  const toXZ = o.toXZ || ((p) => [p[0], -p[1]]);
  const getGroundHeight = o.getGroundHeight || null;

  const nav = new THREE.EventDispatcher();
  nav.target = new THREE.Vector3();
  nav.enabled = true;
  nav.minDistance = 15;
  nav.maxDistance = 2500;
  nav.maxPolarAngle = 1.31;          // ~75 deg from vertical
  nav.farTilt = 0.55;                // max tilt when fully zoomed out
  nav.farTiltStart = 650;            // distance where the far-out tilt limit starts to bite
  nav.minCameraHeight = 2;
  nav.screenSpacePanning = false;    // compatibility only; panning is always on the ground plane
  nav.bounds = o.bounds || null;
  nav.locked = false;

  // ---- state (plain numbers: no allocations per frame) ----
  let tx = 0, tz = 0, d = 400, t = 0.8, h = 0;        // current
  let gx = 0, gz = 0, gd = 400, gt = 0.8, gh = 0;     // goal
  let lx = NaN, lz = NaN, ld = NaN, lt = NaN, lh = NaN; // last applied
  let lpx = NaN, lpy = NaN, lpz = NaN;                // last camera position we wrote
  let pendingMoved = true;
  let anchorOn = false, ax = 0, az = 0;               // zoom anchor (ground point kept under the cursor)
  let vx = 0, vz = 0, vh = 0;                         // inertia (m/s, rad/s)
  let lastNow = 0;

  const flight = { on: false, el: 0, dur: 1, x0: 0, z0: 0, x1: 0, z1: 0, ld0: 0, ld1: 0, bump: 0, t0: 0, t1: 0, h0: 0, h1: 0, resolve: null };

  // ---- helpers ----
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const hit = new THREE.Vector3();
  let rect = dom.getBoundingClientRect();
  const refreshRect = () => { rect = dom.getBoundingClientRect(); };

  function maxTiltFor(dist) {
    const lim = nav.maxPolarAngle;
    const a = Math.min(nav.farTiltStart, nav.maxDistance * 0.5);
    if (dist <= a) return lim;
    return lerp(lim, Math.min(lim, nav.farTilt), smooth((dist - a) / (nav.maxDistance - a)));
  }
  function softAxis(v, lo, hi, r) {
    if (v > hi) return hi + r * (1 - Math.exp(-(v - hi) / r));
    if (v < lo) return lo - r * (1 - Math.exp(-(lo - v) / r));
    return v;
  }

  /** Write the current state to the camera. */
  function apply() {
    let ct = t;
    const st0 = Math.sin(ct);
    // keep the camera above the ground: lower the tilt (look more steeply down) if needed
    let minY = nav.minCameraHeight;
    if (getGroundHeight) {
      const camX = tx - Math.sin(h) * st0 * d, camZ = tz + Math.cos(h) * st0 * d;
      minY += Math.max(0, getGroundHeight(camX, camZ) || 0);
    }
    if (d * Math.cos(ct) < minY && minY < d) { ct = Math.acos(minY / d); t = ct; if (gt > ct) gt = ct; }
    const st = Math.sin(ct), cs = Math.cos(ct);
    camera.position.set(tx - Math.sin(h) * st * d, cs * d, tz + Math.cos(h) * st * d);
    camera.rotation.set(-(Math.PI / 2 - ct), -h, 0, "YXZ");
    camera.updateMatrixWorld();
    nav.target.set(tx, 0, tz);
    lx = tx; lz = tz; ld = d; lt = t; lh = h;
    lpx = camera.position.x; lpy = camera.position.y; lpz = camera.position.z;
  }
  function syncGoals() { gx = tx; gz = tz; gd = d; gt = t; gh = h; }

  /** Adopt whatever camera.position / nav.target currently are (used after external changes). */
  function syncFromCamera() {
    const p = camera.position;
    tx = nav.target.x; tz = nav.target.z;
    const ox = p.x - tx, oy = p.y, oz = p.z - tz;
    d = Math.max(1e-3, Math.hypot(ox, oy, oz));
    t = Math.acos(clamp(oy / d, -1, 1));
    if (Math.hypot(ox, oz) > 1e-6) h = Math.atan2(-ox, oz);
    d = clamp(d, nav.minDistance, nav.maxDistance);
    t = clamp(t, 0, nav.maxPolarAngle);
    syncGoals(); stopMotion(); apply(); pendingMoved = true;
  }

  /** Ground point (y = 0) under client coordinates, written into `hit`. Capped near the horizon. */
  function groundAt(cx, cy) {
    ndc.set(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const ro = ray.ray.origin, rd = ray.ray.direction;
    const maxT = Math.max(1500, d * 6);
    let k = rd.y < -1e-4 ? -ro.y / rd.y : maxT;
    if (k > maxT) k = maxT;
    hit.set(ro.x + rd.x * k, 0, ro.z + rd.z * k);
    return hit;
  }

  function stopMotion() { vx = vz = vh = 0; anchorOn = false; }
  function cancelFlight() { if (flight.on) { flight.on = false; syncGoals(); const r = flight.resolve; flight.resolve = null; if (r) r(false); } }
  function interact() { cancelFlight(); stopMotion(); if (o.onInteract) o.onInteract(); }

  // ---- home ----
  const home = { x: 0, z: 0, d: 400, t: 0.85, h: 0 };
  function setHome(hm) {
    if (!hm) return;
    const T = hm.target;
    home.x = T.x; home.z = T.z;
    if (hm.position) {
      const p = hm.position, ox = p.x - T.x, oy = p.y - (T.y || 0), oz = p.z - T.z;
      home.d = Math.hypot(ox, oy, oz); home.t = Math.acos(oy / home.d); home.h = Math.atan2(-ox, oz);
    } else {
      if (hm.distance != null) home.d = hm.distance;
      if (hm.tilt != null) home.t = hm.tilt;
      if (hm.heading != null) home.h = hm.heading;
    }
  }
  setHome(o.home);
  tx = gx = home.x; tz = gz = home.z; d = gd = home.d; t = gt = home.t; h = gh = home.h;
  apply();

  // ---- public: animated moves ----
  function zoomBy(factor, screenPoint) {
    if (!nav.enabled) return;
    cancelFlight(); vx = vz = 0;
    const nd = clamp(gd * factor, nav.minDistance, nav.maxDistance);
    if (screenPoint) {
      refreshRect(); groundAt(screenPoint.x ?? screenPoint[0], screenPoint.y ?? screenPoint[1]);
      anchorOn = true; ax = hit.x; az = hit.z;
    } else anchorOn = false;
    gd = nd;
  }
  function rotateBy(dh) { if (!nav.enabled || nav.locked) return; cancelFlight(); gh += dh; }
  function tiltBy(dt_) { if (!nav.enabled || nav.locked) return; cancelFlight(); gt = clamp(gt + dt_, 0, maxTiltFor(gd)); }
  function setHeading(v) { cancelFlight(); gh = h + wrapPI(v - h); }
  function setTilt(v) { cancelFlight(); gt = clamp(v, 0, maxTiltFor(gd)); }
  function resetNorth(alsoTilt = false) { cancelFlight(); gh = h + wrapPI(-h); if (alsoTilt) gt = 0; }

  /**
   * Fly to a view along a smooth arc (zooms out in the middle of long hops).
   * @param {{target?:{x,z}|number[], distance?:number, tilt?:number, heading?:number, duration?:number}} v
   * duration in ms (auto from the distance travelled if omitted). Resolves true when it lands,
   * false if a gesture interrupts it.
   */
  function flyTo(v = {}) {
    cancelFlight(); stopMotion();
    let x1 = tx, z1 = tz;
    if (v.target) { if (Array.isArray(v.target)) { x1 = v.target[0]; z1 = v.target[1]; } else { x1 = v.target.x; z1 = v.target.z; } }
    const b = nav.bounds;
    if (b) { x1 = clamp(x1, b.minX, b.maxX); z1 = clamp(z1, b.minZ, b.maxZ); }
    const d1 = clamp(v.distance ?? d, nav.minDistance, nav.maxDistance);
    const t1 = clamp(v.tilt ?? t, 0, maxTiltFor(d1));
    const h1 = h + wrapPI((v.heading ?? h) - h);
    const travel = Math.hypot(x1 - tx, z1 - tz);
    const ld0 = Math.log(d), ld1 = Math.log(d1);
    const peak = Math.min(nav.maxDistance * 1.1, Math.max(d, d1, travel * 0.75));
    const bump = Math.max(0, Math.log(peak) - Math.max(ld0, ld1));
    const auto = 650 + 300 * Math.log2(1 + travel / Math.max(40, Math.min(d, d1) * 0.6)) + 260 * Math.abs(ld1 - ld0) + 120 * Math.abs(h1 - h);
    Object.assign(flight, {
      on: true, el: 0, dur: Math.max(1, (v.duration ?? clamp(auto, 650, 2600)) / 1000),
      x0: tx, z0: tz, x1, z1, ld0, ld1, bump, t0: t, t1, h0: h, h1,
    });
    pendingMoved = true;
    return new Promise((res) => { flight.resolve = res; });
  }

  /** Frame a building: footprint `pts` (data coords) + `height`, oblique view facing its longest side. */
  function focusBuilding(bd, opt = {}) {
    const pts = bd.pts.map(toXZ);
    const H = opt.height ?? bd.height ?? 12;
    // area-weighted centroid
    let A = 0, cx = 0, cz = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length], c = x0 * z1 - x1 * z0;
      A += c; cx += (x0 + x1) * c; cz += (z0 + z1) * c;
    }
    if (Math.abs(A) > 1e-6) { cx /= 3 * A; cz /= 3 * A; } else { cx = pts.reduce((s, p) => s + p[0], 0) / pts.length; cz = pts.reduce((s, p) => s + p[1], 0) / pts.length; }
    // longest side
    let best = -1, ex = 1, ez = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length], L = Math.hypot(x1 - x0, z1 - z0);
      if (L > best) { best = L; ex = (x1 - x0) / L; ez = (z1 - z0) / L; }
    }
    let head = opt.heading;
    if (head == null) {
      // look along one of the two normals of that side; pick the one needing the least turn
      const ha = Math.atan2(-ez, -ex), hb = Math.atan2(ez, ex); // forward = (sin h, -cos h) = ±(-ez, ex)
      head = Math.abs(wrapPI(ha - h)) <= Math.abs(wrapPI(hb - h)) ? ha : hb;
    }
    const tilt = opt.tilt ?? 0.96; // ~55 deg
    // half extents along the side (width) and across it (depth)
    const nx = -ez, nz = ex;
    let w = 0, dep = 0;
    for (const [x, z] of pts) { w = Math.max(w, Math.abs((x - cx) * ex + (z - cz) * ez)); dep = Math.max(dep, Math.abs((x - cx) * nx + (z - cz) * nz)); }
    const vf = THREE.MathUtils.degToRad(camera.fov) / 2;
    const hf = Math.atan(Math.tan(vf) * camera.aspect);
    const pad = opt.padding ?? 1.6;
    const needW = w / Math.tan(hf);
    const needH = (dep * Math.cos(tilt) + H * Math.sin(tilt)) / Math.tan(vf);
    const dist = clamp(Math.max(needW, needH, opt.minDistance ?? 45) * pad, nav.minDistance, nav.maxDistance);
    return flyTo({ target: [cx, cz], distance: dist, tilt, heading: head, duration: opt.duration });
  }

  // ---- per-frame update ----
  const keys = { f: 0, b: 0, l: 0, r: 0, zi: 0, zo: 0, rl: 0, rr: 0, tu: 0, td: 0 };
  let kvx = 0, kvz = 0; // keyboard pan velocity (view frame: forward, right)
  const anyKey = () => keys.f | keys.b | keys.l | keys.r | keys.zi | keys.zo | keys.rl | keys.rr | keys.tu | keys.td;
  const changeEvt = { type: "change" };

  function update(dt) {
    const now = performance.now();
    if (dt == null) dt = lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 1 / 60;
    lastNow = now;
    if (!nav.enabled) { if (anyKey()) releaseKeys(); return false; }

    // someone else moved the camera or target (walk mode exit, debugging...): adopt it
    const T = nav.target, P = camera.position;
    if (T.x !== lx || T.z !== lz || P.x !== lpx || P.y !== lpy || P.z !== lpz) syncFromCamera();

    if (flight.on) {
      flight.el += dt;
      const u = clamp(flight.el / flight.dur, 0, 1), e = easeInOut(u);
      tx = lerp(flight.x0, flight.x1, e); tz = lerp(flight.z0, flight.z1, e);
      d = Math.exp(lerp(flight.ld0, flight.ld1, e) + flight.bump * 4 * e * (1 - e));
      h = lerp(flight.h0, flight.h1, e);
      t = Math.min(lerp(flight.t0, flight.t1, e), maxTiltFor(d));
      syncGoals();
      if (u >= 1) { flight.on = false; const r = flight.resolve; flight.resolve = null; if (r) r(true); }
    } else {
      // keyboard
      if (anyKey()) {
        const sp = d * 0.9;
        const kf = (keys.f - keys.b) * sp, kr = (keys.r - keys.l) * sp, a = damp(9, dt);
        kvx += (kf - kvx) * a; kvz += (kr - kvz) * a;
        if (keys.zi || keys.zo) { gd = clamp(gd * Math.exp((keys.zo - keys.zi) * 1.6 * dt), nav.minDistance, nav.maxDistance); anchorOn = false; }
        if (!nav.locked) { gh += (keys.rr - keys.rl) * 1.3 * dt; gt = clamp(gt + (keys.tu - keys.td) * 0.9 * dt, 0, maxTiltFor(gd)); }
      } else if (kvx || kvz) {
        const a = damp(7, dt); kvx -= kvx * a; kvz -= kvz * a;
        if (Math.abs(kvx) + Math.abs(kvz) < d * 0.002) kvx = kvz = 0;
      }
      if (kvx || kvz) {
        const sh = Math.sin(h), ch = Math.cos(h);
        const mx = (sh * kvx + ch * kvz) * dt, mz = (-ch * kvx + sh * kvz) * dt;
        tx += mx; tz += mz; gx += mx; gz += mz;
      }
      // inertia
      if (vx || vz) {
        tx += vx * dt; tz += vz * dt; gx = tx; gz = tz;
        const a = Math.exp(-3.2 * dt); vx *= a; vz *= a;
        if (Math.hypot(vx, vz) < d * 0.01) vx = vz = 0;
      }
      if (vh) {
        gh += vh * dt; const a = Math.exp(-3.5 * dt); vh *= a;
        if (Math.abs(vh) < 0.01) vh = 0;
      }
      // limits on the goals
      gd = clamp(gd, nav.minDistance, nav.maxDistance);
      gt = clamp(gt, 0, maxTiltFor(gd));
      const b = nav.bounds;
      if (b && !dragging) {
        const ox = clamp(gx, b.minX, b.maxX), oz = clamp(gz, b.minZ, b.maxZ);
        if (ox !== gx || oz !== gz) { gx = ox; gz = oz; vx = vz = 0; kvx = kvz = 0; }
      }
      // ease current toward goals
      const dPrev = d;
      if (gd !== d) {
        d = Math.exp(lerp(Math.log(d), Math.log(gd), damp(11, dt)));
        if (Math.abs(d / gd - 1) < 2e-4) d = gd;
      }
      if (anchorOn) {
        const s = d / dPrev;
        if (s !== 1) { const sx = (tx - ax) * (s - 1), sz = (tz - az) * (s - 1); tx += sx; tz += sz; gx += sx; gz += sz; }
        if (d === gd) anchorOn = false;
      }
      if (gt !== t) { t += (gt - t) * damp(14, dt); if (Math.abs(gt - t) < 2e-4) t = gt; }
      if (gh !== h) { h += (gh - h) * damp(14, dt); if (Math.abs(gh - h) < 2e-4) h = gh; }
      if (gx !== tx || gz !== tz) {
        const a = damp(9, dt); tx += (gx - tx) * a; tz += (gz - tz) * a;
        if (Math.abs(gx - tx) + Math.abs(gz - tz) < 1e-3) { tx = gx; tz = gz; }
      }
      // tilt limit while zoomed far out
      const mt = maxTiltFor(d); if (t > mt) t = mt;
      // keep heading numbers small
      if (Math.abs(h) > 100 && !flight.on) { const k = Math.round(h / TAU) * TAU; h -= k; gh -= k; }
    }

    let moved = pendingMoved;
    if (tx !== lx || tz !== lz || d !== ld || t !== lt || h !== lh) { apply(); moved = true; }
    pendingMoved = false;
    if (moved) { if (o.onChange) o.onChange(); nav.dispatchEvent(changeEvt); }
    return moved;
  }

  // ---- pointer gestures ----
  const pointers = new Map(); // id -> {x, y, sx, sy, type}
  let mode = "none";          // pan | rotate | tilt | touch2 | dtap | tapzoom
  let dragging = false;
  const gest = { id: -1, sx: 0, sy: 0, moved: false, multi: false, button: 0, noClick: false, type: "mouse" };
  let lastUp = { id: -1, click: false, time: 0 };
  let lastTap = { time: 0, x: 0, y: 0 };
  let lastPointerType = "mouse";
  let gX = 0, gZ = 0;         // grabbed ground point
  let rX = 0, rZ = 0;         // un-rubber-banded target while dragging
  let px0 = 0, py0 = 0;       // previous pointer position (rotate / tilt / dtap)
  let dtapD = 0, dtapY = 0;
  const two = { mx: 0, my: 0, dist: 0, ang: 0, decided: false, tilt: false, acc: 0, dy1: 0, dy2: 0, dx1: 0, dx2: 0, dd: 0 };
  // inertia samples (ring buffer)
  const NS = 8, sT = new Float64Array(NS), sX = new Float64Array(NS), sZ = new Float64Array(NS), sH = new Float64Array(NS);
  let sN = 0, sI = 0;
  function sample() { sT[sI] = performance.now(); sX[sI] = rX; sZ[sI] = rZ; sH[sI] = gh; sI = (sI + 1) % NS; sN = Math.min(NS, sN + 1); }
  function velocity(out) { // -> fills out {x, z, h}; zero if the pointer had stopped
    out.x = out.z = out.h = 0;
    if (sN < 2) return out;
    const li = (sI - 1 + NS) % NS, now = performance.now();
    if (now - sT[li] > 60) return out;
    let oi = li;
    for (let k = 1; k < sN; k++) { const i = (li - k + NS) % NS; if (sT[li] - sT[i] > 110) break; oi = i; }
    const span = (sT[li] - sT[oi]) / 1000;
    if (span < 0.012) return out;
    out.x = (sX[li] - sX[oi]) / span; out.z = (sZ[li] - sZ[oi]) / span; out.h = (sH[li] - sH[oi]) / span;
    return out;
  }
  const vel = { x: 0, z: 0, h: 0 };

  function setTargetFromRaw() {
    const b = nav.bounds;
    if (b) { const r = 25 + d * 0.12; tx = softAxis(rX, b.minX, b.maxX, r); tz = softAxis(rZ, b.minZ, b.maxZ, r); }
    else { tx = rX; tz = rZ; }
    gx = tx; gz = tz;
  }
  /** Move so the grabbed ground point (gX, gZ) is under client point (cx, cy). */
  function panTo(cx, cy) {
    groundAt(cx, cy);
    rX = tx + (gX - hit.x); rZ = tz + (gZ - hit.z);
    setTargetFromRaw(); apply(); pendingMoved = true;
  }
  function grab(cx, cy) { groundAt(cx, cy); gX = hit.x; gZ = hit.z; rX = tx; rZ = tz; sN = 0; sample(); }

  function twoState() {
    const it = pointers.values(), a = it.next().value, b = it.next().value;
    return { a, b, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, dist: Math.hypot(b.x - a.x, b.y - a.y), ang: Math.atan2(b.y - a.y, b.x - a.x) };
  }

  function onDown(e) {
    lastPointerType = e.pointerType;
    if (!nav.enabled) return;
    if (e.pointerType === "mouse" && e.button > 2) return;
    if (pointers.size >= 2) return;
    try { dom.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    refreshRect();
    interact();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    if (pointers.size === 1) {
      Object.assign(gest, { id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false, multi: false, button: e.button, noClick: false, type: e.pointerType });
      px0 = e.clientX; py0 = e.clientY;
      dragging = true;
      if (e.pointerType === "mouse") {
        const mod = e.ctrlKey || e.metaKey || e.shiftKey;
        if (e.button === 2 || (e.button === 0 && mod)) mode = nav.locked ? "pan" : "rotate";
        else if (e.button === 1) { mode = nav.locked ? "none" : "tilt"; e.preventDefault(); }
        else mode = "pan";
        if (e.button !== 0 || mod) gest.noClick = true;
      } else {
        const now = performance.now();
        if (now - lastTap.time < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
          mode = "dtap"; gest.noClick = true; dtapD = d; dtapY = e.clientY;
          groundAt(e.clientX, e.clientY); ax = hit.x; az = hit.z;
        } else mode = "pan";
        lastTap.time = 0;
      }
      if (mode === "pan") grab(e.clientX, e.clientY);
      else { sN = 0; rX = tx; rZ = tz; sample(); }
    } else {
      // second finger: pinch / twist / two-finger tilt
      gest.multi = true; gest.noClick = true; mode = "touch2";
      const s = twoState();
      Object.assign(two, { mx: s.mx, my: s.my, dist: s.dist, ang: s.ang, decided: nav.locked, tilt: false, acc: 0, dy1: 0, dy2: 0, dx1: 0, dx2: 0, dd: 0 });
      rX = tx; rZ = tz; sN = 0; sample();
    }
  }

  function onMove(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    if (!nav.enabled) { pointers.clear(); mode = "none"; dragging = false; return; }
    const ox = p.x, oy = p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (!gest.moved && Math.hypot(p.x - p.sx, p.y - p.sy) > (e.pointerType === "mouse" ? 5 : 10)) gest.moved = true;

    if (mode === "pan" && pointers.size === 1) { panTo(p.x, p.y); sample(); return; }
    if (mode === "rotate") {
      const dx = p.x - px0, dy = p.y - py0; px0 = p.x; py0 = p.y;
      gh -= dx * (TAU / Math.max(600, rect.width * 1.1));
      gt = clamp(gt - dy * 0.006, 0, maxTiltFor(gd));
      sample(); return;
    }
    if (mode === "tilt") { const dy = p.y - py0; px0 = p.x; py0 = p.y; gt = clamp(gt - dy * 0.006, 0, maxTiltFor(gd)); return; }
    if (mode === "dtap" || mode === "tapzoom") {
      if (mode === "dtap" && Math.abs(p.y - dtapY) > 8) { mode = "tapzoom"; dtapY = p.y; dtapD = d; }
      if (mode === "tapzoom") {
        const nd = clamp(dtapD * Math.exp(-(p.y - dtapY) * 0.009), nav.minDistance, nav.maxDistance);
        const s = nd / d;
        tx = ax + (tx - ax) * s; tz = az + (tz - az) * s; d = nd;
        syncGoals(); apply(); pendingMoved = true;
      }
      return;
    }
    if (mode === "touch2" && pointers.size === 2) {
      const s = twoState();
      if (!two.decided) {
        // which finger moved how much (this event moves only one of them)
        const first = p === s.a;
        if (first) { two.dx1 += p.x - ox; two.dy1 += p.y - oy; } else { two.dx2 += p.x - ox; two.dy2 += p.y - oy; }
        // two.* still holds the gesture start until a mode is chosen, so nothing is lost meanwhile
        two.dd = Math.abs(s.dist - two.dist) + Math.abs(wrapPI(s.ang - two.ang)) * s.dist * 0.5;
        const vy1 = Math.abs(two.dy1), vy2 = Math.abs(two.dy2);
        if (vy1 + vy2 + two.dd > 24) {
          two.decided = true;
          two.tilt = two.dy1 * two.dy2 > 0 && vy1 > 2 * Math.abs(two.dx1) && vy2 > 2 * Math.abs(two.dx2) && two.dd < 0.5 * Math.min(vy1, vy2) + 6;
        }
        if (!two.decided) return;
      }
      if (two.tilt) {
        gt = clamp(gt - (s.my - two.my) * 0.007, 0, maxTiltFor(gd));
      } else {
        // zoom + twist about the ground point under the previous midpoint, then pan it to the new midpoint
        groundAt(two.mx, two.my);
        const qx = hit.x, qz = hit.z;
        let sc = two.dist / Math.max(1, s.dist);
        const nd = clamp(d * sc, nav.minDistance, nav.maxDistance); sc = nd / d;
        tx = qx + (tx - qx) * sc; tz = qz + (tz - qz) * sc; d = nd;
        if (!nav.locked) {
          const dh = -wrapPI(s.ang - two.ang), c = Math.cos(dh), sn = Math.sin(dh);
          const rx = tx - qx, rz = tz - qz;
          tx = qx + rx * c - rz * sn; tz = qz + rx * sn + rz * c; h += dh;
        }
        syncGoals(); apply();
        groundAt(s.mx, s.my);
        rX = tx + (qx - hit.x); rZ = tz + (qz - hit.z);
        setTargetFromRaw(); syncGoals(); apply(); pendingMoved = true;
      }
      two.dist = s.dist; two.ang = s.ang; two.mx = s.mx; two.my = s.my;
      sample();
    }
  }

  function onUp(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    pointers.delete(e.pointerId);
    try { if (e.type !== "lostpointercapture") dom.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    const click = e.type === "pointerup" && !gest.moved && !gest.multi && !gest.noClick;
    lastUp = { id: e.pointerId, click, time: performance.now() };
    if (!nav.enabled) { pointers.clear(); mode = "none"; dragging = false; return; }

    if (pointers.size === 1) {
      // one finger left after a two-finger gesture: carry on panning with it
      const q = pointers.values().next().value;
      mode = "pan"; grab(q.x, q.y);
      return;
    }
    if (pointers.size > 0) return;
    dragging = false;
    const now = performance.now();
    if (mode === "dtap") {
      zoomBy(0.5, { x: e.clientX, y: e.clientY });
    } else if (mode === "pan" || mode === "touch2") {
      velocity(vel);
      const sp = Math.hypot(vel.x, vel.z);
      if (sp > d * 0.25) { const k = Math.min(1, (d * 5) / sp); vx = vel.x * k; vz = vel.z * k; }
      if (!nav.locked && mode === "touch2" && Math.abs(vel.h) > 0.6) vh = clamp(vel.h, -6, 6) * 0.6;
    } else if (mode === "rotate") {
      velocity(vel);
      if (Math.abs(vel.h) > 0.5) vh = clamp(vel.h, -6, 6) * 0.5;
    }
    if (gest.type !== "mouse") lastTap = click ? { time: now, x: e.clientX, y: e.clientY } : { time: 0, x: 0, y: 0 };
    mode = "none";
  }

  function onWheel(e) {
    if (!nav.enabled) return;
    e.preventDefault();
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16; else if (e.deltaMode === 2) dy *= 400;
    if (Math.abs(dy) < 1e-3) return;
    const f = clamp(Math.exp(dy * (e.ctrlKey ? 0.011 : 0.0024)), 0.5, 2);
    if (flight.on || vx || vz) { cancelFlight(); vx = vz = 0; }
    if (o.onInteract) o.onInteract();
    zoomBy(f, { x: e.clientX, y: e.clientY });
  }
  function onDbl(e) {
    if (!nav.enabled || lastPointerType !== "mouse") return;
    e.preventDefault();
    zoomBy(e.shiftKey ? 2.2 : 0.45, { x: e.clientX, y: e.clientY });
  }
  let gsScale = 1;
  const onGestureStart = (e) => { e.preventDefault(); gsScale = 1; };
  const onGestureChange = (e) => {
    e.preventDefault();
    if (!nav.enabled || pointers.size) return; // iOS sends these for touch pinches too: pointer events handle those
    zoomBy(clamp(gsScale / e.scale, 0.5, 2), { x: e.clientX, y: e.clientY }); gsScale = e.scale;
  };
  const onContext = (e) => e.preventDefault();

  // ---- keyboard ----
  function typing(el) { return el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)); }
  function releaseKeys() { for (const k in keys) keys[k] = 0; }
  function keyMap(e) {
    const c = e.code, k = e.key;
    if (e.shiftKey && (c === "ArrowLeft" || c === "ArrowRight" || c === "ArrowUp" || c === "ArrowDown"))
      return { ArrowLeft: "rr", ArrowRight: "rl", ArrowUp: "tu", ArrowDown: "td" }[c];
    switch (c) {
      case "ArrowUp": case "KeyW": return "f";
      case "ArrowDown": case "KeyS": return "b";
      case "ArrowLeft": case "KeyA": return "l";
      case "ArrowRight": case "KeyD": return "r";
      case "KeyQ": return "rl";
      case "KeyE": return "rr";
      case "PageUp": return "tu";
      case "PageDown": return "td";
      case "NumpadAdd": return "zi";
      case "NumpadSubtract": return "zo";
    }
    if (k === "+" || k === "=") return "zi";
    if (k === "-" || k === "_") return "zo";
    return null;
  }
  function onKeyDown(e) {
    if (!nav.enabled || e.ctrlKey || e.metaKey || e.altKey || typing(document.activeElement)) return;
    if (e.code === "KeyN") { resetNorth(); return; }
    const m = keyMap(e);
    if (!m) return;
    e.preventDefault();
    if (!keys[m]) { cancelFlight(); vx = vz = vh = 0; anchorOn = false; if (o.onInteract) o.onInteract(); }
    keys[m] = 1;
  }
  function onKeyUp(e) {
    const m = keyMap(e);
    if (m) keys[m] = 0;
    if (e.key === "Shift") { keys.rl = keys.rr = keys.tu = keys.td = 0; }
  }

  dom.style.touchAction = "none";
  dom.addEventListener("pointerdown", onDown);
  dom.addEventListener("pointermove", onMove);
  dom.addEventListener("pointerup", onUp);
  dom.addEventListener("pointercancel", onUp);
  dom.addEventListener("lostpointercapture", onUp);
  dom.addEventListener("wheel", onWheel, { passive: false });
  dom.addEventListener("dblclick", onDbl);
  dom.addEventListener("contextmenu", onContext);
  dom.addEventListener("gesturestart", onGestureStart);
  dom.addEventListener("gesturechange", onGestureChange);
  const kb = o.keyboard !== false;
  if (kb) { addEventListener("keydown", onKeyDown); addEventListener("keyup", onKeyUp); addEventListener("blur", releaseKeys); }
  addEventListener("resize", refreshRect);

  function dispose() {
    dom.removeEventListener("pointerdown", onDown);
    dom.removeEventListener("pointermove", onMove);
    dom.removeEventListener("pointerup", onUp);
    dom.removeEventListener("pointercancel", onUp);
    dom.removeEventListener("lostpointercapture", onUp);
    dom.removeEventListener("wheel", onWheel);
    dom.removeEventListener("dblclick", onDbl);
    dom.removeEventListener("contextmenu", onContext);
    dom.removeEventListener("gesturestart", onGestureStart);
    dom.removeEventListener("gesturechange", onGestureChange);
    if (kb) { removeEventListener("keydown", onKeyDown); removeEventListener("keyup", onKeyUp); removeEventListener("blur", releaseKeys); }
    removeEventListener("resize", refreshRect);
    cancelFlight();
  }

  /** True when the pointerup `ev` ends a plain click/tap (no drag, no pinch, primary button). */
  function wasClick(ev) {
    if (lastUp.id === ev.pointerId && performance.now() - lastUp.time < 1000) return lastUp.click;
    // our pointerup handler hasn't run yet (listener order): judge from the live gesture
    const p = pointers.get(ev.pointerId);
    if (!p) return false;
    return !gest.moved && !gest.multi && !gest.noClick && Math.hypot(ev.clientX - p.sx, ev.clientY - p.sy) <= (ev.pointerType === "mouse" ? 5 : 10);
  }

  Object.assign(nav, {
    update, dispose, flyTo, focusBuilding, zoomBy, rotateBy, tiltBy, setHeading, setTilt, resetNorth,
    setHome, syncFromCamera, wasClick,
    home: (duration) => flyTo({ target: [home.x, home.z], distance: home.d, tilt: home.t, heading: home.h, duration }),
    setLocked(v) { nav.locked = !!v; if (v) { vh = 0; gh = h; gt = t; } },
    isDragging: () => dragging && gest.moved,
    isFlying: () => flight.on,
    stop() { cancelFlight(); stopMotion(); syncGoals(); },
    /** Jump without animation. */
    jumpTo(v) { cancelFlight(); stopMotion(); if (v.target) { tx = v.target.x ?? v.target[0]; tz = v.target.z ?? v.target[1]; } if (v.distance != null) d = v.distance; if (v.tilt != null) t = v.tilt; if (v.heading != null) h = v.heading; syncGoals(); apply(); pendingMoved = true; },
  });
  Object.defineProperties(nav, {
    heading: { get: () => { let a = h % TAU; if (a < 0) a += TAU; return a > TAU - 1e-9 ? 0 : a; } }, // radians, 0 = north, clockwise
    tilt: { get: () => t },          // radians from vertical (0 = top-down)
    distance: { get: () => d },
    enableRotate: { get: () => !nav.locked, set: (v) => nav.setLocked(!v) }, // MapControls compatibility
  });
  return nav;
}

/**
 * A small compass button: the needle points north; tap/click resets north and the tilt.
 * Style is inline; place the returned element wherever you like (it has no positioning).
 */
export function createCompass(nav, { size = 44, resetTilt = true } = {}) {
  const el = document.createElement("button");
  el.type = "button";
  el.title = "Reset to north";
  el.setAttribute("aria-label", "Compass: reset to north");
  el.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;padding:0;margin:0;cursor:pointer;display:grid;place-items:center;` +
    "background:rgba(22,30,44,.82);border:1px solid rgba(255,255,255,.1);box-shadow:0 4px 16px rgba(0,0,0,.25);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);perspective:120px";
  el.innerHTML = `<svg viewBox="0 0 40 40" width="${size * 0.78}" height="${size * 0.78}" style="display:block;transition:none;will-change:transform">
    <circle cx="20" cy="20" r="18" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="1.5"/>
    <path d="M20 4 L25 20 L15 20 Z" fill="#ef4b4b"/><path d="M20 36 L25 20 L15 20 Z" fill="#e6ebf2"/>
    <circle cx="20" cy="20" r="2.2" fill="#161e2c"/>
    <text x="20" y="3.2" font-size="5.5" text-anchor="middle" fill="#fff" font-family="system-ui,sans-serif" font-weight="700" dominant-baseline="hanging" style="display:none">N</text></svg>`;
  const svg = el.firstElementChild;
  let lh = NaN, lt = NaN;
  const sync = () => {
    const hd = nav.heading, tl = nav.tilt;
    if (Math.abs(hd - lh) < 0.002 && Math.abs(tl - lt) < 0.01) return;
    lh = hd; lt = tl;
    svg.style.transform = `rotateX(${(tl * 0.55).toFixed(3)}rad) rotate(${(-hd).toFixed(4)}rad)`;
  };
  nav.addEventListener("change", sync);
  sync();
  el.addEventListener("click", () => { nav.resetNorth(resetTilt); });
  el.dispose = () => nav.removeEventListener("change", sync);
  return el;
}
