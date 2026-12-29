"""ツミロボ GLB 生成（Blender 5.3.1 / headless・再現可能）

blender.exe --background --factory-startup --python blender/chars/build_tsumirobo.py

- 造形は三面図を実測した「1u = 三面図の100px」で記述し、最後に S 倍して 1unit=1m にする
- Blender 座標: 正面 = -Y、上 = +Z、キャラの左(_L) = +X（glTF/Three.js では正面 = +Z、上 = +Y）
- 部品ごとの手続きマテリアルを 1枚の Color / ORM アトラスへベイクし、最終マテリアルは1個
"""
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT_DIR, "assets_web", "chars", "tsumirobo.glb")
S = 1.6 / 11.4  # 全高 約1.6m
ATLAS = 1024
MITTEN_TRIS = 400

# ---------------------------------------------------------------- materials
#        name: (sRGB hex, roughness, metallic)
MATS = {
    "cream": ("F1E8D6", 0.62, 0.0),
    "mint": ("9DBBA3", 0.62, 0.0),
    "visor": ("48484B", 0.50, 0.0),
    "eye": ("F8F6F1", 0.45, 0.0),
    "pupil": ("121212", 0.38, 0.0),
    "lid": ("CFC6B6", 0.65, 0.0),
    "mouth": ("161617", 0.60, 0.0),
    "coral": ("E4584C", 0.58, 0.0),
    "silver": ("C2C4C6", 0.42, 0.55),
    "hose": ("CEC7B7", 0.68, 0.0),
    "orange": ("F0934F", 0.62, 0.0),
    "teal": ("4D9094", 0.55, 0.0),
    "tape": ("EACB9F", 0.78, 0.0),
    "gauze": ("F4E3C6", 0.82, 0.0),
}
MAT_IDS = list(MATS)
CHEEKS = [(-1.88, 5.62), (1.80, 5.72)]  # (x, z) in u
CHEEK_R = 0.72


def hex_lin(h):
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return out


# ---------------------------------------------------------------- mesh builder
class MB:
    """頂点リング同士を繋いで閉じたシェルを作る小さなビルダー（単位 u）"""

    def __init__(self):
        self.v, self.f, self.m, self.seams = [], [], [], set()

    def add(self, p):
        self.v.append(Vector(p))
        return len(self.v) - 1

    def ring(self, pts):
        return [self.add(p) for p in pts]

    def face(self, idx, mat):
        self.f.append(tuple(idx))
        self.m.append(MAT_IDS.index(mat))

    def seam(self, a, b):
        self.seams.add((min(a, b), max(a, b)))

    def seam_ring(self, r):
        for i in range(len(r)):
            self.seam(r[i], r[(i + 1) % len(r)])

    def bridge(self, r1, r2, mat, cuts=(0,)):
        n = len(r1)
        for i in range(n):
            j = (i + 1) % n
            self.face((r1[i], r1[j], r2[j], r2[i]), mat)
        for c in cuts:
            self.seam(r1[c], r2[c])

    def fan(self, r, p, mat):
        c = self.add(p)
        for i in range(len(r)):
            self.face((r[i], r[(i + 1) % len(r)], c), mat)

    def loft(self, rings, start, end, mat, cuts=(0,), mat_fn=None):
        """rings を順に繋ぎ、両端を中心点で閉じる"""
        ids = [self.ring(r) for r in rings]
        for k in range(len(ids) - 1):
            self.bridge(ids[k], ids[k + 1], mat_fn(k) if mat_fn else mat, cuts)
        self.fan(ids[0], start, mat_fn(0) if mat_fn else mat)
        self.fan(ids[-1], end, mat_fn(len(ids) - 2) if mat_fn else mat)
        self.seam_ring(ids[0])
        self.seam_ring(ids[-1])
        return ids

    def mirrored(self):
        o = MB()
        o.v = [Vector((-p.x, p.y, p.z)) for p in self.v]
        o.f, o.m, o.seams = [tuple(reversed(f)) for f in self.f], list(self.m), set(self.seams)
        return o


def basis(axis):
    axis = Vector(axis).normalized()
    ref = Vector((0, 1, 0)) if abs(axis.y) < 0.9 else Vector((1, 0, 0))
    u = ref.cross(axis).normalized()
    return u, axis.cross(u), axis


