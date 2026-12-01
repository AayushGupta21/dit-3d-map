"""Build data/campus.js (local metres) from the source data files.

Sources (edit these, then re-run):
  data/buildings.json  traced building outlines in lat/lng (+ name, category, levels, style)
  data/features.json   grounds / courts
  data/places.json     extra named points (gates, canteens, ATMs...)
  data/osm.json        cached OpenStreetMap roads (ODbL)

Optional imagery step (regenerates assets/ground.jpg and tree positions):
  python3 tools/build.py --imagery path/to/campus_z18.jpg path/to/campus_z18.json

Run:  python3 tools/build.py
"""
import json, math, os, sys, random

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = lambda *p: os.path.join(ROOT, *p)

# Scene origin and extent (lat/lng). Origin is roughly the middle of campus.
LAT0, LNG0 = 30.39870, 78.07610
EXTENT = {"south": 30.3958, "north": 30.4025, "west": 78.0727, "east": 78.0825}

M_PER_DEG_LAT = 110574.0
M_PER_DEG_LNG = 111320.0 * math.cos(math.radians(LAT0))


def to_local(lat, lng):
    """x = metres east, y = metres north of origin."""
    return [round((lng - LNG0) * M_PER_DEG_LNG, 2), round((lat - LAT0) * M_PER_DEG_LAT, 2)]


def in_extent(lat, lng, pad=0.0005):
    return (EXTENT["south"] - pad <= lat <= EXTENT["north"] + pad
            and EXTENT["west"] - pad <= lng <= EXTENT["east"] + pad)


def poly_area(pts):
    a = 0
    for i in range(len(pts)):
        x1, y1 = pts[i]; x2, y2 = pts[(i + 1) % len(pts)]
        a += x1 * y2 - x2 * y1
    return a / 2


def centroid(pts):
    return [round(sum(p[0] for p in pts) / len(pts), 2), round(sum(p[1] for p in pts) / len(pts), 2)]


def point_in_poly(x, y, pts):
    inside = False
    j = len(pts) - 1
    for i in range(len(pts)):
        xi, yi = pts[i]; xj, yj = pts[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi:
            inside = not inside
        j = i
    return inside


OUTSIDE_ROADS = {621301955}  # branch road to IMS Unison University

SKIP_OSM_NAMES = {"DIT University", "Girls Hostel", "DIT boys Hostel"}

ROAD_WIDTH = {"motorway": 12, "trunk": 11, "primary": 9, "secondary": 8, "tertiary": 7,
              "unclassified": 6, "residential": 5.5, "service": 4.5, "living_street": 4.5,
              "track": 3.5, "footway": 2.2, "path": 2, "pedestrian": 4, "steps": 2, "cycleway": 2.2}


def auto_boundary(polys, lines, pad=11.0, close=34.0, res=2.0, simplify=3.0):
    """Wall line hugging everything on campus: rasterise campus shapes, dilate by `pad`,
    close gaps up to `close` metres, fill holes, trace the outer contour and simplify it."""
    import numpy as np
    from PIL import Image, ImageDraw, ImageFilter
    allpts = [p for poly in polys for p in poly] + [p for ln in lines for p in ln]
    minx = min(p[0] for p in allpts) - pad - close - 10; maxx = max(p[0] for p in allpts) + pad + close + 10
    miny = min(p[1] for p in allpts) - pad - close - 10; maxy = max(p[1] for p in allpts) + pad + close + 10
    W, H = int((maxx - minx) / res) + 1, int((maxy - miny) / res) + 1
    G = lambda p: ((p[0] - minx) / res, (maxy - p[1]) / res)
    im = Image.new("L", (W, H), 0); d = ImageDraw.Draw(im)
    for poly in polys:
        if len(poly) > 2: d.polygon([G(p) for p in poly], fill=255)
        else: d.line([G(p) for p in poly], fill=255, width=4)
    for ln in lines: d.line([G(p) for p in ln], fill=255, width=4)
    def grow(img, metres, f):
        n = int(round(metres / res))
        while n > 0:
            k = min(n, 6); img = img.filter(f(2 * k + 1)); n -= k
        return img
    im = grow(im, pad + close, ImageFilter.MaxFilter)
    im = grow(im, close, ImageFilter.MinFilter)
    m = np.asarray(im) > 127
    # fill holes: flood the outside from the border
    out = np.zeros_like(m); stack = [(0, 0)]; out[0, 0] = True
    while stack:
        y, x = stack.pop()
        for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= ny < H and 0 <= nx < W and not out[ny, nx] and not m[ny, nx]:
                out[ny, nx] = True; stack.append((ny, nx))
    m = ~out
    # Moore-neighbour contour trace of the outer edge
    ys, xs = np.nonzero(m); i = np.lexsort((xs, ys))[0]; start = (int(ys[i]), int(xs[i]))
    nb = [(-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)]
    inside = lambda y, x: 0 <= y < H and 0 <= x < W and m[y, x]
    cont = [start]; cur = start; back = 6
    for _ in range(200000):
        found = False
        for k in range(8):
            dir_ = (back + 1 + k) % 8
            ny, nx = cur[0] + nb[dir_][0], cur[1] + nb[dir_][1]
            if inside(ny, nx):
                back = (dir_ + 4) % 8; cur = (ny, nx); found = True; break
        if not found or cur == start: break
        cont.append(cur)
    pts = [[minx + (x + 0.5) * res, maxy - (y + 0.5) * res] for y, x in cont]
    def dp(P, eps):
        if len(P) < 3: return P
        a, b = P[0], P[-1]; dx, dy = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dy) or 1e-9
        dists = [abs(dy * (p[0] - a[0]) - dx * (p[1] - a[1])) / L for p in P]
        i = max(range(len(P)), key=lambda k: dists[k])
        if dists[i] > eps: return dp(P[:i + 1], eps)[:-1] + dp(P[i:], eps)
        return [a, b]
    half = len(pts) // 2
    s = dp(pts[:half + 1], simplify)[:-1] + dp(pts[half:] + [pts[0]], simplify)[:-1]
    return [[round(x, 2), round(y, 2)] for x, y in s]


# ------------------------------------------------------------------ road network clean-up
# OSM ways and the hand-traced campus lanes were drawn independently, so on campus they double up,
# cut through traced buildings and stop a few metres short of each other. fix_road_network() turns
# them into one connected network (offline; runs on every build):
#   1. superseded / duplicate stretches are cut out (OSM lanes doubling a traced lane, exact overlaps)
#   2. stretches through building footprints (and, for drivable roads, lawns / fields / courts) are
#      rerouted around them (A* on a 0.5 m grid)
#   3. near-coincident vertices are welded, crossings get a shared vertex, dangling ends are extended
#      (or trimmed) to meet the nearest road with a shared junction vertex inserted into it
#   4. gates get a lane to the nearest drivable road, tiny fragments are dropped
#   5. sharp corners are rounded with short fillets (junctions and gates stay fixed)
#   6. `nodes` is rebuilt so every shared junction has one id (routing joins roads by node id)
RN_SNAP = 1.5        # vertices of different roads closer than this become one junction
RN_JOIN = 15.0       # dangling end -> nearest road
RN_RAY = 40.0        # dangling end -> road straight ahead
RN_SUPERSEDE = 12.0  # OSM lane within this of a parallel traced campus lane is a duplicate
RN_MIN_LEN = 4.0     # fragments shorter than this that join nothing are dropped
MAJOR_HW = {"motorway", "trunk", "primary", "secondary", "tertiary"}


def _dist(a, b): return math.hypot(b[0] - a[0], b[1] - a[1])
def _plen(P): return sum(_dist(P[i], P[i + 1]) for i in range(len(P) - 1))
def _r2(p): return [round(p[0], 2), round(p[1], 2)]


def _proj(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]; L2 = dx * dx + dy * dy
    t = 0.0 if L2 < 1e-12 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2))
    q = (a[0] + dx * t, a[1] + dy * t)
    return _dist(p, q), t, q


