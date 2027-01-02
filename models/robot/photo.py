"""Photographs Otto on a paper set: blender -b -P photo.py -- <robot.glb> <pictures folder> <out.png> <shot> [width] [samples] [first-last]

With `first-last` it films those frames, 20 a second, as <out>-0001.png and so on, following the shot's `film`.

The pictures folder holds the model's colour.png, normal.png and data.png. SHOTS says what each photograph shows.
"""
import json
import math
import struct
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).parent))
import clips  # noqa: E402
from rig import ORDER, REST, solve  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1:]
MODEL, PICTURES, OUT, SHOT = Path(ARGS[0]), Path(ARGS[1]), Path(ARGS[2]), ARGS[3]
EYE = .0583
FILM_FPS = 20
WEAR = {"headlamp": ("lamp", "lamp-light"), "nightcap": ("cap",), "bow-tie": ("bow",)}
SKY, CREAM, SUN = (.155, .37, .76), (.84, .67, .42), (1, .93, .82)

# Otto: clip, time, yaw and what he wears. Loose things lie at x, z (towards the viewer), turned by degrees.
SHOTS = {
    "hero": dict(size=(1440, 760), paper=SKY, otto=dict(clip="greet", at=.72, yaw=-20, wear=()), ball=(-.50, .34), lies=(("cap", (.50, .22), 200), ("bow", (.34, .50), 14)),
                 look=(-.52, .575, 0), camera=(-.34, 1.0, 5.6), lens=75, film=(("greet", 0, 2.5),)),
    "wind": dict(size=(640, 480), paper=SKY, otto=dict(clip="wind-up", at=.9, yaw=-122, wear=()), look=(.04, .55, 0), camera=(0, 1.0, 4.6), lens=88, film=(("wind-down", 0, 3.6), ("wind-up", 0, 3.5))),
    "wear": dict(size=(640, 480), paper=CREAM, otto=dict(clip="sleep", at=1, yaw=-20, wear=("nightcap",)), look=(.02, .55, 0), camera=(0, 1.0, 4.8), lens=86,
                 film=(("sleep", 0, 2, ("nightcap",)), ("focus", 1, 2.8, ("headlamp",)), ("robot-dance", 0, 2, ("bow-tie",)))),
    "yours": dict(size=(640, 480), paper=SKY, otto=dict(clip="celebrate", at=.6, yaw=-20, wear=("bow-tie",)), hat=True, look=(.02, .68, 0), camera=(0, 1.0, 5.0), lens=82, film=(("celebrate", 0, 2.6), ("idle", 0, 2))),
}


def read_model():
    raw = MODEL.read_bytes()
    size = struct.unpack("<I", raw[12:16])[0]
    head, body = json.loads(raw[20:20 + size]), raw[28 + size:]
    kinds = {5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
    wide = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}

    def read(index):
        a = head["accessors"][index]
        v = head["bufferViews"][a["bufferView"]]
        kind, n = np.dtype(kinds[a["componentType"]]), wide[a["type"]]
        start, step = v.get("byteOffset", 0) + a.get("byteOffset", 0), v.get("byteStride", kind.itemsize * n)
        rows = np.ndarray((a["count"], n), kind, body, start, (step, kind.itemsize)).astype(float)
        return rows / np.iinfo(kind).max if a.get("normalized") else rows

    joints = [head["nodes"][i]["name"] for i in head["skins"][0]["joints"]]
    out = {}
    for mesh in head["meshes"]:
        p = mesh["primitives"][0]
        at = {k: read(i) for k, i in p["attributes"].items()}
        out[mesh["name"].removeprefix("part-")] = dict(points=at["POSITION"], normals=at["NORMAL"], uv=at["TEXCOORD_0"], joints=at["JOINTS_0"].astype(int), weights=at["WEIGHTS_0"],
                                                       faces=read(p["indices"]).astype(int).reshape(-1, 3), material=head["materials"][p["material"]]["name"])
    return joints, out


