// Builds the static campus scene from window.CAMPUS_DATA.
// Scene space: x = east (m), y = up (m), z = south (m). Data space: [x east, y north].
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { makeFacade, makeGlow, makeRoofTexture, makeTileTexture, makeGrainTexture, STYLES, campusStyle, FLOOR } from "./textures.js?v=1796159097";
import { buildingDetail, facadeWalls } from "./buildingdetail.js?v=1796159097";
import { isChanakya, buildChanakya, chanakyaLawn } from "./chanakya.js?v=1796159097";
import { buildRoads, kerbRuns } from "./roads.js?v=1796159097";

export const toV3 = (p, h = 0) => new THREE.Vector3(p[0], h, -p[1]);

export function buildingHeight(b) { return b.levels * FLOOR + 0.6; }

// ---------- geometry helpers ----------
function shapeFrom(pts) {
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
}

/** Flat polygon lying on the ground at height h (shape y = north becomes -z). */
function flatPoly(pts, h) {
  const g = new THREE.ShapeGeometry(shapeFrom(pts));
  g.rotateX(-Math.PI / 2);
  g.translate(0, h, 0);
  return g;
}

/** Ribbon along a polyline (for roads and routes). */
export function ribbon(pts, width, y) {
  const pos = [], idx = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    const nx = -dy * width / 2, ny = dx * width / 2;
    pos.push(p[0] + nx, y, -(p[1] + ny), p[0] - nx, y, -(p[1] - ny));
    if (i < n - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Thin raised strip offset to one side of a polyline, with UVs every metre (for striped kerbs). */
function kerbStrip(pts, off, side, width, height) {
  const pos = [], uv = [], idx = [];
  let dist = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    const nx = -dy * side, ny = dx * side;
    if (i > 0) dist += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const p = pts[i];
    const ix = p[0] + nx * off, iy = p[1] + ny * off;
    const ox = p[0] + nx * (off + width), oy = p[1] + ny * (off + width);
    pos.push(ix, height, -iy, ox, height, -oy);
    uv.push(dist / 1.0, 0, dist / 1.0, 1);
    if (i < n - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

function pointIn([x, y], p) {
  let ins = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi) ins = !ins;
  }
  return ins;
}

/** Tall flagpole with an Indian tricolour (the landmark in front of Chanakya). */
function addFlag(scene, c) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.35, 32, 10), new THREE.MeshStandardMaterial({ color: "#f3f3f0", metalness: 0.15, roughness: 0.4 }));
  pole.position.y = 16; pole.castShadow = true;
  g.add(pole);
  const cv = document.createElement("canvas"); cv.width = 300; cv.height = 200;
  const x = cv.getContext("2d");
  x.fillStyle = "#ff9933"; x.fillRect(0, 0, 300, 67);
  x.fillStyle = "#ffffff"; x.fillRect(0, 67, 300, 66);
  x.fillStyle = "#138808"; x.fillRect(0, 133, 300, 67);
  x.strokeStyle = "#000080"; x.lineWidth = 3; x.beginPath(); x.arc(150, 100, 26, 0, Math.PI * 2); x.stroke();
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; x.beginPath(); x.moveTo(150, 100); x.lineTo(150 + Math.cos(a) * 26, 100 + Math.sin(a) * 26); x.lineWidth = 1.2; x.stroke(); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(9, 6, 12, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) { const u = (pos.getX(i) + 4.5) / 9; pos.setZ(i, Math.sin(u * Math.PI * 1.6) * 0.6 * u); }
  geo.computeVertexNormals();
  const flag = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.9 }));
  flag.position.set(4.7, 28.5, 0); flag.castShadow = true;
  g.add(flag);
  g.position.set(c[0], 0, -c[1]);
  g.rotation.y = 0.6;
  scene.add(g);
}

