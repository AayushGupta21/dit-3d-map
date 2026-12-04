import * as THREE from "three";
import { buildWorld, buildingHeight, ribbon, toV3 } from "./world.js?v=1796159097";
import { sunPosition, sunVector, istMinutes, istDateAt, istMonth, sunTimes, fmtTime } from "./sun.js?v=1796159097";
import { buildGraph, route } from "./routing.js?v=1796159097";
import { openGMap } from "./gmap.js?v=1796159097";
import { createWalk } from "./walk.js?v=1796159097";
import { createMapNav, createCompass, boundsFromExtent } from "./mapnav.js?v=1796159097";
import { createTraffic } from "./traffic.js?v=1796159097";

const DATA = window.CAMPUS_DATA;
const BOOT = { t0: performance.now() }; // load timings (ms since this module started), shown in window.__dit.boot
const KEY = (window.DIT_CONFIG || {}).GOOGLE_MAPS_API_KEY || "";
const LAT = 30.3987, LNG = 78.0761;
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

const CATS = {
  academic: { label: "Academic", color: "#2bb39a" },
  hostel: { label: "Hostels", color: "#5b8def" },
  food: { label: "Food", color: "#f39c3c" },
  admin: { label: "Admin", color: "#b07fe0" },
  sports: { label: "Sports", color: "#74c44c" },
  other: { label: "Other", color: "#9aa6b6" },
};

// ---------- settings ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem("dit-" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("dit-" + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const isPhone = matchMedia("(max-width: 720px)").matches;
const isTouch = matchMedia("(pointer: coarse)").matches;
const weakDevice = (navigator.deviceMemory && navigator.deviceMemory <= 3) || (isPhone && (navigator.hardwareConcurrency || 8) <= 4);
const lite = store.get("lite", weakDevice);

// ---------- renderer / scene ----------
const canvas = $("scene");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lite, powerPreference: "high-performance" });
// Map view resolution cap: past 1.5x (1.25x on phones) the extra pixels cost far more than they show
// (with MSAA on top). Adaptive resolution (below) can go lower while the camera moves.
const MAP_PR = Math.min(window.devicePixelRatio, lite ? 1 : isTouch ? 1.25 : 1.5);
const basePR = MAP_PR;
renderer.setPixelRatio(basePR);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = !lite;
// Plain PCF: soft PCF takes ~4x the shadow texture reads per pixel, and the map view's shadow box is now
// tight enough (sized to the zoom) that the hard edge reads fine.
renderer.shadowMap.type = THREE.PCFShadowMap;
// The shadow map is only re-rendered when it changes (sun moved, shadow box re-centred / resized, a match
// running): see updateMapShadow(). Nothing that moves in the map view casts shadows.
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;

const scene = new THREE.Scene();
const fogLin = new THREE.Fog("#cfe3f2", 650, 2200), fogExp = new THREE.FogExp2("#cfe3f2", 0.0012);
scene.fog = fogLin;

const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 1, 6000);
const HOME = { target: new THREE.Vector3(-70, 0, 60), pos: new THREE.Vector3(-170, 300, 400) };
if (innerWidth < innerHeight) HOME.pos.sub(HOME.target).multiplyScalar(1.7).add(HOME.target); // portrait phones: start further out
camera.position.copy(HOME.pos);

// Google Maps-style 3D navigation: drag to move (ground stays under the finger), wheel / pinch zooms to the
// cursor, right-drag / two-finger twist rotates and tilts, double-tap zooms, flights arc smoothly (mapnav.js)
const controls = createMapNav({ camera, dom: canvas, bounds: boundsFromExtent(DATA.extent, 120),
  home: { target: HOME.target, position: HOME.pos }, onChange: () => markDirty(), onInteract: () => hideHint() });
controls.maxDistance = 1600;
// compass at the top of the zoom buttons: shows north, tap to straighten the view
{ const cmp = createCompass(controls, { size: 42 }); cmp.title = "Reset north and tilt"; cmp.style.marginBottom = "4px"; document.querySelector(".zoombtns")?.prepend(cmp); }

// ---------- lights + sky ----------
const hemi = new THREE.HemisphereLight("#dbe9ff", "#6b7a4a", 1.0);
scene.add(hemi);
const sun = new THREE.DirectionalLight("#fff4e0", 2.5);
sun.castShadow = !lite;
sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera;
sc.left = -420; sc.right = 420; sc.top = 420; sc.bottom = -420; sc.near = 50; sc.far = 1600;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);
const sunDir = new THREE.Vector3(0.3, 0.8, 0.5); // unit vector towards the sun (set by applyEnvironment)

const skyU = { uTop: { value: new THREE.Color("#4f8fdc") }, uHorizon: { value: new THREE.Color("#cfe3f2") }, uBottom: { value: new THREE.Color("#9fb56a") } };
const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), new THREE.ShaderMaterial({
  uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
  fragmentShader: `uniform vec3 uTop, uHorizon, uBottom; varying vec3 vP;
    void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(uHorizon, uTop, pow(clamp(h,0.0,1.0), 0.55)) : mix(uHorizon, uBottom, clamp(-h*6.0,0.0,1.0));
    // Distant foothills, strongest north of the campus. This is an illustrative skyline.
    vec3 d = normalize(vP);
    float a = atan(d.x, d.z);
    float north = smoothstep(-0.5, 0.85, -d.z);
    float farLine = 0.012 + north * (0.13 + 0.035*cos(5.0*a) + 0.016*sin(11.0*a) + 0.008*cos(23.0*a));
    float nearLine = farLine * 0.53 + north * 0.012*sin(9.0*a);
    c = mix(c, mix(uHorizon, uTop, 0.35)*0.85, 1.0-smoothstep(farLine-0.002,farLine+0.002,d.y));
    c = mix(c, mix(uHorizon, uBottom, 0.30)*0.70, 1.0-smoothstep(nearLine-0.002,nearLine+0.002,d.y));
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
     }`,
}));
sky.renderOrder = -1;
scene.add(sky);

// ---------- world ----------
const world = buildWorld(scene, DATA, { lite, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) });
BOOT.world = Math.round(performance.now() - BOOT.t0);
const graph = buildGraph(DATA.roads);
const traffic = createTraffic(scene, DATA, { lite, shadows: !lite });
traffic.visible = store.get("traffic", true);
const walk = createWalk({ camera, canvas, data: DATA, joystickEl: $("joystick"), knobEl: $("knob") });

