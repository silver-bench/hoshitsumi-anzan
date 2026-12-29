"""キャラGLB共通検査。書き出した GLB を再インポートして検証する（NG があれば終了コード1）

blender.exe --background --factory-startup --python blender/chars/verify_glb.py -- \
    assets_web/chars/tsumirobo.glb [--max-tris 10000] [--max-kb 1024] [--parts Body,Magnet,...]
--parts 省略時はファイル名から期待パーツを決める。
"""
import argparse
import json
import os
import struct
import sys

import bmesh
import bpy


def lr(*names):
    return [f"{n}_{s}" for n in names for s in "LR"]


PARTS = {
    "tsumirobo": ["Body", "Magnet"] + lr("Eyelid", "Pupil", "Arm", "Leg"),
    "hoshinoko": ["Body", "Crown"] + lr("Eyelid", "Pupil", "Arm", "Leg"),
    "tobodori": ["Body", "Beak", "Scarf"] + lr("Eyelid", "Pupil", "Wing", "Foot"),
}
WELD = 2e-5  # UV/法線シームで分かれた頂点を再結合する距離(m)

fails = []


def check(ok, label, detail=""):
    print(f"[{'OK' if ok else 'NG'}] {label} {detail}")
    if not ok:
        fails.append(label)


def read_json(path):
    with open(path, "rb") as f:
        f.read(12)
        n, _ = struct.unpack("<II", f.read(8))
        return json.loads(f.read(n))


def shells(bm):
    seen = set()
    for f0 in bm.faces:
        if f0 in seen:
            continue
        seen.add(f0)
        stack, out = [f0], []
        while stack:
            f = stack.pop()
            out.append(f)
            for e in f.edges:
                for g in e.link_faces:
                    if g not in seen:
                        seen.add(g)
                        stack.append(g)
        yield out


def inspect(ob):
    me = ob.data
    r = dict(tris=sum(len(p.vertices) - 2 for p in me.polygons))
    # 頂点法線が面の向きと逆を向いているコーナー
    r["bad_normals"] = sum(
        1 for p in me.polygons if p.area > 1e-10 for li in p.loop_indices
        if me.corner_normals[li].vector.dot(p.normal) < -0.05)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=WELD)
    r["lost"] = r["tris"] - len(bm.faces)
    r["nonmanifold"] = sum(1 for e in bm.edges if len(e.link_faces) != 2)
    r["winding"] = sum(1 for e in bm.edges if len(e.link_faces) == 2 and not e.is_contiguous)
    # 位置で比較（溶接では重なった同一面が消えるため、元メッシュ側で数える）
    keys = {}
    for p in me.polygons:
        k = tuple(sorted(tuple(round(c / WELD) for c in me.vertices[i].co) for i in p.vertices))
        keys[k] = keys.get(k, 0) + 1
    r["dup"] = sum(v - 1 for v in keys.values())
    r["degenerate"] = sum(1 for p in me.polygons if p.area < 1e-11)
    r["shells"] = r["inverted"] = 0
    for faces in shells(bm):
        r["shells"] += 1
        vol = sum(f.verts[0].co.dot(f.verts[1].co.cross(f.verts[2].co)) for f in faces) / 6
        r["inverted"] += vol <= 0
    bm.free()
    return r


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("glb")
    ap.add_argument("--max-tris", type=int, default=10000)
    ap.add_argument("--max-kb", type=float, default=1024)
    ap.add_argument("--parts")
    a = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])
    path = os.path.abspath(a.glb)
    stem = os.path.splitext(os.path.basename(path))[0]
    expected = a.parts.split(",") if a.parts else PARTS.get(stem)
    check(bool(expected), "期待パーツの定義", stem)

    kb = os.path.getsize(path) / 1024
    check(kb <= a.max_kb, "ファイルサイズ", f"{kb:.1f} KB / {a.max_kb:.0f} KB")
    js = read_json(path)
    draco = "KHR_draco_mesh_compression" in js.get("extensionsRequired", [])
    check(draco, "Draco圧縮")
    prims = sum(len(m["primitives"]) for m in js.get("meshes", []))
    views = js.get("bufferViews", [])
    imgs = ", ".join(f"{i.get('name')}={views[i['bufferView']]['byteLength'] / 1024:.0f}KB" for i in js.get("images", []))
    print(f"     プリミティブ(ドローコール目安)={prims} マテリアル={len(js.get('materials', []))} 画像: {imgs}")

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    obs = bpy.data.objects
    root = obs.get("Root")
    check(root is not None and root.parent is None, "Root が最上位")
    missing = [p for p in expected or [] if p not in obs]
    stray = [p for p in expected or [] if p in obs and root not in _ancestors(obs[p])]
    extra = [o.name for o in obs if o.type == "MESH" and o.name not in (expected or [])]
    check(not (missing or stray or extra), "パーツ階層", f"不足={missing} Root外={stray} 余分={extra}")

    bpy.context.view_layer.update()
    total, lo, hi = 0, [1e9] * 3, [-1e9] * 3
    for o in sorted((o for o in obs if o.type == "MESH"), key=lambda o: o.name):
        r = inspect(o)
        total += r["tris"]
        for v in o.data.vertices:
            w = o.matrix_world @ v.co
            lo, hi = [min(x, y) for x, y in zip(lo, w)], [max(x, y) for x, y in zip(hi, w)]
        t = o.matrix_world.translation
        bad = {k: r[k] for k in ("bad_normals", "inverted", "winding", "nonmanifold", "dup", "degenerate", "lost") if r[k]}
        scaled = any(abs(s - 1) > 1e-4 for s in o.scale)
        check(not bad and not scaled, f"{o.name:9s}",
              f"tris={r['tris']} shells={r['shells']} pivot=({t.x:.3f},{t.y:.3f},{t.z:.3f}) {bad or ''}{' scale!=1' if scaled else ''}")
    check(total <= a.max_tris, "総三角形数", f"{total} / {a.max_tris}")
    print("     寸法 W x D x H (m) =", " x ".join(f"{h - l:.3f}" for l, h in zip(lo, hi)), f" 接地z={lo[2]:.4f}")
    print("RESULT:", "PASS" if not fails else f"FAIL {fails}")
    return 1 if fails else 0


def _ancestors(o):
    out = []
    while o.parent:
        o = o.parent
        out.append(o)
    return out


sys.exit(main())
