"""キャラGLBの4アングル確認シート（正面 / 斜め45° / 横 / 背面、各800x600を2x2に結合）

blender.exe --background --factory-startup --python blender/chars/render_sheet.py -- \
    assets_web/chars/tsumirobo.glb tmp_shots/tsumirobo_check.jpg [--eyes-closed] [--closeup]
--closeup: 顔正面 / 顔斜め / 横の頬・腕付け根 / 背面蓋 を拡大
"""
import math
import os
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1:]
glb, out = os.path.abspath(args[0]), os.path.abspath(args[1])
W, H = 800, 600

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
sc = bpy.context.scene
if "--eyes-closed" in args:  # まぶた可動の確認用
    for n in ("Eyelid_L", "Eyelid_R"):
        o = bpy.data.objects[n]
        o.rotation_mode = "XYZ"
        o.rotation_euler.x += math.radians(70)
bpy.context.view_layer.update()
pts = [o.matrix_world @ Vector(c) for o in bpy.data.objects if o.type == "MESH" for c in o.bound_box]
top = max(p.z for p in pts)
mid = Vector((0, 0, top / 2))

sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = 24
sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
sc.view_settings.view_transform = "Standard"
sc.render.image_settings.file_format = "PNG"

world = bpy.data.worlds.new("w")
sc.world = world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs[0].default_value, bg.inputs[1].default_value = (.86, .87, .88, 1), 0.62

me = bpy.data.meshes.new("floor")
me.from_pydata([(-30, -30, 0), (30, -30, 0), (30, 30, 0), (-30, 30, 0)], [], [(0, 1, 2, 3)])
sc.collection.objects.link(bpy.data.objects.new("floor", me))

rig = bpy.data.objects.new("rig", None)  # カメラと照明を一緒に回し、全アングル同じ光にする
sc.collection.objects.link(rig)


def attach(name, data, loc, target):
    o = bpy.data.objects.new(name, data)
    sc.collection.objects.link(o)
    o.parent = rig
    o.location = loc
    o.rotation_euler = (target - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return o


for name, loc, size, power in (("key", (-2.2, -3.2, 3.8), 2.2, 75), ("fill", (3.2, -2.6, 1.8), 2.5, 22)):
    l = bpy.data.lights.new(name, "AREA")
    l.size, l.energy = size, power
    attach(name, l, loc, mid)
cam = bpy.data.cameras.new("cam")
cam.lens = 85
sc.camera = attach("cam", cam, (0, -(top * 1.12) * 85 / 27, top * .62), mid)

views = [(d, mid.z, 85) for d in (0, 45, 90, 180)]
if "--closeup" in args:
    views = [(0, top * .57, 230), (45, top * .57, 200), (90, top * .5, 170), (180, top * .27, 200)]
tiles = []
with tempfile.TemporaryDirectory() as td:
    for i, (deg, z, lens) in enumerate(views):
        rig.location.z, cam.lens = z - mid.z, lens
        rig.rotation_euler.z = math.radians(deg)
        sc.render.filepath = os.path.join(td, f"{i}.png")
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(sc.render.filepath)
        px = np.empty(W * H * 4, np.float32)
        im.pixels.foreach_get(px)
        tiles.append(px.reshape(H, W, 4))
        bpy.data.images.remove(im)

sheet = np.vstack([np.hstack(tiles[2:]), np.hstack(tiles[:2])])  # Blender画像は下から上
img = bpy.data.images.new("sheet", W * 2, H * 2)
img.pixels.foreach_set(sheet.ravel())
os.makedirs(os.path.dirname(out), exist_ok=True)
img.filepath_raw, img.file_format = out, "JPEG"
img.save(quality=92)
print("SHEET", out)