// ---------- items (everything searchable / labelled) ----------
const items = [];
for (const b of DATA.buildings) items.push({ id: b.id, name: b.name, cat: b.cat, c: b.c, h: buildingHeight(b) + (b.roof === "red" ? 3 : 1.5), kind: "building", ref: b, area: polyArea(b.pts), sub: b.sub });
for (const f of DATA.features) items.push({ id: f.id, name: f.name, cat: f.cat, c: f.c, h: 2, kind: "feature", ref: f, area: polyArea(f.pts) * 0.3, sub: f.sub });
(DATA.connectors || []).forEach((c, i) => {
  const p = c.pts[Math.floor(c.pts.length / 2)];
  items.push({ id: c.name, name: c.name, cat: c.type === "gate" || c.type === "portico" ? "admin" : c.type === "amphitheatre" ? "sports" : c.type === "cafe" ? "food" : "other", c: p,
    h: c.type === "bridge" ? (c.deck || 6) + 4 : c.type === "ramp" ? (c.deck || 4) + 2 : 4, kind: "connector", ref: c, area: c.type === "bridge" ? 900 : 120, sub: c.sub });
});
DATA.places.forEach((p, i) => items.push({ id: "P" + i, name: p.name, cat: p.cat || "other", c: p.c, h: 3, kind: "place", ref: p, area: 50, sub: p.sub }));
function polyArea(pts) { let a = 0; for (let i = 0; i < pts.length; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length]; a += x1 * y2 - x2 * y1; } return Math.abs(a / 2); }
const byId = new Map(items.map((it) => [it.id, it]));

// ---------- environment: time, weather, season ----------
const env = { minutes: istMinutes(), live: true, weather: "clear", season: "auto", nightF: 0 };
const KEYS = [ // sun altitude (deg) keyframes
  { a: -14, top: "#070d1d", hor: "#121a31", sunC: "#7d93d8", sunI: 0.32, hemiI: 0.22, exp: 1.15 },
  { a: -5, top: "#1d2850", hor: "#3a3d63", sunC: "#8fa0e0", sunI: 0.3, hemiI: 0.35, exp: 1.05 },
  { a: 0, top: "#3e5a8e", hor: "#ee8a5a", sunC: "#ff8f52", sunI: 0.9, hemiI: 0.6, exp: 1.0 },
  { a: 6, top: "#5d8cc8", hor: "#f9b679", sunC: "#ffb066", sunI: 1.9, hemiI: 0.85, exp: 1.0 },
  { a: 15, top: "#5a96d8", hor: "#f3dcbc", sunC: "#ffe1b8", sunI: 2.6, hemiI: 1.0, exp: 1.0 },
  { a: 35, top: "#4b8bd8", hor: "#cfe3f2", sunC: "#fff3e2", sunI: 2.6, hemiI: 1.0, exp: 0.92 },
  { a: 90, top: "#3f80d4", hor: "#d3e6f4", sunC: "#fffaf2", sunI: 2.8, hemiI: 1.05, exp: 0.9 },
];
const c1 = new THREE.Color(), c2 = new THREE.Color();
function sample(alt) {
  let i = 0;
  while (i < KEYS.length - 2 && alt > KEYS[i + 1].a) i++;
  const A = KEYS[i], B = KEYS[i + 1];
  const t = clamp((alt - A.a) / (B.a - A.a), 0, 1);
  const mixC = (x, y) => c1.set(A[x]).lerp(c2.set(B[y || x]), t).clone();
  return { top: mixC("top"), hor: mixC("hor"), sunC: mixC("sunC"), sunI: lerp(A.sunI, B.sunI, t), hemiI: lerp(A.hemiI, B.hemiI, t), exp: lerp(A.exp, B.exp, t) };
}

const SEASONS = {
  summer: { base: "#a3b263", grass: "#8fab52", tree: "#4f7530", sand: "#d6cda8", leaf: "#ffffff", con: "#ffffff" },
  monsoon: { base: "#7fae4e", grass: "#62a03c", tree: "#2e6a26", sand: "#c9c49e", leaf: "#d8f0c8", con: "#e8f4e0" },
  autumn: { base: "#98ad5e", grass: "#88a652", tree: "#5f6e30", sand: "#d6cba6", leaf: "#f4d49a", con: "#ffffff" },
  winter: { base: "#93a874", grass: "#84a066", tree: "#4f6c3d", sand: "#d8d2bd", leaf: "#d9dccb", con: "#e6ebe2" },
};
function currentSeason() {
  if (env.season !== "auto") return env.season;
  const m = istMonth();
  return m >= 2 && m <= 4 ? "summer" : m >= 5 && m <= 8 ? "monsoon" : m >= 9 && m <= 10 ? "autumn" : "winter";
}

// rain particles
const RAIN_N = lite ? 2500 : isTouch ? 3500 : 6000;
// The fall is animated in the vertex shader (one uniform per frame) instead of rewriting 6000 lines on the CPU.
const rainGeo = new THREE.BufferGeometry();
const rainPos = new Float32Array(RAIN_N * 6), rainTop = new Float32Array(RAIN_N * 2);
for (let i = 0; i < RAIN_N; i++) {
  const x = (Math.random() - 0.5) * 500, y = Math.random() * 260, z = (Math.random() - 0.5) * 500;
  rainPos.set([x, y, z, x + 0.4, y, z + 0.2], i * 6); // both ends carry the drop's base height...
  rainTop[i * 2 + 1] = 1;                              // ...the top end is lifted 3.2 m in the shader
}
rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPos, 3));
rainGeo.setAttribute("aTop", new THREE.BufferAttribute(rainTop, 1));
const rainFall = { value: 0 };
const rainMat = new THREE.LineBasicMaterial({ color: "#b8c8dc", transparent: true, opacity: 0.28, fog: false });
rainMat.onBeforeCompile = (sh) => {
  sh.uniforms.uFall = rainFall;
  sh.vertexShader = "uniform float uFall;\nattribute float aTop;\n" + sh.vertexShader.replace("#include <begin_vertex>",
    "vec3 transformed = vec3(position.x, mod(position.y - uFall, 260.0) + aTop * 3.2, position.z);");
};
const rain = new THREE.LineSegments(rainGeo, rainMat);
rain.visible = false;
rain.frustumCulled = false;
scene.add(rain);

