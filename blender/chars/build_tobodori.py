"""トボドリ GLB 生成（Blender 5.3.1 / headless・再現可能）

blender.exe --background --factory-startup --python blender/chars/build_tobodori.py

- 単位・座標系・ベイク・最終マテリアルはツミロボと共通（build_tsumirobo.py の関数をそのまま使う）
- 造形は tobodori3.jpeg（横2576px表示）を実測した「1u = 100px」で記述し、最後に S 倍して 1unit=1m にする
- 胴体・翼・足は「部品をボクセル結合 → 平滑化 → 軽量化」、くちばし・マフラー・目・トサカはリングから作る
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_tsumirobo as T  # noqa: E402
from build_tsumirobo import MB, basis, cap, circle, hex_lin, stadium  # noqa: E402

OUT = os.path.join(T.ROOT_DIR, "assets_web", "chars", "tobodori.glb")
S = 1.6 / 11.42  # トサカ込みの全高 約1.6m（他の2体と同じ）
BODY_TRIS, WING_TRIS, FOOT_TRIS = 2560, 640, 560

#        name: (sRGB hex, roughness, metallic)
MATS = {
    "blue": ("A8BDE4", 0.62, 0.0),
    "wing": ("A8BDE4", 0.62, 0.0),
    "crest": ("C0ADE6", 0.60, 0.0),
    "lid": ("B5AFDF", 0.62, 0.0),
    "bag": ("A5ABDA", 0.62, 0.0),
    "eye": ("F8F6F1", 0.45, 0.0),
    "pupil": ("1A1514", 0.38, 0.0),
    "beak": ("F49E92", 0.55, 0.0),
    "lip": ("D0736A", 0.62, 0.0),
    "scarf": ("93D0B9", 0.80, 0.0),
    "scarf_end": ("93D0B9", 0.80, 0.0),
    "foot": ("E98560", 0.60, 0.0),
}
T.S = S
T.MATS.clear()
T.MATS.update(MATS)
T.MAT_IDS[:] = list(MATS)

CREAM = "F3EAD3"
STRIPES = 20  # マフラーの縞の総数（ミント+クリーム）
CHEEK = (2.18, 7.18)  # (x, z)

# ---------------------------------------------------------------- body surface
# (z, 横の半幅, 前端y, 後端y)
PROFILE = [(1.30, 0, -.1, -.1), (1.36, .90, -1.0, .75), (1.62, 1.65, -1.62, 1.35), (2.1, 2.30, -2.13, 1.90),
           (2.6, 2.60, -2.38, 2.18), (3.2, 2.68, -2.48, 2.24), (3.8, 2.60, -2.45, 2.15), (4.4, 2.42, -2.33, 1.95),
           (4.95, 2.20, -2.10, 1.70), (5.4, 2.08, -1.98, 1.58), (5.85, 2.18, -2.05, 1.62), (6.3, 2.46, -2.20, 1.82),
           (6.8, 2.66, -2.32, 2.08), (7.4, 2.66, -2.40, 2.24), (8.0, 2.50, -2.42, 2.22), (8.6, 2.32, -2.36, 2.04),
           (9.1, 2.08, -2.20, 1.74), (9.6, 1.70, -1.86, 1.30), (10.0, 1.15, -1.30, .75), (10.22, .60, -.75, .30),
           (10.30, 0, -.2, -.2)]
SQ = 2.25  # 断面の超楕円の指数


def _spline(pts, sub=10):
    p = np.array([2 * np.array(pts[0]) - pts[1], *pts, 2 * np.array(pts[-1]) - pts[-2]], float)
    out = []
    for i in range(1, len(p) - 2):
        for t in np.arange(sub) / sub:
            a, b, c, d = p[i - 1:i + 3]
            out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    out.append(p[-2])
    return np.array(out)


PROF = _spline(PROFILE)
PROF[:, 0] = np.maximum.accumulate(PROF[:, 0])
PROF[:, 1] = np.maximum(PROF[:, 1], 0)


def section(z):
    """z での (半幅, 中心y, 半奥行)"""
    w, f, b = (float(np.interp(z, PROF[:, 0], PROF[:, i])) for i in (1, 2, 3))
    return max(w, 1e-4), (f + b) / 2, max((b - f) / 2, 1e-4)


def front(x, z):
    """前面の体表 y"""
    w, c, d = section(z)
    return c - d * max(0.0, 1 - min(1, abs(x) / w) ** SQ) ** (1 / SQ)


def normal(x, z, e=.05):
    gx = (front(x + e, z) - front(x - e, z)) / (2 * e)
    gz = (front(x, z + e) - front(x, z - e)) / (2 * e)
    return Vector((gx, -1, gz)).normalized()


def surf(x, z, off=0.0):
    return Vector((x, front(x, z), z)) + normal(x, z) * off


# ---------------------------------------------------------------- organic parts
def add_blob(bm, c, r, rot=None):
    m = Matrix.Translation(c) @ (rot.to_4x4() if rot else Matrix()) @ Matrix.Diagonal((*r, 1))
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1, matrix=m)


def chain(bm, pts, radii, n=12, rot=None):
    """pts を結ぶ2次ベジェ（2点なら直線）に沿って半径を変えながら球を並べる"""
    P = [Vector(p) for p in pts]
    if len(P) == 2:
        P.insert(1, (P[0] + P[1]) / 2)
    R = [Vector(r) if hasattr(r, "__len__") else Vector((r, r, r)) for r in radii]
    for i in range(n):
        t = i / (n - 1)
        c = P[0] * (1 - t) ** 2 + P[1] * (2 * t * (1 - t)) + P[2] * t * t
        k = t * (len(R) - 1)
        j = min(int(k), len(R) - 2)
        add_blob(bm, c, R[j].lerp(R[j + 1], k - j), rot)


def fuse(bm, tris, voxel, smooth, floor=False):
    """ボクセル結合→平滑化→（接地面を平らに）→軽量化して (頂点, 面) を返す"""
    sc = bpy.context.scene

    def evaluated(me, mods):
        ob = bpy.data.objects.new("tmp", me)
        sc.collection.objects.link(ob)
        for kind, kw in mods:
            m = ob.modifiers.new(kind, kind)
            for k, v in kw.items():
                setattr(m, k, v)
        out = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(ob)
        return out

    me = bpy.data.meshes.new("tmp")
    bm.to_mesh(me)
    bm.free()
    me = evaluated(me, [("REMESH", dict(mode="VOXEL", voxel_size=voxel)), ("SMOOTH", dict(factor=.5, iterations=smooth))])
    if floor:
        for v in me.vertices:
            v.co.z = max(v.co.z, 0)
    n = sum(len(p.vertices) - 2 for p in me.polygons)
    me = evaluated(me, [("DECIMATE", dict(ratio=tris / n))])
    return [v.co.copy() for v in me.vertices], [tuple(p.vertices) for p in me.polygons]


def add_mesh(mb, v, faces, mat, region):
    """region(重心) が変わる辺をシームにして追加する"""
    base, side = len(mb.v), {}
    mb.v.extend(v)
    for q in faces:
        mb.face([base + i for i in q], mat)
        r = region(sum((v[i] for i in q), Vector()) / len(q))
        for a, b in zip(q, q[1:] + q[:1]):
            side.setdefault((min(a, b), max(a, b)), set()).add(r)
    for (a, b), s in side.items():
        if len(s) > 1:
            mb.seam(base + a, base + b)


def tube(mb, P, N, rad, mat, flat=.6, seg=6):
    rings = []
    for i, p in enumerate(P):
        d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        b, r = N[i].cross(d).normalized(), rad(i / (len(P) - 1))
        rings.append([p + b * (math.cos(a) * r) + N[i] * (math.sin(a) * r * flat)
                      for a in (2 * math.pi * j / seg for j in range(seg))])
    mb.loft(rings, P[0], P[-1], mat)


# ---------------------------------------------------------------- body
EYE_X, EYE_Z, EYE_R, EYE_SINK = 1.49, 8.16, .62, .34


def eye_center(s):
    return surf(s * EYE_X, EYE_Z, -EYE_SINK)


def trunk():
    bm = bmesh.new()
    zs = PROF[:, 0]
    n, prev = 64, None
    lo, hi = bm.verts.new((0, PROF[0, 2], zs[0])), bm.verts.new((0, PROF[-1, 2], zs[-1]))
    for z in zs[2:-2]:
        w, c, d = section(z)
        ring = []
        for i in range(n):
            a = 2 * math.pi * i / n
            k = (abs(math.sin(a)) ** SQ + abs(math.cos(a)) ** SQ) ** (-1 / SQ)
            ring.append(bm.verts.new((w * k * math.sin(a), c - d * k * math.cos(a), z)))
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((prev[i], prev[j], ring[j], ring[i]) if prev else (lo, ring[j], ring[i]))
        prev = ring
    for i in range(n):
        bm.faces.new((prev[i], prev[(i + 1) % n], hi))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for s in (1, -1):
        chain(bm, [(s * 1.18, .05, 2.05), (s * 1.10, .08, 1.36)], [.86, .50], 8)  # もも
        for i in range(7):  # ももの裾の羽毛
            a = 2 * math.pi * i / 7 + .3
            add_blob(bm, (s * 1.10 + .30 * math.cos(a), .08 + .30 * math.sin(a), 1.08), (.17, .17, .20))
        chain(bm, [(s * 2.36, -.15, 7.95), (s * 2.72, .25, 7.60), (s * 2.95, .68, 6.98)], [.31, .29, .13], 14)  # 頬の羽
        chain(bm, [(s * 2.40, -.25, 7.25), (s * 2.68, .05, 6.90), (s * 2.80, .38, 6.32)], [.31, .28, .13], 14)
        chain(bm, [(s * .20, 1.75, 2.65), (s * .50, 2.45, 2.45), (s * .64, 2.96, 1.96)], [.42, .40, .22], 14)  # 尾羽
    chain(bm, [(0, 1.75, 2.75), (0, 2.5, 2.5), (0, 3.10, 1.90)], [.46, .42, .25], 14)
    return fuse(bm, BODY_TRIS, .05, 11)


# 先端(x, y, z)・中間のふくらみ(x, y, z)・半幅。y=None は頭の表面に沿わせる
CREST = [((-.87, -.35, 11.42), (-.10, -.25, 11.10), .36), ((.55, .25, 11.18), (.52, .10, 10.75), .22),
         ((1.50, .60, 10.62), (.98, .35, 10.62), .21), ((1.48, .75, 10.14), (1.00, .45, 10.33), .16),
         ((-1.90, -.75, 10.56), (-1.10, -.55, 10.10), .32), ((-1.03, .10, 10.80), (-.55, .0, 10.72), .20),
         ((-1.43, None, 9.70), (-.72, None, 10.28), .30), ((-.48, None, 9.34), (-.12, None, 10.22), .32),
         ((.42, None, 9.62), (.45, None, 10.20), .25)]
CREST_ROOT = Vector((.28, -.35, 10.20))


def build_crest(mb):
    seg, n = 8, 7
    for tip, mid, w in CREST:
        drape = tip[1] is None
        if drape:
            tip = (tip[0], front(tip[0], tip[2]) - .20, tip[2])
            mid = (mid[0], front(mid[0] * .8, 9.95) - .30, mid[2])
        A, B, C = CREST_ROOT, Vector(mid), Vector(tip)
        rings = []
        for i in range(n):
            t = (i / (n - 1)) ** .85 * .97
            p = A * (1 - t) ** 2 + B * (2 * t * (1 - t)) + C * t * t
            d = ((B - A) * (1 - t) + (C - B) * t).normalized()
            up = Vector((0, -.6, .8)) if drape else Vector((0, -1, .15))  # 平たい面の向き
            u = up.cross(d).normalized()
            v = d.cross(u)
            r = w * (1.42 if drape else 1.32) * (.55 + .45 * math.sin(math.pi * min(1, t / .9) ** .9)) * min(1, (1.03 - t) / .36) ** .55
            rings.append([p + u * (r * math.cos(a)) + v * (r * .72 * math.sin(a))
                          for a in (2 * math.pi * j / seg for j in range(seg))])
        mb.loft(rings, A, C, "crest", (0, 4))


def build_body():
    mb = MB()
    v, f = trunk()
    add_mesh(mb, v, f, "blue", lambda c: (c.y < -.05, c.z > 5.4))
    build_crest(mb)
    for s in (1, -1):
        n = normal(s * EYE_X, EYE_Z)
        cap(mb, eye_center(s), n, EYE_R, math.radians(80), 4, 24, "eye")
        u = Vector((0, 0, 1)).cross(n).normalized()  # 下まぶたのふち
        w = n.cross(u)
        a = [math.radians(d) for d in np.linspace(-165, -15, 13)]
        P = [eye_center(s) + n * (EYE_SINK - .07) + (u * math.cos(b) + w * math.sin(b)) * .565 for b in a]
        tube(mb, P, [n] * len(P), lambda t: .02 + .085 * math.sin(math.pi * t) ** .7, "bag", .8)
    return mb


# ---------------------------------------------------------------- beak
BEAK_O = (0.0, 6.28)  # 口の中央（上くちばしの先端の真下）
BEAK_HALF = [(0, 8.30), (.30, 8.24), (.55, 8.00), (.75, 7.66), (1.0, 7.37), (1.35, 7.16), (1.65, 7.02), (1.83, 6.82),
             (1.80, 6.58), (1.55, 6.34), (1.15, 6.11), (.60, 5.90), (0, 5.83)]
MOUTH = [(0, 6.28), (.20, 6.37), (.42, 6.46), (.70, 6.50), (1.10, 6.52), (1.42, 6.61), (1.66, 6.78), (1.83, 6.90)]
TIP_Y = -3.97


def build_beak():
    """正面から見た輪郭を口の中央から放射状に分割し、口の線に沿うよう曲げた高さ場"""
    mb = MB()
    half = _spline(BEAK_HALF, 12)
    d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(half, axis=0).T))])
    corner = d[np.argmin(np.hypot(half[:, 0] - MOUTH[-1][0], half[:, 1] - MOUTH[-1][1]))]
    ts = np.concatenate([np.linspace(0, corner, 14), np.linspace(corner, d[-1], 11)[1:]])
    M = 13  # 口の列
    right = [(float(np.interp(t, d, half[:, 0])), float(np.interp(t, d, half[:, 1]))) for t in ts]
    # 口の列の上下に、溝の縁になる列を足す
    cols = [(p, 0.0, 1) for p in right[:M]] + [(right[M], .030, 1), (right[M], 0.0, 0), (right[M], -.030, -1)] + \
           [(p, 0.0, -1) for p in right[M + 1:]]
    idx = list(range(len(cols)))
    ring_cols = [(1, i) for i in idx] + [(-1, i) for i in reversed(idx[1:-1])]
    top_n, m0, m1 = M, M, M + 2
    mx, mz = zip(*MOUTH)

    def bend(x):  # 口の線と、中央→口角の直線との差
        return float(np.interp(x, mx, mz)) - (BEAK_O[1] + (mz[-1] - BEAK_O[1]) * x / mx[-1])

    def point(s, i, rho):
        (ox, oz), dz, kind = cols[i]
        x = ox * rho
        z = BEAK_O[1] + (oz - BEAK_O[1]) * rho
        away = 0 if m0 <= i <= m1 else (m0 - i if i < m0 else i - m1)
        z += bend(min(x, mx[-1])) * math.exp(-(away / 3.2) ** 2) if i not in (0, len(cols) - 1) else 0
        z += dz * min(1, rho / .42) * (1 if rho < .9 else max(0, (1 - rho) / .1))
        base = front(ox, oz) - .15
        up = max(0.0, (oz - BEAK_O[1]) / math.hypot(ox, oz - BEAK_O[1]))
        down = max(0.0, -(oz - BEAK_O[1]) / math.hypot(ox, oz - BEAK_O[1]))
        p, e = .86 + .50 * up ** 2 + .60 * down, .20
        g = ((math.hypot(rho, e) - e) / (math.hypot(1, e) - e)) ** p
        y0 = TIP_Y + (0 if kind > 0 else .08 if kind == 0 else .16) * min(1, rho / .2 + .25)
        y = y0 + (base - y0) * g
        if kind == 0:  # 口の溝
            y += .13 * min(1, (1 - rho) / .12, rho / .2)
        return Vector((s * x, y, z))

    rhos = [.07, .13, .21, .33, .47, .61, .75, .87, .95]
    rings = [[point(s, i, r) for s, i in ring_cols] for r in rhos]
    for scale, dy in ((1.0, .09), (1.0, .40)):  # 縁を丸めて頭の中へ埋める
        rings.append([Vector((s * cols[i][0][0] * scale, front(*cols[i][0]) - .15 + dy,
                              cols[i][0][1] + cols[i][1] * .5)) for s, i in ring_cols])
    ids = [mb.ring(r) for r in rings]
    n = len(ring_cols)

    def mat(k, j):
        a, b = ring_cols[j][1], ring_cols[(j + 1) % n][1]
        return "lip" if m0 <= min(a, b) and max(a, b) <= m1 and k < len(rhos) - 1 else "beak"

    for k in range(len(ids) - 1):
        for j in range(n):
            jj = (j + 1) % n
            mb.face((ids[k][j], ids[k][jj], ids[k + 1][jj], ids[k + 1][j]), mat(k, j))
    c = mb.add((0, TIP_Y + .03, BEAK_O[1]))
    for j in range(n):
        mb.face((ids[0][j], ids[0][(j + 1) % n], c), mat(0, j))
    mb.fan(ids[-1], (0, front(0, 7.0) + .45, 6.9), "beak")
    mb.seam_ring(ids[-1])
    return mb


# ---------------------------------------------------------------- scarf
SCARF_W, SCARF_F, SCARF_B = 2.34, -2.17, 1.66


def build_scarf():
    mb = MB()
    n = 44
    sec = [(-.16, .40), (.04, .53), (.21, .42), (.29, .20), (.235, .0), (.29, -.22), (.20, -.45), (.03, -.54), (-.16, -.40)]
    cy, hd = (SCARF_F + SCARF_B) / 2, (SCARF_B - SCARF_F) / 2
    rings = []
    for i in range(n):
        a = 2 * math.pi * i / n
        d = Vector((math.sin(a), -math.cos(a), 0))
        zc = 5.38 - .42 * max(0, math.cos(a)) ** 1.2 + .14 * max(0, -math.cos(a))
        wob = .035 * math.sin(5 * a + .6)  # 布のたわみ
        c = Vector((SCARF_W * d.x, cy + hd * d.y, zc))
        rings.append([c + d * (o * (1 + wob * 3) + (wob * .8 if o > 0 else 0)) + Vector((0, 0, h * (1 + wob))) for o, h in sec])
    ids = [mb.ring(r) for r in rings]
    for i in range(n):
        mb.bridge(ids[i], ids[(i + 1) % n], "scarf", (0,))
    mb.seam_ring(ids[n // 2])

    # 垂れる端（キャラの左 = 画面右）
    P = _spline([(1.08, -1.72, 5.36), (1.10, -2.02, 5.62), (1.15, -2.36, 5.46), (1.24, -2.43, 4.95), (1.34, -2.37, 4.35),
                 (1.45, -2.29, 3.65), (1.54, -2.22, 3.08)], 2)
    P = [Vector(p) for p in P]
    side = Vector((math.cos(math.radians(22)), math.sin(math.radians(22)), 0))
    rings = []
    for i, p in enumerate(P):
        d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        u = (side - d * side.dot(d)).normalized()
        v = d.cross(u)
        k = .84 + .16 * min(1, i / 4)
        rings.append([p + u * (a * k) + v * b for a, b in stadium(.60, .15, .13, 2)])
        if i == len(P) - 1:
            for sc, dd in ((.96, .08), (.80, .12)):
                rings.append([p + d * dd + u * (a * sc) + v * (b * sc * sc) for a, b in stadium(.60, .15, .13, 2)])
            end = p + d * .12
    mb.loft(rings, P[0], end, "scarf_end", (0, 6))
    return mb


# ---------------------------------------------------------------- eyes
def build_eyelid(s):
    mb = MB()
    c = eye_center(s)
    e, roll = math.radians(98), math.radians(8) * s  # 半目。目尻側を少し下げる
    u, v, w = basis((math.sin(roll), -math.cos(e), math.sin(e)))
    ro, ri, seg = EYE_R + .070, EYE_R + .035, 24
    prof = [(ro, a) for a in (18, 38, 58, 76)] + [(ro + .012, 86.5), (ro - .008, 91.5), (ri, 90), (ri, 50)]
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
    r = EYE_R + .016
    cap(mb, eye_center(s), (s * .06, -1, 0), r, math.asin(.275 / r), 3, 20, "pupil")
    return mb


# ---------------------------------------------------------------- wings
WING_O = Vector((2.02, .22, 4.98))  # 肩
WING_D = Vector((2.36, .12, -2.26)).normalized()
WING_N = Vector((0, 1, 0)).cross(WING_D).normalized()  # 外側（上面）
if WING_N.z < 0:
    WING_N = -WING_N
WING_Y = WING_N.cross(WING_D).normalized()
if WING_Y.y < 0:
    WING_Y = -WING_Y

_R = Matrix.Rotation(math.radians(24), 3, WING_D)  # 上面を少し正面へ向ける
if (_R @ WING_N).y > WING_N.y:
    _R = _R.transposed()
WING_Y, WING_N = _R @ WING_Y, _R @ WING_N


def build_wing():
    """局所座標 (長さ, 前後, 厚み) で組み立てる"""
    M = Matrix((WING_D, WING_Y, WING_N)).transposed()
    at = lambda l, y, n: WING_O + WING_D * l + WING_Y * y + WING_N * n
    bm = bmesh.new()
    chain(bm, [at(.0, .0, 0), at(1.0, .12, .06), at(1.95, .28, 0)], [(.5, .55, .46), (.6, .82, .40), (.5, .92, .24)], 14, M)
    for y0, y1, l, n1 in ((-.30, -.40, 2.58, -.08), (.27, .30, 3.02, .02), (.80, .94, 2.72, -.04)):  # 風切羽
        chain(bm, [at(1.4, y0, 0), at(2.2, (y0 + y1) / 2, .02), at(l, y1, n1)],
              [(.4, .40, .25), (.42, .43, .25), (.27, .27, .18)], 14, M)
    for y0, y1, l in ((-.28, -.38, 1.52), (.22, .27, 1.68), (.70, .86, 1.55)):  # 上に重なる雨覆
        chain(bm, [at(.8, y0, .08), at(1.2, y1, .22), at(l, y1, .20)], [(.3, .36, .20), (.3, .36, .20), (.18, .20, .13)], 10, M)
    mb = MB()
    v, f = fuse(bm, WING_TRIS, .04, 2)
    add_mesh(mb, v, f, "wing", lambda c: (c - WING_O).dot(WING_N) > 0)
    return mb


# ---------------------------------------------------------------- feet
def build_foot():
    bm = bmesh.new()
    a = Vector((1.10, .10, 0))
    up = Vector((0, 0, 1))
    chain(bm, [a + up * 1.30, a + up * .42], [.265, .285], 10)
    tips = [Vector((.90, -1.08, .17)), Vector((1.62, -1.10, .17)), Vector((2.22, -.42, .17))]
    root = a + up * .36
    for t in tips:
        k = root.lerp(t, .5) + up * .10
        chain(bm, [root, k, t], [.30, .24, .19], 12)
        add_blob(bm, root.lerp(t, .93) + up * .03, (.225, .225, .20))  # 指先のふくらみ
    chain(bm, [root, a + Vector((-.10, .45, .30)), a + Vector((-.16, .76, .17))], [.26, .21, .17], 10)
    for p, q in ((tips[0], tips[1]), (tips[1], tips[2])):  # 水かき
        for i in range(1, 6):
            for j in range(1, 5):
                c = root.lerp(p.lerp(q, i / 6), j / 4 * (.80 - .12 * math.sin(math.pi * i / 6)))
                add_blob(bm, (c.x, c.y, .10 + .10 * (1 - j / 4)), (.18, .18, .13))
    mb = MB()
    v, f = fuse(bm, FOOT_TRIS, .035, 2, floor=True)
    add_mesh(mb, v, f, "foot", lambda c: (c.z < .012, c.y < a.y if c.z > .012 else None))
    return mb


# ---------------------------------------------------------------- paint
def source_material(name):
    """ツミロボの source_material（色むら・AO・粗さ）の基本色に、トボドリ固有の塗り分けを差し込む"""
    mat, d = T.source_material(name)
    nt = d["nt"]
    N, L = nt.nodes.new, nt.links.new
    base = next(n for n in nt.nodes if n.type == "RGB")
    users = [k.to_socket for k in base.outputs[0].links]

    def put(sock, val):
        if hasattr(val, "links"):
            L(val, sock)
        else:
            sock.default_value = val

    def mix(a, hexc, f):
        n = N("ShaderNodeMix")
        n.data_type = "RGBA"
        for i, val in ((0, f), (6, a), (7, (*hex_lin(hexc), 1))):
            put(n.inputs[i], val)
        return n.outputs[2]

    def ramp(src, lo, hi, a, b):
        n = N("ShaderNodeMapRange")
        n.interpolation_type = "SMOOTHERSTEP"
        for i, x in enumerate((src, lo, hi, a, b)):
            put(n.inputs[i], x)
        return n.outputs[0]

    def F(op, a, b=0.0, c=0.0):
        n = N("ShaderNodeMath")
        n.operation = op
        for i, x in enumerate((a, b, c)):
            put(n.inputs[i], x)
        return n.outputs[0]

    sep = N("ShaderNodeSeparateXYZ")
    L(next(n for n in nt.nodes if n.type == "NEW_GEOMETRY").outputs["Position"], sep.inputs[0])
    x, y, z = (F("DIVIDE", sep.outputs[i], S) for i in range(3))
    ax = F("ABSOLUTE", x)

    def dist(p, r=(1, 1, 1)):
        q = [F("POWER", F("ABSOLUTE", F("DIVIDE", F("SUBTRACT", c, o), k)), 2) for c, o, k in zip((ax, y, z), p, r)]
        return F("SQRT", F("ADD", F("ADD", q[0], q[1]), q[2]))

    c = base.outputs[0]
    if name == "blue":
        # お腹：縁は羽毛のぎざぎざ（両脇だけ）
        saw = F("FRACT", F("ADD", F("MULTIPLY", z, 1.55), F("MULTIPLY", F("SIGN", x), .17)))
        fray = F("MULTIPLY", F("POWER", saw, 2.0), ramp(ax, .8, 1.5, 0, .05))
        r = F("SQRT", F("ADD", F("POWER", F("DIVIDE", ax, 1.93), 2),
                        F("POWER", F("ABSOLUTE", F("DIVIDE", F("SUBTRACT", z, 3.38), 1.80)), 2)))
        belly = F("MULTIPLY", ramp(F("ADD", r, fray), .992, 1.008, 1, 0),
                  F("MULTIPLY", F("LESS_THAN", y, -.4), F("LESS_THAN", z, 5.4)))
        c = mix(c, CREAM, belly)
        cx, cz = CHEEK
        c = mix(c, "F0A08F", ramp(dist((cx, front(cx, cz), cz)), .06, .72, .88, 0))
        e = eye_center(1)
        c = mix(c, "A3A4D6", F("MULTIPLY", ramp(dist(e), .60, .92, .65, 0), ramp(z, EYE_Z - .25, EYE_Z + .15, 1, 0)))  # 目のまわりの影色
    elif name == "beak":  # 鼻の穴（内側上がりのしずく形）
        t = F("ADD", F("SUBTRACT", ax, .42), F("MULTIPLY", F("SUBTRACT", z, 7.72), .35))
        hole = F("SQRT", F("ADD", F("POWER", F("ABSOLUTE", F("DIVIDE", t, .062)), 2),
                           F("POWER", F("ABSOLUTE", F("DIVIDE", F("SUBTRACT", z, 7.72), .125)), 2)))
        c = mix(c, "B9564F", ramp(hole, .75, 1.1, 1, 0))
    elif name == "scarf":
        a = F("ARCTAN2", F("DIVIDE", x, SCARF_W), F("DIVIDE", F("SUBTRACT", (SCARF_F + SCARF_B) / 2, y), (SCARF_B - SCARF_F) / 2))
        w = F("MULTIPLY", F("SINE", F("ADD", F("MULTIPLY", z, 5), F("MULTIPLY", a, 3))), .03)
        k = F("FRACT", F("ADD", F("ADD", F("MULTIPLY", a, STRIPES / 4 / math.pi), w), 20.25))
        c = mix(c, CREAM, F("GREATER_THAN", k, .5))
    elif name == "scarf_end":
        zz = F("ADD", z, F("MULTIPLY", F("SUBTRACT", x, 1.35), -.12))
        band = F("MULTIPLY", F("GREATER_THAN", zz, 3.68), F("LESS_THAN", zz, 4.20))
        c = mix(c, CREAM, F("MAXIMUM", band, F("GREATER_THAN", zz, 5.38)))
    for sock in users:
        put(sock, c)
    return mat, d


def fix_normals(me):
    """深い谷で平均法線が面の裏側へ倒れたコーナーだけ、面の法線に置き換える"""
    nor, bad = [c.vector.copy() for c in me.corner_normals], 0
    for p in me.polygons:
        for li in p.loop_indices:
            if nor[li].dot(p.normal) < .02:
                nor[li], bad = p.normal.copy(), bad + 1
    if bad:
        me.normals_split_custom_set(nor)
        print("FIX_NORMALS", me.name, bad)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    root = bpy.data.objects.new("Root", None)
    bpy.context.scene.collection.objects.link(root)
    srcs = [source_material(n) for n in MATS]
    src_mats = [m for m, _ in srcs]

    wing, foot = build_wing(), build_foot()
    parts = [("Body", build_body(), (0, 0, 1.30)), ("Beak", build_beak(), (0, front(0, 6.9), 6.9)),
             ("Scarf", build_scarf(), (0, (SCARF_F + SCARF_B) / 2, 5.38))]
    for side, s in (("L", 1), ("R", -1)):
        parts += [
            (f"Eyelid_{side}", build_eyelid(s), eye_center(s)),
            (f"Pupil_{side}", build_pupil(s), eye_center(s)),
            (f"Wing_{side}", wing if s > 0 else wing.mirrored(), (s * WING_O.x, WING_O.y, WING_O.z)),
            (f"Foot_{side}", foot if s > 0 else foot.mirrored(), (s * 1.10, .10, 1.20)),
        ]
    obs = [T.make_object(n, mb, p, root, src_mats) for n, mb, p in parts]
    for o in obs:
        o.data.uv_layers.new(name="UVMap")
        print("PART", o.name, len(o.data.polygons))
    print("TOTAL_TRIS", sum(len(o.data.polygons) for o in obs))

    T.select(obs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=0.004)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, margin=0.006)
    bpy.ops.object.mode_set(mode="OBJECT")

    color = bpy.data.images.new("tobo_color", T.ATLAS, T.ATLAS)
    orm = bpy.data.images.new("tobo_orm", T.ATLAS, T.ATLAS)
    orm.colorspace_settings.name = "Non-Color"
    T.bake(obs, srcs, "color", color)
    T.bake(obs, srcs, "orm", orm)

    grain = T.grain_normal()
    grain.name = "tobo_grain_n"
    mat = T.final_material(color, orm, grain)
    mat.name = "Tobo_Clay"
    for o in obs:
        o.data.materials.clear()
        o.data.materials.append(mat)
        o.data.polygons.foreach_set("material_index", [0] * len(o.data.polygons))
        T.select([o])
        w = o.modifiers.new("wn", "WEIGHTED_NORMAL")
        w.weight, w.keep_sharp = 50, True
        bpy.ops.object.modifier_apply(modifier="wn")
        fix_normals(o.data)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    T.select([root] + obs)
    bpy.ops.export_scene.gltf(  # 設定はツミロボと同じ
        filepath=OUT, export_format="GLB", use_selection=True, export_yup=True, export_apply=False,
        export_animations=False, export_image_format="JPEG", export_image_quality=88,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14, export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12)
    print("WROTE", OUT, os.path.getsize(OUT))


if __name__ == "__main__":
    main()