def _seg_x(a, b, c, d, eps=1e-6):
    r = (b[0] - a[0], b[1] - a[1]); s = (d[0] - c[0], d[1] - c[1]); den = r[0] * s[1] - r[1] * s[0]
    if abs(den) < 1e-9: return None
    t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den; u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den
    return (t, u) if -eps <= t <= 1 + eps and -eps <= u <= 1 + eps else None


def _dedupe(P, tol=0.05):
    out = []
    for p in P:
        if not out or _dist(out[-1], p) > tol: out.append(p)
    return out


def _densify(P, step):
    out = [P[0]]
    for i in range(len(P) - 1):
        a, b = P[i], P[i + 1]; n = max(1, int(math.ceil(_dist(a, b) / step)))
        out += [[a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n] for k in range(1, n + 1)]
    return out


def _simplify(P, eps, keep=lambda p: False):
    """Douglas-Peucker that never drops points for which keep(p) is true."""
    if len(P) < 3: return list(P)
    a, b = P[0], P[-1]; best, bi = -1, -1
    for i in range(1, len(P) - 1):
        d = 1e9 if keep(P[i]) else _proj(P[i], a, b)[0]
        if d > best: best, bi = d, i
    if best > eps: return _simplify(P[:bi + 1], eps, keep)[:-1] + _simplify(P[bi:], eps, keep)
    return [a, b]


class _Grid:
    """Building footprints rasterised at `res` m, dilated by a clearance (disk) on demand."""
    def __init__(self, polys, bbox, res=0.5):
        import numpy as np
        self.np = np; self.polys = polys; self.res = res
        self.minx, self.miny, self.maxx, self.maxy = bbox
        self.W = int((self.maxx - self.minx) / res) + 1; self.H = int((self.maxy - self.miny) / res) + 1
        self.cache = {}

    def px(self, p): return ((p[0] - self.minx) / self.res, (self.maxy - p[1]) / self.res)
    def cell(self, p): return int(round((self.maxy - p[1]) / self.res)), int(round((p[0] - self.minx) / self.res))
    def pt(self, iy, ix): return [self.minx + ix * self.res, self.maxy - iy * self.res]

    def mask(self, clear):
        key = round(clear, 2)
        if key not in self.cache:
            from PIL import Image, ImageDraw
            im = Image.new("L", (self.W, self.H), 0); d = ImageDraw.Draw(im)
            r = clear / self.res
            for poly in self.polys:
                q = [self.px(p) for p in poly]
                d.polygon(q, fill=255)
                if r > 0.5:
                    d.line(q + [q[0]], fill=255, width=max(1, int(round(2 * r))))
                    for x, y in q: d.ellipse([x - r, y - r, x + r, y + r], fill=255)
            self.cache[key] = self.np.asarray(im) > 127
        return self.cache[key]

    def blocked(self, p, clear):
        iy, ix = self.cell(p)
        if not (0 <= iy < self.H and 0 <= ix < self.W): return False
        return bool(self.mask(clear)[iy, ix])

    def line_free(self, a, b, clear):
        n = max(1, int(_dist(a, b) / (self.res * 0.8)))
        return not any(self.blocked([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n], clear) for k in range(n + 1))

    def nearest_free(self, p, clear, radius=14.0):
        np = self.np; m = self.mask(clear); iy, ix = self.cell(p); R = int(radius / self.res)
        y0, y1, x0, x1 = max(0, iy - R), min(self.H, iy + R + 1), max(0, ix - R), min(self.W, ix + R + 1)
        ys, xs = np.nonzero(~m[y0:y1, x0:x1])
        if not len(ys): return None
        k = int(np.argmin((ys + y0 - iy) ** 2 + (xs + x0 - ix) ** 2))
        return self.pt(int(ys[k]) + y0, int(xs[k]) + x0)

    def wall_mask(self, clear):
        """The boundary wall (set via self.wall / self.gates) as an obstacle, open at the gates."""
        key = ("wall", round(clear, 2))
        if key not in self.cache:
            from PIL import Image, ImageDraw
            im = Image.new("L", (self.W, self.H), 0); d = ImageDraw.Draw(im)
            if getattr(self, "wall", None):
                q = [self.px(p) for p in self.wall]; rr = max(1.0, clear / self.res)
                d.line(q + [q[0]], fill=255, width=max(1, int(round(2 * rr))))
                for x, y in q: d.ellipse([x - rr, y - rr, x + rr, y + rr], fill=255)
                for g in getattr(self, "gates", []):
                    x, y = self.px(g); R = 8.0 / self.res; d.ellipse([x - R, y - R, x + R, y + R], fill=0)
            self.cache[key] = self.np.asarray(im) > 127
        return self.cache[key]

    def astar(self, a, b, clear, margin=40.0, m=None):
        """Shortest free path a -> b (both free), searched in a window around them (never through the wall)."""
        import heapq
        m = self.mask(clear) if m is None else m
        m = m | self.wall_mask(max(clear, 2.5)); (ay, ax), (by, bx) = self.cell(a), self.cell(b); M = int(margin / self.res)
        y0, y1 = max(0, min(ay, by) - M), min(self.H - 1, max(ay, by) + M)
        x0, x1 = max(0, min(ax, bx) - M), min(self.W - 1, max(ax, bx) + M)
        if m[ay, ax] or m[by, bx]: return None
        h = lambda y, x: math.hypot(y - by, x - bx)
        g = {(ay, ax): 0.0}; prev = {}; pq = [(h(ay, ax), (ay, ax))]
        steps = [(dy, dx, math.hypot(dy, dx)) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx]
        while pq:
            f, c = heapq.heappop(pq)
            if c == (by, bx): break
            gc = g[c]
            if f - h(*c) > gc + 1e-9: continue
            for dy, dx, w in steps:
                n = (c[0] + dy, c[1] + dx)
                if not (y0 <= n[0] <= y1 and x0 <= n[1] <= x1) or m[n]: continue
                ng = gc + w
                if ng < g.get(n, 1e18): g[n] = ng; prev[n] = c; heapq.heappush(pq, (ng + h(*n), n))
        if (by, bx) not in g: return None
        path = [(by, bx)]
        while path[-1] != (ay, ax): path.append(prev[path[-1]])
        pts = [self.pt(y, x) for y, x in reversed(path)]
        pts[0], pts[-1] = list(a), list(b)
        return _simplify(pts, self.res * 1.2)