const grey = new THREE.Color("#9aa3ad");
function applyEnvironment() {
  const date = istDateAt(env.minutes);
  const pos = sunPosition(date, LAT, LNG);
  const altDeg = (pos.altitude * 180) / Math.PI;
  const k = sample(altDeg);
  const w = env.weather;
  const overcast = w === "cloudy" ? 0.6 : w === "rain" ? 0.75 : w === "fog" ? 0.5 : 0;

  // light direction: sun by day, a fixed high moon at night
  let v = sunVector(pos);
  if (altDeg < -4) v = { x: -0.35, y: 0.8, z: 0.45 };
  else if (v.y < 0.06) v = { x: v.x, y: 0.06, z: v.z };
  sunDir.set(v.x, v.y, v.z).normalize();
  // the frame loop re-aims the sun and re-renders the shadow map; skip it for the live clock's tiny steps
  if (sunDir.dot(mapShadow.sun) < Math.cos(0.004)) mapShadow.force = true;
  sun.color.copy(k.sunC);
  sun.intensity = k.sunI * (1 - overcast * 0.75);
  // Lift the shaded faces with warm ground bounce as daylight returns.
  const daylight = clamp((altDeg + 3) / 16, 0, 1);
  hemi.groundColor.set("#6b7a4a").lerp(c1.set("#c5ac8e"), daylight);
  hemi.intensity = k.hemiI * (1 + daylight * 0.85 + overcast * 0.35);
  hemi.color.copy(k.top).lerp(new THREE.Color("#ffffff"), 0.45);

  const nightBright = clamp((altDeg + 8) / 14, 0, 1); // 0 at night, 1 by day
  const greyNow = grey.clone().multiplyScalar(0.25 + 0.75 * nightBright);
  const top = k.top.clone().lerp(greyNow, overcast), hor = k.hor.clone().lerp(greyNow, overcast);
  skyU.uTop.value.copy(top);
  skyU.uHorizon.value.copy(hor);
  skyU.uBottom.value.copy(hor).multiplyScalar(0.8);
  renderer.toneMappingExposure = k.exp;

  // fog: reuse the two fog objects. A new Fog instance makes three.js re-resolve the shader
  // program of every material on the next frame (a stall every 20 s while the clock is live).
  if (w === "fog") { fogExp.color.copy(hor).lerp(c1.set("#c9ced4"), 0.5 * nightBright); fogExp.density = 0.0042; scene.fog = fogExp; }
  else if (w === "rain") { fogExp.color.copy(hor).multiplyScalar(0.6 + 0.4 * nightBright); fogExp.density = 0.0012; scene.fog = fogExp; }
  else { fogLin.color.copy(hor); scene.fog = fogLin; }
  rain.visible = w === "rain";

  // night: windows + lamps
  const n = clamp((3 - altDeg) / 11, 0, 1);
  env.nightF = n;
  for (const m of world.facadeMats) m.emissiveIntensity = n * 1.25;
  world.lamps.bulbMat.emissiveIntensity = n * 3;
  world.lamps.poolMat.opacity = n * 0.75;
  if (world.lamps.pools) world.lamps.pools.visible = n > 0.005;

  // season
  const s = SEASONS[currentSeason()];
  const g = world.groundU;
  g.uBase.value.set(s.base); g.uGrass.value.set(s.grass); g.uTree.value.set(s.tree); g.uSand.value.set(s.sand);
  world.outerMat.color.set(s.base);
  world.treeMats.round.color.set(s.leaf);
  world.treeMats.conifer.color.set(s.con);

  // labels darker at night for contrast
  document.body.classList.toggle("night", n > 0.5);
  updateTimeUI();
}

// ---------- time UI ----------
let times = sunTimes(LAT, LNG);
function updateTimeUI() {
  const t = fmtTime(env.minutes);
  $("tbTime").textContent = t;
  $("tpTime").textContent = t;
  $("tpSlider").value = Math.round(env.minutes);
  $("tpLive").classList.toggle("on", env.live);
  $("tbLive").classList.toggle("live", env.live);
  $("tpSun").textContent = `Sunrise ${fmtTime(times.rise)} · Sunset ${fmtTime(times.set)} · ${cap(currentSeason())}`;
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);
function setMinutes(m, live = false) { env.minutes = ((m % 1440) + 1440) % 1440; env.live = live; applyEnvironment(); markDirty(); }
$("tpSlider").addEventListener("input", (e) => setMinutes(+e.target.value, false));
$("tpLive").onclick = () => { times = sunTimes(LAT, LNG); setMinutes(istMinutes(), true); };
$("tpPresets").addEventListener("click", (e) => {
  const p = e.target.dataset.preset; if (!p) return;
  const m = { sunrise: times.rise + 10, noon: times.noon, golden: times.set - 40, sunset: times.set + 4, night: 21 * 60 + 30 }[p];
  setMinutes(m, false);
});
function pickOne(containerId, attr, value) {
  $(containerId).querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset[attr] === value));
}
$("tpWeather").addEventListener("click", (e) => { const w = e.target.dataset.weather; if (!w) return; env.weather = w; pickOne("tpWeather", "weather", w); applyEnvironment(); markDirty(); });
$("tpSeason").addEventListener("click", (e) => { const s = e.target.dataset.season; if (!s) return; env.season = s; pickOne("tpSeason", "season", s); applyEnvironment(); markDirty(); });
$("tpLite").checked = lite;
$("tpTraffic").checked = traffic.visible;
$("tpTraffic").onchange = (e) => { traffic.visible = e.target.checked; store.set("traffic", e.target.checked); markDirty(); };
$("tpLite").onchange = (e) => { store.set("lite", e.target.checked); location.reload(); };
$("btnTime").onclick = () => { $("timePanel").hidden = !$("timePanel").hidden; hideHint(); };
setInterval(() => { if (env.live) { env.minutes = istMinutes(); applyEnvironment(); markDirty(); } }, 20000);