def to_blender(v):
    return np.column_stack([v[:, 0], -v[:, 2], v[:, 1]])


def joint_places(pose, joints):
    """World turn and place of every joint, in the model's own space."""
    local, _, scale = solve(pose, True)
    turn, place = {}, {}
    from rig import PARENT
    for name in ORDER:
        r, p = local[name]
        parent = PARENT[name]
        turn[name] = r if parent is None else turn[parent] @ r
        place[name] = p if parent is None else place[parent] + turn[parent] @ p
    for side in "LR":  # the dome stays over the eye; only its opening moves
        rest = REST[f"lid{side}"] - REST["head"]
        place[f"lid{side}"] = place["head"] + turn["head"] @ rest
    stretch = {"voice": np.diag(scale["voice"])}
    return [(turn[n] @ stretch.get(n, np.eye(3)), place[n] - turn[n] @ stretch.get(n, np.eye(3)) @ REST[n]) for n in joints]


def mesh_of(name, part, points, normals, material):
    data = bpy.data.meshes.new(name)
    data.from_pydata(to_blender(points).tolist(), [], part["faces"].tolist())
    data.polygons.foreach_set("use_smooth", np.ones(len(data.polygons), bool))
    corner = part["faces"].reshape(-1)
    uv = data.uv_layers.new(name="UVMap")
    uv.data.foreach_set("uv", np.column_stack([part["uv"][corner, 0], 1 - part["uv"][corner, 1]]).astype(np.float32).reshape(-1))
    rest = data.attributes.new("rest", "FLOAT_VECTOR", "POINT")
    rest.data.foreach_set("vector", part["points"].astype(np.float32).reshape(-1))
    data.materials.append(material)
    smooth = data.attributes.new("custom_normal", "FLOAT_VECTOR", "POINT")
    smooth.data.foreach_set("vector", (to_blender(normals) / np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-9)).astype(np.float32).reshape(-1))
    thing = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(thing)
    return thing


def picture(name, colour):
    image = bpy.data.images.load(str(PICTURES / f"{name}.png"))
    image.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    return image


def tin(lacquer, lids=None):
    m = bpy.data.materials.new("tin")
    m.use_nodes = True
    t = m.node_tree
    shader = t.nodes["Principled BSDF"]
    image = {n: t.nodes.new("ShaderNodeTexImage") for n in ("colour", "normal", "data")}
    for n, node in image.items():
        node.image = picture(n, n == "colour") if n not in bpy.data.images else bpy.data.images[n]
    relief = t.nodes.new("ShaderNodeNormalMap")
    t.links.new(image["normal"].outputs[0], relief.inputs["Color"])
    split = t.nodes.new("ShaderNodeSeparateColor")
    t.links.new(image["data"].outputs[0], split.inputs[0])
    t.links.new(image["colour"].outputs[0], shader.inputs["Base Color"])
    t.links.new(split.outputs[1], shader.inputs["Roughness"])
    t.links.new(split.outputs[2], shader.inputs["Metallic"])
    t.links.new(relief.outputs[0], shader.inputs["Normal"])
    if lacquer:
        shader.inputs["Coat Weight"].default_value, shader.inputs["Coat Roughness"].default_value = .8, .05
        t.links.new(relief.outputs[0], shader.inputs["Coat Normal"])
    if lids:
        cut_lids(t, shader, lids)
    return m