def circle(c, u, v, r, n):
    c = Vector(c)
    return [c + (u * math.cos(a) + v * math.sin(a)) * r for a in (2 * math.pi * i / n for i in range(n))]


def revolve(mb, origin, axis, profile, seg, mat):
    u, v, w = basis(axis)
    o = Vector(origin)
    mb.loft([circle(o + w * h, u, v, r, seg) for r, h in profile],
            o + w * profile[0][1], o + w * profile[-1][1], mat)


def ribbed(mb, pts_fn, r_fn, ribs, seg, mat, depth=0.055):
    """じゃばらホース。1山 = 谷 + 膨らみ2リング"""
    n = ribs * 3
    rings = []
    for i in range(n + 1):
        t = i / n
        p = pts_fn(t)
        d = pts_fn(min(1, t + 1e-3)) - pts_fn(max(0, t - 1e-3))
        u, v, _ = basis(d)
        r = r_fn(t) + (-depth if i % 3 == 0 else 0.02)
        rings.append(circle(p, u, v, r, seg))
    mb.loft(rings, pts_fn(0), pts_fn(1), mat)


# ---------------------------------------------------------------- body surface
A, B = 2.80, 2.54          # 横・前後の半径
Z0, ZT, ZB = 4.50, 8.77, 1.66  # 継ぎ目・頭頂・底
SEG = 48


def fac(z):
    if z >= Z0:
        return math.sqrt(max(0.0, 1 - ((z - Z0) / (ZT - Z0)) ** 3.2))
    return 1.025 * math.sqrt(max(0.0, 1 - ((Z0 - z) / (Z0 - ZB)) ** 3.2))


def surf(az, z, off=0.0):
    r = fac(z)
    p = Vector((A * r * math.sin(az), -B * r * math.cos(az), z))
    return p + normal(p) * off if off else p


def normal(p):
    e = 1e-3
    drr = (fac(p.z + e) ** 2 - fac(p.z - e) ** 2) / (4 * e)
    return Vector((p.x / A ** 2, p.y / B ** 2, -drr)).normalized()


def az_of(x, z, azc=0.0):
    return azc + math.asin(max(-1, min(1, x / (A * fac(z)))))


def on_surf(p, off):
    """任意点を水平方向に体表へ寄せて off だけ浮かせる"""
    k = fac(p.z) / math.sqrt((p.x / A) ** 2 + (p.y / B) ** 2)
    q = Vector((p.x * k, p.y * k, p.z))
    return q + normal(q) * off


def patch(mb, grid, r0, r1, azc, half, zc, rings, n_exp, lerps, base_mat, c_off):
    """グリッドの矩形領域を、超楕円の輪郭 rings=[(hw,hh,off,mat)] に置き換える"""
    c0 = round(azc / (2 * math.pi) * SEG)
    cols = range(-half, half + 1)
    loop = ([(c, r0) for c in cols] + [(half, r) for r in range(r0 + 1, r1)]
            + [(c, r1) for c in reversed(cols)] + [(-half, r) for r in range(r1 - 1, r0, -1)])
    zs = [mb.v[grid[r][0]].z for r in range(len(grid))]
    prev = [grid[r][(c0 + c) % SEG] for c, r in loop]
    dirs = [(c / half, 2 * (r - r0) / (r1 - r0) - 1) for c, r in loop]
    start = [(azc + 2 * math.pi * c / SEG, zs[r]) for c, r in loop]

    def outline(hw, hh):
        out = []
        for u, v in dirs:
            k = (abs(u) ** n_exp + abs(v) ** n_exp) ** (-1 / n_exp)
            z = zc + hh * v * k
            out.append((az_of(hw * u * k, z, azc), z))
        return out

    first = outline(*rings[0][:2])
    for t in lerps:
        cur = mb.ring([surf(a0 + (a1 - a0) * t, z0 + (z1 - z0) * t)
                       for (a0, z0), (a1, z1) in zip(start, first)])
        mb.bridge(prev, cur, base_mat, ())
        prev = cur
    for hw, hh, off, mat in rings:
        cur = mb.ring([surf(a, z, off) for a, z in outline(hw, hh)])
        mb.bridge(prev, cur, mat, ())
        prev = cur
    mb.fan(prev, surf(azc, zc, c_off), rings[-1][3])