// ---------- labels ----------
const labelsEl = $("labels");
let labelsOn = true, activeCat = "all", selected = null;
for (const it of items) {
  const el = document.createElement("div");
  el.className = "lbl";
  // short map name: "Bhabha Hostel – Block C" → "Bhabha Hostel C", "VASTU – Faculty of Architecture" → "VASTU"
  it.short = it.name.replace(/\s*\(.*?\)/g, "").replace(/ – Block /, " ").replace(/ – .*$/, "").replace(/ Block$/, "").trim() || it.name;
  el.innerHTML = `<span class="cdot" style="background:${(CATS[it.cat] || CATS.other).color}"></span>${esc(it.short)}`;
  el.title = it.name;
  el.addEventListener("click", (e) => { e.stopPropagation(); select(it); });
  labelsEl.append(el);
  it.el = el;
  it.anchor = toV3(it.c, it.h);
}
const ordered = [...items].sort((a, b) => b.area - a.area);
const v = new THREE.Vector3();
const occRay = new THREE.Raycaster();
const _to = new THREE.Vector3();
// Label layout (visibility, category filter, overlap, occlusion) runs at ~12 Hz while the camera moves and once
// when it stops; in between, trackLabels() only re-projects the labels already on screen. DOM writes happen
// only when a value actually changes.
let occBudget = 0;
function occluded(it, now) {
  // At eye level, hide labels whose building is behind another one. A check raycasts every building, so only a
  // few labels are re-checked per layout pass (round robin by age); the rest reuse their last answer.
  const fresh = it.occT !== undefined && now - it.occT < 250;
  if (fresh || occBudget <= 0) return it.occT === undefined ? true : it.occ; // never checked: hidden until it is
  occBudget--;
  it.occT = now;
  const to = _to.copy(it.anchor).sub(camera.position);
  const d = to.length();
  occRay.set(camera.position, to.normalize());
  occRay.far = d - 2;
  const hit = occRay.intersectObjects(world.pickables, true)[0];
  return (it.occ = !!hit && hit.object.userData.id !== it.id);
}
const shownLabels = [];
function showLabel(it, on) { if (it.on !== on) { it.on = on; it.el.style.display = on ? "flex" : "none"; } }
function placeLabel(it, x, y) {
  x = Math.round(x * 10) / 10; y = Math.round(y * 10) / 10;
  if (x === it.lx && y === it.ly) return;
  it.lx = x; it.ly = y;
  it.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%) translate(0, -6px)`;
}
function updateLabels() {
  const W = innerWidth, H = innerHeight;
  const placed = [];
  const dark = env.nightF > 0.5;
  const camDist = camera.position.distanceTo(controls.target);
  const list = selected ? [selected, ...ordered.filter((x) => x !== selected)] : ordered;
  const now = performance.now();
  occBudget = 6;
  shownLabels.length = 0;
  // minimal: only a handful of the biggest places, more as you zoom in; small places only up close
  const maxN = walk.active ? 5 : camDist > 700 ? 6 : camDist > 380 ? 9 : camDist > 200 ? 13 : 18;
  const filtered = activeCat !== "all";
  let count = 0;
  for (const it of list) {
    const el = it.el;
    const major = it.kind === "building" || (it.kind === "feature" && it.area > 1500);
    const near = walk.active ? camera.position.distanceTo(it.anchor) < 160 : (major ? camDist < 950 || it.area > 2500 : camDist < 230);
    const show = labelsOn && (count < maxN + (filtered ? 4 : 0) || it === selected) && (!filtered || it.cat === activeCat || it === selected) && (near || it === selected);
    if (!show) { showLabel(it, false); continue; }
    v.copy(it.anchor).project(camera);
    if (v.z > 1 || v.x < -1.1 || v.x > 1.1 || v.y < -1.1 || v.y > 1.1) { showLabel(it, false); continue; }
    if (walk.active && occluded(it, now)) { showLabel(it, false); continue; }
    const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
    const w = it.short.length * 6.6 + 40, h = 34; // label size plus breathing room, so labels never crowd
    const x0 = x - w / 2, y0 = y - h - 6, x1 = x + w / 2, y1 = y;
    if (it !== selected && placed.some((p) => x0 < p[2] && x1 > p[0] && y0 < p[3] && y1 > p[1])) { showLabel(it, false); continue; }
    placed.push([x0, y0, x1, y1]);
    count++;
    shownLabels.push(it);
    showLabel(it, true);
    placeLabel(it, x, y);
    if (it.dark !== dark) { it.dark = dark; el.classList.toggle("dark", dark); }
    const sel = it === selected;
    if (it.sel !== sel) { it.sel = sel; el.classList.toggle("sel", sel); }
  }
}
/** Between layout passes: keep the visible labels glued to their anchors (projection + transform only). */
function trackLabels() {
  const W = innerWidth, H = innerHeight;
  for (const it of shownLabels) {
    if (!it.on) continue;
    v.copy(it.anchor).project(camera);
    if (v.z > 1) { showLabel(it, false); continue; }
    placeLabel(it, (v.x * 0.5 + 0.5) * W, (-v.y * 0.5 + 0.5) * H);
  }
}

// ---------- chips ----------
const chips = $("chips");
const chipDefs = [["all", "All"], ...Object.entries(CATS).filter(([k]) => items.some((i) => i.cat === k)).map(([k, c]) => [k, c.label])];
for (const [k, label] of chipDefs) {
  const b = document.createElement("button");
  b.className = "pill" + (k === "all" ? " on" : "");
  b.innerHTML = k === "all" ? label : `<span class="cdot" style="background:${CATS[k].color}"></span>${label}`;
  b.onclick = () => { activeCat = k; document.body.classList.toggle("filtering", k !== "all"); chips.querySelectorAll(".pill").forEach((x) => x.classList.toggle("on", x === b)); markDirty(); runSearch(); };
  chips.append(b);
}

// ---------- search ----------
let results = [], activeIdx = -1;
function runSearch() {
  const q = $("q").value.trim().toLowerCase();
  if (!q) { $("results").hidden = true; return; }
  const words = q.split(/\s+/);
  results = items.filter((it) => (activeCat === "all" || it.cat === activeCat) &&
    words.every((w) => (it.name + " " + (CATS[it.cat] || CATS.other).label + " " + (it.sub || "")).toLowerCase().includes(w)))
    .sort((a, b) => a.name.toLowerCase().indexOf(words[0]) - b.name.toLowerCase().indexOf(words[0]));
  activeIdx = results.length ? 0 : -1;
  $("results").innerHTML = results.length
    ? results.slice(0, 10).map((it, i) => `<li data-i="${i}" class="${i === 0 ? "active" : ""}"><span class="cdot" style="background:${(CATS[it.cat] || CATS.other).color}"></span><div>${esc(it.name)}<small>${(CATS[it.cat] || CATS.other).label}${it.ref.verified === false ? " · name unconfirmed" : ""}</small></div></li>`).join("")
    : `<li class="muted">No match. Missing a place? Add it to data/places.json</li>`;
  $("results").hidden = false;
}
$("q").addEventListener("input", runSearch);
$("q").addEventListener("keydown", (e) => {
  const lis = [...$("results").querySelectorAll("li[data-i]")];
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    activeIdx = clamp(activeIdx + (e.key === "ArrowDown" ? 1 : -1), 0, lis.length - 1);
    lis.forEach((li, i) => li.classList.toggle("active", i === activeIdx));
  } else if (e.key === "Enter" && results[activeIdx]) { select(results[activeIdx]); closeSearch(); }
  else if (e.key === "Escape") closeSearch();
});
$("results").addEventListener("click", (e) => { const li = e.target.closest("li[data-i]"); if (li) { select(results[+li.dataset.i]); closeSearch(); } });
function closeSearch() { $("results").hidden = true; $("q").blur(); }

// ---------- selection / info ----------
let highlight = null;
function select(it) {
  selected = it;
  const cat = CATS[it.cat] || CATS.other;
  $("infoCat").innerHTML = `<span class="cdot" style="background:${cat.color}"></span>${cat.label}`;
  $("infoCat").style.color = cat.color;
  $("infoName").textContent = it.name;
  const r = it.ref;
  const sub = r.sub || it.sub || "";
  $("infoMeta").textContent = it.kind === "building" ? [sub, `${r.levels} floors`].filter(Boolean).join(" · ") : (sub || (it.kind === "feature" ? "Open ground" : ""));
  $("infoNote").hidden = !(it.kind === "building" && r.verified === false);
  const ll = toLatLng(it.c);
  $("infoGmaps").href = `https://www.google.com/maps/search/?api=1&query=${ll.lat.toFixed(6)},${ll.lng.toFixed(6)}`;
  $("info").hidden = false;
  setHighlight(it);
  if (!walk.active) { if (it.kind === "building" && it.ref && it.ref.pts) controls.focusBuilding({ pts: it.ref.pts, height: buildingHeight(it.ref) }); else flyTo(it.c, 170); markDirty(); }
  markDirty();
}
function setHighlight(it) {
  if (highlight) { scene.remove(highlight); highlight.geometry.dispose(); highlight = null; }
  if (!it || !it.ref.pts) return;
  const h = it.kind === "building" ? buildingHeight(it.ref) : 0.3;
  const pts = it.ref.pts;
  const seg = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    seg.push(toV3(a, 0.3), toV3(b, 0.3), toV3(a, h + 0.8), toV3(b, h + 0.8));
    if (h > 1) seg.push(toV3(a, 0.3), toV3(a, h + 0.8));
  }
  highlight = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(seg), new THREE.LineBasicMaterial({ color: "#f2c062", fog: false }));
  scene.add(highlight);
}
$("infoClose").onclick = () => { $("info").hidden = true; selected = null; setHighlight(null); markDirty(); };
$("infoFrom").onclick = () => { openDirections(); $("dirFrom").value = selected.id; };
$("infoTo").onclick = () => { openDirections(); $("dirTo").value = selected.id; if ($("dirFrom").value !== selected.id) showRoute(); };
$("infoPhoto").onclick = () => { const ll = toLatLng(selected ? selected.c : [0, 0]); location.href = `photo3d.html?lat=${ll.lat.toFixed(6)}&lng=${ll.lng.toFixed(6)}`; };