def cut_lids(t, shader, lids):
    """Only the closed part of the dome over each eye is there, and it ends in a rolled brass edge."""
    def op(kind, a, b=0.0, c=None):
        n = t.nodes.new("ShaderNodeMath")
        n.operation = kind
        for i, x in enumerate((a, b, c)):
            if x is None:
                continue
            if isinstance(x, (int, float)):
                n.inputs[i].default_value = x
            else:
                t.links.new(x, n.inputs[i])
        return n.outputs[0]
    where = t.nodes.new("ShaderNodeAttribute")
    where.attribute_name = "rest"
    split = t.nodes.new("ShaderNodeSeparateXYZ")
    t.links.new(where.outputs["Vector"], split.inputs[0])
    right = op("LESS_THAN", split.outputs[0], 0)
    pick = lambda i: op("ADD", op("MULTIPLY", right, lids[1][i]), op("MULTIPLY", op("SUBTRACT", 1, right), lids[0][i]))
    shut, smile, tilt = pick(0), pick(1), pick(2)
    x = op("SUBTRACT", op("ABSOLUTE", split.outputs[0]), abs(float(REST["lidL"][0])))
    y = op("SUBTRACT", split.outputs[1], float(REST["lidL"][1]))
    across = op("DIVIDE", x, EYE)
    upper = op("SUBTRACT", op("MULTIPLY", EYE, op("SUBTRACT", 1.03, op("MULTIPLY", 2.06, shut))), op("MULTIPLY", op("MULTIPLY", tilt, x), op("SUBTRACT", 1, shut)))
    lower = op("MULTIPLY", EYE, op("ADD", -1.03, op("MULTIPLY", smile, op("ADD", .98, op("MULTIPLY", .36, op("SUBTRACT", 1, op("MULTIPLY", across, across)))))))
    inside = op("MAXIMUM", op("SUBTRACT", y, upper), op("SUBTRACT", lower, y))
    trim = op("LESS_THAN", inside, .004)
    for socket, value in (("Base Color", (.70, .43, .15, 1)), ("Metallic", 1.0), ("Roughness", .24)):
        old = shader.inputs[socket].links[0].from_socket
        mix = t.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA" if socket == "Base Color" else "FLOAT"
        a, b, out = (mix.inputs[6], mix.inputs[7], mix.outputs[2]) if socket == "Base Color" else (mix.inputs[2], mix.inputs[3], mix.outputs[0])
        t.links.new(trim, mix.inputs[0])
        t.links.new(old, a)
        b.default_value = value
        t.links.new(out, shader.inputs[socket])
    t.links.new(op("GREATER_THAN", inside, 0), shader.inputs["Alpha"])


def plain(name, colour, rough=.5, glow=0.0, **more):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    s = m.node_tree.nodes["Principled BSDF"]
    s.inputs["Base Color"].default_value, s.inputs["Roughness"].default_value = (*colour, 1), rough
    if glow:
        s.inputs["Emission Color"].default_value, s.inputs["Emission Strength"].default_value = (1, .62, .24, 1), glow
    for key, value in more.items():
        s.inputs[key.replace("_", " ").title()].default_value = value
    return m


def put_otto(model, otto):
    joints, parts = model
    length, at = clips.CLIPS[otto["clip"]]
    pose = at(otto["at"])
    places = joint_places(pose, joints)
    shown = {"paint", "metal", "voice", "lid", "glass"} | {p for w in otto["wear"] for p in WEAR[w]}
    shut, smile, tilt = pose["lids"]
    lids = [(min(1, max(0, shut + pose["wink"][i])), smile, tilt) for i in (0, 1)]
    clear = bpy.data.materials.new("glass")  # only its shine; real thin glass barely darkens what is behind it
    clear.use_nodes = True
    t = clear.node_tree
    mix, rim = t.nodes.new("ShaderNodeMixShader"), t.nodes.new("ShaderNodeFresnel")
    rim.inputs["IOR"].default_value = 1.35
    shine = t.nodes.new("ShaderNodeBsdfGlossy")
    shine.inputs["Roughness"].default_value = .03
    t.links.new(rim.outputs[0], mix.inputs[0])
    t.links.new(t.nodes.new("ShaderNodeBsdfTransparent").outputs[0], mix.inputs[1])
    t.links.new(shine.outputs[0], mix.inputs[2])
    t.links.new(mix.outputs[0], t.nodes["Material Output"].inputs[0])
    look = {"paint": tin(True), "metal": tin(False), "lid": tin(True, lids), "glass": clear, "glow": plain("glow", (.1, .05, .02), .3, 3)}
    a = math.radians(otto["yaw"])
    yaw = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
    for name, part in parts.items():
        if name not in shown:
            continue
        points, normals = np.zeros_like(part["points"]), np.zeros_like(part["normals"])
        for k in range(4):
            r = np.array([places[j][0] for j in part["joints"][:, k]])
            d = np.array([places[j][1] for j in part["joints"][:, k]])
            w = part["weights"][:, k:k + 1]
            points += w * (np.einsum("nij,nj->ni", r, part["points"]) + d)
            normals += w * np.einsum("nij,nj->ni", r, part["normals"])
        mesh_of(name, part, points @ yaw.T, normals @ yaw.T, look[part["material"]])
    head = joints.index("head")
    return lambda p: yaw @ (places[head][0] @ np.array(p, float) + places[head][1]), yaw @ places[head][0]


