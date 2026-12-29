"""ホシノコ GLB 生成（Blender 5.3.1 / headless・再現可能）

blender.exe --background --factory-startup --python blender/chars/build_hoshinoko.py

- 単位・座標系・ベイク・最終マテリアルはツミロボと共通（build_tsumirobo.py の関数をそのまま使う）
- 造形は hoshinoko3.jpeg（横2576px表示）を実測した「1u = 100px」で記述し、最後に S 倍して 1unit=1m にする
- 星の厚みは、輪郭内で Poisson 方程式を解いた「膨らみ」から決める（腕先は丸棒、中央は厚いレンズ状）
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
from build_tsumirobo import MB, basis, cap, circle, hex_lin, revolve, stadium  # noqa: E402

OUT = os.path.join(T.ROOT_DIR, "assets_web", "chars", "hoshinoko.glb")
S = 1.6 / 11.06  # 王冠込みの全高 約1.6m（ツミロボと同じ）
ARM_TRIS = 760

#        name: (sRGB hex, roughness, metallic)
MATS = {
    "skin": ("F8E68C", 0.60, 0.0),
    "limb": ("F8E488", 0.60, 0.0),
    "lid": ("F8DC86", 0.62, 0.0),
    "eye": ("F8F6F1", 0.45, 0.0),
    "pupil": ("121212", 0.38, 0.0),
    "mouth": ("4E2318", 0.60, 0.0),
    "gold": ("DDB65C", 0.42, 0.55),
    "tape": ("E6C3A0", 0.78, 0.0),
    "gauze": ("F0D8B8", 0.82, 0.0),
    "sock_L": ("9CC5EA", 0.80, 0.0),  # キャラの左 = 画面右: 水色
    "sock_R": ("F2948A", 0.80, 0.0),  # 画面左: コーラル
}
T.S = S
T.MATS.clear()
T.MATS.update(MATS)
T.MAT_IDS[:] = list(MATS)

SOCK_CREAM = "F2E8D8"
LAVENDER, PALE = "CBB8E4", "F0DFB4"
TIPS = [(0, 9.95), (4.25, 6.95), (-4.25, 6.95), (2.72, 1.75), (-2.72, 1.75)]  # (x, z)
CHEEKS = [(-1.88, 5.30), (1.90, 5.30)]

# ---------------------------------------------------------------- body surface
CZ = 5.0  # 極座標の中心
HALF = [(0, 10.08), (.36, 9.97), (.66, 9.68), (1.05, 9.03), (1.34, 8.50), (1.69, 8.10), (2.29, 7.91), (3.19, 7.73),
        (3.89, 7.50), (4.24, 7.18), (4.34, 6.85), (4.19, 6.43), (3.69, 5.83), (3.19, 5.27), (2.95, 4.90),
        (2.87, 4.38), (2.89, 3.68), (2.97, 2.88), (3.01, 2.28), (2.89, 1.83), (2.49, 1.60), (2.09, 1.66),
        (1.59, 1.88), (1.09, 2.13), (.59, 2.39), (0, 2.48)]
NT, NR = 240, 40  # 膨らみ計算用の分割


def resample(p, w, n):
    """閉曲線 p を、重み w x 弧長が等間隔になる n 点へ"""
    q = np.vstack([p, p[:1]])
    ww = np.append(w, w[0])
    d = np.hypot(*np.diff(q, axis=0).T) * (ww[1:] + ww[:-1]) / 2
    s = np.concatenate([[0], np.cumsum(d)])
    t = np.linspace(0, s[-1], n, endpoint=False)
    return np.stack([np.interp(t, s, q[:, k]) for k in (0, 1)], 1)


def smooth_outline():
    pts = np.array(HALF + [(-x, z) for x, z in HALF[-2:0:-1]], float)
    out = []
    n = len(pts)
    for i in range(n):  # Catmull-Rom
        a, b, c, d = (pts[(i + k) % n] for k in (-1, 0, 1, 2))
        for t in np.arange(0, 1, 1 / 24):
            out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    p = resample(np.array(out), np.ones(len(out)), 1440)
    f = np.fft.fftfreq(1440) * 1440
    step = np.hypot(*(p[1] - p[0]))
    g = np.exp(-.5 * (2 * math.pi * f / 1440 * (.13 / step)) ** 2)  # σ=0.13u で手測りの凹凸を均す
    return np.stack([np.fft.ifft(np.fft.fft(p[:, k]) * g).real for k in (0, 1)], 1)


OUTLINE = smooth_outline()


def inflate():
    """-∇²u = 1（輪郭上で u=0）を極座標三角メッシュの FEM + CG で解く"""
    P = resample(OUTLINE, np.ones(len(OUTLINE)), NT)
    c = np.array([0, CZ])
    xy = np.vstack([c[None]] + [c + (P - c) * k / NR for k in range(1, NR + 1)])
    j = np.arange(NT)
    j1 = (j + 1) % NT
    tri = [np.stack([np.zeros(NT, int), 1 + j, 1 + j1], 1)]
    for k in range(NR - 1):
        a, b = 1 + k * NT, 1 + (k + 1) * NT
        tri += [np.stack([a + j, b + j, b + j1], 1), np.stack([a + j, b + j1, a + j1], 1)]
    tri = np.vstack(tri)
    p = xy[tri]
    e = np.roll(p, -1, 1) - np.roll(p, -2, 1)
    area = np.abs(e[:, 0, 0] * e[:, 1, 1] - e[:, 0, 1] * e[:, 1, 0]) / 2
    K = np.einsum("tik,tjk->tij", e, e) / (4 * area)[:, None, None]
    n = len(xy)
    free = np.arange(n) < n - NT
    flat = tri.ravel()

    def mul(x):
        return np.bincount(flat, np.einsum("tij,tj->ti", K, x[tri]).ravel(), n) * free

    r = np.bincount(flat, np.repeat(area / 3, 3), n) * free
    diag = np.bincount(flat, np.einsum("tii->ti", K).ravel(), n)
    u, z = np.zeros(n), r / diag
    d, rz = z.copy(), r @ z
    for _ in range(2000):
        q = mul(d)
        al = rz / (d @ q)
        u += al * d
        r -= al * q
        z = r / diag
        rz, old = r @ z, rz
        if rz < 1e-14:
            break
        d = z + d * rz / old
    return P, np.vstack([np.full(NT, u[0]), u[1:].reshape(NR, NT)])


OUT_P, FIELD = inflate()
_ang = np.unwrap(np.arctan2(OUT_P[:, 0], OUT_P[:, 1] - CZ))  # 頭頂=0, +X 側へ増加
_ang -= 2 * math.pi * round(_ang[0] / (2 * math.pi))
_ANG = np.concatenate([_ang - 2 * math.pi, _ang, _ang + 2 * math.pi])


def thick(x, z):
    """星の半厚 h(x,z)。輪郭外は 0"""
    i = float(np.interp(math.atan2(x, z - CZ), _ANG, np.arange(3 * NT)))
    i0, fi = int(i) % NT, i % 1
    i1 = (i0 + 1) % NT
    edge = OUT_P[i0] * (1 - fi) + OUT_P[i1] * fi
    r = min(1.0, math.hypot(x, z - CZ) / math.hypot(edge[0], edge[1] - CZ)) * NR
    k = min(int(r), NR - 1)
    fr = r - k
    u = ((FIELD[k, i0] * (1 - fi) + FIELD[k, i1] * fi) * (1 - fr)
         + (FIELD[k + 1, i0] * (1 - fi) + FIELD[k + 1, i1] * fi) * fr)
    h = math.sqrt(max(0.0, 2 * u))
    h *= (1 + (h / 2.6) ** 4) ** -.25  # 中央だけ少し平らに
    t = max(0.0, min(1.0, (z - 7.8) / 1.5))
    return h * (1 + .14 * t * t * (3 - 2 * t))  # 王冠の下は丸い断面へ


def grad(x, z, e=.06):
    return (thick(x + e, z) - thick(x - e, z)) / (2 * e), (thick(x, z + e) - thick(x, z - e)) / (2 * e)


def surf(x, z, off=0.0):
    p = Vector((x, -thick(x, z), z))
    return p + normal(x, z) * off if off else p


def normal(x, z):
    hx, hz = grad(x, z)
    return Vector((-hx, -1, -hz)).normalized()


def drop(p, d, off):
    """点 p を方向 d に沿って体表（前面）へ寄せ、off だけ浮かせる"""
    p = Vector(p)
    for _ in range(12):
        hx, hz = grad(p.x, p.z)
        g = -p.y - thick(p.x, p.z)
        p -= d * (g / Vector((-hx, -1, -hz)).dot(d))
    return p + normal(p.x, p.z) * off


def pad(mb, x, z, deg, outline, profile, mat):
    c, n = surf(x, z), normal(x, z)
    u = Vector((math.cos(math.radians(deg)), 0, math.sin(math.radians(deg))))
    u = (u - n * u.dot(n)).normalized()
    v = n.cross(u)
    rings = [[drop(c + (u * a + v * b) * s, n, h) for a, b in outline] for s, h in profile]
    mb.loft(rings, drop(c, n, profile[0][1]), drop(c, n, profile[-1][1]), mat)


def tube(mb, pts, rad, mat, off=0.0, flat=.7, seg=6):
    """体表に沿う紐（口・目の下のたるみ）。pts=[(x,z)]、rad(t)=半径"""
    P = [surf(x, z, off) for x, z in pts]
    rings = []
    for i, p in enumerate(P):
        d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        n = normal(*pts[i])
        b, r = n.cross(d).normalized(), rad(i / (len(P) - 1))
        rings.append([p + b * (math.cos(a) * r) + n * (math.sin(a) * r * flat)
                      for a in (2 * math.pi * j / seg for j in range(seg))])
    mb.loft(rings, P[0], P[-1], mat)


EYE_X, EYE_Z, EYE_R, EYE_SINK = 1.33, 6.20, 0.68, 0.40
BAND = (1.72, 3.43, 36)  # 絆創膏 x, z, 角度


def eye_center(s):
    return surf(s * EYE_X, EYE_Z) - normal(s * EYE_X, EYE_Z) * EYE_SINK


def build_body():
    mb = MB()
    n, rows = 94, 9
    # 曲率の高い先端に頂点を寄せる
    t = np.roll(OUTLINE, -12, 0) - np.roll(OUTLINE, 12, 0)
    a = np.arctan2(t[:, 1], t[:, 0])
    k = np.abs((np.roll(a, -12) - np.roll(a, 12) + math.pi) % (2 * math.pi) - math.pi)
    P = resample(OUTLINE, 1 + 1.3 * k / k.max(), n)
    rim = mb.ring([(x, 0, z) for x, z in P])
    mb.seam_ring(rim)
    for side in (-1, 1):
        prev = rim
        for r in range(rows - 1, 0, -1):
            rho = math.sin(math.pi / 2 * r / rows)
            q = [(x * rho, CZ + (z - CZ) * rho) for x, z in P]
            cur = mb.ring([(x, side * thick(x, z), z) for x, z in q])
            mb.bridge(prev, cur, "skin", ())
            prev = cur
        mb.fan(prev, (0, side * thick(0, CZ), CZ), "skin")

    for s in (1, -1):
        cap(mb, eye_center(s), normal(s * EYE_X, EYE_Z), EYE_R, math.radians(80), 4, 24, "eye")
        bag = [math.radians(d) for d in np.linspace(-118, -38, 8)]  # 目頭側の下まぶた
        tube(mb, [(s * (EYE_X - .665 * math.cos(b)), EYE_Z + .665 * math.sin(b)) for b in bag],
             lambda t: .015 + .045 * math.sin(math.pi * t), "skin", 0, .5)

    # 口：片側だけ上がり、口角に小さな縦じわ
    line = lambda t: .040 * (max(.35, 1 - (2 * t - 1) ** 8)) ** .5
    tube(mb, [(-.37, 5.41), (-.24, 5.385), (-.10, 5.385), (.05, 5.405), (.20, 5.445), (.34, 5.505), (.50, 5.60)],
         line, "mouth", .002)
    tube(mb, [(.475, 5.70), (.485, 5.64), (.515, 5.565), (.56, 5.505), (.61, 5.455)], lambda t: line(t) * .85, "mouth", .006)

    x, z, deg = BAND
    pad(mb, x, z, deg, stadium(.90, .285, .27, 4), [(1, -.05), (1, .030), (.95, .052), (.5, .054)], "tape")
    pad(mb, x, z, deg, stadium(.30, .235, .05, 2), [(1, .02), (1, .075), (.9, .095)], "gauze")
    return mb


# ---------------------------------------------------------------- crown
CROWN_C = Vector((-.27, -.04, 9.41))
CROWN_AXIS = Vector((-math.sin(math.radians(20.5)), -math.sin(math.radians(2)), math.cos(math.radians(20.5)))).normalized()


def closed_loft(mb, rings, mat, cuts=(0,), seams=(0,)):
    ids = [mb.ring(r) for r in rings]
    for k in range(len(ids)):
        mb.bridge(ids[k], ids[(k + 1) % len(ids)], mat, cuts)
    for k in seams:
        mb.seam_ring(ids[k])


def build_crown():
    mb = MB()
    w = CROWN_AXIS
    f = Vector((0, -1, 0))
    f = (f - w * f.dot(w)).normalized()  # 正面の山の向き
    r_ = f.cross(w)

    def at(a, r, h):
        return CROWN_C + (f * math.cos(a) + r_ * math.sin(a)) * r + w * h

    n = 50
    ang = [2 * math.pi * i / n for i in range(n)]
    top = [.50 + .68 * abs(1 - 2 * ((i / 10) % 1)) ** 1.55 for i in range(n)]
    flare = lambda h: .94 + .15 * h
    th = .085
    sec = [lambda h: (flare(0), 0), lambda h: (flare(h * .55), h * .55), lambda h: (flare(h) - .012, h),
           lambda h: (flare(h) - th, h), lambda h: (flare(0) - th, 0)]
    closed_loft(mb, [[at(a, *fn(h)) for a, h in zip(ang, top)] for fn in sec], "gold", (5, 25), (0, 2, 3, 4))
    m = 30
    closed_loft(mb, [[at(2 * math.pi * i / m, .955 + .095 * math.cos(b), .03 + .085 * math.sin(b)) for i in range(m)]
                     for b in (2 * math.pi * j / 8 for j in range(8))], "gold", (0, 18), (3,))
    for i in range(5):
        a, R = 2 * math.pi * i / 5, .165
        prof = [(R * math.sin(math.radians(d)), -R * math.cos(math.radians(d))) for d in (28, 60, 90, 120, 152)]
        prof = [(R * .02, -R)] + prof + [(R * .02, R)]
        revolve(mb, at(a, flare(1.18) - th / 2, 1.18 + R * .72), w, prof[1:-1], 12, "gold")
        for v, sg in ((len(mb.v) - 2, -1), (len(mb.v) - 1, 1)):  # 上下の中心点を球面まで出す
            mb.v[v] = at(a, flare(1.18) - th / 2, 1.18 + R * .72) + w * (R * sg)
    return mb


# ---------------------------------------------------------------- eyes
def build_eyelid(s):
    mb = MB()
    c = eye_center(s)
    e, roll = math.radians(98), math.radians(6) * s  # 半目。目尻側を少し下げる
    u, v, w = basis((math.sin(roll), -math.cos(e), math.sin(e)))
    ro, ri, seg = .750, .715, 28
    prof = [(ro, a) for a in (18, 38, 58, 76)] + [(ro + .010, 86.5), (ro - .010, 91.5), (ri, 90), (ri, 50)]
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
    cap(mb, eye_center(s), (-s * .07, -1, .0), r, math.asin(.29 / r), 3, 20, "pupil")
    return mb


# ---------------------------------------------------------------- arms
ARM_Y = .05


def arm_mesh():
    """腕＋4本指をボクセル結合→平滑化→軽量化（u単位, +X側）"""
    bm = bmesh.new()

    def blob(c, r):
        m = Matrix.Translation(c) @ Matrix.Diagonal((*r, 1))
        bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1, matrix=m)

    P = [Vector((x, ARM_Y, z)) for x, z in ((2.40, 4.36), (3.20, 4.44), (3.72, 3.85), (3.92, 3.38))]
    for i in range(25):
        t = i / 24
        c = P[0] * (1 - t) ** 3 + P[1] * (3 * t * (1 - t) ** 2) + P[2] * (3 * t * t * (1 - t)) + P[3] * t ** 3
        r = .51 - .09 * t
        blob(c, (r, r * (1.10 + .16 * t), r))

    def finger(a, b, r0, r1):
        for i in range(9):
            t = i / 8
            r = r0 + (r1 - r0) * t
            blob(Vector(a).lerp(Vector(b), t), (r, r, r))

    for y0, y1, z in ((-.32, -.39, 2.74), (.0, .0, 2.67), (.32, .39, 2.74)):
        finger((3.96, ARM_Y + y0, 3.32), (4.06, ARM_Y + y1, z), .20, .185)
    finger((3.74, ARM_Y - .30, 3.30), (3.50, ARM_Y - .52, 3.03), .22, .19)
    me = bpy.data.meshes.new("tmp_arm")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("tmp_arm", me)
    bpy.context.scene.collection.objects.link(ob)
    m = ob.modifiers.new("r", "REMESH")
    m.mode, m.voxel_size = "VOXEL", .04
    m = ob.modifiers.new("s", "SMOOTH")
    m.factor, m.iterations = .5, 2
    n = sum(len(p.vertices) - 2 for p in ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.polygons)
    m = ob.modifiers.new("d", "DECIMATE")
    m.ratio = ARM_TRIS / n
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    v, f = [p.co.copy() for p in ev.vertices], [tuple(p.vertices) for p in ev.polygons]
    bpy.data.objects.remove(ob)
    return v, f


def build_arm():
    mb = MB()
    mb.v, faces = arm_mesh()
    side = {}
    for q in faces:
        mb.face(q, "limb")
        front = sum(mb.v[i].y for i in q) / len(q) < ARM_Y
        for a, b in zip(q, q[1:] + q[:1]):
            side.setdefault((min(a, b), max(a, b)), set()).add(front)
    for (a, b), s in side.items():
        if len(s) == 2:
            mb.seam(a, b)
    return mb


# ---------------------------------------------------------------- legs
LEG_X, LEG_Y, YAW = 1.0, .18, math.radians(23)
CUFF = 1.66


def build_leg(sock):
    mb = MB()
    revolve(mb, (LEG_X, LEG_Y, 0), (0, 0, 1), [(.50, 1.40), (.55, 1.62), (.545, 2.5), (.36, 2.92)], 16, "limb")

    def sdf(x, y, z):
        zz = max(z, .27)

        def ell(cy, r):
            return (math.sqrt((x / r[0]) ** 2 + ((y - cy) / r[1]) ** 2 + ((zz - .27) / r[2]) ** 2) - 1) * min(r)

        ds = [math.hypot(x, y) - .575, ell(-.86, (.70, .74, .60)), ell(-.42, (.64, .88, .72)), ell(.02, (.60, .66, .8))]
        k = 14
        return -math.log(sum(math.exp(-k * d) for d in ds)) / k

    seg, oy = 20, -.32

    def outline(z, off):
        pts = []
        for i in range(seg):
            a = 2 * math.pi * i / seg + math.pi / 2  # i=0 がかかと
            dx, dy = math.cos(a), math.sin(a)
            lo, hi = 0.0, 2.4
            for _ in range(30):
                m = (lo + hi) / 2
                lo, hi = (lo, m) if sdf(dx * m, oy + dy * m, z) > 0 else (m, hi)
            pts.append((dx * (lo + off), oy + dy * (lo + off)))
        return pts

    def place(x, y, z):
        return Vector((LEG_X + x * math.cos(YAW) - y * math.sin(YAW), LEG_Y + x * math.sin(YAW) + y * math.cos(YAW), z))

    rows = [(0, -.17), (.035, -.075), (.12, -.015), (.26, 0), (.44, 0), (.62, 0), (.76, 0), (.88, 0),
            (1.02, 0), (1.35, 0), (1.385, .035), (1.48, .045), (1.61, .04), (CUFF, .0), (1.645, -.05),
            (1.48, -.07)]
    rings = [[place(x, y, z) for x, y in outline(z, off)] for z, off in rows]
    mb.loft(rings, place(0, -.4, 0), place(0, 0, 1.48), sock)
    return mb


# ---------------------------------------------------------------- bake materials
def source_material(name):
    """ツミロボの source_material と同じ仕上げ（色むら・AO・粗さ）に、ホシノコ固有の塗り分けを足したもの"""
    hexc, rough, metal = MATS[name]
    mat = bpy.data.materials.new("src_" + name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new

    def put(sock, val):
        if hasattr(val, "links"):
            L(val, sock)
        else:
            sock.default_value = val

    def mix(blend, a, b, f=1.0):
        n = N("ShaderNodeMix")
        n.data_type, n.blend_type = "RGBA", blend
        for i, val in ((0, f), (6, a), (7, b)):
            put(n.inputs[i], val)
        return n.outputs[2]

    def ramp(src, lo, hi, a, b):
        n = N("ShaderNodeMapRange")
        n.interpolation_type = "SMOOTHERSTEP"
        for i, x in enumerate((src, lo, hi, a, b)):
            put(n.inputs[i], x)
        return n.outputs[0]

    def M(op, a, b=0.0, c=0.0):
        n = N("ShaderNodeMath")
        n.operation = op
        for i, x in enumerate((a, b, c)):
            put(n.inputs[i], x)
        return n.outputs[0]

    def dot(vec, origin):
        """(位置 - origin)・vec を u 単位で返す"""
        n = N("ShaderNodeVectorMath")
        n.operation = "DOT_PRODUCT"
        L(pos, n.inputs[0])
        n.inputs[1].default_value = Vector(vec) / S
        return M("SUBTRACT", n.outputs["Value"], Vector(vec).dot(Vector(origin)))

    def dist(p, flat):
        """位置と p の距離(u)。flat=True なら正面投影"""
        n = N("ShaderNodeVectorMath")
        n.operation = "MULTIPLY"
        L(pos, n.inputs[0])
        n.inputs[1].default_value = (1 / S, 0 if flat else 1 / S, 1 / S)
        d = N("ShaderNodeVectorMath")
        d.operation = "DISTANCE"
        L(n.outputs[0], d.inputs[0])
        d.inputs[1].default_value = (p[0], 0 if flat else p[1], p[2])
        return d.outputs["Value"]

    rgb = lambda h: (*hex_lin(h), 1)
    pos = N("ShaderNodeNewGeometry").outputs["Position"]
    c = rgb(hexc)
    if name == "skin":
        d = dist((TIPS[0][0], 0, TIPS[0][1]), True)
        for x, z in TIPS[1:]:
            d = M("MINIMUM", d, dist((x, 0, z), True))
        c = mix("MIX", c, rgb(PALE), ramp(d, .95, 1.90, 1, 0))
        c = mix("MIX", c, rgb(LAVENDER), ramp(d, .40, 1.62, 1, 0))
        front = ramp(dot((0, 1, 0), (0, 0, 0)), -.9, -.2, 1, 0)
        for s in (1, -1):  # 目のまわりの赤み
            c = mix("MIX", c, rgb("F0A184"), ramp(dist(eye_center(s), False), .68, 1.00, .62, 0))
        for x, z in CHEEKS:
            c = mix("MIX", c, rgb("EE8468"), M("MULTIPLY", ramp(dist((x, 0, z), True), .05, .76, .70, 0), front))
    elif name == "tape":  # 通気孔
        x, z, deg = BAND
        n, o = normal(x, z), surf(x, z)
        u = Vector((math.cos(math.radians(deg)), 0, math.sin(math.radians(deg))))
        u = (u - n * u.dot(n)).normalized()
        a, b = dot(u, o), dot(n.cross(u), o)
        cell = lambda q: M("SUBTRACT", M("FRACT", M("ADD", M("DIVIDE", q, .125), 20.5)), .5)
        hole = M("LESS_THAN", M("SQRT", M("ADD", M("POWER", M("ABSOLUTE", cell(a)), 2), M("POWER", M("ABSOLUTE", cell(b)), 2))), .25)
        area = M("MULTIPLY", M("LESS_THAN", M("ABSOLUTE", b), .19), M("LESS_THAN", M("ABSOLUTE", a), .77))
        c = mix("MIX", c, rgb("BE9372"), M("MULTIPLY", hole, area))
    elif name.startswith("sock"):
        # 足先はつま先を中心とする同心の帯、足首は水平の帯（参照の靴下と同じ並び）
        s = 1 if name.endswith("L") else -1
        o = (s * LEG_X, LEG_Y, 0)
        y = dot((-s * math.sin(YAW), math.cos(YAW), 0), o)
        z = dot((0, 0, 1), o)
        ty, tz = M("ADD", y, 1.45), M("SUBTRACT", z, .20)
        r = M("SQRT", M("ADD", M("MULTIPLY", ty, ty), M("MULTIPLY", tz, tz)))
        window = lambda q, a, b: M("MULTIPLY", M("GREATER_THAN", q, a), M("LESS_THAN", q, b))
        foot = M("ADD", window(r, .70, .88), M("ADD", window(r, 1.12, 1.31), window(r, 1.56, 1.73)))
        ankle = M("ADD", window(z, .95, 1.09), window(z, 1.27, 1.41))
        cream = M("MAXIMUM", M("MULTIPLY", foot, M("LESS_THAN", z, .95)), ankle)
        c = mix("MIX", c, rgb(SOCK_CREAM), cream)
        knit = N("ShaderNodeTexNoise")  # 編み地のごく細かいむら
        knit.inputs["Scale"].default_value = 110
        L(pos, knit.inputs["Vector"])
        c = mix("MULTIPLY", c, mix("MIX", (.92, .91, .90, 1), (1, 1, 1, 1), ramp(knit.outputs[0], .3, .7, 0, 1)))

    # ここから下はツミロボと同じ仕上げ
    noise = N("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 9
    noise.inputs["Detail"].default_value = 3
    L(pos, noise.inputs["Vector"])
    c = mix("MULTIPLY", c, mix("MIX", (.975, .97, .965, 1), (1, 1, 1, 1), ramp(noise.outputs[0], .3, .7, 0, 1)))
    ao = N("ShaderNodeAmbientOcclusion")
    ao.samples, ao.only_local = 16, True
    ao.inputs["Distance"].default_value = .55 * S
    c = mix("MULTIPLY", c, mix("MIX", (.50, .40, .37, 1), (1, 1, 1, 1), ao.outputs["AO"]), .75)
    orm = N("ShaderNodeCombineColor")
    L(ao.outputs["AO"], orm.inputs[0])
    L(ramp(noise.outputs[0], .3, .7, rough - .04, rough + .05), orm.inputs[1])
    orm.inputs[2].default_value = metal
    em, out = N("ShaderNodeEmission"), N("ShaderNodeOutputMaterial")
    L(em.outputs[0], out.inputs[0])
    img = N("ShaderNodeTexImage")
    nt.nodes.active = img
    return mat, {"color": c, "orm": orm.outputs[0], "in": em.inputs[0], "img": img, "nt": nt}


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    srcs = [source_material(n) for n in MATS]
    src_mats = [m for m, _ in srcs]
    root = bpy.data.objects.new("Root", None)
    bpy.context.scene.collection.objects.link(root)
    print("BODY_HALF_DEPTH", round(max(thick(0, z / 10) for z in range(30, 95)), 3), "arm", round(thick(3.6, 6.9), 3),
          "neck", round(thick(-.1, 9.4), 3))

    arm = build_arm()
    parts = [("Body", build_body(), (0, 0, 2.48)), ("Crown", build_crown(), CROWN_C)]
    for side, s in (("L", 1), ("R", -1)):
        leg = build_leg("sock_" + side)
        parts += [
            (f"Eyelid_{side}", build_eyelid(s), eye_center(s)),
            (f"Pupil_{side}", build_pupil(s), eye_center(s)),
            (f"Arm_{side}", arm if s > 0 else arm.mirrored(), (s * 2.80, ARM_Y, 4.42)),
            (f"Leg_{side}", leg if s > 0 else leg.mirrored(), (s * LEG_X, LEG_Y, 2.35)),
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

    color = bpy.data.images.new("hoshi_color", T.ATLAS, T.ATLAS)
    orm = bpy.data.images.new("hoshi_orm", T.ATLAS, T.ATLAS)
    orm.colorspace_settings.name = "Non-Color"
    T.bake(obs, srcs, "color", color)
    T.bake(obs, srcs, "orm", orm)

    grain = T.grain_normal()
    grain.name = "hoshi_grain_n"
    mat = T.final_material(color, orm, grain)
    mat.name = "Hoshi_Clay"
    for o in obs:
        o.data.materials.clear()
        o.data.materials.append(mat)
        o.data.polygons.foreach_set("material_index", [0] * len(o.data.polygons))
        T.select([o])
        w = o.modifiers.new("wn", "WEIGHTED_NORMAL")
        w.weight, w.keep_sharp = 50, True
        bpy.ops.object.modifier_apply(modifier="wn")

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