function toLatLng(p) {
  const o = DATA.origin;
  return { lat: o.lat + p[1] / 110574, lng: o.lng + p[0] / (111320 * Math.cos((o.lat * Math.PI) / 180)) };
}

// ---------- directions ----------
const sortedNames = [...items].sort((a, b) => a.name.localeCompare(b.name));
for (const id of ["dirFrom", "dirTo"]) $(id).innerHTML = sortedNames.map((it) => `<option value="${it.id}">${esc(it.name)}</option>`).join("");
function openDirections() { $("dirPanel").hidden = false; $("results").hidden = true; }
$("btnDirections").onclick = () => { $("dirPanel").hidden = !$("dirPanel").hidden; };
$("dirClose").onclick = () => { $("dirPanel").hidden = true; clearRoute(); };
$("dirSwap").onclick = () => { const a = $("dirFrom").value; $("dirFrom").value = $("dirTo").value; $("dirTo").value = a; showRoute(); };
$("dirGo").onclick = showRoute;
let routeObj = null;
function clearRoute() { if (routeObj) { scene.remove(routeObj); routeObj.traverse((o) => o.geometry && o.geometry.dispose()); routeObj = null; markDirty(); } $("dirInfo").textContent = ""; }
function showRoute() {
  const A = byId.get($("dirFrom").value), B = byId.get($("dirTo").value);
  if (!A || !B || A === B) { $("dirInfo").textContent = "Pick two different places."; return; }
  clearRoute();
  const r = route(graph, A.c, B.c);
  const grp = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: "#f2a33a", fog: false, polygonOffset: true, polygonOffsetFactor: -4 });
  grp.add(new THREE.Mesh(ribbon(r.path, 3.4, 0.45), mat));
  const ends = new THREE.MeshBasicMaterial({ color: "#ffffff", fog: false });
  for (const [p, col] of [[r.path[0], "#2bb39a"], [r.path[r.path.length - 1], "#ef4b4b"]]) {
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.6, 20), new THREE.MeshBasicMaterial({ color: col, fog: false }));
    pin.position.copy(toV3(p, 0.6));
    grp.add(pin);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 0.4, 20), ends);
    ring.position.copy(toV3(p, 0.45));
    grp.add(ring);
  }
  routeObj = grp;
  scene.add(grp);
  const mins = Math.max(1, Math.round(r.meters / 1.25 / 60));
  $("dirInfo").textContent = `${Math.round(r.meters)} m · about ${mins} min walk` + (r.straight ? " (no road link found; straight line shown)" : "");
  const xs = r.path.map((p) => p[0]), ys = r.path.map((p) => p[1]);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (!walk.active) flyTo([(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2], clamp(span * 1.5, 160, 900));
  markDirty();
}

// ---------- camera flights ----------
function flyTo(c, dist = 200) { controls.flyTo({ target: toV3(c, 0), distance: dist, tilt: clamp(controls.tilt, 0.5, 1.0) }); markDirty(); }
function home() { controls.home(); markDirty(); }

// ---------- picking ----------
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
canvas.addEventListener("pointerup", (e) => {
  if (game.active) return;
  if (!walk.active && !controls.wasClick(e)) return; // a drag, pinch or double-tap, not a click
  const cr = canvas.getBoundingClientRect();
  mouse.set(((e.clientX - cr.left) / cr.width) * 2 - 1, -((e.clientY - cr.top) / cr.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObjects(world.pickables, true)[0];
  if (hit) { const it = byId.get(hit.object.userData.id); if (it) select(it); }
  $("results").hidden = true;
});

// ---------- toolbar buttons ----------
$("btnReset").onclick = () => { home(); };
$("btnZoomIn").onclick = () => controls.zoomBy(0.6);
$("btnZoomOut").onclick = () => controls.zoomBy(1 / 0.6);
$("btnLabels").onclick = () => { labelsOn = !labelsOn; $("btnLabels").classList.toggle("on", labelsOn); markDirty(); };
let locked = false;
$("btnLock").onclick = () => {
  locked = !locked;
  controls.setLocked(locked);
  $("btnLock").classList.toggle("on", locked);
  $("btnLock").textContent = locked ? "Unlock angle" : "Lock angle";
};
$("btnPhoto").onclick = () => { location.href = "photo3d.html"; };
$("btn2D").onclick = async () => {
  try {
    $("gmapWrap").hidden = false; controls.enabled = false; // arrow keys shouldn't move the hidden 3D view
    await openGMap($("gmap"), DATA, KEY, selected ? selected.c : null);
  } catch (err) {
    $("gmapWrap").hidden = true; controls.enabled = !walk.active;
    toast(err.message);
  }
};
$("gmapBack").onclick = () => { $("gmapWrap").hidden = true; controls.enabled = !walk.active; };
let meMarker = null;
$("btnLocate").onclick = () => {
  if (!navigator.geolocation) return toast("Location isn't available in this browser.");
  navigator.geolocation.getCurrentPosition((p) => {
    const o = DATA.origin;
    const xy = [(p.coords.longitude - o.lng) * 111320 * Math.cos((o.lat * Math.PI) / 180), (p.coords.latitude - o.lat) * 110574];
    const e = DATA.extent;
    if (xy[0] < e.minX || xy[0] > e.maxX || xy[1] < e.minY || xy[1] > e.maxY) return toast("You're not on campus right now.");
    if (!meMarker) {
      meMarker = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 0.8, 24), new THREE.MeshBasicMaterial({ color: "#2f7bf6", fog: false }));
      scene.add(meMarker);
    }
    meMarker.position.copy(toV3(xy, 0.6));
    flyTo(xy, 180);
    $("btnLocate").classList.add("on");
  }, () => toast("Couldn't get your location. Check location permission."), { enableHighAccuracy: true, timeout: 10000 });
};
$("btnAbout").onclick = () => { $("about").hidden = false; };
$("aboutClose").onclick = () => { $("about").hidden = true; };
$("about").addEventListener("click", (e) => { if (e.target.id === "about") $("about").hidden = true; });
$("attrib").textContent = DATA.attribution;