function seeded(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// ---------- world ----------
export function buildWorld(scene, data, { lite = false, anisotropy = 4 } = {}) {
  const ext = data.extent;
  const W = ext.maxX - ext.minX, H = ext.maxY - ext.minY;
  const cx = (ext.minX + ext.maxX) / 2, cy = (ext.minY + ext.maxY) / 2;
  const handles = { pickables: [], buildingById: new Map(), facadeMats: [], lamps: null, treeMats: [], groundU: null };

  // ---- ground (land cover texture tinted per season in the shader) ----
  const groundU = {
    uBase: { value: new THREE.Color("#9fb56a") }, uGrass: { value: new THREE.Color("#7aa548") },
    uTree: { value: new THREE.Color("#3f6f2c") }, uSand: { value: new THREE.Color("#d7caa6") },
  };
  handles.groundU = groundU;
  const groundTex = new THREE.TextureLoader().load("assets/ground.jpg");
  groundTex.anisotropy = anisotropy;
  const groundMat = new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1, metalness: 0 });
  groundMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, groundU);
    sh.fragmentShader = "uniform vec3 uBase, uGrass, uTree, uSand;\n" + sh.fragmentShader.replace(
      "#include <map_fragment>",
      `vec3 wgt = texture2D(map, vMapUv).rgb;
       vec3 cc = mix(uBase, uGrass, wgt.r);
       cc = mix(cc, uTree, wgt.b * 0.85);
       cc = mix(cc, uSand, smoothstep(0.35, 0.95, wgt.g) * 0.8);
       // Break up large flat grass patches without moving the traced land-cover boundaries.
       vec2 metres = vMapUv * vec2(${W.toFixed(2)}, ${H.toFixed(2)});
       float grassTone = sin(metres.x * 0.24 + sin(metres.y * 0.15)) * cos(metres.y * 0.19);
       cc *= 1.0 + 0.055 * grassTone * wgt.r;
       diffuseColor.rgb *= cc;`);
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, H), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(cx, 0, -cy);
  ground.receiveShadow = true;
  ground.name = "ground";
  scene.add(ground);
  handles.ground = ground;

  const outerMat = new THREE.MeshStandardMaterial({ color: "#9fb56a", roughness: 1 });
  handles.outerMat = outerMat;
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), outerMat);
  outer.rotation.x = -Math.PI / 2; outer.position.set(cx, -0.05, -cy);
  scene.add(outer);

  // Everything added to the scene from here on is static; optimizeStatic() (end of buildWorld) merges it by material.
  const firstStatic = scene.children.length;

  // ---- grounds / courts ----
  // One material per colour and one line object per line style, so the fills merge into a few draws.
  const FEATURE_COLORS = { court: "#3d5fae", parking: "#9a9c98", lawn: "#799755", field: "#849661" };
  const featureMats = new Map();
  const outlinePts = [], stripePts = [];
  const courtMats = {
    line: new THREE.MeshBasicMaterial({ color: "#f4f1ea" }),
    key: new THREE.MeshStandardMaterial({ color: "#c8553d", roughness: 0.9 }),
    hoop: new THREE.MeshStandardMaterial({ color: "#e7e9ec", metalness: 0.5, roughness: 0.4 }),
    rim: new THREE.MeshStandardMaterial({ color: "#e0582f" }),
  };
  for (const f of data.features) {
    const col = FEATURE_COLORS[f.kind] || FEATURE_COLORS.field;
    if (!featureMats.has(col)) {
      const surface = new THREE.MeshStandardMaterial({ color: col, roughness: 0.95 });
      if (f.kind === "lawn" || f.kind === "field") {
        // ShapeGeometry supplies metre-scale UVs. Fade fine detail into the
        // distance using the pixel footprint to keep the overhead view stable.
        surface.onBeforeCompile = shader => {
          shader.vertexShader = "varying vec2 turfPosition;\n" + shader.vertexShader.replace(
            "#include <begin_vertex>", "#include <begin_vertex>\nturfPosition = position.xz;");
          shader.fragmentShader = "varying vec2 turfPosition;\n" + shader.fragmentShader.replace(
            "#include <color_fragment>", `#include <color_fragment>
              vec2 p = turfPosition;
              float sweep = sin(0.85*p.x + 0.31*p.y + 0.24*sin(p.y*0.21));
              float grain = sin(22.0*p.x + 2.0*sin(5.0*p.y))*cos(17.0*p.y);
              float fade = 1.0-smoothstep(0.025,0.15,length(fwidth(p)));
              diffuseColor.rgb *= 1.0 + 0.048*sweep + 0.075*grain*fade;`);
        };
      }
      featureMats.set(col, surface);
    }
    const m = new THREE.Mesh(flatPoly(f.pts, 0.08), featureMats.get(col));
    m.receiveShadow = true;
    scene.add(m);
    if (f.kind === "court") {
      for (let i = 0; i < f.pts.length; i++) outlinePts.push(toV3(f.pts[i], 0.12), toV3(f.pts[(i + 1) % f.pts.length], 0.12));
    } else if (f.kind === "parking") {
      // parking bay stripes along the long axis
      const xs = f.pts.map((p) => p[0]), ys = f.pts.map((p) => p[1]);
      for (let y = Math.min(...ys) + 4; y < Math.max(...ys) - 4; y += 6) {
        for (let x = Math.min(...xs) + 3; x < Math.max(...xs) - 3; x += 2.6) {
          if (pointIn([x, y], f.pts)) stripePts.push(toV3([x, y - 2], 0.12), toV3([x, y + 2], 0.12));
        }
      }
    }
    if (f.kind === "court" && f.pts.length === 4) courtMarkings(scene, f.pts, courtMats);
    if (f.flag) addFlag(scene, f.c);
  }
  if (outlinePts.length) scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(outlinePts),
    new THREE.LineBasicMaterial({ color: "#f4f4ee", transparent: true, opacity: 0.85 })));
  if (stripePts.length) scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(stripePts),
    new THREE.LineBasicMaterial({ color: "#f2f2ec", transparent: true, opacity: 0.7 })));

  // ---- roads: one connected network with seamless junctions, markings and paved footpaths (roads.js) ----
  handles.roads = buildRoads(scene, data, { lite, anisotropy });

  // Yellow-and-black kerb stones along both edges of drivable roads (the DIT look).
  const kerbTex = (() => {
    const cv = document.createElement("canvas"); cv.width = 64; cv.height = 4;
    const x = cv.getContext("2d");
    x.fillStyle = "#f2c230"; x.fillRect(0, 0, 32, 4);
    x.fillStyle = "#1d1d1f"; x.fillRect(32, 0, 32, 4);
    const tx = new THREE.CanvasTexture(cv); tx.wrapS = THREE.RepeatWrapping; tx.colorSpace = THREE.SRGBColorSpace;
    tx.magFilter = THREE.NearestFilter;
    return tx;
  })();
  // kerbs stop at junction mouths, so roads meeting from the side aren't blocked by a kerb line
  const kerbGeos = [];
  for (const k of kerbRuns(data)) if (k.pts.length >= 2) kerbGeos.push(kerbStrip(k.pts, k.w / 2 + 0.15, k.side, 0.35, 0.3));
  if (kerbGeos.length) {
    const m = new THREE.Mesh(mergeGeometries(kerbGeos), new THREE.MeshStandardMaterial({ map: kerbTex, roughness: 0.7 }));
    m.castShadow = false; m.receiveShadow = true;
    scene.add(m);
  }

  if (data.boundary && data.boundary.length > 2) buildWalls(scene, data.boundary, data.roads, (data.connectors || []).filter((c) => c.type === "gate"));

  // ---- buildings ----
  // Facade materials: colour + night-glow (alpha = glass mask) + normal map per style. The shader adds a
  // contact-shadow band at the foot of the walls, glossy glass and a sky reflection taken from the fog colour
  // (main.js keeps the fog at the horizon colour, so reflections follow the time of day).
  const facadeOBC = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vHgt;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvHgt = position.y;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vHgt;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(0.5, 0.47, 0.44), vec3(1.0), smoothstep(0.0, 2.6, vHgt));")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = roughness;\nfloat glassM = texture2D(emissiveMap, vEmissiveMapUv).a;\nroughnessFactor = mix(roughnessFactor, 0.12, glassM);")
      .replace("#include <opaque_fragment>", `#ifdef USE_FOG
        {
          vec3 vd = normalize(vViewPosition);
          vec3 rw = inverseTransformDirection(reflect(-vd, normal), viewMatrix);
          float fres = pow(1.0 - clamp(dot(vd, normal), 0.0, 1.0), 3.0);
          vec3 skyR = mix(fogColor, fogColor * vec3(0.62, 0.78, 1.08), smoothstep(0.0, 0.7, rw.y));
          vec3 refl = mix(fogColor * vec3(0.42, 0.4, 0.36), skyR, smoothstep(-0.12, 0.06, rw.y));
          outgoingLight += refl * glassM * (0.1 + 0.55 * fres);
        }
        #endif
        #include <opaque_fragment>`);
  };
  // Detail meshes carry a per-vertex fx = (shine, glow): glossy metal/glass bits and lamps that light up at night.
  const detailOBC = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 fx;\nvarying vec2 vFx;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFx = fx;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vFx;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(roughness, 0.25, vFx.x);")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = mix(metalness, 0.4, vFx.x);")
      .replace("vec3 totalEmissiveRadiance = emissive;", "vec3 totalEmissiveRadiance = emissive * vFx.y;");
  };
  const usedStyles = new Set(data.buildings.filter((b) => !isChanakya(b)).map(campusStyle));
  if (data.context && data.context.length) usedStyles.add("house");
  const facades = {};
  for (const name of usedStyles) {
    const f = makeFacade(name, anisotropy, lite);
    const mat = new THREE.MeshStandardMaterial({
      map: f.map, emissiveMap: f.emissiveMap, emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0,
      normalMap: f.normalMap, normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.9, metalness: 0.02, vertexColors: true,
    });
    mat.onBeforeCompile = facadeOBC;
    facades[name] = mat;
    handles.facadeMats.push(mat);
  }
  const detailMat = new THREE.MeshStandardMaterial({ map: makeGrainTexture(lite), vertexColors: true, roughness: 0.88, metalness: 0, emissive: new THREE.Color("#ffd9a0"), emissiveIntensity: 0 });
  detailMat.onBeforeCompile = detailOBC;
  handles.facadeMats.push(detailMat); // main.js drives emissiveIntensity at night -> porch / corridor / stair lights
  const roofMat = lite ? null : new THREE.MeshStandardMaterial({ map: makeRoofTexture(anisotropy, lite), vertexColors: true, roughness: 0.92, metalness: 0 });
  const tileMat = lite ? null : new THREE.MeshStandardMaterial({ map: makeTileTexture(anisotropy, lite), vertexColors: true, roughness: 0.75, metalness: 0 });
  if (roofMat) roofMat.onBeforeCompile = tileMat.onBeforeCompile = detailOBC;
  const roadLines = data.roads.filter((r) => r.w > 2.5 && r.pts.length > 1).map((r) => r.pts);
  const porticos = (data.connectors || []).filter((c) => c.type === "portico").map((c) => [(c.pts[0][0] + c.pts[c.pts.length - 1][0]) / 2, (c.pts[0][1] + c.pts[c.pts.length - 1][1]) / 2]);
  const entryNames = { VED: "Vedanta entrance ramp & steps", MESS: "Annapurna steps", VA2: "Charak courtyard stairs" };
  const stairs = new Map((data.connectors || []).filter(c => c.type === "stairs").map(c => [c.name, c.pts]));
  const hashId = (s) => [...s].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);

  for (const b of data.buildings) {
    const h = buildingHeight(b);
    const styleName = campusStyle(b);
    const st = STYLES[styleName];
    const group = new THREE.Group();
    group.userData = { kind: "building", id: b.id };
    const rnd = seeded(hashId(b.id));

    if (isChanakya(b)) { // modelled from a photo: own facade atlas, piers, corner tower, portico (js/chanakya.js)
      const lawn = data.features.find((f) => f.flag) || data.features.find((f) => /chanakya/i.test(f.name || ""));
      const ch = buildChanakya(b, h, { lite, anisotropy, rnd, lawnC: lawn && lawn.c, facadeOBC, detailMat });
      for (const m of ch.meshes) group.add(m);
      handles.facadeMats.push(ch.facadeMat);
      const lg = chanakyaLawn(lawn, ch.front, { lite });
      if (lg) { const lm = new THREE.Mesh(lg, detailMat); lm.castShadow = lm.receiveShadow = true; scene.add(lm); }
      group.traverse((o) => { if (o.isMesh) o.userData = { kind: "building", id: b.id }; });
      scene.add(group);
      handles.pickables.push(group);
      handles.buildingById.set(b.id, { data: b, group, height: h });
      continue;
    }

    const tint = new THREE.Color(1, 1, 1).multiplyScalar(0.94 + rnd() * 0.08);
    const walls = new THREE.Mesh(facadeWalls(b.pts, 0, h, { uOff: (rnd() * 8) | 0, vOff: (rnd() * 8) | 0, tint }), facades[styleName]);
    walls.castShadow = walls.receiveShadow = true;
    group.add(walls);

    const entrySteps = stairs.get(entryNames[b.id]) || [];
    const distanceToCenter = point => Math.hypot(point[0] - b.c[0], point[1] - b.c[1]);
    const entrance = entrySteps.reduce((nearest, point) =>
      !nearest || distanceToCenter(point) < distanceToCenter(nearest) ? point : nearest, null);
    const det = buildingDetail(b, h, st, { lite, rnd, roads: roadLines, porticos, entrance });
    if (det.entryEdge) group.userData.entranceHeading = -det.entryEdge.rot;
    if (det.nameplate) {
      const cv = document.createElement("canvas"); cv.width = 512; cv.height = 96;
      const ctx = cv.getContext("2d"); ctx.fillStyle = det.nameplate.color || "#813e32"; ctx.font = "bold 74px sans-serif";
      ctx.textAlign = "center"; ctx.fillText(det.nameplate.text || "VEDANTA", 256, 75, 495);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = anisotropy;
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.8),
        new THREE.MeshStandardMaterial({map: tex, transparent: true, depthWrite: false}));
      sign.position.fromArray(det.nameplate.p); sign.rotation.y = det.nameplate.rot;
      sign.name = b.id === "VED" ? "Vedanta entrance lettering" : b.name + " lettering"; group.add(sign);
    }
    const dm = new THREE.Mesh(det.detail, detailMat);
    dm.castShadow = dm.receiveShadow = true;
    group.add(dm);
    if (det.roof) {
      const rm = new THREE.Mesh(det.roof, det.roofKind === "tile" ? tileMat : roofMat);
      rm.castShadow = rm.receiveShadow = true;
      group.add(rm);
    }
    group.traverse((o) => { if (o.isMesh) o.userData = { kind: "building", id: b.id }; });
    scene.add(group);
    handles.pickables.push(group);
    handles.buildingById.set(b.id, { data: b, group, height: h });
  }

  // ---- surrounding houses detected from imagery (merged, not clickable) ----
  if (data.context && data.context.length) {
    const wallGeos = [], roofGeos = [], tanks = [];
    const col = new THREE.Color();
    const hrnd = seeded(77);
    const paints = ["#ffffff", "#f7e6c4", "#f2d6cc", "#e5eedb", "#f8efcf", "#e4e8ef", "#f4d7b8", "#ffffff"];
    for (const [cx, cy, w, d, ang, levels, roofHex] of data.context) {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const corner = (u, v) => [cx + u * ca - v * sa, cy + u * sa + v * ca];
      const pts = [corner(-w / 2, -d / 2), corner(w / 2, -d / 2), corner(w / 2, d / 2), corner(-w / 2, d / 2)];
      const h = levels * FLOOR * 0.92;
      const tint = new THREE.Color(paints[(hrnd() * paints.length) | 0]).multiplyScalar(0.92 + hrnd() * 0.08);
      wallGeos.push(facadeWalls(pts, 0, h, { uOff: (hrnd() * 8) | 0, vOff: (hrnd() * 8) | 0, tint }));
      const roof = flatPoly(pts, h).toNonIndexed();
      col.set(roofHex);
      const n = roof.attributes.position.count;
      const cols = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) cols.set([col.r, col.g, col.b], i * 3);
      roof.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
      roof.deleteAttribute("uv");
      roofGeos.push(roof);
      if (w > 4 && d > 4) tanks.push([...corner((w / 2 - 1.3) * (hrnd() < 0.5 ? 1 : -1), (d / 2 - 1.3) * (hrnd() < 0.5 ? 1 : -1)), h]);
    }
    const walls = new THREE.Mesh(mergeGeometries(wallGeos), facades.house);
    walls.castShadow = walls.receiveShadow = true;
    const roofs = new THREE.Mesh(mergeGeometries(roofGeos), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
    roofs.castShadow = roofs.receiveShadow = true;
    scene.add(walls, roofs);
    if (!lite && tanks.length) { // black Sintex tank on most house roofs (one instanced draw)
      const tg = new THREE.CylinderGeometry(0.6, 0.6, 1.3, 10); tg.translate(0, 0.65, 0);
      const im = new THREE.InstancedMesh(tg, new THREE.MeshStandardMaterial({ color: "#1c1d20", roughness: 0.5 }), tanks.length);
      const m = new THREE.Matrix4();
      tanks.forEach(([x, y, hh], i) => { m.makeTranslation(x, hh, -y); im.setMatrixAt(i, m); });
      im.castShadow = false; // small: ~1 shadow texel from the map view
      scene.add(im);
    }
  }

  if (data.connectors) buildConnectors(scene, data.connectors, handles, { chanakyaPortico: data.buildings.some(isChanakya) });

  // ---- trees (instanced) ----
  const rnd = seeded(42);
  const trees = lite ? data.trees.filter((_, i) => i % 2 === 0) : data.trees;
  const round = trees.filter((t) => t[3] === 0), conif = trees.filter((t) => t[3] === 1);
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.32, 3, 5); trunkGeo.translate(0, 1.5, 0);
  // Build each silhouette once. All trees of that type still share one instanced draw.
  const crown = (x, y, z, w, h, d) => {
    const g = new THREE.IcosahedronGeometry(1, 0);
    g.scale(w, h, d); g.translate(x, y, z); return g;
  };
  const roundGeo = lite ? crown(0, 4.6, 0, 2.6, 2.8, 2.6) : mergeGeometries([
    crown(-0.7, 4.3, 0.45, 1.95, 2.0, 1.95), crown(1, 4.6, -0.55, 1.6, 1.95, 1.65),
    crown(-0.15, 5.75, -0.25, 1.75, 1.65, 1.6),
  ]);
  const tier = (r, h, y) => {
    const g = new THREE.ConeGeometry(r, h, lite ? 6 : 9); g.translate(0, y, 0); return g;
  };
  const coneGeo = lite ? tier(2.1, 6.5, 5.6) : mergeGeometries([
    tier(2.1, 4.0, 4.35), tier(1.55, 3.4, 5.85), tier(0.95, 2.7, 7.45),
  ]);
  const trunkMat = new THREE.MeshStandardMaterial({ color: "#6b4a32", roughness: 1 });
  // Smooth radial normals and lighter upper leaves give each instanced
  // crown a readable volume at both walking and campus scale.
  const crownPos = roundGeo.attributes.position, normals = roundGeo.attributes.normal;
  const tones = [], n = new THREE.Vector3();
  for (let i = 0; i < crownPos.count; i++) {
    const y = crownPos.getY(i);
    n.set(crownPos.getX(i), (y-4.9)*0.85, crownPos.getZ(i)).normalize();
    normals.setXYZ(i,n.x,n.y,n.z);
    const light = THREE.MathUtils.clamp(0.78 + 0.09*(y-4),0.58,1.08);
    tones.push(light,light*1.02,light*0.95);
  }
  roundGeo.setAttribute("color", new THREE.Float32BufferAttribute(tones,3));
  const roundMat = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1, vertexColors: true });
  const coneMat = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.95, flatShading: true });
  handles.treeMats = { round: roundMat, conifer: coneMat };
  const mkInst = (geo, mat, list, colorFn, cast = true) => {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    list.forEach((t, i) => {
      const sc = t[2];
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
      s.set(sc, sc * (0.9 + rnd() * 0.3), sc);
      p.set(t[0], 0, -t[1]);
      m.compose(p, q, s);
      im.setMatrixAt(i, m);
      if (colorFn) { colorFn(c); im.setColorAt(i, c); }
    });
    im.castShadow = cast; im.receiveShadow = true;
    im.instanceMatrix.needsUpdate = true;
    scene.add(im);
    return im;
  };
  const leafVar = (c) => c.setHSL(0.27 + (rnd() - 0.5) * 0.05, 0.45 + rnd() * 0.15, 0.3 + rnd() * 0.12);
  const conVar = (c) => c.setHSL(0.3 + (rnd() - 0.5) * 0.04, 0.32 + rnd() * 0.1, 0.22 + rnd() * 0.07);
  mkInst(trunkGeo, trunkMat, trees, null, false); // thin trunks: the canopy shadow covers them
  mkInst(roundGeo, roundMat, round, leafVar);
  mkInst(coneGeo, coneMat, conif, conVar);

  // ---- street lamps along drivable roads ----
  const lampPts = [];
  for (const r of data.roads) {
    if (r.w <= 2.5 || r.w > 8) continue;
    let carry = 10;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      if (len < 0.01) continue;
      const nx = -dy / len, ny = dx / len;
      let d = carry;
      while (d < len) {
        const t = d / len, side = lampPts.length % 2 ? 1 : -1;
        const off = r.w / 2 + 0.9;
        lampPts.push([a[0] + dx * t + nx * off * side, a[1] + dy * t + ny * off * side]);
        d += 32;
      }
      carry = d - len;
    }
  }
  const inExt = (p) => p[0] > ext.minX && p[0] < ext.maxX && p[1] > ext.minY && p[1] < ext.maxY;
  const lamps = lampPts.filter(inExt);
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.13, 5.2, 5); poleGeo.translate(0, 2.6, 0);
  const bulbGeo = new THREE.SphereGeometry(0.32, 8, 6); bulbGeo.translate(0, 5.3, 0);
  const poolGeo = new THREE.PlaneGeometry(14, 14); poolGeo.rotateX(-Math.PI / 2); poolGeo.translate(0, 0.25, 0);
  const poleMat = new THREE.MeshStandardMaterial({ color: "#4a4f57", roughness: 0.7 });
  const bulbMat = new THREE.MeshStandardMaterial({ color: "#fff3d6", emissive: new THREE.Color("#ffd28a"), emissiveIntensity: 0 });
  const poolMat = new THREE.MeshBasicMaterial({ map: makeGlow(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const mkLamp = (geo, mat, shadow) => {
    const im = new THREE.InstancedMesh(geo, mat, lamps.length);
    const m = new THREE.Matrix4();
    lamps.forEach((p, i) => { m.makeTranslation(p[0], 0, -p[1]); im.setMatrixAt(i, m); });
    im.castShadow = shadow;
    scene.add(im);
    return im;
  };
  mkLamp(poleGeo, poleMat, false); // 0.2 m poles are thinner than a shadow texel
  mkLamp(bulbGeo, bulbMat, false);
  const pools = mkLamp(poolGeo, poolMat, false);
  pools.renderOrder = 2;
  pools.visible = false; // main.js shows the glow pools only at night (an invisible additive layer still costs fill)
  handles.lamps = { bulbMat, poolMat, pools, count: lamps.length };

  handles.merged = optimizeStatic(scene, scene.children.slice(firstStatic), handles.pickables);
  return handles;
}

// ---------- static batching ----------
// Buildings, connectors, courts and lawn dressing are built as hundreds of small meshes (several per building).
// Drawing them one by one costs ~2 draw calls each (colour + shadow pass). Here they are merged into one mesh per
// material and grid cell (cells keep some frustum culling). Pickable meshes (handles.pickables: buildings with
// userData {kind:"building", id}, connectors) stay where they are, hidden, as raycast proxies: Raycaster ignores
// `visible`, so picking, label occlusion and the game's hit tests work exactly as before.
const MERGE_CELL = 250; // m
const _ctr = new THREE.Vector3();
function optimizeStatic(scene, roots, pickables) {
  const pick = new Set(pickables);
  const buckets = new Map();
  for (const root of roots) {
    if (root.isInstancedMesh || root.name === "roads") continue; // already one draw each
    const isPick = pick.has(root);
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || !o.visible || Array.isArray(o.material)) return;
      if (o.matrixWorld.determinant() < 0) return; // mirrored: merging would flip its faces
      const g = o.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      _ctr.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld);
      const cell = Math.floor(_ctr.x / MERGE_CELL) + "," + Math.floor(_ctr.z / MERGE_CELL);
      const key = `${o.material.uuid}|${o.castShadow}|${o.receiveShadow}|${o.renderOrder}|${cell}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = []));
      b.push({ mesh: o, isPick });
    });
  }
  const out = [];
  for (const list of buckets.values()) {
    if (list.length < 2) continue; // nothing to gain
    const names = Object.keys(list[0].mesh.geometry.attributes).filter((n) => list.every(({ mesh }) => mesh.geometry.attributes[n]));
    if (!names.includes("position")) continue;
    const indexed = list.every(({ mesh }) => mesh.geometry.index);
    const geos = list.map(({ mesh }) => {
      let g = mesh.geometry;
      g = indexed ? g.clone() : g.index ? g.toNonIndexed() : g.clone();
      for (const n of Object.keys(g.attributes)) if (!names.includes(n)) g.deleteAttribute(n);
      for (const n of Object.keys(g.morphAttributes)) delete g.morphAttributes[n];
      g.clearGroups();
      g.applyMatrix4(mesh.matrixWorld);
      return g;
    });
    const merged = mergeGeometries(geos);
    if (!merged) continue;
    merged.computeBoundingSphere();
    const src = list[0].mesh;
    const m = new THREE.Mesh(merged, src.material);
    m.castShadow = src.castShadow; m.receiveShadow = src.receiveShadow; m.renderOrder = src.renderOrder;
    m.name = "merged"; m.matrixAutoUpdate = false;
    scene.add(m);
    out.push(m);
    for (const { mesh, isPick } of list) {
      if (isPick) { mesh.visible = false; continue; } // stays as a raycast proxy
      mesh.removeFromParent();
    }
  }
  return out;
}


// ---------- bridges, ramps, stairs, gates, amphitheatre (from the route log) ----------
function buildConnectors(scene, list, handles, { chanakyaPortico = false } = {}) {
  const deckMat = new THREE.MeshStandardMaterial({ color: "#d8d2c6", roughness: 0.8 });
  const railMat = new THREE.MeshStandardMaterial({ color: "#c9ccd1", metalness: 0.6, roughness: 0.35 });
  const roofMat = new THREE.MeshStandardMaterial({ color: "#a8472f", roughness: 0.8 });
  const parMat = new THREE.MeshStandardMaterial({ color: "#c2402f", roughness: 0.8 });
  const stepMat = new THREE.MeshStandardMaterial({ color: "#bdb5a8", roughness: 0.9 });
  const pierMat = new THREE.MeshStandardMaterial({ color: "#efe7d8", roughness: 0.85 });
  const hutMat = new THREE.MeshStandardMaterial({ color: "#efe9dc", roughness: 0.85 });
  const gateMat = new THREE.MeshStandardMaterial({ color: "#2a2d33", metalness: 0.5, roughness: 0.5 });
  // one material per look (not per piece), so optimizeStatic() can merge every connector's parts into a few draws
  const matCache = new Map();
  const std = (p) => { const k = JSON.stringify(p); let m = matCache.get(k); if (!m) matCache.set(k, (m = new THREE.MeshStandardMaterial(p))); return m; };
  let gateLeafMat = null;
  const tag = (o, c) => { o.traverse((m) => { if (m.isMesh) m.userData = { kind: "connector", id: c.name }; }); handles.pickables.push(o); };

  for (const c of list) {
    const g = new THREE.Group();
    if (c.type === "bridge" || c.type === "ramp") {
      const pts = c.pts, n = pts.length, deck = c.deck || 6;
      for (let i = 0; i < n - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        // ramps climb from ground to deck height; bridges stay level
        const h0 = c.type === "ramp" ? (deck * i) / (n - 1) : deck, h1 = c.type === "ramp" ? (deck * (i + 1)) / (n - 1) : deck;
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], hm = (h0 + h1) / 2;
        const tilt = Math.atan2(h1 - h0, len);
        const seg = new THREE.Group();
        seg.position.set(mid[0], hm, -mid[1]);
        seg.rotation.y = ang;
        const inner = new THREE.Group(); inner.rotation.z = tilt; seg.add(inner);
        const W = c.type === "bridge" ? 3.2 : 2.6;
        const d = new THREE.Mesh(new THREE.BoxGeometry(len + 0.4, 0.35, W), deckMat); d.castShadow = d.receiveShadow = true; inner.add(d);
        for (const s of [-1, 1]) {
          const p = new THREE.Mesh(new THREE.BoxGeometry(len, c.type === "bridge" ? 1.1 : 0.9, 0.12), c.type === "ramp" ? parMat : railMat);
          p.position.set(0, 0.6, s * (W / 2)); inner.add(p);
        }
        if (c.covered) {
          const r = new THREE.Mesh(new THREE.BoxGeometry(len + 0.6, 0.2, W + 0.8), roofMat); r.position.y = 2.9; r.castShadow = true; inner.add(r);
          for (const s of [-1, 1]) for (let k = -1; k <= 1; k++) {
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2.7, 0.15), railMat); post.position.set((k * len) / 2.2, 1.5, s * (W / 2)); inner.add(post);
          }
        }
        g.add(seg);
        // support piers under each joint
        if (deck > 1.5) for (const p of [a, b]) {
          const hh = c.type === "ramp" ? (p === a ? h0 : h1) : deck;
          if (hh < 1) continue;
          const pier = new THREE.Mesh(new THREE.BoxGeometry(0.7, hh, 0.7), pierMat);
          pier.position.set(p[0], hh / 2, -p[1]); pier.castShadow = true; g.add(pier);
        }
      }
    } else if (c.type === "stairs" && chanakyaPortico && /chanakya/i.test(c.name || "")) {
      continue; // the steps are part of the Chanakya portico podium
    } else if (c.type === "stairs") {
      const [a, b] = c.pts, ang = Math.atan2(b[1] - a[1], b[0] - a[0]), len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = 7;
      for (let i = 0; i < steps; i++) {
        const s = new THREE.Mesh(new THREE.BoxGeometry(len / steps + 0.05, 0.22 * (i + 1), 4), stepMat);
        const t = (i + 0.5) / steps;
        s.position.set(a[0] + (b[0] - a[0]) * t, 0.11 * (i + 1), -(a[1] + (b[1] - a[1]) * t));
        s.rotation.y = ang; s.castShadow = s.receiveShadow = true; g.add(s);
      }
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.08), railMat);
        const ox = -Math.sin(ang) * 2.1 * side, oy = Math.cos(ang) * 2.1 * side;
        rail.position.set((a[0] + b[0]) / 2 + ox, 1.2, -((a[1] + b[1]) / 2 + oy));
        rail.rotation.y = ang; rail.rotation.z = Math.atan2(1.5, len); g.add(rail);
      }
    } else if (c.type === "gate") {
      // black vertical-bar steel gate between brick pillars with cream caps + guard cabin (BH 0:55, V6 1:10, KG 2:00)
      const [p] = c.pts;
      const gg = new THREE.Group(); gg.position.set(p[0], 0, -p[1]); gg.rotation.y = c.ang || 0;
      const main = c.name === "DIT Main Gate";
      const half = main ? 6.5 : 4.4;
      const brickM = std({ color: "#9c4733", roughness: 0.9 });
      const capM = std({ color: "#f0e9dc", roughness: 0.8 });
      for (const s of [-1, 1]) {
        const pw = main ? 1.6 : 1.1, ph = main ? 4.2 : 3.2;
        const pil = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pw), brickM); pil.position.set(s * half, ph / 2, 0); pil.castShadow = true; gg.add(pil);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(pw + 0.25, 0.25, pw + 0.25), capM); cap.position.set(s * half, ph + 0.12, 0); gg.add(cap);
        const ball = new THREE.Mesh(new THREE.SphereGeometry(main ? 0.4 : 0.28, 10, 8), capM); ball.position.set(s * half, ph + 0.5, 0); gg.add(ball);
      }
      const leafW = half - 0.6;
      const leafGeo = new THREE.PlaneGeometry(leafW, 2.3);
      const uv = leafGeo.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * leafW * 6);
      const leafMat = gateLeafMat || (gateLeafMat = new THREE.MeshStandardMaterial({ map: barTexture("#1c1d20"), alphaTest: 0.5, side: THREE.DoubleSide, metalness: 0.5, roughness: 0.4 }));
      // leaves stand open, swung inward
      for (const s of [-1, 1]) {
        const leaf = new THREE.Mesh(leafGeo, leafMat);
        const hinge = new THREE.Group(); hinge.position.set(s * (half - 0.6), 1.25, 0); hinge.rotation.y = s * 1.2; gg.add(hinge);
        leaf.position.set(-s * leafW / 2, 0, 0); hinge.add(leaf);
      }
      const hut = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.6, 2.4), hutMat); hut.position.set(half + 3.2, 1.3, -2.2); hut.castShadow = true; gg.add(hut);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.3, 1.1, 4), roofMat); roof.rotation.y = Math.PI / 4; roof.position.set(half + 3.2, 3.15, -2.2); gg.add(roof);
      if (main) { // boom barrier
        const arm = new THREE.Mesh(new THREE.BoxGeometry(half * 1.6, 0.12, 0.12), std({ color: "#e23b2e" }));
        arm.position.set(0, 1.0, 2.5); gg.add(arm);
      }
      g.add(gg);
    } else if (c.type === "portico" && chanakyaPortico) {
      continue; // the Chanakya block builds its own entrance portico, attached to the facade
    } else if (c.type === "portico") {
      // flat cream canopy on dark brick piers, slatted underside, at the Chanakya entrance (NR 4:18–4:22)
      const [a, b] = c.pts;
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const grp = new THREE.Group(); grp.position.set((a[0] + b[0]) / 2, 0, -(a[1] + b[1]) / 2); grp.rotation.y = ang;
      const pierM = std({ color: "#5a3a2f", roughness: 0.9 });
      for (const s of [-1, 1]) for (const d of [-1, 1]) {
        const pr = new THREE.Mesh(new THREE.BoxGeometry(1.2, 6, 1.2), pierM); pr.position.set(s * (len / 2 - 0.8), 3, d * 3.2); pr.castShadow = true; grp.add(pr);
      }
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(len + 2, 1.4, 8.6), std({ color: "#e4d6b6", roughness: 0.7 }));
      canopy.position.y = 6.7; canopy.castShadow = true; grp.add(canopy);
      for (let k = -8; k <= 8; k++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(len + 1.6, 0.12, 0.18), std({ color: "#2b2622" }));
        slat.position.set(0, 5.95, k * 0.48); grp.add(slat);
      }
      g.add(grp);
    } else if (c.type === "cafe") {
      // Café Frisco: two hexagonal gazebos with dark pyramid roofs, signboard, picnic benches (NR 0:40–0:52)
      const [p] = c.pts;
      const postM = std({ color: "#d9d2c3", roughness: 0.8 });
      const roofM = std({ color: "#3b3f45", roughness: 0.7, flatShading: true });
      const woodM = std({ color: "#c9b28c", roughness: 0.9 });
      for (const [dx, dy] of [[-4.5, 0], [4.5, 1]]) {
        const base = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.3, 0.3, 6), postM); base.position.set(p[0] + dx, 0.15, -(p[1] + dy)); base.receiveShadow = true; g.add(base);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.6, 0.22), postM);
          post.position.set(p[0] + dx + Math.cos(a) * 2.8, 1.6, -(p[1] + dy) + Math.sin(a) * 2.8); g.add(post); // thin: no shadow
        }
        const roof = new THREE.Mesh(new THREE.ConeGeometry(3.8, 1.9, 6), roofM); roof.position.set(p[0] + dx, 3.85, -(p[1] + dy)); roof.castShadow = true; g.add(roof);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.8, 6), roofM); tip.position.set(p[0] + dx, 5.1, -(p[1] + dy)); g.add(tip);
      }
      // signboard
      const cv = document.createElement("canvas"); cv.width = 256; cv.height = 64;
      const x = cv.getContext("2d"); x.fillStyle = "#3a3f46"; x.fillRect(0, 0, 256, 64);
      x.fillStyle = "#f4efe6"; x.font = "bold 34px sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("Café Frisco", 128, 34);
      const st = new THREE.CanvasTexture(cv); st.colorSpace = THREE.SRGBColorSpace;
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(4, 1), new THREE.MeshStandardMaterial({ map: st, side: THREE.DoubleSide }));
      sign.position.set(p[0], 4.2, -(p[1] - 3.5)); g.add(sign);
      // picnic table-benches
      for (const [bx, by] of [[-1, -6], [3, -6.5], [7.5, -5.5], [-6, -5]]) {
        const tb = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.1, 0.9), woodM); tb.position.set(p[0] + bx, 0.78, -(p[1] + by)); g.add(tb);
        for (const s of [-1, 1]) {
          const bench = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.35), woodM); bench.position.set(p[0] + bx, 0.45, -(p[1] + by) + s * 0.75); g.add(bench);
        }
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.75, 0.15), woodM); leg.position.set(p[0] + bx, 0.38, -(p[1] + by)); g.add(leg);
      }
      // red sheet fence behind (NR 0:44–0:52)
      const fence = new THREE.Mesh(new THREE.BoxGeometry(22, 2.4, 0.1), std({ color: "#b23a2e", roughness: 0.6, metalness: 0.2 }));
      fence.position.set(p[0] + 2, 1.2, -(p[1] + 6)); fence.castShadow = true; g.add(fence);
    } else if (c.type === "amphitheatre") {
      const [p] = c.pts;
      for (let i = 0; i < 5; i++) {
        const r0 = 6 + i * 1.1;
        const ring = new THREE.Mesh(new THREE.RingGeometry(r0, r0 + 1.1, 28, 1, 0, Math.PI), stepMat);
        ring.rotation.x = -Math.PI / 2; ring.position.set(p[0], 0.15 + i * 0.4, -p[1]);
        ring.receiveShadow = true; g.add(ring);
        const riser = new THREE.Mesh(new THREE.CylinderGeometry(r0 + 1.1, r0 + 1.1, 0.4, 28, 1, true, -Math.PI / 2, Math.PI), stepMat);
        riser.position.set(p[0], 0.15 + i * 0.4 - 0.2, -p[1]); g.add(riser);
      }
      const court = new THREE.Mesh(new THREE.PlaneGeometry(11, 7), std({ color: "#8f9a98", roughness: 0.9 }));
      court.rotation.x = -Math.PI / 2; court.position.set(p[0], 0.12, -p[1] + 3); g.add(court);
    }
    tag(g, c);
    scene.add(g);
  }
}


// ---------- boundary wall, as seen in the videos ----------
// rubble-stone plinth, red brick, cream band and coping, brick pillars with cream caps,
// dark green steel railing panels on top (NR 4:26–5:10, V6 0:40–1:30, KG 2:08).
function barTexture(color, barsPerUnit = 1) {
  const cv = document.createElement("canvas"); cv.width = 32; cv.height = 64;
  const x = cv.getContext("2d");
  x.clearRect(0, 0, 32, 64);
  x.fillStyle = color;
  x.fillRect(0, 0, 32, 5); x.fillRect(0, 59, 32, 5);   // top and bottom rails
  x.fillRect(13, 0, 6, 64);                            // one upright per tile
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function stripBox(a, b, w, y0, y1) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const g = new THREE.BoxGeometry(len + w, y1 - y0, w);   // overhang by the thickness so corners close
  g.rotateY(Math.atan2(b[1] - a[1], b[0] - a[0]));
  g.translate((a[0] + b[0]) / 2, (y0 + y1) / 2, -(a[1] + b[1]) / 2);
  return g;
}
function buildWalls(scene, pts, roads = [], gates = []) {
  const stone = [], brick = [], cream = [], piers = [], caps = [], rails = [];
  // openings: wherever a drivable road crosses the wall, and at each gate
  const segs = [];
  for (const r of roads) if (r.w > 2.5) for (let i = 0; i < r.pts.length - 1; i++) segs.push([r.pts[i], r.pts[i + 1], r.w / 2 + 1.2]);
  const gatePts = gates.map((g) => g.pts[0]);
  // the wall opens only at gates; everywhere else it is one continuous line
  const isOpen = (x, y) => gates.some((g) => Math.hypot(x - g.pts[0][0], y - g.pts[0][1]) < (g.name === "DIT Main Gate" ? 6.6 : 4.6));
  const addSpan = (a, b) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.4) return;
    stone.push(stripBox(a, b, 0.6, 0, 0.6));
    brick.push(stripBox(a, b, 0.4, 0.6, 2.1));
    cream.push(stripBox(a, b, 0.44, 1.6, 1.72));
    cream.push(stripBox(a, b, 0.48, 2.1, 2.2));
    const n = Math.max(1, Math.round(len / 3.6));
    for (let k = 0; k <= n; k++) {
      const t = k / n, px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t;
      const p = new THREE.BoxGeometry(0.62, 2.7, 0.62); p.translate(px, 1.35, -py); piers.push(p);
      const c = new THREE.BoxGeometry(0.8, 0.16, 0.8); c.translate(px, 2.78, -py); caps.push(c);
    }
    const r = new THREE.PlaneGeometry(len, 0.95);
    const uv = r.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * len * 4);
    r.rotateY(Math.atan2(b[1] - a[1], b[0] - a[0]));
    r.translate((a[0] + b[0]) / 2, 2.7, -(a[1] + b[1]) / 2);
    rails.push(r);
  };
  const outline = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(len / 0.5));
    let runStart = null;
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      const open = isOpen(x, y);
      if (!open && runStart === null) runStart = [x, y];
      if ((open || k === n) && runStart !== null) { const end = open ? [a[0] + (b[0] - a[0]) * ((k - 1) / n), a[1] + (b[1] - a[1]) * ((k - 1) / n)] : [x, y]; addSpan(runStart, end); outline.push([runStart, end]); runStart = null; }
    }
  }
  const add = (geos, mat, shadow = true) => {
    if (!geos.length) return;
    const m = new THREE.Mesh(mergeGeometries(geos), mat);
    m.castShadow = shadow; m.receiveShadow = true; scene.add(m);
  };
  add(stone, new THREE.MeshStandardMaterial({ color: "#8d867b", roughness: 1 }));
  add(brick, new THREE.MeshStandardMaterial({ color: "#a24c37", roughness: 0.9 }));
  add(cream, new THREE.MeshStandardMaterial({ color: "#ece4d3", roughness: 0.8 }));
  add(piers, new THREE.MeshStandardMaterial({ color: "#9c4733", roughness: 0.9 }));
  add(caps, new THREE.MeshStandardMaterial({ color: "#f0e9dc", roughness: 0.8 }));
  add(rails, new THREE.MeshStandardMaterial({ map: barTexture("#2f4a3c"), alphaTest: 0.5, side: THREE.DoubleSide, metalness: 0.4, roughness: 0.5 }), false);
  // a brick-paved strip along the foot of the wall makes the boundary read clearly from above
  const band = outline.map(([a, b]) => ribbon([a, b], 3.2, 0.07).toNonIndexed());
  if (band.length) {
    const bm = new THREE.Mesh(mergeGeometries(band), new THREE.MeshStandardMaterial({ color: "#9a4433", roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1 }));
    bm.receiveShadow = true; scene.add(bm);
  }
  // a 1-pixel outline on top so the boundary still reads when zoomed far out
  const lp = [];
  for (const [a, b] of outline) lp.push(new THREE.Vector3(a[0], 2.25, -a[1]), new THREE.Vector3(b[0], 2.25, -b[1]));
  const line = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lp), new THREE.LineBasicMaterial({ color: "#b03a26" }));
  line.renderOrder = 3; scene.add(line);
}


/** Basketball court lines + hoops on a 4-corner court outline. */
function courtMarkings(scene, P, mats) {
  const lineMat = mats.line, keyMat = mats.key, hoopM = mats.hoop, rimM = mats.rim;
  const e01 = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]), e12 = Math.hypot(P[2][0] - P[1][0], P[2][1] - P[1][1]);
  // long axis u, short axis v
  const [A, B, C] = e01 >= e12 ? [P[0], P[1], P[2]] : [P[1], P[2], P[3]];
  const L = Math.hypot(B[0] - A[0], B[1] - A[1]), W = Math.hypot(C[0] - B[0], C[1] - B[1]);
  const u = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], v = [(C[0] - B[0]) / W, (C[1] - B[1]) / W];
  const ctr = [(A[0] + C[0]) / 2, (A[1] + C[1]) / 2];
  const at = (s, t) => [ctr[0] + u[0] * s + v[0] * t, ctr[1] + u[1] * s + v[1] * t];
  const g = new THREE.Group();
  const ang = Math.atan2(u[1], u[0]);
  const seg = (a, b, w = 0.12) => g.add(new THREE.Mesh(ribbon([a, b], w, 0.13), lineMat));
  seg(at(0, -W / 2), at(0, W / 2));                                  // centre line
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.7, 1.84, 32), lineMat);
  ring.rotation.x = -Math.PI / 2; const c0 = at(0, 0); ring.position.set(c0[0], 0.13, -c0[1]); g.add(ring);
  for (const s of [-1, 1]) {
    const key = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 4.6), keyMat);    // painted key
    key.rotation.x = -Math.PI / 2; key.rotation.z = ang;
    const k = at(s * (L / 2 - 2.8), 0); key.position.set(k[0], 0.11, -k[1]); g.add(key);
    // (three-point arcs omitted: the courts here are compact)
    // hoop: pole, backboard, rim
    const hp = at(s * (L / 2 + 0.6), 0), bb = at(s * (L / 2 - 1.2), 0);
    // (small details: no shadow casting, the pole and board are thinner than a shadow texel from the map view)
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 3.4, 8), hoopM); pole.position.set(hp[0], 1.7, -hp[1]); g.add(pole);
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.05, 1.8), hoopM); board.position.set(bb[0], 3.3, -bb[1]); board.rotation.y = ang; g.add(board);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.08), hoopM); const am = at(s * (L / 2 - 0.3), 0); arm.position.set(am[0], 3.3, -am[1]); arm.rotation.y = ang; g.add(arm);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.025, 6, 16), rimM); const rc = at(s * (L / 2 - 1.55), 0);
    rim.rotation.x = Math.PI / 2; rim.position.set(rc[0], 3.05, -rc[1]); g.add(rim);
  }
  // court boundary lines
  const corners = [at(-L / 2, -W / 2), at(L / 2, -W / 2), at(L / 2, W / 2), at(-L / 2, W / 2)];
  for (let i = 0; i < 4; i++) seg(corners[i], corners[(i + 1) % 4]);
  scene.add(g);
}