def pad(mb, center, udir, outline, profile, mat):
    """体表に沿う薄板（絆創膏・電池蓋のツメ）。profile=[(scale, height)]"""
    n = normal(center)
    u = (udir - n * udir.dot(n)).normalized()
    v = n.cross(u)
    rings = [[on_surf(center + (u * x + v * y) * s, h) for x, y in outline] for s, h in profile]
    mb.loft(rings, on_surf(center, profile[0][1]), on_surf(center, profile[-1][1]), mat)


def stadium(hl, hw, r, n=4):
    pts = []
    for cx, cy, a0 in ((hl - r, hw - r, 0), (r - hl, hw - r, 90), (r - hl, r - hw, 180), (hl - r, r - hw, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    out = []
    for p in pts:
        if not out or math.dist(p, out[-1]) > 1e-4:
            out.append(p)
    if math.dist(out[0], out[-1]) < 1e-4:
        out.pop()
    return out


VISOR_OFF = -0.30
EYE_X, EYE_Z, EYE_R, EYE_SINK = 1.10, 6.64, 0.53, 0.26


def eye_center(s):
    p = surf(az_of(s * EYE_X, EYE_Z), EYE_Z, VISOR_OFF)
    return p - normal(surf(az_of(s * EYE_X, EYE_Z), EYE_Z)) * EYE_SINK


def cap(mb, c, axis, r, ang, rings, seg, mat):
    u, v, w = basis(axis)
    ids = [mb.ring(circle(c + w * r * math.cos(ang * k / rings), u, v, r * math.sin(ang * k / rings), seg))
           for k in range(1, rings + 1)]
    mb.fan(ids[0], c + w * r, mat)
    for k in range(rings - 1):
        mb.bridge(ids[k], ids[k + 1], mat, ())
    mb.fan(ids[-1], c + w * r * math.cos(ang), mat)
    mb.seam_ring(ids[-1])


def build_body():
    mb = MB()
    rows = []  # (z, 半径係数 or None, この行より下の帯の材質)
    for t in (0.986, 0.95, 0.89):
        rows.append((Z0 - (Z0 - ZB) * t, None, "mint"))
    b0 = len(rows)
    for i in range(6):
        rows.append((2.2 + 1.82 * i / 5, None, "mint"))
    b1 = len(rows) - 1
    rows += [(4.36, None, "mint"), (4.425, 1.016, "mint"), (4.447, 0.975, "mint"),
             (4.475, 0.985, "cream"), (4.52, 1.0, "cream")]
    v0 = len(rows)
    for i in range(9):
        rows.append((5.36 + 2.60 * i / 8, None, "cream"))
    v1 = len(rows) - 1
    for t in (0.885, 0.95, 0.99):
        rows.append((Z0 + (ZT - Z0) * t, None, "cream"))

    grid = []
    for z, r, _ in rows:
        r = fac(z) if r is None else r
        grid.append(mb.ring([(A * r * math.sin(a), -B * r * math.cos(a), z)
                             for a in (2 * math.pi * i / SEG for i in range(SEG))]))
    V, K = 8, 5  # バイザー／電池蓋パッチの半幅（列数）
    for k in range(len(rows) - 1):
        for i in range(SEG):
            front = (i < V or i >= SEG - V) and v0 <= k < v1
            back = (SEG // 2 - K <= i < SEG // 2 + K) and b0 <= k < b1
            if front or back:
                continue
            j = (i + 1) % SEG
            mb.face((grid[k][i], grid[k][j], grid[k + 1][j], grid[k + 1][i]), rows[k + 1][2])
        for c in ((6, 18, 30, 42) if rows[k + 1][2] == "mint" else (12, 24, 36)):
            if k < len(rows) - 3:
                mb.seam(grid[k][c], grid[k + 1][c])
    mb.fan(grid[0], (0, 0, ZB), "mint")
    mb.fan(grid[-1], (0, 0, ZT), "cream")

    hw, hh = 1.87, 0.79
    patch(mb, grid, v0, v1, 0.0, V, 6.63,
          [(hw + .13, hh + .13, 0, "cream"), (hw + .07, hh + .07, -.018, "cream"),
           (hw + .02, hh + .02, -.075, "cream"), (hw, hh, -.17, "cream"),
           (hw - .01, hh - .01, VISOR_OFF, "cream"),
           (hw * .80, hh * .80, VISOR_OFF, "visor"), (hw * .4, hh * .4, VISOR_OFF, "visor")],
          3.3, (0.5,), "cream", VISOR_OFF)
    R = 0.85
    patch(mb, grid, b0, b1, math.pi, K, 3.11,
          [(R + .035, R + .035, 0, "mint"), (R + .012, R + .012, -.06, "mint"),
           (R - .02, R - .02, -.06, "mint"), (R - .05, R - .05, -.022, "mint")],
          2.0, (0.55,), "mint", -.03)
    # 電池蓋のツメ
    zt = 3.11 + R - 0.17
    pad(mb, surf(math.pi, zt), Vector((1, 0, 0)), stadium(.24, .125, .10, 3),
        [(1, -.08), (1, .0), (.88, .022)], "mint")

    for s in (1, -1):
        c = eye_center(s)
        cap(mb, c, normal(surf(az_of(s * EYE_X, EYE_Z), EYE_Z)), EYE_R, math.radians(68), 4, 24, "eye")

    # 口：控えめで少しだけ右上がり
    rings, n = [], 9
    for i in range(n):
        t = i / (n - 1) * 2 - 1
        x, z = 0.28 * t, 6.185 + 0.045 * t * t + 0.012 * t
        r = 0.036 * math.sqrt(max(0.06, 1 - t ** 4))
        p = surf(az_of(x, z), z, VISOR_OFF)
        nn = normal(surf(az_of(x, z), z))
        up = Vector((0, 0, 1))
        rings.append([p + up * (math.cos(a) * r) + nn * (math.sin(a) * 0.022)
                      for a in (2 * math.pi * j / 6 for j in range(6))])
    mid = lambda r: sum(r, Vector()) / len(r)
    mb.loft(rings, mid(rings[0]), mid(rings[-1]), "mouth")

    # 絆創膏（画面右 = キャラの左頬の下。参照画像どおり右上がり）
    c = surf(az_of(1.95, 5.27), 5.27)
    u = Vector((math.cos(math.radians(29)) * .72, math.cos(math.radians(29)) * .69, math.sin(math.radians(29))))
    pad(mb, c, u, stadium(.74, .235, .21), [(1, -.05), (1, .028), (.95, .048), (.5, .05)], "tape")
    pad(mb, c, u, stadium(.235, .19, .05, 2), [(1, .02), (1, .066), (.9, .082)], "gauze")
    return mb


def build_magnet():
    mb = MB()
    cz, rc, lean, arm = 10.13, 1.07, math.radians(98), 1.06
    path = []  # (x, z, tx, tz, inset, silver)
    ex, ez = rc * math.sin(lean), cz - rc * math.cos(lean)
    tx, tz = math.cos(lean), math.sin(lean)
    split = arm - 0.70
    tail = [(d, i, d > split) for d, i in ((split, 0), (arm - .07, 0), (arm - .02, .022), (arm, .075))]
    for d, i, sil in reversed(tail):
        path.append((-(ex + tx * d), ez + tz * d, tx, -tz, i, sil))
    N = 16
    for k in range(N + 1):
        a = -lean + 2 * lean * k / N
        path.append((rc * math.sin(a), cz - rc * math.cos(a), math.cos(a), math.sin(a), 0, False))
    for d, i, sil in tail:
        path.append((ex + tx * d, ez + tz * d, tx, tz, i, sil))
    sec = stadium(.41, .42, .11, 2)  # 角丸の四角断面
    rings = []
    for x, z, dx, dz, ins, _ in path:
        n = Vector((-dz, 0, dx))
        rings.append([Vector((x, 0, z)) + n * (p * (1 - ins / .41)) + Vector((0, q * (1 - ins / .42), 0))
                      for p, q in sec])
    mb.loft(rings, (path[0][0], 0, path[0][1]), (path[-1][0], 0, path[-1][1]), "coral", (1, 4, 7, 10),
            lambda k: "silver" if (path[k][5] or path[k + 1][5]) else "coral")
    return mb


def build_eyelid(s):
    mb = MB()
    c = eye_center(s)
    e = math.radians(98)  # 縁の高さ：正面水平から +8°（半目）
    u, v, w = basis((0, -math.cos(e), math.sin(e)))
    ro, ri, seg = 0.590, 0.562, 22
    prof = [(ro, a) for a in (18, 38, 58, 76)] + [(ro + .008, 87), (ro - .012, 91.5), (ri, 90)] + \
           [(ri, a) for a in (50,)]
    ids = [mb.ring(circle(c + w * r * math.cos(math.radians(a)), u, v, r * math.sin(math.radians(a)), seg))
           for r, a in prof]
    mb.fan(ids[0], c + w * ro, "lid")
    for k in range(len(ids) - 1):
        mb.bridge(ids[k], ids[k + 1], "lid", ())
    mb.fan(ids[-1], c + w * ri, "lid")
    mb.seam_ring(ids[6])
    return mb


def build_pupil(s):
    mb = MB()
    y = math.radians(9) * s
    cap(mb, eye_center(s), (math.sin(y), -math.cos(y), 0), EYE_R + .016, math.asin(.265 / (EYE_R + .016)),
        3, 18, "pupil")
    return mb


ARM_Y = 0.17


def mitten_mesh():
    """楕円体＋カプセルをボクセル結合→平滑化→軽量化した一体ミトン（u単位, +X側）"""
    bm = bmesh.new()

    def blob(c, r):
        m = Matrix.Translation(c) @ Matrix.Diagonal((*r, 1))
        bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1, matrix=m)

    blob((3.80, ARM_Y, 3.10), (.52, .62, .66))
    blob((3.89, ARM_Y, 3.06), (.47, .64, .52))
    blob((4.02, ARM_Y, 2.62), (.36, .58, .60))
    for i in range(9):  # 親指（内側・やや前）
        t = i / 8
        r = .25
        blob((3.56 - .27 * t, ARM_Y - .12 - .14 * t, 3.22 - .59 * t), (r, r, r))
    me = bpy.data.meshes.new("tmp_mitten")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("tmp_mitten", me)
    bpy.context.scene.collection.objects.link(ob)
    m = ob.modifiers.new("r", "REMESH")
    m.mode, m.voxel_size = "VOXEL", 0.05
    m = ob.modifiers.new("s", "SMOOTH")
    m.factor, m.iterations = 0.5, 5
    dg = bpy.context.evaluated_depsgraph_get()
    n = sum(len(p.vertices) - 2 for p in ob.evaluated_get(dg).data.polygons)
    m = ob.modifiers.new("d", "DECIMATE")
    m.ratio = MITTEN_TRIS / n
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg).data
    v, f = [p.co.copy() for p in ev.vertices], [tuple(p.vertices) for p in ev.polygons]
    bpy.data.objects.remove(ob)
    return v, f


def build_arm():
    mb = MB()
    P = [Vector((x, ARM_Y, z)) for x, z in ((2.52, 5.18), (3.15, 5.15), (3.56, 4.55), (3.62, 3.72))]
    bez = lambda t: (P[0] * (1 - t) ** 3 + P[1] * (3 * t * (1 - t) ** 2) + P[2] * (3 * t * t * (1 - t)) + P[3] * t ** 3)
    ribbed(mb, bez, lambda t: .545 - .075 * t, 9, 12, "hose")
    revolve(mb, (3.655, ARM_Y, 3.63), (.13, 0, -1),
            [(.44, -.26), (.545, -.245), (.60, -.14), (.605, .05), (.56, .18), (.44, .22)], 15, "orange")
    v, f = mitten_mesh()
    o = len(mb.v)
    mb.v += v
    side = {}
    for q in f:
        mb.face([i + o for i in q], "orange")
        front = sum(v[i].y for i in q) / len(q) < ARM_Y
        for a, b in zip(q, q[1:] + q[:1]):
            side.setdefault((min(a, b), max(a, b)), set()).add(front)
    for (a, b), s in side.items():
        if len(s) == 2:
            mb.seam(a + o, b + o)
    return mb


LEG_X, LEG_Y = 1.13, 0.15


def build_leg():
    mb = MB()
    ribbed(mb, lambda t: Vector((LEG_X, LEG_Y, 1.30 + .95 * t)), lambda t: .60, 3, 14, "hose", .04)

    def sdf(x, y, z):
        zz = max(z, .27)

        def ell(cy, cz, r):
            return (math.sqrt((x / r[0]) ** 2 + ((y - cy) / r[1]) ** 2 + ((zz - cz) / r[2]) ** 2) - 1) * min(r)

        ds = [math.hypot(x, y) - (.70 + .02 * max(0, 1 - z)), ell(-.90, .27, (.76, .74, .72)),
              ell(-.45, .27, (.70, .90, .70))]
        k = 14
        return -math.log(sum(math.exp(-k * d) for d in ds)) / k

    seg, oy = 20, -.32
    yaw = math.radians(23)

    def outline(z, off):
        pts = []
        for i in range(seg):
            a = 2 * math.pi * i / seg + math.pi / 2  # i=0 がかかと
            dx, dy = math.cos(a), math.sin(a)
            t = 2.4
            while sdf(dx * t, oy + dy * t, z) > 0:
                t -= .02
            lo, hi = t, t + .02
            for _ in range(20):
                m = (lo + hi) / 2
                lo, hi = (lo, m) if sdf(dx * m, oy + dy * m, z) > 0 else (m, hi)
            t = lo + off
            x, y = dx * t, oy + dy * t
            pts.append((x, y))
        return pts

    def place(x, y, z):
        return Vector((LEG_X + x * math.cos(yaw) - y * math.sin(yaw), LEG_Y + x * math.sin(yaw) + y * math.cos(yaw), z))

    rows = [(0, .0), (.035, .045), (.17, .045), (.205, -.012), (.44, 0), (.64, 0), (.78, 0), (.88, 0),
            (.94, 0), (1.02, 0), (1.18, 0), (1.45, .03), (1.505, .005), (1.50, -.055), (1.38, -.075)]
    rings = [[place(x, y, z) for x, y in outline(z, off)] for z, off in rows]
    mb.loft(rings, place(0, -.4, 0), place(0, 0, 1.38), "teal")
    return mb


# ---------------------------------------------------------------- objects
def make_object(name, mb, pivot, root, src_mats):
    pivot = Vector(pivot)
    me = bpy.data.meshes.new(name)
    me.from_pydata([(p - pivot) * S for p in mb.v], [], mb.f)
    for m in src_mats:
        me.materials.append(m)
    for p, m in zip(me.polygons, mb.m):
        p.material_index = m
        p.use_smooth = True
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for e in bm.edges:  # 材質境界は必ずシームにして色の境目をくっきりさせる
        a, b = sorted(v.index for v in e.verts)
        e.seam = (a, b) in mb.seams or len({f.material_index for f in e.link_faces}) > 1
        e.smooth = e.calc_face_angle(0) < math.radians(62)  # 隠れた底面などの鋭角だけ分ける
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method="SHORT_EDGE")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = root
    ob.location = pivot * S
    return ob