function hideHint() { const h = $("hint"); if (h.style.opacity !== "0") { h.style.opacity = "0"; setTimeout(() => (h.hidden = true), 700); } }
// the gesture hint shows once (first visit), briefly
if (matchMedia("(pointer: coarse)").matches) $("hint").textContent = "Drag to move · pinch to zoom · twist or two-finger drag to rotate and tilt";
if (store.get("hinted", false)) { $("hint").hidden = true; $("hint").style.opacity = "0"; } else { store.set("hinted", true); setTimeout(hideHint, 6000); }
// ⋯ menu: 2D map, Photo 3D, Lock angle
$("btnMore").onclick = (e) => { e.stopPropagation(); const m = $("moreMenu"); m.hidden = !m.hidden; $("btnMore").setAttribute("aria-expanded", String(!m.hidden)); };
const flagLawn = DATA.features.find(f => f.flag);
const chanakya = DATA.buildings.find(b => b.id === "B3");
$("btnLawnView").hidden = !(flagLawn && chanakya);
$("btnLawnView").onclick = () => {
  $("moreMenu").hidden = true;
  $("btnMore").setAttribute("aria-expanded", "false");
  const [x,y] = chanakya.c;
  const dx = flagLawn.c[0]-x, dy = flagLawn.c[1]-y;
  setMinutes(times.set-60);
  controls.flyTo({ target: [x+dx*0.22, -(y+dy*0.22)], distance: innerWidth < innerHeight ? 133 : 97,
    heading: Math.atan2(-dx,-dy)+0.28, tilt: 1.34, duration: 1000 });
  hideHint();
};
$("hostelView").onchange = event => {
  const residence = world.buildingById.get(event.target.value);
  if (!residence) return;
  event.target.value = "";
  $("moreMenu").hidden = true;
  $("btnMore").setAttribute("aria-expanded","false");
  setMinutes(times.noon-65);
  const [x,y] = residence.data.c;
  const heading = (residence.group.userData.entranceHeading ?? 0)-0.34;
  // Aim the ground target behind the facade so the pitched camera frames the upper storeys.
  const inset = residence.height*0.45;
  controls.flyTo({target:[x+Math.sin(heading)*inset,-y-Math.cos(heading)*inset],heading,
    distance: Math.max(53, residence.height*2.35)*(innerWidth<innerHeight?1.40:1),
    tilt:0.81,duration:900});
  hideHint();
};
// Use the modelled entrance orientation so these views track footprint corrections.
for (const [button,id] of [["btnHostels","MESS"],["btnAcademic","VASTU"]]) {
  const building = world.buildingById.get(id);
  const sign = building?.group.children.find(mesh => mesh.name.endsWith("lettering"));
  $(button).hidden = !sign;
  $(button).onclick = () => {
    $("moreMenu").hidden = true;
    $("btnMore").setAttribute("aria-expanded","false");
    setMinutes(times.noon-75);
    const heading = -sign.rotation.y + (id === "MESS" ? -0.30 : -0.55);
    controls.flyTo({target:[building.data.c[0]*0.65+sign.position.x*0.35, -building.data.c[1]*0.65+sign.position.z*0.35],heading,
      distance:innerWidth<innerHeight ? 86 : 61,tilt:0.68,duration:900});
    hideHint();
  };
}
addEventListener("pointerdown", (e) => { if (!$("moreMenu").hidden && !e.target.closest?.(".morewrap")) { $("moreMenu").hidden = true; $("btnMore").setAttribute("aria-expanded", "false"); } });
let toastT;
function toast(msg) { const t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3500); }
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

// ---------- walk mode ----------
function yawToward(dx, dy) { return Math.atan2(-dx, dy); } // data-space direction -> yaw
function enterWalk(start, yaw) {
  controls.stop();
  controls.enabled = false;
  $("timePanel").hidden = true; $("results").hidden = true; $("info").hidden = true;
  document.body.classList.add("walking");
  $("walkHud").hidden = false;
  const hint = $("walkHint");
  hint.textContent = isTouch ? "Joystick to walk (push all the way to run) · drag to look around · tap a building for info"
    : "W A S D or arrow keys to walk · Shift to run · drag to look · Q / E to turn · Esc to exit";
  hint.style.opacity = "1";
  clearTimeout(enterWalk.t); enterWalk.t = setTimeout(() => (hint.style.opacity = "0"), 7000);
  walk.enter(start, yaw);
  controls.target.set(walk.pos[0], 0, -walk.pos[1]);
  markDirty();
}
function exitWalk() {
  if (!walk.active) return;
  const [x, y] = walk.pos, yaw = walk.yaw;
  walk.exit();
  document.body.classList.remove("walking");
  $("walkHud").hidden = true;
  // rise up behind where you were standing
  controls.target.set(x, 0, -y);
  const back = [Math.sin(yaw), -Math.cos(yaw)]; // opposite of forward, in data space
  camera.position.set(x + back[0] * 140, 170, -(y + back[1] * 140));
  controls.enabled = true;
  controls.update();
  markDirty();
}
$("btnWalk").onclick = () => {
  const t = controls.target, d = t.clone().sub(camera.position);
  enterWalk([t.x, -t.z], yawToward(d.x, -d.z));
};
$("infoWalk").onclick = () => {
  if (!selected) return;
  const c = selected.c;
  let p = walk.resolve(c[0], c[1]);
  let dx = p[0] - c[0], dy = p[1] - c[1];
  const l = Math.hypot(dx, dy);
  if (l < 0.5) { dx = 0; dy = -1; } else { dx /= l; dy /= l; }
  p = walk.resolve(p[0] + dx * 26, p[1] + dy * 26);
  enterWalk(p, yawToward(c[0] - p[0], c[1] - p[1]));
};
$("walkExit").onclick = exitWalk;
addEventListener("keydown", (e) => { if (e.key === "Escape" && walk.active && !game.active) exitWalk(); });