def fix_road_network(roads, buildings, boundary, gates, protect=(), features=()):
    """Clean and connect `roads` in place (see the comment block above). Returns a stats dict."""
    inside = (lambda p: point_in_poly(p[0], p[1], boundary)) if len(boundary) > 2 else (lambda p: True)
    def near_campus(P): return any(inside(p) for p in P)
    drivable = lambda r: r["w"] > 2.5
    clear_of = lambda r: r["w"] / 2 + (0.8 if drivable(r) else 0.3)
    stats = {}
    for r in roads: r["pts"] = _dedupe([list(p) for p in r["pts"]])

    # ---- 1. superseded / duplicate stretches -------------------------------------------------
    def bbox(P, pad=0):
        xs = [p[0] for p in P]; ys = [p[1] for p in P]
        return (min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad)
    def overlap(b1, b2): return not (b1[2] < b2[0] or b2[2] < b1[0] or b1[3] < b2[1] or b2[3] < b1[1])

    def covered_runs(r, others, tol_of, need_inside):
        S = _densify(r["pts"], 2.0); n = len(S); cov = [False] * n
        for i, p in enumerate(S):
            if need_inside and not inside(p): continue
            a, b = S[max(0, i - 1)], S[min(n - 1, i + 1)]; L = _dist(a, b) or 1; v = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
            for o in others:
                tol = tol_of(o); Q = o["pts"]
                for k in range(len(Q) - 1):
                    d, _, _ = _proj(p, Q[k], Q[k + 1])
                    if d > tol: continue
                    sl = _dist(Q[k], Q[k + 1]) or 1
                    if abs(v[0] * (Q[k + 1][0] - Q[k][0]) + v[1] * (Q[k + 1][1] - Q[k][1])) / sl >= 0.87:
                        cov[i] = True; break
                if cov[i]: break
        # keep only runs of >= 10 m; everything else stays
        pieces, cur, run = [], [], []
        def flush_run():
            nonlocal cur
            if _plen(run) >= 10.0:
                if len(cur) >= 2: pieces.append(cur)
                cur = []
            else:
                cur.extend(run)
        for i, p in enumerate(S):
            if cov[i]: run.append(p)
            else:
                if run: flush_run(); run.clear()
                cur.append(p)
        if run: flush_run()
        if len(cur) >= 2: pieces.append(cur)
        removed = _plen(S) - sum(_plen(q) for q in pieces)
        return pieces, removed

    cut_log = []
    def supersede():
      order = sorted(roads, key=lambda r: (r.get("campus", False), r["hw"] in MAJOR_HW, _plen(r["pts"])))
      alive = {id(r): r for r in roads}
      for r in order:
          if r["id"] in protect or r["hw"] in MAJOR_HW or not near_campus(r["pts"]): continue
          b = bbox(r["pts"], RN_SUPERSEDE + 2)
          others = [o for o in alive.values() if o is not r and overlap(b, bbox(o["pts"]))]
          if not others: continue
          if r.get("campus"):   # traced lanes only lose exact overlaps with other traced lanes
              others = [o for o in others if o.get("campus")]
              tol_of = lambda o, r=r: (r["w"] + o["w"]) / 4 + 0.5
          else:                 # an OSM lane running alongside a traced lane is the same lane, drawn worse
              tol_of = lambda o, r=r: RN_SUPERSEDE if o.get("campus") else (r["w"] + o["w"]) / 4 + 0.5
          pieces, removed = covered_runs(r, others, tol_of, need_inside=not r.get("campus"))
          if removed < 1.0: continue
          del alive[id(r)]
          cut_log.append(f"{r['id']}: -{removed:.0f} m")
          for k, P in enumerate(pieces):
              if _plen(P) < 10.0: continue
              q = dict(r, pts=_simplify(P, 0.05)); q["nodes"] = []; q["_cut"] = True
              if k: q["id"] = f"{r['id']}-{k}"
              alive[id(q)] = q
      roads[:] = [r for r in alive.values()]
    supersede()
    stats["superseded"] = cut_log

    # ---- 2. reroute around buildings -----------------------------------------------------------
    # Drivable roads also keep off lawns, sports fields and courts (footpaths may cross them).
    polys = [b["pts"] for b in buildings]
    fpolys = [f["pts"] for f in features if f.get("kind", "field") in ("lawn", "field", "court")]
    if polys and len(boundary) > 2:
        bb = bbox(boundary, 80)
        grid = _Grid(polys, bb)
        grid_drv = _Grid(polys + fpolys, bb) if fpolys else grid
        grid_grn = _Grid(fpolys, bb) if fpolys else None
        for gg in (grid, grid_drv):
            gg.wall, gg.gates = boundary, [x["pts"][0] for x in gates]
        def green_mask(cb, cg): return grid.mask(cb) | grid_grn.mask(cg)
        def free_in(m, p):
            iy, ix = grid.cell(p)
            return not (0 <= iy < grid.H and 0 <= ix < grid.W) or not m[iy, ix]
        moved, squeezed, off_green = [], set(), []
        for r in roads:
            if not near_campus(r["pts"]): continue
            grid_all = grid; g = grid_drv if drivable(r) else grid
            c = clear_of(r); orig_pts = [list(p) for p in r["pts"]]
            for _pass in range(3):
                if _pass and (r["id"] in squeezed or not any(g.blocked(p, max(0.3, r["w"] / 2 - 0.5)) for p in _densify(r["pts"], 1.0))): break
                S = _densify(r["pts"], 1.0); blk = [g.blocked(p, c) for p in S]
                if not any(blk): break
                out, i, n, changed = [], 0, len(S), False
                while i < n:
                    if not blk[i]: out.append(S[i]); i += 1; continue
                    j = i
                    while j < n and blk[j]: j += 1
                    run = S[i:j]
                    if i > 0 and j < n:          # passes through: detour on the free grid
                        # full clearance first; squeeze through narrow gaps rather than go round a block
                        base = _plen([out[-1]] + run + [S[j]]); path = None
                        hw = r["w"] / 2
                        green = grid_grn is not None and g is not grid_all and any(grid_grn.blocked(p, hw + 0.2) for p in run)
                        if green:            # over a lawn/field/court: always go round its edge (may hug buildings)
                            for cb, cg in ((c, c + 0.6), (hw + 0.2, hw + 0.6), (0.25, hw + 0.6), (0.25, hw + 0.2)):
                                m = green_mask(cb, cg)
                                if not (free_in(m, out[-1]) and free_in(m, S[j])): continue
                                pth = grid.astar(out[-1], S[j], 0, margin=60.0, m=m)
                                if pth and _plen(pth) <= 4 * base + 60: path = pth; off_green.append(f"{r['id']} {_plen(run):.0f} m"); break
                        for ct in (() if green else (c, r["w"] / 2 + 0.2, max(0.3, r["w"] / 2 - 0.5), 0.25)):
                            if g.blocked(out[-1], ct) or g.blocked(S[j], ct): continue
                            pth = g.astar(out[-1], S[j], ct)
                            if pth and _plen(pth) <= 1.3 * base + 5: path = pth; break
                        if path:
                            out.extend(path[1:-1]); changed = True
                        else:                    # no sensible way round: leave it (it only clips a corner)
                            out.extend(run); squeezed.add(r["id"])
                    else:                        # road ends inside: slide along the face, or stop at it
                        pushed = [q for q in (g.nearest_free(p, c) for p in run) if q]
                        if len(pushed) >= 2 and _plen(pushed) >= 0.4 * _plen(run):
                            out.extend(pushed)
                        elif i == 0 and pushed:
                            out.append(pushed[-1])
                        elif pushed:
                            out.append(pushed[0])
                        changed = True
                    i = j
                r["pts"] = _simplify(_dedupe(out, 0.3), 0.35)
                if not changed: break
            if r["pts"] != orig_pts and r["id"] not in squeezed:
                # straighten grid/push artefacts: the coarsest simplification that still keeps clear
                for eps in (3.0, 2.0, 1.2, 0.6):
                    Q = _simplify(r["pts"], eps)
                    if not any(g.blocked(p, max(0.3, r["w"] / 2 - 0.3)) for p in _densify(Q, 0.5)):
                        r["pts"] = Q; break
            if any(g.blocked(p, 0.0) for p in _densify(r["pts"], 1.0)): moved.append(f"{r['id']} (still clips)")
        stats["clips"] = moved; stats["off_green"] = off_green
    else:
        grid = grid_drv = None
    G = lambda r: grid_drv if drivable(r) else grid
    supersede()   # rerouted lanes can end up doubling another lane (e.g. round a lawn): cut again

    # ---- 3. junctions --------------------------------------------------------------------------
    def weld(tol=RN_SNAP):
        cells = {}
        verts = [(ri, vi) for ri, r in enumerate(roads) for vi in range(len(r["pts"]))]
        for ri, vi in verts:
            p = roads[ri]["pts"][vi]; cells.setdefault((int(p[0] // tol), int(p[1] // tol)), []).append((ri, vi))
        par = {v: v for v in verts}
        def find(v):
            while par[v] != v: par[v] = par[par[v]]; v = par[v]
            return v
        for (ri, vi) in verts:
            p = roads[ri]["pts"][vi]; cx, cy = int(p[0] // tol), int(p[1] // tol)
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for (rj, vj) in cells.get((cx + dx, cy + dy), ()):
                        if (rj, vj) <= (ri, vi): continue
                        if rj == ri and not ({vi, vj} == {0, len(roads[ri]["pts"]) - 1}): continue
                        if _dist(p, roads[rj]["pts"][vj]) <= tol: par[find((ri, vi))] = find((rj, vj))
        groups = {}
        for v in verts: groups.setdefault(find(v), []).append(v)
        n = 0
        for g in groups.values():
            if len({ri for ri, _ in g}) < 2 and len(g) < 2: continue
            if len({ri for ri, _ in g}) < 2 and not any(vi == 0 for _, vi in g): continue
            ps = [roads[ri]["pts"][vi] for ri, vi in g]
            # an endpoint joins onto a through vertex, not the other way round
            mids = [p for (ri, vi), p in zip(g, ps) if 0 < vi < len(roads[ri]["pts"]) - 1]
            src = mids or ps
            c = _r2([sum(p[0] for p in src) / len(src), sum(p[1] for p in src) / len(src)])
            for ri, vi in g: roads[ri]["pts"][vi] = list(c)
            n += 1
        for r in roads: r["pts"] = _dedupe(r["pts"], 0.01)
        return n

    def insert_at(r, p, tol=1.0):
        """Make p a vertex of road r (snapping to an existing vertex within tol); returns the vertex."""
        P = r["pts"]; best = None
        for k in range(len(P) - 1):
            d, t, q = _proj(p, P[k], P[k + 1])
            if best is None or d < best[0]: best = (d, k, t, q)
        _, k, t, q = best
        for vi in (k, k + 1):
            if _dist(P[vi], q) <= tol:
                if 0 < vi < len(P) - 1 or _dist(P[vi], q) < 0.05: return P[vi]
        v = _r2(q); P.insert(k + 1, v); return v

    def nearest_on(p, cand, skip=None):
        best = None
        for o in cand:
            Q = o["pts"]
            for k in range(len(Q) - 1):
                if skip is not None and o is skip[0] and k in skip[1]: continue
                d, t, q = _proj(p, Q[k], Q[k + 1])
                if best is None or d < best[0]: best = (d, o, q)
        return best

    stats["welded"] = weld()

    # crossings without a shared vertex (bridges excepted)
    nx = 0
    for _ in range(200):
        before = nx
        for i, a in enumerate(roads):
            if a.get("_bridge") or not near_campus(a["pts"]): continue
            for b in roads[i + 1:]:
                if b.get("_bridge"): continue
                A, B = a["pts"], b["pts"]; hit = None
                for ka in range(len(A) - 1):
                    for kb in range(len(B) - 1):
                        h = _seg_x(A[ka], A[ka + 1], B[kb], B[kb + 1], eps=0)
                        if h and 1e-4 < h[0] < 1 - 1e-4 or h and 1e-4 < h[1] < 1 - 1e-4:
                            hit = (ka, h); break
                    if hit: break
                if hit:
                    ka, h = hit
                    q = _r2((A[ka][0] + (A[ka + 1][0] - A[ka][0]) * h[0], A[ka][1] + (A[ka + 1][1] - A[ka][1]) * h[0]))
                    va = insert_at(a, q, RN_SNAP); vb = insert_at(b, va, RN_SNAP)
                    if vb is not va: vb[0], vb[1] = va[0], va[1]
                    nx += 1
        weld(0.05)
        if nx == before: break
    stats["crossings"] = nx

    # dangling ends
    def end_key(p): return (round(p[0], 2), round(p[1], 2))
    def degree_map():
        deg = {}
        for r in roads:
            for v in r["pts"]: deg[end_key(v)] = deg.get(end_key(v), 0) + 1
            if len(r["pts"]) > 2 and _dist(r["pts"][0], r["pts"][-1]) < 0.01: deg[end_key(r["pts"][0])] += 1
        return deg
    def crosses_wall(a, b):
        return any(_seg_x(a, b, boundary[j - 1], boundary[j], eps=0) for j in range(len(boundary))) if len(boundary) > 2 else False
    gate_xy = [g["pts"][0] for g in gates]
    def wall_clear(a, b, need):
        if len(boundary) < 3: return True
        n = max(1, int(_dist(a, b) / 1.0))
        for k in range(n + 1):
            p = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]
            if any(_dist(p, g) < 8 for g in gate_xy): continue
            if any(_proj(p, boundary[j - 1], boundary[j])[0] < need for j in range(len(boundary))): return False
        return True
    def link_ok(a, b, r):
        if crosses_wall(a, b) or not wall_clear(a, b, r["w"] / 2 + 0.8): return False
        return grid is None or G(r).line_free(a, b, r["w"] / 2 + 0.2 if drivable(r) else clear_of(r) - 0.3)
    def at_building(p, r, v):  # an end heading straight into a building face is an entrance, not a gap
        if grid is None: return False
        reach = r["w"] / 2 + 3.5
        return any(grid.blocked([p[0] + v[0] * t, p[1] + v[1] * t], 0.0) for t in [k * 0.5 for k in range(int(reach * 2) + 1)])

    def net_dist(r, end, o, q, limit):
        """Network distance from road r's end to point q on road o, if shorter than limit (else None)."""
        import heapq
        adj = {}
        for rr in roads:
            P = rr["pts"]
            for k in range(len(P) - 1):
                a, b = end_key(P[k]), end_key(P[k + 1]); w = _dist(P[k], P[k + 1])
                adj.setdefault(a, []).append((b, w)); adj.setdefault(b, []).append((a, w))
        start = end_key(r["pts"][end]); dist = {start: 0.0}; pq = [(0.0, start)]
        while pq:
            d, u = heapq.heappop(pq)
            if d > dist.get(u, 1e18) or d > limit: continue
            for v, w in adj.get(u, ()):
                if d + w < dist.get(v, 1e18): dist[v] = d + w; heapq.heappush(pq, (d + w, v))
        best = None
        for v in o["pts"]:
            k = end_key(v)
            if k in dist and k != start:
                dd = dist[k] + _dist(v, q)
                if dd <= limit and (best is None or dd < best): best = dd
        return best

    joined, trimmed, left = [], [], []
    for _pass in range(2):
        deg = degree_map()
        for r in list(roads):
            for end in (0, -1):
                P = r["pts"]
                if len(P) < 2: continue
                e = P[end]
                if deg.get(end_key(e), 0) > 1: continue
                if not (inside(e) or r.get("campus")): continue
                prv = P[1] if end == 0 else P[-2]
                L = _dist(prv, e) or 1; v = ((e[0] - prv[0]) / L, (e[1] - prv[1]) / L)
                cand = [o for o in roads if o is not r and (drivable(o) or not drivable(r))]
                near = nearest_on(e, cand)
                # trim a short overshoot past a junction on this road
                tail, acc, k = None, 0.0, (0 if end == 0 else len(P) - 1)
                step = 1 if end == 0 else -1
                entrance = at_building(e, r, v)
                lim = 12.0 if near and near[0] < 8.0 and not (entrance and not drivable(r)) else 5.0   # a tail just past a junction that hugs another road
                while 0 <= k + step < len(P) and acc < lim:
                    acc += _dist(P[k], P[k + step]); k += step
                    if deg.get(end_key(P[k]), 0) > 1 and acc < lim and 0 < k < len(P) - 1: tail = k; break
                if tail is not None:
                    r["pts"] = P[tail:] if end == 0 else P[:tail + 1]
                    trimmed.append(f"{r['id']}[{end}] {acc:.1f} m"); deg = degree_map(); continue
                # ray straight ahead
                ray = None
                far = [e[0] + v[0] * RN_RAY, e[1] + v[1] * RN_RAY]
                for o in cand:
                    Q = o["pts"]
                    for k2 in range(len(Q) - 1):
                        h = _seg_x(e, far, Q[k2], Q[k2 + 1], eps=1e-9)
                        if h and h[0] * RN_RAY > 0.05 and (ray is None or h[0] * RN_RAY < ray[0]):
                            q = (Q[k2][0] + (Q[k2 + 1][0] - Q[k2][0]) * h[1], Q[k2][1] + (Q[k2 + 1][1] - Q[k2][1]) * h[1])
                            ray = (h[0] * RN_RAY, o, q)
                choice = None
                if entrance and not (near and near[0] < 3.0):
                    left.append((r["id"], end, e, "entrance")); continue
                if ray and (near is None or ray[0] <= max(RN_JOIN, 1.6 * near[0])) and link_ok(e, ray[2], r): choice = ray
                elif near and near[0] <= RN_JOIN and link_ok(e, near[2], r) and \
                        net_dist(r, end, near[1], near[2], 4 * near[0] + 20) is None: choice = near
                if not choice:
                    left.append((r["id"], end, e, near[0] if near else None)); continue
                d, o, q = choice
                # prefer joining another dangling end head-on
                for o2 in cand:
                    for k2 in (0, -1):
                        w = o2["pts"][k2]
                        if o2 is not r and deg.get(end_key(w), 0) <= 1 and _dist(w, q) < 6.0: q, o = w, o2
                tgt = insert_at(o, q, 2.0)
                back = (tgt[0] - e[0]) * v[0] + (tgt[1] - e[1]) * v[1] < -0.3 * _dist(e, tgt)
                if (_dist(e, tgt) < 3.0 or back) and len(P) > 2: P[end] = list(tgt)
                elif end == 0: P.insert(0, list(tgt))
                else: P.append(list(tgt))
                joined.append(f"{r['id']}[{end}] -> {o['id']} {_dist(e, tgt):.1f} m")
                deg = degree_map()
        weld(0.05)
    # two dead-end lanes pointing at each other: close the gap (e.g. a ring road broken in the trace)
    deg = degree_map()
    ends = []
    for r in roads:
        if len(r["pts"]) < 2 or not drivable(r): continue
        for end in (0, -1):
            e = r["pts"][end]; prv = r["pts"][1] if end == 0 else r["pts"][-2]
            L = _dist(prv, e) or 1; v = ((e[0] - prv[0]) / L, (e[1] - prv[1]) / L)
            if deg.get(end_key(e), 0) == 1 and inside(e) and not at_building(e, r, v):
                ends.append((r, end, e, v))
    used = set()
    for i, (r1, e1, p1, v1) in enumerate(ends):
        best = None
        for j, (r2, e2, p2, v2) in enumerate(ends):
            if j <= i or r2 is r1 or i in used or j in used: continue
            d = _dist(p1, p2)
            if d > RN_RAY or d < 0.5: continue
            u = ((p2[0] - p1[0]) / d, (p2[1] - p1[1]) / d)
            c1, c2 = v1[0] * u[0] + v1[1] * u[1], -(v2[0] * u[0] + v2[1] * u[1])
            if max(c1, c2) < 0.64 or min(c1, c2) < 0.0: continue   # one heads at the other (<50 deg), neither turns back
            # straight, or bowed away from the wall through one mid point
            mid = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2]; via = None
            for off in (0, 3, -3, 6, -6, 9, -9):
                m = [mid[0] - u[1] * off, mid[1] + u[0] * off]
                if (off == 0 and link_ok(p1, p2, r1)) or (off and inside(m) and link_ok(p1, m, r1) and link_ok(m, p2, r1)):
                    via = [] if off == 0 else [_r2(m)]; break
            if via is None: continue
            if best is None or d < best[0]: best = (d, j, via)
        if best:
            d, j, via = best; r2, e2, p2, _ = ends[j]; used |= {i, j}
            if e1 == 0: r1["pts"][:0] = [list(p2)] + via[::-1]
            else: r1["pts"] += via + [list(p2)]
            joined.append(f"{r1['id']}[{e1}] <-> {r2['id']}[{e2}] {d:.1f} m")
    stats["joined"], stats["trimmed"] = joined, trimmed

    # ---- 4. gates --------------------------------------------------------------------------------
    gate_pts = []
    for gi, g in enumerate(gates):
        gp = g["pts"][0]; gate_pts.append(gp)
        drv = [o for o in roads if drivable(o)]
        near = nearest_on(gp, drv)
        if not near or near[0] <= 5.0 or near[0] > 80: continue
        d, o, q = near
        path = [list(q), list(gp)] if link_ok(q, gp, {"w": 4.5}) else (grid_drv.astar(q, gp, 2.2) if grid else None)
        if not path: continue
        a, b = path[-2], path[-1]; L = _dist(a, b) or 1
        beyond = [b[0] + (b[0] - a[0]) / L * 8, b[1] + (b[1] - a[1]) / L * 8]
        if grid is None or grid_drv.line_free(b, beyond, 2.2): path.append(beyond)
        tgt = insert_at(o, path[0], 2.0); path[0] = list(tgt)
        roads.append({"id": f"g{gi}", "hw": "service", "name": "", "campus": True, "w": ROAD_WIDTH["service"],
                      "nodes": [], "pts": [_r2(p) for p in path]})
        stats.setdefault("gate_lanes", []).append(f"{g['name']}: {d:.0f} m lane from {o['id']}")

    # ---- 5. fragments ----------------------------------------------------------------------------
    deg = degree_map(); dropped = []
    for r in list(roads):
        L = _plen(r["pts"])
        ends = [deg.get(end_key(r["pts"][k]), 0) > 1 for k in (0, -1)] if len(r["pts"]) >= 2 else [False, False]
        if len(r["pts"]) < 2 or (L < RN_MIN_LEN and not all(ends)) or (r.get("_cut") and L < 20 and not all(ends)):
            roads.remove(r); dropped.append(f"{r['id']} {L:.1f} m"); deg = degree_map()
    stats["dropped"] = dropped

    # ---- 6. round sharp corners (junction vertices, ends and gates stay put) ---------------------
    # first remove back-and-forth spikes (left where a junction was welded onto a rerouted lane);
    # a junction vertex on a spike moves onto the lane, together with every road sharing it
    for _ in range(100):
        hit = False
        for r in roads:
            P = r["pts"]
            for i in range(1, len(P) - 1):
                a, b, cc = P[i - 1], P[i], P[i + 1]
                l1, l2 = _dist(a, b), _dist(b, cc)
                if l1 < 1e-6 or l2 < 1e-6:
                    del P[i]; hit = True; break
                cosang = ((b[0] - a[0]) * (cc[0] - b[0]) + (b[1] - a[1]) * (cc[1] - b[1])) / l1 / l2
                if not (cosang < -0.85 and min(l1, l2) < 4.0 or cosang < 0 and min(l1, l2) < 1.5): continue
                k0 = end_key(b); q = _r2(_proj(b, a, cc)[2])
                if _dist(q, a) < 0.05 or _dist(q, cc) < 0.05:
                    q = _r2([(a[0] + cc[0]) / 2, (a[1] + cc[1]) / 2]) if _dist(a, cc) > 0.1 else list(a)
                for o in roads:
                    for v in o["pts"]:
                        if end_key(v) == k0: v[0], v[1] = q[0], q[1]
                hit = True; break
            if hit: break
        for r in roads: r["pts"] = _dedupe(r["pts"], 0.01)
        if not hit: break
    deg = degree_map()
    def fixed(p): return deg.get(end_key(p), 0) > 1 or any(_dist(p, gp) < 12 for gp in gate_pts)
    nf = 0
    for r in roads:
        if not near_campus(r["pts"]): continue
        P = _simplify(r["pts"], 0.3, keep=fixed)
        if grid is not None:   # iron out sub-metre wobbles if that stays clear of buildings / greens
            Q = _simplify(r["pts"], 1.0, keep=fixed)
            if not any(G(r).blocked(p, max(0.2, r["w"] / 2 - 0.5)) for p in _densify(Q, 0.5)): P = Q
        # drop spikes: a vertex that doubles back over a very short leg
        Q = [P[0]]
        for i in range(1, len(P) - 1):
            a, b, c = Q[-1], P[i], P[i + 1]
            l1, l2 = _dist(a, b), _dist(b, c)
            if not fixed(b) and l1 > 0 and l2 > 0:
                cosang = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / l1 / l2
                if cosang < -0.5 and min(l1, l2) < 3.0: continue
            Q.append(b)
        Q.append(P[-1]); P = Q
        R = 7.0 if drivable(r) else 3.0; c = clear_of(r)
        out = [P[0]]
        for i in range(1, len(P) - 1):
            a, b, cc = P[i - 1], P[i], P[i + 1]
            l1, l2 = _dist(a, b), _dist(b, cc)
            if fixed(b) or l1 < 0.5 or l2 < 0.5: out.append(b); continue
            cosang = ((b[0] - a[0]) * (cc[0] - b[0]) + (b[1] - a[1]) * (cc[1] - b[1])) / l1 / l2
            if cosang > 0.94: out.append(b); continue      # < ~20 degrees: leave it
            arc = None
            for Rk in (R, R / 2, R / 4):
                rr = min(Rk, 0.45 * l1, 0.45 * l2)
                p0 = [b[0] + (a[0] - b[0]) / l1 * rr, b[1] + (a[1] - b[1]) / l1 * rr]
                p2 = [b[0] + (cc[0] - b[0]) / l2 * rr, b[1] + (cc[1] - b[1]) / l2 * rr]
                cand = []
                for k in range(5):
                    t = k / 4
                    cand.append([(1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * b[0] + t * t * p2[0],
                                 (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * b[1] + t * t * p2[1]])
                if grid is not None and any(G(r).blocked(q, max(0.2, c - 0.6)) for q in cand) or \
                        inside(b) and not wall_clear(cand[0], cand[-1], r["w"] / 2 + 0.5):
                    continue
                arc = cand; break
            if arc is None:
                out.append(b); continue
            out.extend(arc); nf += 1
        out.append(P[-1])
        r["pts"] = [_r2(p) for p in _dedupe(out, 0.05)]
    stats["fillets"] = nf

    # ---- 7. node ids: one id per shared junction, original OSM ids elsewhere ----------------------
    deg = degree_map()
    jid = {}
    for r in roads:   # junctions that were OSM nodes keep their OSM id
        for k, n in r.get("_orig", {}).items():
            if n is not None and deg.get(k, 0) > 1 and k not in jid: jid[k] = n
    for r in roads:
        orig = r.get("_orig", {})
        nodes = []
        for v in r["pts"]:
            k = end_key(v)
            if deg.get(k, 0) > 1:
                if k not in jid: jid[k] = -(len(jid) + 1)
                nodes.append(jid[k])
            else:
                nodes.append(orig.get(k))
        r["nodes"] = nodes
        r["pts"] = [_r2(p) for p in r["pts"]]
    stats["junctions"] = len(jid)
    stats["dead_ends"] = left
    for r in roads:
        for k in ("_bridge", "_orig", "_cut"): r.pop(k, None)
    return stats


def build():
    buildings = json.load(open(D("data", "buildings.json")))
    features = json.load(open(D("data", "features.json")))
    places = json.load(open(D("data", "places.json"))) if os.path.exists(D("data", "places.json")) else []
    osm = json.load(open(D("data", "osm.json")))["elements"]

    out_b = []
    for b in buildings:
        pts = [to_local(lat, lng) for lat, lng in b["outline"]]
        if poly_area(pts) < 0:
            pts.reverse()  # counter-clockwise
        out_b.append({
            "id": b["id"], "name": b["name"], "cat": b.get("cat", "other"),
            "levels": b.get("levels", 3), "style": b.get("style", "concrete"),
            "roof": b.get("roof", "flat"), "verified": b.get("verified", False),
            "sub": b.get("sub", ""), "solar": b.get("solar", False),
            "pts": pts, "c": centroid(pts),
        })

    out_f = []
    for f in features:
        pts = [to_local(lat, lng) for lat, lng in f["outline"]]
        out_f.append({"id": f["id"], "name": f["name"], "cat": f.get("cat", "sports"), "sub": f.get("sub", ""),
                      "kind": f.get("kind", "field"), "flag": f.get("flag", False), "pts": pts, "c": centroid(pts)})

    roads = []
    for e in osm:
        t = e.get("tags", {})
        if e["type"] != "way" or "highway" not in t or "geometry" not in e:
            continue
        geom = e["geometry"]
        if not any(g and in_extent(g["lat"], g["lon"], 0.002) for g in geom):
            continue
        hw = t["highway"]
        if hw in ("construction", "proposed", "platform", "bus_stop"):
            continue
        pts = [to_local(g["lat"], g["lon"]) for g in geom if g]
        nodes = e.get("nodes", [])
        roads.append({
            "id": e["id"], "hw": hw, "name": t.get("name", ""),
            "w": ROAD_WIDTH.get(hw, 4),
            "nodes": nodes,
            "pts": pts,
            # build-time only (removed by fix_road_network)
            "_bridge": t.get("bridge", "no") != "no" or t.get("layer", "0") != "0" or "tunnel" in t,
            "_orig": {(p[0], p[1]): n for p, n in zip(pts, nodes)} if len(nodes) == len(pts) else {},
        })

    # Hand-traced campus lanes (from imagery + the walking tour) that OSM is missing.
    # An entry may list OSM ways it "replaces" (same lane, drawn through a traced building).
    extra_path = D("data", "roads_campus.json")
    if os.path.exists(extra_path):
        extra = json.load(open(extra_path))
        replaced = {i for r in extra for i in r.get("replaces", [])}
        roads[:] = [r for r in roads if r["id"] not in replaced]
        for k, r in enumerate(extra):
            roads.append({"id": f"c{k}", "hw": r["hw"], "name": r.get("name", ""), "campus": True,
                          "w": ROAD_WIDTH.get(r["hw"], 4), "nodes": [],
                          "pts": [to_local(lat, lng) for lat, lng in r["pts"]]})

    out_p = []
    for p in places:
        out_p.append({"name": p["name"], "cat": p.get("cat", "other"), "sub": p.get("sub", ""),
                      "c": to_local(p["lat"], p["lng"])})
    for e in osm:  # named OSM points of interest inside the scene
        t = e.get("tags", {})
        if t.get("name") in SKIP_OSM_NAMES:
            continue  # covered by our own traced buildings
        if e["type"] == "node" and "name" in t and in_extent(e["lat"], e["lon"], 0) and "highway" not in t:
            cat = "food" if t.get("amenity") in ("restaurant", "cafe", "fast_food") else \
                  "hostel" if "hostel" in t["name"].lower() else "other"
            out_p.append({"name": t["name"], "cat": cat, "sub": t.get("amenity", ""),
                          "c": to_local(e["lat"], e["lon"]), "src": "osm"})

    x0, y0 = to_local(EXTENT["south"], EXTENT["west"])
    x1, y1 = to_local(EXTENT["north"], EXTENT["east"])
    extent = {"minX": x0, "minY": y0, "maxX": x1, "maxY": y1}

    trees_path = D("data", "trees.json")
    trees = json.load(open(trees_path)) if os.path.exists(trees_path) else []
    ctx_path = D("data", "context.json")
    context = json.load(open(ctx_path)) if os.path.exists(ctx_path) else []

    bpath = D("data", "boundary.json")
    boundary = [to_local(lat, lng) for lat, lng in json.load(open(bpath))] if os.path.exists(bpath) else []

    cpath = D("data", "connectors.json")
    connectors = []
    if os.path.exists(cpath):
        for c in json.load(open(cpath)):
            connectors.append({**{k: v for k, v in c.items() if k != "pts"}, "pts": [to_local(a, b) for a, b in c["pts"]]})

    # Boundary wall: generated to enclose every campus building, ground, campus lane and connector
    # (gates excluded so they sit on the wall line instead of pushing it out).
    if os.environ.get("DIT_BOUNDARY", "auto") == "auto":
        polys = [x["pts"] for x in out_b] + [x["pts"] for x in out_f] + \
                [c["pts"] for c in connectors if c["type"] not in ("gate",)]
        lines = [r["pts"] for r in roads if r.get("campus")]
        # Campus access road: the stretch from the old gate up to the main road is campus land,
        # so the wall follows it on both sides and the main gate sits at its top end.
        mg = next((c for c in connectors if c.get("access_road")), None)
        if mg:
            rd = next((r for r in roads if r["id"] == mg["access_road"]), None)
            if rd:
                P = rd["pts"]; g = mg["pts"][0]
                # whole road from its campus end (the end farther from the junction) up to the junction
                k = len(P) - 1 if mg.get("to_index", 0) == 0 else 0
                j = mg.get("to_index", 0)
                path = P[k:j - 1 if j else None:-1] if k > j else P[k:j + 1]
                # trim the far end so the wall stops short of the main road
                stop = mg.get("stop_short", 12); rem = stop; out = list(path)
                while len(out) > 1 and rem > 0:
                    a, b2 = out[-2], out[-1]; L = math.hypot(b2[0] - a[0], b2[1] - a[1])
                    if L <= rem: out.pop(); rem -= L
                    else: t = (L - rem) / L; out[-1] = [a[0] + (b2[0] - a[0]) * t, a[1] + (b2[1] - a[1]) * t]; rem = 0
                lines.append(out)
                a, b2 = out[-2], out[-1]
                mg["pts"] = [[round(b2[0], 2), round(b2[1], 2)]]
                mg["ang"] = round(math.atan2(b2[1] - a[1], b2[0] - a[0]) + math.pi / 2, 4)  # gate spans across the road
                mg["fixed"] = True
        boundary = auto_boundary(polys, lines, pad=10.0, close=46.0)
        # Roads that lead to other properties (IMS) stay outside: cut them off at the wall.
        for r in roads:
            if r["id"] in OUTSIDE_ROADS:
                kept = [p for p in r["pts"] if not point_in_poly(p[0], p[1], boundary)]
                r["pts"] = kept
        roads[:] = [r for r in roads if len(r["pts"]) >= 2]
        # put the main gate exactly where the access road crosses the wall
        if mg and rd:
            best = None
            for i in range(len(rd["pts"]) - 1):
                a, c = rd["pts"][i], rd["pts"][i + 1]
                for jj in range(len(boundary)):
                    e, f = boundary[jj - 1], boundary[jj]
                    rx, ry = c[0] - a[0], c[1] - a[1]; sx, sy = f[0] - e[0], f[1] - e[1]
                    den = rx * sy - ry * sx
                    if abs(den) < 1e-9: continue
                    t = ((e[0] - a[0]) * sy - (e[1] - a[1]) * sx) / den; u = ((e[0] - a[0]) * ry - (e[1] - a[1]) * rx) / den
                    if 0 <= t <= 1 and 0 <= u <= 1:
                        q = (a[0] + t * rx, a[1] + t * ry)
                        dd = math.hypot(q[0] - mg["pts"][0][0], q[1] - mg["pts"][0][1])
                        if best is None or dd < best[0]: best = (dd, q, math.atan2(sy, sx))
            if best:
                mg["pts"] = [[round(best[1][0], 2), round(best[1][1], 2)]]; mg["ang"] = round(best[2], 4)

    # Snap the main gate onto the wall where the nearest through-road crosses it, and give every
    # gate the wall's direction so it is drawn in line with the wall.
    def seg_x(a, b, c, d):
        r = (b[0] - a[0], b[1] - a[1]); s = (d[0] - c[0], d[1] - c[1]); den = r[0] * s[1] - r[1] * s[0]
        if abs(den) < 1e-9: return None
        t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den; u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den
        return (a[0] + t * r[0], a[1] + t * r[1], math.atan2(s[1], s[0])) if 0 <= t <= 1 and 0 <= u <= 1 else None
    def wall_dir_at(p):
        best = None
        for i in range(len(boundary)):
            a, b2 = boundary[i - 1], boundary[i]
            dx, dy = b2[0] - a[0], b2[1] - a[1]; L2 = dx * dx + dy * dy or 1e-9
            t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2))
            q = (a[0] + t * dx, a[1] + t * dy); dd = math.hypot(p[0] - q[0], p[1] - q[1])
            if not best or dd < best[0]: best = (dd, q, math.atan2(dy, dx))
        return best
    crossings = []
    for r in roads:
        if r.get("campus") or r["w"] <= 2.5: continue
        for i in range(len(r["pts"]) - 1):
            for j in range(len(boundary)):
                hit = seg_x(r["pts"][i], r["pts"][i + 1], boundary[j - 1], boundary[j])
                if hit: crossings.append(hit)
    for c in connectors:
        if c["type"] != "gate": continue
        if c.get("fixed"):
            continue
        if c["name"] == "DIT Main Gate" and crossings:
            gx, gy = c["pts"][0]
            x, y, ang = min(crossings, key=lambda h: math.hypot(h[0] - gx, h[1] - gy))
            c["pts"] = [[round(x, 2), round(y, 2)]]; c["ang"] = round(ang, 4)
        else:
            dd, q, ang = wall_dir_at(c["pts"][0])
            c["ang"] = round(ang, 4)
            if dd < 8: c["pts"] = [[round(q[0], 2), round(q[1], 2)]]

    # One connected road network: weld, join, de-duplicate, keep roads out of buildings (offline).
    if os.environ.get("DIT_ROADFIX", "1") != "0":
        st = fix_road_network(roads, out_b, boundary, [c for c in connectors if c["type"] == "gate"],
                              protect={c["access_road"] for c in connectors if c.get("access_road")}, features=out_f)
        print(f"roads: {len(st['superseded'])} superseded cut, {st['crossings']} crossings split, "
              f"{len(st['joined'])} ends joined, {len(st['trimmed'])} trimmed, {len(st.get('gate_lanes', []))} gate lanes, "
              f"{len(st['dropped'])} fragments dropped, {st['fillets']} corners rounded, {st['junctions']} junctions")
        if os.environ.get("DIT_ROADFIX_VERBOSE"):
            for k in ("superseded", "clips", "off_green", "joined", "trimmed", "gate_lanes", "dropped", "dead_ends"):
                print(f"  {k}: {st.get(k)}")
    else:
        for r in roads:
            for k in ("_bridge", "_orig"): r.pop(k, None)

    # trees.json predates the clean-up: drop the few that now stand on a (rerouted) road
    def _on_road(t):
        for r in roads:
            P = r["pts"]
            if any(_proj(t, P[k], P[k + 1])[0] < r["w"] / 2 + 0.8 for k in range(len(P) - 1)): return True
        return False
    n0 = len(trees); trees = [t for t in trees if not _on_road(t)]
    if n0 != len(trees): print(f"  {n0 - len(trees)} trees on roads removed")

    # drop auto-detected houses inside the campus wall or on grounds: those are traced by hand
    # (bare sports grounds and paved yards are bright and get mistaken for roofs)
    zones = ([boundary] if len(boundary) > 2 else []) + [f["pts"] for f in out_f]
    context = [h for h in context if not any(point_in_poly(h[0], h[1], z) for z in zones)]
    def _edge(p, poly):
        best = 1e9
        for i in range(len(poly)):
            a, c = poly[i - 1], poly[i]; dx, dy = c[0] - a[0], c[1] - a[1]; L2 = dx * dx + dy * dy or 1e-9
            t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2))
            best = min(best, math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy))
        return best
    if len(boundary) > 2:  # nothing may straddle the wall
        context = [h for h in context if _edge(h, boundary) > math.hypot(h[2], h[3]) / 2 + 1.5]

    data = {
        "origin": {"lat": LAT0, "lng": LNG0, "groundAltitude": 920},
        "extent": extent,
        "buildings": out_b, "features": out_f, "roads": roads, "places": out_p, "trees": trees, "context": context,
        "boundary": boundary, "connectors": connectors,
        "attribution": "Roads © OpenStreetMap contributors (ODbL). Building outlines and land cover traced from Esri World Imagery (Esri, Maxar, Earthstar Geographics).",
    }
    with open(D("data", "campus.js"), "w") as f:
        f.write("// Generated by tools/build.py. Do not edit by hand; edit data/*.json and rebuild.\n")
        f.write("window.CAMPUS_DATA = ")
        json.dump(data, f, separators=(",", ":"))
        f.write(";\n")
    print(f"campus.js: {len(out_b)} buildings, {len(out_f)} features, {len(roads)} roads, "
          f"{len(out_p)} places, {len(trees)} trees")
    return data