def lay(parts, name, at, turn, tip=0.0):
    """Something of his lying on the set."""
    for piece in ("lamp", "lamp-light") if name == "lamp" else (name,):
        part = parts[piece]
        whole = np.concatenate([parts[p]["points"] for p in (("lamp", "lamp-light") if name == "lamp" else (name,))])
        centre = (whole.min(0) + whole.max(0)) / 2
        a, b = math.radians(turn), math.radians(tip)
        spin = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
        lean = np.array([[1, 0, 0], [0, math.cos(b), -math.sin(b)], [0, math.sin(b), math.cos(b)]])
        move = spin @ lean
        low = ((whole - centre) @ move.T)[:, 1].min()
        points = (part["points"] - centre) @ move.T + (at[0], -low, at[1])
        mesh_of(piece, part, points, part["normals"] @ move.T, plain("glow", (.5, .3, .1), .3, 1) if part["material"] == "glow" else tin(part["material"] == "paint"))


def party_hat(head_at, turn):
    """What someone's own agent might make for him."""
    n, rows = 96, 40
    points, uv, faces = [], [], []
    for r in range(rows + 1):
        h = r / rows
        for i in range(n):
            a = 2 * math.pi * i / n
            radius = .098 * (1 - h) + .004
            points.append(head_at((radius * math.cos(a), .980 + .23 * h, radius * math.sin(a))))
            uv.append((i / n, h))
    for r in range(rows):
        for i in range(n):
            a, b = r * n + i, r * n + (i + 1) % n
            faces += [(a, a + n, b + n), (a, b + n, b)]
    data = bpy.data.meshes.new("hat")
    data.from_pydata(to_blender(np.array(points)).tolist(), [], faces)
    data.polygons.foreach_set("use_smooth", np.ones(len(faces), bool))
    for colour, rough in (((.95, .50, .03), .45), ((.02, .07, .42), .5)):
        data.materials.append(plain("hat", colour, rough))
    for index, face in enumerate(data.polygons):
        r, i = index // 2 // n, index // 2 % n
        face.material_index = int((i / n * 6 + r / rows * 1.5) % 1 > .5)
    thing = bpy.data.objects.new("hat", data)
    bpy.context.collection.objects.link(thing)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=.030, location=to_blender(np.array([head_at((0, 1.215, 0))]))[0])
    bpy.context.object.data.polygons.foreach_set("use_smooth", np.ones(len(bpy.context.object.data.polygons), bool))
    bpy.context.object.data.materials.append(plain("pom", (.78, .05, .05), .8))


def lamp(name, at, to, size, power, colour, kind="AREA"):
    light = bpy.data.lights.new(name, kind)
    light.energy, light.color = power, colour
    if kind == "AREA":
        light.size = size
    if kind == "SUN":
        light.angle = size
    if kind == "SPOT":
        light.spot_size, light.spot_blend, light.shadow_soft_size = size, .6, .02
    thing = bpy.data.objects.new(name, light)
    thing.location = (at[0], -at[2], at[1])
    aim = Vector((to[0], -to[2], to[1])) - thing.location
    thing.rotation_euler = aim.to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(thing)
    return thing