// ---------- multiplayer (loaded only when someone presses Play) ----------
let game = { active: false, update() {}, open() {} };
let gameLoading = null;
function loadGame() {
  if (!gameLoading) {
    $("btnPlay").textContent = "Loading…";
    gameLoading = import("./game/index.js?v=1796159097").then((m) => {
      game = m.createGame({ scene, camera, canvas, walk, world, data: DATA, enterWalk, exitWalk, toast, isTouch, lite });
      return game;
    }).catch((err) => { gameLoading = null; toast("Couldn't load the game. Check your connection."); throw err; })
      .finally(() => { $("btnPlay").textContent = "🎮 Play"; });
  }
  return gameLoading;
}
$("btnPlay").onclick = () => loadGame().then((g) => g.open()).catch(() => {});
{
  const room = new URLSearchParams(location.search).get("room");
  if (room) loadGame().then((g) => g.open(room.toUpperCase())).catch(() => {});
}

// ---------- render loop (renders only when something changes) ----------
let dirty = 2, labelsDirty = true;
function markDirty() { dirty = Math.max(dirty, 2); labelsDirty = true; }
// any camera change (controls, wheel / pinch / pan handlers, flights) counts as movement for this frame
let camChanged = false;
controls.addEventListener("change", () => { camChanged = true; markDirty(); }); // also fired by mapnav flights
addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); markDirty();
});

// ---------- performance: resolution cap, adaptive resolution, shadows ----------
// The map view renders only on change; a match renders every frame, so it gets its own shadow setup.
const GAME_PR = Math.min(window.devicePixelRatio, lite ? 1 : isTouch ? 1.25 : 1.5);
const MIN_PR = Math.min(GAME_PR, 0.75), PR_STEP = 0.125;
const SHADOW_SIZE = isTouch ? 1024 : 2048, SHADOW_R = isTouch ? 70 : 120; // half-width (m) of the in-game shadow box
const MAP_SHADOW_SIZE = 2048;
const perf = { inGame: false, pr: basePR, ema: 1 / 60, low: 0, high: 0, settle: 0, fpsAtDrop: 0, noDrop: false, movePR: MAP_PR };
function setPR(pr) {
  perf.pr = pr;
  if (Math.abs(pr - renderer.getPixelRatio()) > 0.001) renderer.setPixelRatio(pr); // resizes the drawing buffer
}
function resetAdaptive(settle) { Object.assign(perf, { ema: 1 / 60, low: 0, high: 0, settle, fpsAtDrop: 0, noDrop: false }); }
function setShadowBox(r, size) {
  sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r; sc.updateProjectionMatrix();
  if (sun.shadow.mapSize.x !== size) {
    sun.shadow.mapSize.set(size, size);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } // reallocated at the new size
  }
}
const _sx = new THREE.Vector3(), _sy = new THREE.Vector3(), _sc = new THREE.Vector3(), _fwd = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
/** Centre the sun's shadow box on c; with r/size, snap to whole shadow texels so edges don't crawl as you walk. */
function centerShadow(c, r = 0, size = 0) {
  _sc.copy(c);
  if (size) {
    _sx.crossVectors(UP, sunDir).normalize(); _sy.crossVectors(sunDir, _sx);
    const texel = (2 * r) / size, a = _sc.dot(_sx), b = _sc.dot(_sy);
    _sc.addScaledVector(_sx, Math.round(a / texel) * texel - a).addScaledVector(_sy, Math.round(b / texel) * texel - b);
  }
  sun.target.position.copy(_sc);
  sun.position.copy(_sc).addScaledVector(sunDir, 700);
}
// Map view shadows: the box follows the view (shifted a little towards where the camera looks) and its size
// follows the zoom in 1.25x steps, so close-ups get sharp shadows. The shadow map is re-rendered only when the
// box moves more than a few metres, changes size, or the sun moves (applyEnvironment sets force).
const mapShadow = { c: new THREE.Vector3(1e9, 0, 0), r: 0, force: true, sun: new THREE.Vector3() };
const _want = new THREE.Vector3();
function updateMapShadow() {
  let r;
  camera.getWorldDirection(_fwd); _fwd.y = 0;
  if (_fwd.lengthSq() > 1e-6) _fwd.normalize();
  if (walk.active) r = 200;
  else {
    const want = camera.position.distanceTo(controls.target) * 0.95;
    r = Math.min(420, 110 * Math.pow(1.25, Math.max(0, Math.ceil(Math.log(want / 110) / Math.log(1.25)))));
  }
  _want.copy(controls.target).addScaledVector(_fwd, r * 0.3); _want.y = 0;
  const dx = _want.x - mapShadow.c.x, dz = _want.z - mapShadow.c.z, lim = Math.min(25, r * 0.15);
  if (!mapShadow.force && r === mapShadow.r && dx * dx + dz * dz < lim * lim) return false;
  mapShadow.force = false; mapShadow.r = r; mapShadow.c.copy(_want); mapShadow.sun.copy(sunDir);
  setShadowBox(r, MAP_SHADOW_SIZE);
  centerShadow(_want, r, MAP_SHADOW_SIZE);
  renderer.shadowMap.needsUpdate = true;
  return true;
}
function enterGamePerf() {
  perf.inGame = true; resetAdaptive(1.5);
  setPR(GAME_PR);
  renderer.shadowMap.autoUpdate = true; // players and bots move: a match re-renders the shadow map every frame
  setShadowBox(SHADOW_R, SHADOW_SIZE);
  // Compile every shader the match can use now (hidden effect pools, all four view-model guns, the
  // muzzle-flash light) so the first shot / weapon swap doesn't stall on a shader compile.
  try { renderer.compile(scene, camera); } catch (err) { console.warn("shader prewarm failed", err); }
}
function exitGamePerf() {
  perf.inGame = false; resetAdaptive(0.5); perf.movePR = MAP_PR;
  setPR(MAP_PR);
  renderer.shadowMap.autoUpdate = false;
  mapShadow.force = true; // back to the map's shadow box (and drop anything the match left in the old map)
  markDirty();
}
/** Adaptive resolution: drop the pixel ratio when the frame rate sags, raise it again when there's headroom. */
function adaptResolution(ms, cap = GAME_PR) {
  if (ms > 250 || document.hidden) return; // tab switch or one-off stall: not representative
  const s = ms / 1000;
  perf.ema += (s - perf.ema) * 0.08;
  const fps = 1 / perf.ema;
  if (perf.settle > 0) { perf.settle -= s; return; }
  if (fps < 45) { perf.low += s; perf.high = 0; }
  else if (fps > 57) { perf.high += s; perf.low = 0; }
  else { perf.low = Math.max(0, perf.low - s); perf.high = 0; }
  if (perf.low > 2 && !perf.noDrop && perf.pr > MIN_PR + 0.001) {
    if (perf.fpsAtDrop && fps < perf.fpsAtDrop * 1.06) {
      // the last drop bought nothing (CPU-bound, or the browser caps us at 30): undo it and stop
      perf.noDrop = true; setPR(Math.min(cap, perf.pr + PR_STEP));
    } else {
      perf.fpsAtDrop = fps; setPR(Math.max(MIN_PR, perf.pr - PR_STEP));
    }
    perf.low = 0; perf.settle = 1.2;
  } else if (perf.high > 4 && perf.pr < cap - 0.001) {
    setPR(Math.min(cap, perf.pr + PR_STEP));
    perf.high = 0; perf.settle = 1.2; perf.fpsAtDrop = 0;
  }
}

