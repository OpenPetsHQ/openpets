"""Builds the wind-up robot: blender -b -P build.py -- <out.glb> [texture size] [--clips]"""
import json
import math
import struct
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import clips  # noqa: E402
import robot  # noqa: E402

ARGS = [a for a in sys.argv[sys.argv.index("--") + 1:] if a != "--clips"]
OUT = Path(ARGS[0])
SIZE = int(ARGS[1]) if len(ARGS) > 1 else 2048

# base colour (linear), roughness, metal, how easily edges wear, bump
SURFACES = {
    "red": ((.45, .0065, .0060), .30, 0, 1.0, .30), "lid": ((.45, .0065, .0060), .30, 0, 0, .10), "navy": ((.0085, .017, .055), .28, 0, .55, .30), "brass": ((.76, .46, .165), .25, 1, 0, .30),
    "cream": ((.80, .70, .50), .42, 0, 0, .05), "black": ((.004, .004, .005), .10, 0, 0, 0), "mouth": ((.060, .002, .003), .45, 0, 0, .05),
    "ink": ((.010, .010, .014), .5, 0, 0, 0), "needle": ((.42, .008, .010), .30, 0, 0, 0), "dark": ((.02, .016, .014), .6, 0, 0, 0),
    "ball": ((.72, .58, .38), .34, 0, .6, .12), "leather": ((.060, .022, .010), .55, 0, 0, .35),
    "wool-navy": ((.016, .032, .105), .92, 0, 0, .5), "wool-cream": ((.78, .68, .50), .92, 0, 0, .5), "dotted": ((.80, .70, .52), .80, 0, 0, .25),
}