def select(obs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def source_material(name):
    """ベイク用。出力 color / orm を Emission へ繋ぎ替えて使う"""
    hexc, rough, metal = MATS[name]
    mat = bpy.data.materials.new("src_" + name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new

    def mix(blend, a, b, fac_=1.0):
        n = N("ShaderNodeMix")
        n.data_type, n.blend_type = "RGBA", blend
        for sock, val in ((n.inputs[0], fac_), (n.inputs[6], a), (n.inputs[7], b)):
            if hasattr(val, "links"):
                L(val, sock)
            else:
                sock.default_value = val
        return n.outputs[2]

    def ramp(src, lo, hi, a, b):
        n = N("ShaderNodeMapRange")
        n.interpolation_type = "SMOOTHERSTEP"
        L(src, n.inputs[0])
        for i, x in enumerate((lo, hi, a, b)):
            n.inputs[i + 1].default_value = x
        return n.outputs[0]

    geo = N("ShaderNodeNewGeometry")
    pos = geo.outputs["Position"]
    col = N("ShaderNodeRGB")
    col.outputs[0].default_value = (*hex_lin(hexc), 1)
    c = col.outputs[0]
    if name == "cream":
        for x, z in CHEEKS:
            m = N("ShaderNodeVectorMath")
            m.operation = "MULTIPLY"
            L(pos, m.inputs[0])
            m.inputs[1].default_value = (1, 0, 1)
            d = N("ShaderNodeVectorMath")
            d.operation = "DISTANCE"
            L(m.outputs[0], d.inputs[0])
            d.inputs[1].default_value = (x * S, 0, z * S)
            sep = N("ShaderNodeSeparateXYZ")
            L(pos, sep.inputs[0])
            front = ramp(sep.outputs[1], -.6 * S, 0, 1, 0)
            f = N("ShaderNodeMath")
            f.operation = "MULTIPLY"
            L(ramp(d.outputs["Value"], .05 * S, CHEEK_R * S, .55, 0), f.inputs[0])
            L(front, f.inputs[1])
            c = mix("MIX", c, (*hex_lin("F29A85"), 1), f.outputs[0])
    # 手塗り風のごく薄い色むら
    noise = N("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 9
    noise.inputs["Detail"].default_value = 3
    L(pos, noise.inputs["Vector"])
    c = mix("MULTIPLY", c, mix("MIX", (.975, .97, .965, 1), (1, 1, 1, 1), ramp(noise.outputs[0], .3, .7, 0, 1)))
    ao = N("ShaderNodeAmbientOcclusion")
    ao.samples, ao.only_local = 16, True
    ao.inputs["Distance"].default_value = .55 * S
    warm = mix("MIX", (.50, .40, .37, 1), (1, 1, 1, 1), ao.outputs["AO"])
    c = mix("MULTIPLY", c, warm, 0.75)
    orm = N("ShaderNodeCombineColor")
    L(ao.outputs["AO"], orm.inputs[0])
    L(ramp(noise.outputs[0], .3, .7, rough - .04, rough + .05), orm.inputs[1])
    orm.inputs[2].default_value = metal
    em, out = N("ShaderNodeEmission"), N("ShaderNodeOutputMaterial")
    L(em.outputs[0], out.inputs[0])
    img = N("ShaderNodeTexImage")
    nt.nodes.active = img
    mat["_"] = 0
    return mat, {"color": c, "orm": orm.outputs[0], "in": em.inputs[0], "img": img, "nt": nt}


def bake(obs, srcs, key, image):
    for _, s in srcs:
        s["nt"].links.new(s[key], s["in"])
        s["img"].image = image
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 12  # x AOノード16 = 実効192
    sc.cycles.seed = 1
    # 部品ごとの margin は隣の部品の島を上書きするため 0 で焼き、最後にまとめて余白を広げる
    n = image.size[0]
    px = np.tile(np.array([1, 0, 1, 1], np.float32), n * n)  # 未ベイクの目印
    image.pixels.foreach_set(px)
    image.update()
    for o in obs:  # 1オブジェクトずつ隔離（AO も only_local）
        select([o])
        bpy.ops.object.bake(type="EMIT", margin=0, use_clear=False)
    image.pixels.foreach_get(px)
    px = px.reshape(n, n, 4)
    done = ~((px[..., 0] > .99) & (px[..., 1] < .01) & (px[..., 2] > .99))
    print("ATLAS_FILL", key, round(float(done.mean()), 3))
    for _ in range(12):
        acc, cnt = np.zeros((n, n, 3), np.float32), np.zeros((n, n), np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            m = np.roll(done, (dy, dx), (0, 1))
            acc += np.roll(px[..., :3], (dy, dx), (0, 1)) * m[..., None]
            cnt += m
        new = ~done & (cnt > 0)
        px[new, :3] = acc[new] / cnt[new][:, None]
        done |= new
    px[~done, :3] = px[done, :3].mean(0)
    image.pixels.foreach_set(px.ravel())
    image.update()
    image.pack()


def grain_normal(n=256, strength=0.55):
    """タイル可能なクレイ粒の法線マップ（FFT で周期ノイズ）"""
    rng = np.random.default_rng(7)
    f = np.hypot(*np.meshgrid(np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n))
    h = np.zeros((n, n))
    for cut, w in ((16, .30), (34, .5), (64, .30)):
        band = np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * np.exp(-(f / cut) ** 2)).real
        h += w * band / band.std() * (9 / cut)
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    v = np.stack([-dx, -dy, np.ones_like(h)], -1)
    v /= np.linalg.norm(v, axis=-1, keepdims=True)
    px = np.ones((n, n, 4), np.float32)
    px[..., :3] = v * .5 + .5
    img = bpy.data.images.new("tsumi_grain_n", n, n)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(px.ravel())
    img.update()
    img.pack()
    return img


def final_material(color, orm, grain):
    mat = bpy.data.materials.new("Tsumi_Clay")
    mat.use_nodes = True
    nt = mat.node_tree
    N, L = nt.nodes.new, nt.links.new
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")

    def tex(img):
        t = N("ShaderNodeTexImage")
        t.image = img
        return t

    L(tex(color).outputs[0], bsdf.inputs["Base Color"])
    sep = N("ShaderNodeSeparateColor")
    L(tex(orm).outputs[0], sep.inputs[0])
    L(sep.outputs[1], bsdf.inputs["Roughness"])
    L(sep.outputs[2], bsdf.inputs["Metallic"])
    grp = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
    grp.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    g = N("ShaderNodeGroup")
    g.node_tree = grp
    L(sep.outputs[0], g.inputs[0])
    uv, mp = N("ShaderNodeUVMap"), N("ShaderNodeMapping")
    uv.uv_map = "UVMap"
    mp.inputs["Scale"].default_value = (9, 9, 1)
    L(uv.outputs[0], mp.inputs[0])
    gt, nm = tex(grain), N("ShaderNodeNormalMap")
    L(mp.outputs[0], gt.inputs[0])
    L(gt.outputs[0], nm.inputs["Color"])
    nm.inputs["Strength"].default_value = 0.22
    L(nm.outputs[0], bsdf.inputs["Normal"])
    mat.use_backface_culling = True
    return mat


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    srcs = [source_material(n) for n in MAT_IDS]
    src_mats = [m for m, _ in srcs]
    root = bpy.data.objects.new("Root", None)
    bpy.context.scene.collection.objects.link(root)

    arm, leg = build_arm(), build_leg()
    parts = [("Body", build_body(), (0, 0, ZB)), ("Magnet", build_magnet(), (0, 0, 8.72))]
    for side, s in (("L", 1), ("R", -1)):
        parts += [
            (f"Eyelid_{side}", build_eyelid(s), eye_center(s)),
            (f"Pupil_{side}", build_pupil(s), eye_center(s)),
            (f"Arm_{side}", arm if s > 0 else arm.mirrored(), (s * 2.72, ARM_Y, 5.16)),
            (f"Leg_{side}", leg if s > 0 else leg.mirrored(), (s * LEG_X, LEG_Y, 2.0)),
        ]
    obs = [make_object(n, mb, p, root, src_mats) for n, mb, p in parts]
    for o in obs:
        o.data.uv_layers.new(name="UVMap")
        print("PART", o.name, len(o.data.polygons))
    print("TOTAL_TRIS", sum(len(o.data.polygons) for o in obs))

    select(obs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=0.004)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, margin=0.006)
    bpy.ops.object.mode_set(mode="OBJECT")

    color = bpy.data.images.new("tsumi_color", ATLAS, ATLAS)
    orm = bpy.data.images.new("tsumi_orm", ATLAS, ATLAS)
    orm.colorspace_settings.name = "Non-Color"
    bake(obs, srcs, "color", color)
    bake(obs, srcs, "orm", orm)

    mat = final_material(color, orm, grain_normal())
    for o in obs:
        o.data.materials.clear()
        o.data.materials.append(mat)
        o.data.polygons.foreach_set("material_index", [0] * len(o.data.polygons))
        select([o])
        w = o.modifiers.new("wn", "WEIGHTED_NORMAL")
        w.weight, w.keep_sharp = 50, True
        bpy.ops.object.modifier_apply(modifier="wn")

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    select([root] + obs)
    bpy.ops.export_scene.gltf(
        filepath=OUT, export_format="GLB", use_selection=True, export_yup=True, export_apply=False,
        export_animations=False, export_image_format="JPEG", export_image_quality=88,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14, export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12)
    print("WROTE", OUT, os.path.getsize(OUT))


if __name__ == "__main__":
    main()