// traffic only steps while some of the campus is in view
const EXT = DATA.extent;
const trafficBox = new THREE.Box3(new THREE.Vector3(EXT.minX, 0, -EXT.maxY), new THREE.Vector3(EXT.maxX, 6, -EXT.minY));
const _frustum = new THREE.Frustum(), _pv = new THREE.Matrix4();
function campusOnScreen() {
  camera.updateMatrixWorld();
  _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return _frustum.setFromProjectionMatrix(_pv).intersectsBox(trafficBox);
}

let last = performance.now(), trafficAcc = 0, rainAcc = 0, renderedPrev = false, stillSince = 0, labelT = 0, labelsPending = false;
function frame(now) {
  requestAnimationFrame(frame);
  const raw = Math.max(0, now - last); last = now;
  if (document.hidden) { renderedPrev = false; return; } // (browsers stop rAF in background tabs; belt and braces)
  const dt = Math.min(0.05, raw / 1000);
  const inGame = game.active;
  if (inGame !== perf.inGame) inGame ? enterGamePerf() : exitGamePerf();
  else if (inGame) adaptResolution(raw);
  let moved = false;
  if (walk.active) {
    moved = walk.update(dt);
    if (game.active) { game.update(dt); dirty = Math.max(dirty, 1); }
    if (moved) controls.target.set(walk.pos[0], 0, -walk.pos[1]);
  } else {
    moved = controls.update(dt) || moved;
  }
  if (camChanged) { moved = true; camChanged = false; }
  if (!inGame) {
    // map view: adaptive resolution while the camera moves (frame times only mean something then), and the
    // full-resolution frame once it has been still for a moment
    if (moved) {
      if (Math.abs(perf.pr - perf.movePR) > 0.001) setPR(perf.movePR);
      if (renderedPrev) adaptResolution(raw, MAP_PR);
      perf.movePR = perf.pr;
      stillSince = now;
    } else if (perf.pr < MAP_PR - 0.001 && now - stillSince > 350) {
      setPR(MAP_PR);
      dirty = Math.max(dirty, 1);
    }
  }
  if (rain.visible) {
    rain.position.set(controls.target.x, 0, controls.target.z);
    rainFall.value = (rainFall.value + 160 * dt) % 260;
    rainAcc += dt;
    if (rainAcc >= 1 / 30) { rainAcc = 0; dirty = Math.max(dirty, 1); } // standing still: rain at 30 fps is plenty
  }
  if (inGame) {
    // first person: a small shadow box just ahead of the player (sharper, and far less to draw into it)
    camera.getWorldDirection(_fwd); _fwd.y = 0;
    if (_fwd.lengthSq() > 1e-6) _fwd.normalize();
    _fwd.multiplyScalar(SHADOW_R * 0.45).add(camera.position); _fwd.y = 0;
    centerShadow(_fwd, SHADOW_R, SHADOW_SIZE);
  } else if (updateMapShadow()) {
    dirty = Math.max(dirty, 1);
  }
  // cars and people: ~30 steps/s up close, 15 from far away (a step only moves them a pixel or two there),
  // 20 on phones mid-match; only while the campus is on screen. When nothing else changes, these steps are the
  // only renders, so an idle map draws at the traffic rate rather than 60 fps.
  if (traffic.visible && (inGame || campusOnScreen())) {
    trafficAcc += Math.min(raw / 1000, 0.25);
    const step = inGame ? (isTouch ? 1 / 20 : 1 / 31) : walk.active || camera.position.distanceTo(controls.target) < 350 ? 1 / 31 : 1 / 15;
    if (trafficAcc >= step) {
      traffic.update(Math.min(trafficAcc, 0.1), now / 1000, env.nightF || 0);
      trafficAcc = 0;
      dirty = Math.max(dirty, 1);
    }
  }
  sky.position.copy(camera.position);
  let rendered = false;
  if (dirty > 0 || moved) {
    const r0 = BOOT.firstFrame ? 0 : performance.now();
    renderer.render(scene, camera);
    rendered = true;
    if (!BOOT.firstFrame) { BOOT.firstFrame = Math.round(performance.now() - BOOT.t0); BOOT.firstRender = Math.round(performance.now() - r0); }
    // labels are hidden during a match
    if (!inGame) {
      if (moved) {
        if (now - labelT > 80) { updateLabels(); labelT = now; } else trackLabels();
        labelsPending = true;
      } else if (labelsDirty || labelsPending) { updateLabels(); labelT = now; labelsPending = false; }
      labelsDirty = false;
    }
    dirty = Math.max(0, dirty - 1);
  }
  renderedPrev = rendered;
}

applyEnvironment();
// First frame: compile the ~25 shader programs in parallel (off the main thread where the browser supports it)
// while the loading screen is still up, instead of one long blocking compile inside the first render.
function start() {
  if (start.done) return; start.done = true;
  BOOT.compiled = Math.round(performance.now() - BOOT.t0);
  requestAnimationFrame(frame);
  requestAnimationFrame(() => { const l = $("loading"); l.style.opacity = "0"; setTimeout(() => l.remove(), 600); });
}
if (renderer.compileAsync && renderer.extensions.has("KHR_parallel_shader_compile")) {
  try { renderer.compileAsync(scene, camera).then(start, start); } catch { start(); }
  setTimeout(start, 4000); // never leave the loading screen up because of a stuck compile
} else start();
// Weather swaps the fog type (linear <-> exp2), which needs a different shader for every material. Build those
// variants in the background now (parallel compile only), so the first rain / fog doesn't stall on ~25 compiles.
setTimeout(() => {
  if (!renderer.compileAsync || !renderer.extensions.has("KHR_parallel_shader_compile")) return;
  const fog = scene.fog, rv = rain.visible;
  scene.fog = fog === fogLin ? fogExp : fogLin; rain.visible = true;
  try { renderer.compileAsync(scene, camera).catch(() => {}); } catch { /* best effort */ }
  scene.fog = fog; rain.visible = rv;
}, 2500);

// deep link: ?place=VED
const q = new URLSearchParams(location.search).get("place");
if (q && byId.get(q)) setTimeout(() => select(byId.get(q)), 400);

// debugging aid: open with ?debug to poke at the scene from the console
if (new URLSearchParams(location.search).has("debug")) window.__dit = { get game() { return game; }, traffic, THREE, scene, camera, controls, walk, world, renderer, perf, boot: BOOT };