def surface(name, image_nodes):
    """Paint and metal with the small things a real one has: thinner paint on edges, uneven gloss, dirt in the seams."""
    colour, rough, metal, wear, bump = SURFACES[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    add = lambda kind, **v: [n := t.nodes.new(kind), [setattr(n, k, x) for k, x in v.items()]][0]
    link = t.links.new

    def math_(op, a, b=None, clamp=True):
        n = add("ShaderNodeMath", operation=op, use_clamp=clamp)
        for i, x in enumerate((a, b)):
            if x is None:
                continue
            if isinstance(x, (int, float)):
                n.inputs[i].default_value = x
            else:
                link(x, n.inputs[i])
        return n.outputs[0]

    place = add("ShaderNodeNewGeometry")

    def noise(scale, detail=3.0):
        n = add("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value, n.inputs["Detail"].default_value = scale, detail
        link(place.outputs["Position"], n.inputs["Vector"])
        return n.outputs[0]

    def mix(factor, a, b):
        n = add("ShaderNodeMix", data_type="RGBA")
        for socket, x in ((n.inputs[0], factor), (n.inputs[6], a), (n.inputs[7], b)):
            if isinstance(x, tuple):
                socket.default_value = (*x, 1)
            elif isinstance(x, (int, float)):
                socket.default_value = x
            else:
                link(x, socket)
        return n.outputs[2]

    worn = add("ShaderNodeTexImage", image=bpy.data.images["edge"])
    edge = math_("MULTIPLY", math_("SUBTRACT", worn.outputs[0], .10), 2.2)
    occlusion = add("ShaderNodeAmbientOcclusion", samples=12)
    occlusion.inputs["Distance"].default_value = .05
    seam = math_("POWER", math_("SUBTRACT", 1.0, occlusion.outputs["AO"]), 1.6)

    chip = math_("MULTIPLY", math_("GREATER_THAN", math_("MULTIPLY", edge, math_("MULTIPLY", noise(11, 2), math_("MULTIPLY", noise(60, 5), 2.0, False), False)), .345 / max(wear, .01)), 1.0)
    thin = math_("MULTIPLY", math_("MULTIPLY", edge, .22), wear)
    pattern = colour
    split = add("ShaderNodeSeparateXYZ")
    link(place.outputs["Position"], split.inputs[0])
    x, depth, height = split.outputs
    if name == "red":  # the corners of both boxes, where three sides meet, take every knock
        for middle, half in ((.460, .158), (.820, .160)):
            reach = None
            for value, size, centre in ((x, .172 if middle < .6 else .232, 0), (depth, .136, 0), (height, half, middle)):
                away = math_("ABSOLUTE", math_("SUBTRACT", value, centre, False), None, False)
                near = math_("MULTIPLY", math_("SUBTRACT", away, size - .030, False), 1 / .030)
                near = math_("MULTIPLY", near, math_("LESS_THAN", away, size + .010))
                reach = near if reach is None else math_("MULTIPLY", reach, near)
            worn_corner = math_("GREATER_THAN", math_("MULTIPLY", reach, math_("ADD", noise(38, 6), .30)), .27)
            chip = math_("MAXIMUM", chip, worn_corner)
    if name == "ball":  # a red belt between two thin navy lines
        off = math_("ABSOLUTE", math_("SUBTRACT", height, .068, False))
        pattern = mix(math_("LESS_THAN", off, .0300), colour, SURFACES["navy"][0])
        pattern = mix(math_("LESS_THAN", off, .0245), pattern, SURFACES["red"][0])
    if name == "dotted":
        wave_ = lambda value, shift: math_("COSINE", math_("ADD", math_("MULTIPLY", value, 2 * math.pi / .0205, False), shift, False), None, False)
        dots = lambda shift: math_("GREATER_THAN", math_("ADD", wave_(x, shift), wave_(height, shift), False), 1.05)
        pattern = mix(math_("MAXIMUM", dots(0), dots(math.pi)), colour, SURFACES["navy"][0])

    def scratches(angle, length, amount):
        """Long thin lines: noise stretched along one direction, kept only where it crosses its middle."""
        turned = add("ShaderNodeMapping")
        turned.inputs["Rotation"].default_value, turned.inputs["Scale"].default_value = (.3, angle, .2), (length, 70, 70)
        link(place.outputs["Position"], turned.inputs[0])
        lines = add("ShaderNodeTexNoise")
        lines.inputs["Scale"].default_value, lines.inputs["Detail"].default_value = 1, 1
        link(turned.outputs[0], lines.inputs["Vector"])
        thin_line = math_("LESS_THAN", math_("ABSOLUTE", math_("SUBTRACT", lines.outputs[0], .5, False)), .0032)
        return math_("MULTIPLY", thin_line, math_("GREATER_THAN", noise(9 + angle, 2), amount))
    cloud = noise(7, 4)
    if metal:
        base = mix(math_("MULTIPLY", math_("SUBTRACT", noise(16, 6), .38), 1.3), colour, tuple(c * k for c, k in zip(colour, (.60, .50, .36))))
        base = mix(math_("MULTIPLY", seam, .85), base, (.085, .045, .014))
        gloss = math_("ADD", math_("MULTIPLY", math_("SUBTRACT", noise(22, 7), .5, False), .34, False), rough)
        gloss = math_("ADD", gloss, math_("MULTIPLY", seam, .25))
    else:
        base = mix(math_("MULTIPLY", cloud, .35), pattern, mix(.22, pattern, (0, 0, 0)))
        base = mix(thin, base, tuple(min(1, c * 1.7 + .03) for c in colour))
        base = mix(math_("MULTIPLY", seam, .6), base, tuple(c * .28 for c in colour))
        if wear:
            worn_lines = math_("MAXIMUM", scratches(.5, 2.2, .60), math_("MAXIMUM", scratches(-.9, 3, .62), scratches(1.9, 2.5, .62)))
            base = mix(math_("MULTIPLY", worn_lines, .5), base, tuple(min(1, c * 1.5 + .10) for c in colour))
            specks = math_("GREATER_THAN", noise(210, 2), .745)
            base = mix(math_("MULTIPLY", specks, .55), base, tuple(c * .3 for c in colour))
        base = mix(chip, base, (.50, .38, .26))
        gloss = math_("ADD", math_("MULTIPLY", math_("SUBTRACT", cloud, .5, False), .22, False), rough)
    metalness = chip if not metal else None
    surface_data = add("ShaderNodeCombineColor")
    surface_data.inputs[0].default_value = 1
    link(gloss, surface_data.inputs[1])
    if metalness is None:
        surface_data.inputs[2].default_value = 1
    else:
        link(metalness, surface_data.inputs[2])

    wave = add("ShaderNodeBump")
    wave.inputs["Strength"].default_value = bump
    wave.inputs["Distance"].default_value = .004
    link(math_("ADD", math_("MULTIPLY", noise(13 if not metal else 9, 2), .8), math_("MULTIPLY", noise(90, 2), .018 if not metal else .10), False), wave.inputs["Height"])
    if name == "red":  # pressed tin is never flat: every panel swells a little towards its middle
        where = add("ShaderNodeAttribute", attribute_name="panel")
        middle = add("ShaderNodeVectorMath", operation="SUBTRACT")
        middle.inputs[1].default_value = (.5, .5, .5)
        link(where.outputs["Vector"], middle.inputs[0])
        square = add("ShaderNodeVectorMath", operation="DOT_PRODUCT")
        link(middle.outputs[0], square.inputs[0])
        link(middle.outputs[0], square.inputs[1])
        crown = add("ShaderNodeBump")
        crown.inputs["Strength"].default_value, crown.inputs["Distance"].default_value = 1, .022
        link(math_("SUBTRACT", 1.0, square.outputs["Value"]), crown.inputs["Height"])
        link(crown.outputs[0], wave.inputs["Normal"])
    shader = add("ShaderNodeBsdfPrincipled")
    link(wave.outputs[0], shader.inputs["Normal"])
    emit = add("ShaderNodeEmission")
    output = add("ShaderNodeOutputMaterial")
    target = add("ShaderNodeTexImage")
    t.nodes.active = target

    def show(what):
        link({"colour": base, "data": surface_data.outputs[0]}[what], emit.inputs[0]) if what in ("colour", "data") else None
        link(emit.outputs[0] if what in ("colour", "data") else shader.outputs[0], output.inputs[0])

    image_nodes.append((target, show))
    return m


# These move on their own, so their shade must not be painted onto what they pass over.
LOOSE = {name: i + 1 for i, name in enumerate(("eyeL", "eyeR", "needle", "key", "ball", "lamp", "cap", "bow", "lid"))}


def joined_copy(parts, apart=0):
    """All parts as one object, each remembering where a point lies within its own part (0 to 1)."""
    bpy.ops.object.select_all(action="DESELECT")
    copies = []
    for i, part in enumerate(parts):
        copy = part.copy()
        copy.data = part.data.copy()
        bpy.context.scene.collection.objects.link(copy)
        low, high = (Vector(f(c[i] for c in copy.bound_box) for i in range(3)) for f in (min, max))
        panel = copy.data.attributes.new("panel", "FLOAT_VECTOR", "POINT")
        for vertex, value in zip(copy.data.vertices, panel.data):
            value.vector = [(vertex.co[i] - low[i]) / max(high[i] - low[i], 1e-6) for i in range(3)]
        copy.location.x += i * apart if apart else LOOSE.get("lid" if part["surface"] == "lid" else part["joint"], 0) * 5
        part.hide_render = True
        copy.select_set(True)
        bpy.context.view_layer.objects.active = copy
        for modifier in list(copy.modifiers):
            bpy.ops.object.modifier_apply(modifier=modifier.name)
        copies.append(copy)
    bpy.ops.object.join()
    return bpy.context.view_layer.objects.active


def unwrap(parts):
    bpy.ops.object.select_all(action="DESELECT")
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=.004, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def find_edges(parts):
    """Paints where metal turns a corner. Parts stand far apart for this, so neighbours do not count."""
    image = bpy.data.images.new("edge", SIZE, SIZE, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    m = bpy.data.materials.new("edge")
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    inside, flip, emit, output, target = (t.nodes.new(k) for k in ("ShaderNodeAmbientOcclusion", "ShaderNodeMath", "ShaderNodeEmission", "ShaderNodeOutputMaterial", "ShaderNodeTexImage"))
    inside.inside, inside.samples, flip.operation = True, 16, "SUBTRACT"
    inside.inputs["Distance"].default_value, flip.inputs[0].default_value = .011, 1
    target.image, t.nodes.active = image, target
    t.links.new(inside.outputs["AO"], flip.inputs[1])
    t.links.new(flip.outputs[0], emit.inputs[0])
    t.links.new(emit.outputs[0], output.inputs[0])
    whole = joined_copy(parts, apart=5)
    whole.data.materials.clear()
    whole.data.materials.append(m)
    for polygon in whole.data.polygons:
        polygon.material_index = 0
    bpy.context.scene.cycles.samples = 24
    bpy.ops.object.bake(type="EMIT", use_clear=True)
    bpy.data.objects.remove(whole)
    for part in parts:
        part.hide_render = False


def bake(parts):
    """Everything opaque shares one set of pictures: colour, normal, and occlusion + roughness + metal."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    preferences = bpy.context.preferences.addons["cycles"].preferences
    # A graphics card only makes this faster, and which kinds Blender offers depends on the computer.
    scene.cycles.device = "CPU"
    for kind in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            preferences.compute_device_type = kind
        except TypeError:
            continue
        preferences.get_devices()
        if any(device.type == kind for device in preferences.devices):
            for device in preferences.devices:
                device.use = True
            scene.cycles.device = "GPU"
            break
    scene.render.bake.margin = 8
    unwrap(parts)
    find_edges(parts)
    nodes = []
    surfaces = {name: surface(name, nodes) for name in SURFACES}
    for part in parts:
        part.data.materials.clear()
        part.data.materials.append(surfaces[part["surface"]])
    images = {}
    whole = joined_copy(parts)
    for what, kind, samples in (("colour", "EMIT", 16), ("data", "EMIT", 8), ("normal", "NORMAL", 4), ("ao", "AO", 64)):
        image = images[what] = bpy.data.images.new(what, SIZE, SIZE, float_buffer=what != "colour")
        image.colorspace_settings.name = "sRGB" if what == "colour" else "Non-Color"
        for node, show in nodes:
            node.image = image
            show(what)
        scene.cycles.samples = samples
        began = time.time()
        bpy.ops.object.bake(type=kind, use_clear=True)
        print(f"  {what}: {time.time() - began:.0f} s", flush=True)
    bpy.data.objects.remove(whole)
    data, ao = (np.array(images[n].pixels[:], np.float32).reshape(-1, 4) for n in ("data", "ao"))
    data[:, 0] = np.clip(ao[:, 0], 0, 1)
    images["data"].pixels[:] = data.ravel()
    for part in parts:
        part.hide_render = False
    return images


class Glb:
    """Just enough of a glTF writer. Every bone rests unrotated, so the live code can think in his axes."""

    def __init__(self):
        self.blob = bytearray()
        self.views, self.accessors = [], []

    def view(self, data, target=None):
        while len(self.blob) % 4:
            self.blob.append(0)
        view = {"buffer": 0, "byteOffset": len(self.blob), "byteLength": len(data)}
        if target:
            view["target"] = target
        self.blob += data
        self.views.append(view)
        return len(self.views) - 1

    def add(self, array, kind, target=None, bounds=False, normalized=False):
        array = np.ascontiguousarray(array)
        code = {"float32": 5126, "uint16": 5123, "uint8": 5121, "uint32": 5125, "int16": 5122, "int8": 5120}[array.dtype.name]
        item = {"bufferView": self.view(array.tobytes(), target), "componentType": code, "count": len(array), "type": kind}
        if bounds:
            flat = array.reshape(len(array), -1)
            item["min"], item["max"] = flat.min(0).tolist(), flat.max(0).tolist()
        if normalized:
            item["normalized"] = True
        self.accessors.append(item)
        return len(self.accessors) - 1

    def write(self, document):
        document.update(accessors=self.accessors, bufferViews=self.views, buffers=[{"byteLength": len(self.blob)}])
        text = json.dumps(document, separators=(",", ":")).encode()
        text += b" " * (-len(text) % 4)
        self.blob += b"\0" * (-len(self.blob) % 4)
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_bytes(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(self.blob)) + struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(self.blob), b"BIN\0") + bytes(self.blob))


PAINTED = {"red", "navy", "black", "needle", "ball"}


def material_of(surface):
    return surface if surface in ("glass", "glow", "lid") else "paint" if surface in PAINTED else "metal"


def weights_of(part, points, along):
    """Which joints carry each point, and how much. Only the ribbed sleeves and the nightcap bend."""
    joint, side = part["joint"], part["joint"][-1]
    index = {name: i for i, name in enumerate(robot.JOINTS)}
    joints, weights = np.zeros((len(points), 4), np.uint8), np.zeros((len(points), 4))
    soft = lambda a, b, x: (lambda u: u * u * (3 - 2 * u))(np.clip((x - a) / (b - a), 0, 1))
    if part.name.startswith("sleeve"):
        fore, hand = soft(.20, .80, along), soft(.90, 1, along)
        joints[:, :3] = [index[f"arm{side}"], index[f"fore{side}"], index[f"hand{side}"]]
        weights[:, :3] = np.column_stack([1 - fore, fore * (1 - hand), fore * hand])
    elif joint == "cap":
        bent = soft(1.0, 1.085, points[:, 1])
        joints[:, :2] = index["cap"], index["antenna"]
        weights[:, :2] = np.column_stack([1 - bent, bent])
    else:
        joints[:, 0], weights[:, 0] = index[joint], 1
    whole = np.round(weights * 255).astype(int)
    whole[:, 0] += 255 - whole.sum(1)
    joints[whole == 0] = 0
    return joints, whole.astype(np.uint8)


def corners_of(part):
    """The finished surface as triangles with their own normals and picture coordinates, in his axes."""
    shaped = part.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = shaped.to_mesh()
    mesh.calc_loop_triangles()
    read = lambda items, key, width, kind=np.float32: (lambda a: (items.foreach_get(key, a), a.reshape(-1, width) if width > 1 else a)[1])(np.empty(len(items) * width, kind))
    loops = read(mesh.loop_triangles, "loops", 3, np.int32).reshape(-1)
    vertex = read(mesh.loops, "vertex_index", 1, np.int32)[loops]
    turn = np.array(robot.TO_BLENDER.to_3x3())
    points = read(mesh.vertices, "co", 3)[vertex] @ turn
    normals = read(mesh.corner_normals, "vector", 3)[loops] @ turn
    uv = read(mesh.uv_layers.active.data, "uv", 2)[loops] if mesh.uv_layers.active else np.zeros((len(loops), 2), np.float32)
    along = read(mesh.attributes["along"].data, "value", 1)[vertex] if "along" in mesh.attributes else np.zeros(len(loops), np.float32)
    shaped.to_mesh_clear()
    return points, normals, uv, along


def finish(parts, images):
    """Packs shape, joints, pictures and animations into one file."""
    folder = Path(tempfile.mkdtemp())
    # Eight bits are too few steps for a surface this glossy: its reflections would show every one. Noise hides them.
    size = images["normal"].size[0] * images["normal"].size[1] * 4
    relief = np.empty(size, np.float32)
    images["normal"].pixels.foreach_get(relief)
    relief += np.random.default_rng(1).uniform(-.5, .5, size).astype(np.float32) / 255
    images["normal"].pixels.foreach_set(relief.clip(0, 1))
    for name in ("colour", "normal", "data"):
        images[name].filepath_raw, images[name].file_format = str(folder / f"{name}.png"), "PNG"
        images[name].save()
    subprocess.run(["node", str(HERE / "pictures.mjs"), str(folder)], check=True)

    g = Glb()
    names = list(robot.JOINTS)
    index = {name: i for i, name in enumerate(names)}
    nodes = [{"name": name, "translation": [round(a - b, 6) for a, b in zip(at, robot.JOINTS[parent][1] if parent else (0, 0, 0))]} for name, (parent, at) in robot.JOINTS.items()]
    for name, (parent, _) in robot.JOINTS.items():
        if parent:
            nodes[index[parent]].setdefault("children", []).append(index[name])
    inverse = np.tile(np.eye(4, dtype=np.float32), (len(names), 1, 1))
    for i, name in enumerate(names):
        inverse[i, 3, :3] = [-c for c in robot.JOINTS[name][1]]
    skin = {"joints": list(range(len(names))), "skeleton": 0, "inverseBindMatrices": g.add(inverse.reshape(-1, 16), "MAT4")}
    groups = {}
    for part in parts:
        material = material_of(part["surface"])
        owner = part.get("set") or ("voice" if part["joint"] == "voice" else material)
        groups.setdefault((owner, material), []).append(part)
    materials = ["paint", "metal", "lid", "glass", "glow"]
    meshes, scene, total = [], [0], 0
    for (owner, material), members in groups.items():
        columns = [[] for _ in range(5)]
        for part in members:
            points, normals, uv, along = corners_of(part)
            for column, value in zip(columns, (points, normals, uv, *weights_of(part, points, along))):
                column.append(value)
        points, normals, uv, joints, weights = (np.concatenate(c) for c in columns)
        normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-9)
        small = np.round(normals * 32767).astype(np.int16)
        place = np.round(np.column_stack([uv[:, 0], 1 - uv[:, 1]]).clip(0, 1) * 65535).astype(np.uint16)
        key = np.column_stack([np.round(points * 1e5).astype(np.int32), small, place, joints, weights])
        _, first, where = np.unique(key, axis=0, return_index=True, return_inverse=True)
        pick = lambda a: a[first]
        flat = where.reshape(-1).astype(np.uint32)
        attributes = {
            "POSITION": g.add(pick(points).astype(np.float32), "VEC3", 34962, True),
            "NORMAL": g.add(np.pad(pick(small), ((0, 0), (0, 1))), "VEC3", 34962, normalized=True),
            "TEXCOORD_0": g.add(pick(place), "VEC2", 34962, normalized=True),
            "JOINTS_0": g.add(pick(joints), "VEC4", 34962),
            "WEIGHTS_0": g.add(pick(weights), "VEC4", 34962, normalized=True),
        }
        g.views[g.accessors[attributes["NORMAL"]]["bufferView"]]["byteStride"] = 8
        meshes.append({"name": f"part-{owner}", "primitives": [{"attributes": attributes, "indices": g.add(flat if len(first) > 65535 else flat.astype(np.uint16), "SCALAR", 34963), "material": materials.index(material)}]})
        nodes.append({"name": f"part-{owner}", "mesh": len(meshes) - 1, "skin": 0})
        scene.append(len(nodes) - 1)
        total += len(flat) // 3
        print(f"  {owner} ({material}): {len(first)} points, {len(flat) // 3} triangles")
    pictures = [{"name": name, "mimeType": "image/webp" if name == "normal" else "image/avif", "bufferView": g.view(next(folder.glob(f"{name}.[aw]*")).read_bytes())} for name in ("colour", "normal", "data")]
    # Last in the file, so that `--clips` can replace them and leave the rest alone.
    animations = clips.write(g, index)
    g.write({
        "asset": {"version": "2.0", "generator": "OpenPets models/robot"},
        "scene": 0, "scenes": [{"nodes": scene}], "nodes": nodes, "meshes": meshes, "skins": [skin], "images": pictures,
        "materials": [{"name": name, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": .5}} for name in materials],
        "animations": animations,
    })
    print(f"{OUT} {OUT.stat().st_size / 1e6:.2f} MB, {total} triangles")


def replace_clips():
    """Writes new animations into the model that is already there, which takes a second instead of a full bake."""
    data = OUT.read_bytes()
    length = struct.unpack("<I", data[12:16])[0]
    document = json.loads(data[20:20 + length])
    g = Glb()
    g.accessors, g.views = document["accessors"], document["bufferViews"]
    first = min(min(s["input"], s["output"]) for a in document["animations"] for s in a["samplers"])
    first_view = g.accessors[first]["bufferView"]
    g.blob = bytearray(data[28 + length:][:g.views[first_view]["byteOffset"]])
    g.accessors, g.views = g.accessors[:first], g.views[:first_view]
    document["animations"] = clips.write(g, {name: i for i, name in enumerate(robot.JOINTS)})
    g.write(document)
    print(f"{OUT} {OUT.stat().st_size / 1e6:.2f} MB, new animations")


if "--clips" in sys.argv:
    replace_clips()
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    everything = robot.build()
    plain = [p for p in everything if p["surface"] in ("glass", "glow")]
    solid = [p for p in everything if p not in plain]
    for p in plain:
        p.hide_render = True
    finish(everything, bake(solid))