def imagery(img_path, meta_path):
    """Make a stylised land-cover texture + tree positions from satellite imagery."""
    import numpy as np
    from PIL import Image, ImageFilter
    meta = json.load(open(meta_path))
    Z, X0, Y0 = meta["z"], meta["x0"], meta["y0"]
    N = 2 ** Z * 256

    def ll2px(lat, lng):
        x = (lng + 180) / 360 * N
        y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * N
        return x - X0 * 256, y - Y0 * 256

    left, top = ll2px(EXTENT["north"], EXTENT["west"])
    right, bottom = ll2px(EXTENT["south"], EXTENT["east"])
    src = Image.open(img_path).convert("RGB").crop((round(left), round(top), round(right), round(bottom)))
    W, H = 1024, round(1024 * src.height / src.width)
    src = src.resize((W, H), Image.LANCZOS)
    a = np.asarray(src).astype(np.float32) / 255.0
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    lum = (r + g + b) / 3
    gr = g - r  # the imagery has a warm tint, so green-minus-red separates vegetation best

    veg = np.clip((gr + 0.005) * 25, 0, 1) * np.clip((0.45 - lum) * 5, 0, 1)    # green cover
    dense = np.clip((gr - 0.03) * 30, 0, 1) * np.clip((0.30 - lum) * 8, 0, 1)   # dark green = tree canopy
    bare = np.clip((lum - 0.36) * 5, 0, 1) * (1 - veg)                          # riverbed / sand / paving

    def smooth(arr, rad):
        im = Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(rad))
        return np.asarray(im).astype(np.float32) / 255.0

    veg_s, bare_s, dense_s = smooth(veg, 3), smooth(bare, 3), smooth(dense, 2)
    rgb = np.stack([veg_s, bare_s, dense_s], axis=2)
    Image.fromarray((rgb * 255).astype(np.uint8)).save(D("assets", "ground.jpg"), quality=88)

    # Tree positions: jittered grid sampled from dense canopy, kept clear of buildings and roads.
    data = build()
    ext = data["extent"]
    sx = (ext["maxX"] - ext["minX"]) / W
    sy = (ext["maxY"] - ext["minY"]) / H
    blds = [b["pts"] for b in data["buildings"]] + [f["pts"] for f in data["features"]]
    segs = []
    for rd in data["roads"]:
        for i in range(len(rd["pts"]) - 1):
            segs.append((rd["pts"][i], rd["pts"][i + 1], rd["w"] / 2 + 2.5))

    def near_road(x, y):
        for (ax, ay), (bx, by), w in segs:
            dx, dy = bx - ax, by - ay
            L2 = dx * dx + dy * dy or 1e-9
            t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / L2))
            px, py = ax + t * dx, ay + t * dy
            if (x - px) ** 2 + (y - py) ** 2 < w * w:
                return True
        return False

    # ---- surrounding houses: bright / coloured roof blobs outside campus become simple blocks ----
    redroof = (r - g > 0.10) & (r > 0.42)
    blueroof = (b - r > 0.04) & (b > 0.38)
    roofmask = (((lum > 0.50) & (veg < 0.25)) | redroof | blueroof)
    mimg = Image.fromarray((roofmask * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))
    mask = np.asarray(mimg) > 127
    lab = np.zeros(mask.shape, dtype=np.int32)
    comps = []
    Hm, Wm = mask.shape
    for sy0 in range(Hm):
        row = mask[sy0]
        for sx0 in np.nonzero(row)[0]:
            if lab[sy0, sx0]:
                continue
            cid = len(comps) + 1
            stack = [(sy0, sx0)]; lab[sy0, sx0] = cid; px_list = []
            while stack:
                yy, xx = stack.pop(); px_list.append((xx, yy))
                for ny_, nx_ in ((yy + 1, xx), (yy - 1, xx), (yy, xx + 1), (yy, xx - 1)):
                    if 0 <= ny_ < Hm and 0 <= nx_ < Wm and mask[ny_, nx_] and not lab[ny_, nx_]:
                        lab[ny_, nx_] = cid; stack.append((ny_, nx_))
            comps.append(px_list)

    def to_m(ix, iy):
        return ext["minX"] + (ix + 0.5) * sx, ext["maxY"] - (iy + 0.5) * sy

    context = []
    for px_list in comps:
        area = len(px_list) * sx * sy
        if area < 35 or area > 900:
            continue
        P = np.array([to_m(ix, iy) for ix, iy in px_list])
        c = P.mean(axis=0)
        if any(point_in_poly(c[0], c[1], p) for p in blds) or near_road(c[0], c[1]):
            continue
        cov = np.cov((P - c).T)
        evals, evecs = np.linalg.eigh(cov)
        ax = evecs[:, 1]
        ang = math.atan2(ax[1], ax[0])
        rot = np.array([[math.cos(-ang), -math.sin(-ang)], [math.sin(-ang), math.cos(-ang)]])
        Q = (P - c) @ rot.T
        w = Q[:, 0].max() - Q[:, 0].min() + 1.2
        d = Q[:, 1].max() - Q[:, 1].min() + 1.2
        if len(px_list) * sx * sy / (w * d) < 0.45 or max(w, d) / max(1, min(w, d)) > 4.5:
            continue  # not box-like (riverbed, paths)
        ixs = [p[0] for p in px_list]; iys = [p[1] for p in px_list]
        col = a[iys, ixs].mean(axis=0)
        col = np.clip((col - col.mean()) * 1.6 + col.mean() * 1.05, 0, 1)  # punch up the roof colour a little
        hexc = "#%02x%02x%02x" % tuple(int(v * 255) for v in col)
        levels = 2 + (1 if area > 120 else 0) + (1 if area > 300 else 0) + (1 if random.Random(int(area)).random() < 0.3 else 0)
        context.append([round(float(c[0]), 1), round(float(c[1]), 1), round(float(w), 1), round(float(d), 1), round(ang, 3), levels, hexc])

    def in_context(x, y):
        for cx_, cy_, w_, d_, ang_, *_ in context:
            dx, dy = x - cx_, y - cy_
            u = dx * math.cos(ang_) + dy * math.sin(ang_); v = -dx * math.sin(ang_) + dy * math.cos(ang_)
            if abs(u) < w_ / 2 + 1.5 and abs(v) < d_ / 2 + 1.5:
                return True
        return False

    json.dump(context, open(D("data", "context.json"), "w"), separators=(",", ":"))

    rnd = random.Random(7)
    trees = []
    step = 7.0
    y = ext["minY"]
    while y < ext["maxY"]:
        x = ext["minX"]
        while x < ext["maxX"]:
            jx, jy = x + rnd.uniform(-2.5, 2.5), y + rnd.uniform(-2.5, 2.5)
            ix = int((jx - ext["minX"]) / sx); iy = int((ext["maxY"] - jy) / sy)
            if 0 <= ix < W and 0 <= iy < H:
                d = dense_s[iy, ix]
                if d > 0.35 and rnd.random() < d:
                    if not any(point_in_poly(jx, jy, p) for p in blds) and not near_road(jx, jy) and not in_context(jx, jy):
                        kind = 1 if rnd.random() < 0.35 else 0  # 1 = conifer
                        trees.append([round(jx, 1), round(jy, 1), round(rnd.uniform(0.75, 1.3), 2), kind])
            x += step
        y += step
    json.dump(trees, open(D("data", "trees.json"), "w"), separators=(",", ":"))
    print(f"ground.jpg {W}x{H}, {len(trees)} trees, {len(context)} surrounding houses")


if __name__ == "__main__":
    if len(sys.argv) >= 4 and sys.argv[1] == "--imagery":
        imagery(sys.argv[2], sys.argv[3])
    build()