def paper(colour):
    """One sheet hung behind him and rolled out under his boots."""
    bend, line = 1.1, []
    for a in np.linspace(0, math.pi / 2, 24):
        line.append((-1.9 - bend * math.sin(a), bend - bend * math.cos(a)))
    line = [(9, 0), *line, (-1.9 - bend, 7)]
    points = [(x, -z, y) for z, y in line for x in (-9, 9)]
    faces = [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(len(line) - 1)]
    data = bpy.data.meshes.new("paper")
    data.from_pydata(points, [], faces)
    data.polygons.foreach_set("use_smooth", np.ones(len(faces), bool))
    data.materials.append(plain("paper", colour, .85))
    bpy.context.collection.objects.link(bpy.data.objects.new("paper", data))


def main():
    shot = SHOTS[SHOT]
    width, samples = int(ARGS[4]) if len(ARGS) > 4 else shot["size"][0], int(ARGS[5]) if len(ARGS) > 5 else 96
    bpy.ops.wm.read_factory_settings(use_empty=True)
    model = read_model()
    otto = dict(shot["otto"])
    paper(shot["paper"])
    for name, at, angle in shot.get("lies", ()):
        lay(model[1], name, at, angle)
    if "ball" in shot:
        lay(model[1], "ball", shot["ball"], 25, 28)
    lamp("window", (-3.2, 3.6, 3.4), (0, .3, 0), .03, 5.2, SUN, "SUN")
    lamp("sky", (2.8, 3.0, 3.6), (0, .5, 0), 3.5, 55, (.90, .95, 1))
    lamp("rim", (1.6, 2.8, -1.4), (0, .6, 0), 1.2, 45, (1, .96, .9))
    world = bpy.data.worlds.new("room")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (.80, .88, 1, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = .38
    scene = bpy.context.scene
    scene.world = world
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    at, to = shot["camera"], shot["look"]
    camera.location = (at[0], -at[2], at[1])
    camera.rotation_euler = (Vector((to[0], -to[2], to[1])) - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.lens = shot["lens"]
    camera.data.dof.use_dof, camera.data.dof.focus_distance, camera.data.dof.aperture_fstop = True, (Vector((0, -.15, .6)) - camera.location).length, .9
    bpy.context.collection.objects.link(camera)
    scene.camera = camera
    scene.render.engine = "CYCLES"
    cards = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            cards.compute_device_type = kind
        except TypeError:
            continue
        cards.get_devices()
        for device in cards.devices:
            device.use = device.type == kind
        scene.cycles.device = "GPU"
        break
    scene.cycles.samples, scene.cycles.use_denoising = samples, True
    scene.view_settings.view_transform, scene.view_settings.look = "Khronos PBR Neutral", "None"
    w, h = shot["size"]
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = width, round(width * h / w), 100
    scene.render.image_settings.file_format, scene.render.filepath = "PNG", str(OUT)

    def take(moment, file):
        before = set(bpy.data.objects)
        on_head, turn = put_otto(model, moment)
        if shot.get("hat"):
            party_hat(on_head, turn)
        scene.render.filepath = str(file)
        bpy.ops.render.render(write_still=True)
        for thing in set(bpy.data.objects) - before:
            bpy.data.meshes.remove(thing.data)
        bpy.data.orphans_purge()

    if len(ARGS) < 7:
        take(otto, OUT)
        return
    frames = [(clip, n / FILM_FPS, wear[0] if wear else otto["wear"]) for clip, start, end, *wear in shot["film"] for n in range(round(start * FILM_FPS), round(end * FILM_FPS))]
    first, last = (int(n) for n in ARGS[6].split("-"))
    for n in range(first, min(last + 1, len(frames))):
        clip, at, wear = frames[n]
        take(dict(otto, clip=clip, at=at, wear=wear), OUT.with_name(f"{OUT.stem}-{n:04d}.png"))


main()
