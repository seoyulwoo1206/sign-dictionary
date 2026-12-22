# 수달이 렌더: Tripo AI 로 만든 3D 모델(otter.glb)에 표정·소품·동작을 입혀 그림(PNG)으로 뽑는다.
#
#   blender -b -P tools/mascot/render.py -- <나올 폴더> <기분,기분…|all> <단계,단계…|all> [test]
#
#  - 모델의 눈·입은 색칠만 돼 있어서, 그 자리를 털색으로 덮고 눈·입을 따로 만들어 얹는다 (깜빡임·표정용).
#  - test: 동작 가운데 한 장만 작게
#  - 다음 순서: tools/mascot/pack.py 가 PNG 를 움직이는 WebP 로 묶는다. 자세한 건 README.md
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index('--') + 1:]
OUT = args[0]
MOODS = ['wave', 'cheer', 'happy', 'sad', 'think', 'sleep']
moods = MOODS if args[1] == 'all' else args[1].split(',')
stages = range(5) if args[2] == 'all' else [int(x) for x in args[2].split(',')]
TEST = 'test' in args
HERE = os.path.dirname(os.path.abspath(__file__))
FRAMES = 24
SIZE = int(os.environ.get('MASCOT_SIZE', 320))

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, 'otter.glb'))
sc = bpy.context.scene
otter = [o for o in bpy.data.objects if o.type == 'MESH'][0]
otter.data.transform(otter.matrix_world)
otter.parent = None
otter.matrix_world = Matrix.Identity(4)
bm = bmesh.new(); bm.from_mesh(otter.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)  # UV 경계에서 갈라진 점 합치기
# 눈·입 자리의 볼록한 자국을 평평하게 (그 위에 표정을 새로 얹으려고)
SMOOTH = [(.142, .725, .066, .072), (0, .605, .085, .042)]
reg = [v for v in bm.verts if v.co.y < -.15 and any(((abs(v.co.x) - a) / c) ** 2 + ((v.co.z - b) / d) ** 2 < 1 for a, b, c, d in SMOOTH)]
for _ in range(60): bmesh.ops.smooth_vert(bm, verts=reg, factor=.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
# 팔과 머리가 붙어 있는 자리를 떼어 놓기 (팔을 움직여도 어깨가 당겨지지 않게)
is_head = lambda c: c.z > .5 or math.sqrt((c.x / .30) ** 2 + ((c.y + .1) / .31) ** 2 + ((c.z - .67) / .235) ** 2) < 1.075
bmesh.ops.delete(bm, geom=[q for q in bm.faces if max(abs(v.co.x) for v in q.verts) > .165 and len({is_head(v.co) for v in q.verts}) == 2], context='FACES')
bm.to_mesh(otter.data); bm.free()
me = otter.data
if me.attributes.get('custom_normal'): me.attributes.remove(me.attributes['custom_normal'])
for a in list(me.attributes):
    if a.name == 'sharp_edge': me.attributes.remove(a)
me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))

V = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3)
rest = me.attributes.new('rest', 'FLOAT_VECTOR', 'POINT'); rest.data.foreach_set('vector', V.ravel())
BVH = BVHTree.FromPolygons([Vector(v) for v in V], [list(p.vertices) for p in me.polygons])


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ---------- 뼈대 (점마다 어느 부위를 따라 움직일지) ----------
x, y, z = V.T
f = np.sqrt((x / .30) ** 2 + ((y + .1) / .31) ** 2 + ((z - .67) / .235) ** 2)
w_head = np.where(z > .5, 1, ss(1.22, 1.03, f))
arm = ss(.145, .215, np.abs(x)) * ss(.31, .35, z) * (z < .5) * (y < .06)
hard = (z > .5) | (f < 1.075)
arm = np.where(hard, 0, arm)
w_head = np.where(np.abs(x) > .165, hard.astype(float), w_head) * (1 - arm)
w_armR = np.where(x < 0, arm, 0) * (1 - w_head)   # 화면 왼쪽 팔
w_armL = np.where(x > 0, arm, 0) * (1 - w_head)
w_tail = ss(.08, .2, y) * (z < .36)
w_curl = ss(.885, .925, z) * (y < -.1)
w_curl = np.where((np.abs(x) < .15), w_curl, 0)
w_body = np.clip(1 - w_head - w_armR - w_armL - w_tail, 0, 1)
PIV = {'head': (0, -.05, .47), 'armR': (-.16, -.08, .425), 'armL': (.16, -.08, .425), 'tail': (0, .1, .16), 'curl': (.02, -.17, .87)}


# ---------- 재질 ----------
def mat(name, color, rough=.45, emit=0, metal=0, coat=0, alpha=1):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    if emit:
        b.inputs['Emission Color'].default_value = (*color, 1); b.inputs['Emission Strength'].default_value = emit
    return m


def rgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in c)


M = {
    'eye': mat('eye', rgb('#130c0a'), .18, coat=.5), 'white': mat('white', (1, 1, 1), .3, emit=1),
    'line': mat('line', rgb('#3a2018'), .5), 'mouth': mat('mouth', rgb('#6d2323'), .6), 'tongue': mat('tongue', rgb('#ff8d8d'), .5),
    'teal': mat('teal', rgb('#17a294'), .75), 'teal2': mat('teal2', rgb('#0f766e'), .8),
    'yellow': mat('yellow', rgb('#fcc63e'), .55), 'yellow2': mat('yellow2', rgb('#e29a1c'), .6),
    'navy': mat('navy', rgb('#33456b'), .6), 'gold': mat('gold', rgb('#ffc53a'), .25, metal=.55, emit=.12),
    'red': mat('red', rgb('#e8455f'), .2, coat=1), 'blue': mat('blue', rgb('#49b5ea'), .2, coat=1),
    'tear': mat('tear', rgb('#6cc3f2'), .08, coat=1, emit=.25), 'star': mat('star', rgb('#ffcb45'), .4, emit=.35),
}

# 몸 재질: 색칠된 눈·입 자리를 주변 색으로 덮고, 색을 조금 부드럽게
nt = otter.material_slots[0].material.node_tree
bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); tex = next(n for n in nt.nodes if n.type == 'TEX_IMAGE')
for l in list(bsdf.inputs['Base Color'].links): nt.links.remove(l)
att = nt.nodes.new('ShaderNodeAttribute'); att.attribute_name = 'rest'
sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(att.outputs['Vector'], sep.inputs[0])


def math_node(op, a, b=None, c=None):
    n = nt.nodes.new('ShaderNodeMath'); n.operation = op
    for i, v in enumerate((a, b, c)):
        if v is None: continue
        if isinstance(v, (int, float)): n.inputs[i].default_value = v
        else: nt.links.new(v, n.inputs[i])
    return n.outputs[0]


def ellipse(cx, cz, rx, rz, absx=False):
    X = math_node('ABSOLUTE', sep.outputs[0]) if absx else sep.outputs[0]
    dx = math_node('DIVIDE', math_node('SUBTRACT', X, cx), rx); dz = math_node('DIVIDE', math_node('SUBTRACT', sep.outputs[2], cz), rz)
    d = math_node('ADD', math_node('MULTIPLY', dx, dx), math_node('MULTIPLY', dz, dz))
    inside = math_node('MULTIPLY', math_node('SUBTRACT', 1.12, d), 8)
    front = math_node('LESS_THAN', sep.outputs[1], -.15)
    n = nt.nodes.new('ShaderNodeClamp'); nt.links.new(math_node('MULTIPLY', inside, front), n.inputs[0])
    return n.outputs[0]


def mix(fac, a, b):
    n = nt.nodes.new('ShaderNodeMix'); n.data_type = 'RGBA'
    nt.links.new(fac, n.inputs['Factor']); nt.links.new(a, n.inputs[6])
    if isinstance(b, tuple): n.inputs[7].default_value = (*b, 1)
    else: nt.links.new(b, n.inputs[7])
    return n.outputs[2]


img = tex.image; W, H = img.size
px = np.empty(W * H * 4, np.float32); img.pixels.foreach_get(px); px = px.reshape(H, W, 4)


def surface_color(sx, sz):  # 그 자리의 색 (선형 값)
    hit, _, fi, _ = BVH.ray_cast(Vector((sx, -1, sz)), Vector((0, 1, 0)))
    p = me.polygons[fi]; uv = me.uv_layers.active.data
    u = np.mean([uv[l].uv[:] for l in p.loop_indices], axis=0)
    c = px[int(u[1] % 1 * H) % H, int(u[0] % 1 * W) % W, :3]
    return tuple(float(v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4) for v in c)


col = tex.outputs['Color']
col = mix(ellipse(.142, .725, .046, .05, True), col, surface_color(.142, .79))
col = mix(ellipse(0, .612, .075, .036), col, surface_color(0, .565))
hs = nt.nodes.new('ShaderNodeHueSaturation'); hs.inputs['Hue'].default_value = .512; hs.inputs['Saturation'].default_value = .95; hs.inputs['Value'].default_value = 1.04
nt.links.new(col, hs.inputs['Color']); nt.links.new(hs.outputs[0], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = .62
bsdf.inputs['Sheen Weight'].default_value = .25; bsdf.inputs['Sheen Roughness'].default_value = .5
bsdf.inputs['Subsurface Weight'].default_value = .12; bsdf.inputs['Subsurface Scale'].default_value = .04


# ---------- 덧붙이는 물체 ----------
parts = []   # (물체, 따라갈 부위, 조건 함수)


def add(o, bone, material, show=lambda s: True, smooth=True):
    if material: o.data.materials.clear(); o.data.materials.append(M[material])
    if smooth and o.type == 'MESH': o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
    if o.name not in sc.collection.objects: sc.collection.objects.link(o)
    o['rest'] = [c for r in o.matrix_world for c in r]
    parts.append((o, bone, show))
    return o


def ball(center, radii, rot=None, seg=32):
    m = bpy.data.meshes.new('ball'); b = bmesh.new(); bmesh.ops.create_uvsphere(b, u_segments=seg, v_segments=seg // 2, radius=1); b.to_mesh(m); b.free()
    o = bpy.data.objects.new('ball', m)
    o.matrix_world = Matrix.Translation(center) @ (rot.to_matrix().to_4x4() if rot else Matrix()) @ Matrix.Diagonal((*radii, 1))
    return o


def surf(sx, sz, off=0):
    hit, n, _, _ = BVH.ray_cast(Vector((sx, -1, sz)), Vector((0, 1, 0)))
    return hit + n * off, n


def tube(points, r, closed=False, res=6):
    c = bpy.data.curves.new('tube', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = res; c.use_fill_caps = True; c.resolution_u = 10
    s = c.splines.new('NURBS' if len(points) > 3 else 'POLY'); s.points.add(len(points) - 1)
    for p, q in zip(s.points, points): p.co = (*q, 1)
    s.use_cyclic_u = closed; s.use_endpoint_u = not closed; s.order_u = 4
    o = bpy.data.objects.new('tube', c)
    if not closed:  # 둥근 끝
        pass
    return o


def face_line(pts, r=.006, off=.002):
    return tube([surf(a, b, off)[0] for a, b in pts], r)


def box(center, half, bevel, rot=None):
    m = bpy.data.meshes.new('box'); b = bmesh.new(); bmesh.ops.create_cube(b, size=2)
    for v in b.verts: v.co = Vector((v.co.x * half[0], v.co.y * half[1], v.co.z * half[2]))
    if bevel: bmesh.ops.bevel(b, geom=b.edges[:], offset=bevel, segments=5, profile=.5, affect='EDGES')
    b.to_mesh(m); b.free(); o = bpy.data.objects.new('box', m)
    o.matrix_world = Matrix.Translation(center) @ (rot or Matrix()); return o


# 떼어 낸 어깨 틈을 안쪽에서 메우는 같은 털색 덩어리
M['fur'] = otter.material_slots[0].material.copy(); M['fur'].name = 'fur'
_t = M['fur'].node_tree; _h = next(n for n in _t.nodes if n.type == 'HUE_SAT'); _t.links.remove(_h.inputs['Color'].links[0]); _h.inputs['Color'].default_value = (*surface_color(.142, .79), 1)
add(ball(Vector((0, -.03, .6)), (.268, .2, .165)), 'head', 'fur')
for sgn, b_ in ((-1, 'armR'), (1, 'armL')):
    add(ball(Vector((sgn * .195, -.075, .42)), (.056, .058, .046)), b_, 'fur')
    add(ball(Vector((sgn * .148, -.06, .42)), (.08, .08, .062)), 'body', 'fur')

eye_is = lambda *k: (lambda s: s['eye'] in k)
mouth_is = lambda *k: (lambda s: s['mouth'] in k)
stage_in = lambda *k: (lambda s: s['stage'] in k)
arc = lambda cx, cz, rx, rz, a0, a1, n=9: [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / (n - 1))), cz + rz * math.sin(math.radians(a0 + (a1 - a0) * i / (n - 1)))) for i in range(n)]

EX, EZ = .142, .724
for sgn in (-1, 1):
    p, n = surf(sgn * EX, EZ)
    q = n.to_track_quat('Y', 'Z')
    add(ball(p - n * .004, (.041, .017, .049), q), 'head', 'eye', eye_is('open'))
    right, up = q @ Vector((1, 0, 0)), q @ Vector((0, 0, 1))
    if right.x < 0: right = -right
    add(ball(p + n * .0095 - right * .012 + up * .018, (.0155, .006, .0175), q, 20), 'head', 'white', eye_is('open'))
    add(ball(p + n * .0105 + right * .013 - up * .019, (.0075, .005, .008), q, 16), 'head', 'white', eye_is('open'))
    add(face_line(arc(sgn * EX, EZ - .015, .036, .034, 165, 15), .0095, .004), 'head', 'line', eye_is('smile'))
    add(face_line(arc(sgn * EX, EZ + .006, .036, .026, 195, 345), .0085, .004), 'head', 'line', eye_is('closed'))
    add(face_line([(sgn * .105, .806), (sgn * .13, .803), (sgn * .155, .795), (sgn * .178, .78)], .008, .002), 'head', 'line', lambda s: s['brow'])

LIP = [(-.044, .612), (-.036, .603), (-.022, .6), (-.008, .607), (0, .622)]
smile = LIP + [(-a, b) for a, b in LIP[-2::-1]]
add(face_line(smile[:5], .0052), 'head', 'line', mouth_is('smile', 'flat')); add(face_line(smile[4:], .0052), 'head', 'line', mouth_is('smile', 'flat'))
add(face_line([(0, .65), (0, .64), (0, .63), (0, .618)], .005), 'head', 'line')
add(face_line(arc(0, .592, .03, .02, 160, 20), .0055), 'head', 'line', mouth_is('sad'))


def patch(cx, cz, rx, rz, off, half=False):  # 얼굴 면을 따라 휘는 납작한 조각 (벌린 입, 혀)
    vs, fs = [], []; R, A = 7, 28
    for i in range(R + 1):
        for j in range(A):
            a = 2 * math.pi * j / A; r = i / R
            dx, dz = r * math.cos(a), r * math.sin(a)
            if half and dz > 0: dz *= .18
            vs.append(surf(cx + rx * dx, cz + rz * dz, off)[0])
    for i in range(R):
        for j in range(A):
            fs.append((i * A + j, i * A + (j + 1) % A, (i + 1) * A + (j + 1) % A, (i + 1) * A + j))
    m = bpy.data.meshes.new('patch'); m.from_pydata(vs, [], fs); return bpy.data.objects.new('patch', m)


add(patch(0, .619, .043, .06, .005, True), 'head', 'mouth', mouth_is('open'))
add(patch(0, .58, .025, .015, .009), 'head', 'tongue', mouth_is('open'))
add(patch(0, .598, .015, .018, .005), 'head', 'mouth', mouth_is('o'))

# 1단계부터: 청록 목도리
ring = lambda rx, ry, cz, cy, n=20, wob=0: [Vector((rx * math.cos(2 * math.pi * i / n), cy + ry * math.sin(2 * math.pi * i / n), cz + wob * math.sin(2 * math.pi * i / n))) for i in range(n)]
sc1 = stage_in(1, 2, 3, 4)
add(tube(ring(.215, .2, .425, -.07, wob=.012), .037, True, 8), 'body', 'teal', sc1)
add(tube(ring(.205, .19, .46, -.07, wob=.01), .03, True, 8), 'body', 'teal', sc1)
R = Matrix.Rotation(math.radians(-9), 4, 'Y') @ Matrix.Rotation(math.radians(-8), 4, 'X')
add(ball(Vector((.1, -.275, .425)), (.043, .034, .04)), 'body', 'teal', sc1)
add(box(Vector((.112, -.285, .335)), (.036, .014, .075), .012, R), 'body', 'teal', sc1)
add(box(Vector((.1165, -.29, .297)), (.0365, .0148, .012), .004, R), 'body', 'yellow', sc1)
for k in (-1, 0, 1): add(ball(Vector((.124 + k * .022, -.292, .253 + k * .003)), (.009, .009, .02), None, 12), 'body', 'teal', sc1)

# 2단계: 노란 책가방
s2 = stage_in(2)
add(box(Vector((0, .2, .33)), (.2, .085, .15), .055), 'body', 'yellow', s2)
add(box(Vector((0, .285, .29)), (.13, .03, .075), .025), 'body', 'yellow2', s2)
for sgn in (-1, 1):
    pts = []
    for zz in (.40, .37, .33, .29, .25, .21):
        pts.append(surf(sgn * (.15 if zz > .3 else .158), zz, .006)[0])
    add(tube([Vector((sgn * .14, .12, .47)), Vector((sgn * .15, -.05, .475)), Vector((sgn * .15, -.2, .44))] + pts + [Vector((sgn * .215, -.06, .2)), Vector((sgn * .19, .13, .21))], .017), 'body', 'yellow', s2)

# 3단계: 학사모 (앞머리가 보이게 뒤로 살짝)
s3 = stage_in(3)
T = Matrix.Translation((0, .02, .895)) @ Matrix.Rotation(math.radians(-10), 4, 'Y') @ Matrix.Rotation(math.radians(9), 4, 'X')


def hat(o, m, show, bone='head'):
    o.matrix_world = T @ o.matrix_world; return add(o, bone, m, show, smooth=False)


def cyl(r0, r1, h, center, seg=40):
    m = bpy.data.meshes.new('cyl'); b = bmesh.new(); bmesh.ops.create_cone(b, cap_ends=True, segments=seg, radius1=r0, radius2=r1, depth=h); b.to_mesh(m); b.free()
    o = bpy.data.objects.new('cyl', m); o.matrix_world = Matrix.Translation(center); return o


add_c = cyl(.145, .13, .09, (0, 0, .005)); hat(add_c, 'navy', s3); add_c.data.polygons.foreach_set('use_smooth', [len(p.vertices) == 4 for p in add_c.data.polygons])
hat(box(Vector((0, 0, .06)), (.18, .18, .011), .006, Matrix.Rotation(math.radians(45), 4, 'Z')), 'navy', s3)
hat(ball(Vector((0, 0, .075)), (.018, .018, .01), None, 16), 'gold', s3)
hat(tube([Vector((0, 0, .078)), Vector((.06, -.05, .08)), Vector((.12, -.1, .078)), Vector((.142, -.118, .05)), Vector((.144, -.12, 0))], .006), 'gold', s3)
hat(cyl(.017, .01, .05, (.144, -.12, -.022), 16), 'gold', s3)

# 4단계: 왕관
s4 = stage_in(4)
m_ = bpy.data.meshes.new('crown'); vs, fs = [], []; N = 60
for i in range(N):
    a = 2 * math.pi * i / N; t = abs(((i / N * 6) % 1) * 2 - 1); h_ = .05 + .075 * t ** 1.3
    for r_, zz in ((.13, -.03), (.15 + .012 * t, h_), (.138 + .012 * t, h_), (.118, -.03)):
        vs.append((r_ * math.cos(a + math.pi / 6 + math.pi / 2), r_ * math.sin(a + math.pi / 6 + math.pi / 2), zz))
for i in range(N):
    for k in range(4): fs.append((i * 4 + k, ((i + 1) % N) * 4 + k, ((i + 1) % N) * 4 + (k + 1) % 4, i * 4 + (k + 1) % 4))
m_.from_pydata(vs, [], fs); crown = bpy.data.objects.new('crown', m_); hat(crown, 'gold', s4); m_.polygons.foreach_set('use_smooth', [True] * len(m_.polygons))
bpy.context.view_layer.update()
for i in range(6):
    a = 2 * math.pi * i / 6 + math.pi / 6 + math.pi / 2
    hat(ball(Vector((.163 * math.cos(a), .163 * math.sin(a), .13)), (.019,) * 3, None, 16), 'gold', s4)
    hat(ball(Vector((.14 * math.cos(a), .14 * math.sin(a), .025)), (.015, .015, .019), None, 16), 'red' if i % 2 else 'blue', s4)


# 기분마다 곁들이는 것
def text(ch, size):
    c = bpy.data.curves.new('t', 'FONT'); c.body = ch; c.size = size; c.extrude = .012; c.bevel_depth = .007; c.bevel_resolution = 3; c.align_x = c.align_y = 'CENTER'
    try: c.font = bpy.data.fonts.load('C:/Windows/Fonts/ariblk.ttf', check_existing=True)
    except Exception: pass
    o = bpy.data.objects.new('t', c); o.matrix_world = Matrix.Rotation(math.radians(90), 4, 'X'); return o


def star(r):
    m = bpy.data.meshes.new('star'); vs = [(0, -.35 * r, 0), (0, .35 * r, 0)]
    for i in range(10):
        a = math.pi / 2 + i * math.pi / 5; q_ = r if i % 2 == 0 else r * .5; vs.append((q_ * math.cos(a), 0, q_ * math.sin(a)))
    fs = [(0, 2 + (i + 1) % 10, 2 + i) for i in range(10)] + [(1, 2 + i, 2 + (i + 1) % 10) for i in range(10)]
    m.from_pydata(vs, [], fs); return bpy.data.objects.new('star', m)


mood_is = lambda *k: (lambda s: s['mood'] in k)
FX = {}
FX['q'] = add(text('?', .24), 'fx', 'teal', mood_is('think'))
FX['z1'] = add(text('Z', .16), 'fx', 'teal', mood_is('sleep')); FX['z2'] = add(text('Z', .12), 'fx', 'teal', mood_is('sleep'))
for i in range(3): FX[f's{i}'] = add(star([.07, .055, .05][i]), 'fx', 'star', mood_is('cheer'), smooth=False)
FX['tear'] = add(ball(Vector(), (.015, .012, .02), None, 16), 'headfx', 'tear', mood_is('sad'))

# ---------- 카메라·조명·바닥 그림자 ----------
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (1, .96, .92, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .62


def area(loc, energy, size, color):
    l = bpy.data.lights.new('a', 'AREA'); l.energy = energy; l.size = size; l.color = color
    o = bpy.data.objects.new('a', l); o.location = loc; o.rotation_euler = (Vector((0, 0, .5)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(o)


area((-1.4, -2.0, 2.2), 62, 1.3, (1, .95, .88)); area((1.8, -1.4, .9), 14, 1.6, (.85, .92, 1)); area((.6, 1.8, 1.9), 55, 1, (1, .97, .92))
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); cam.data.type = 'ORTHO'; cam.data.ortho_scale = 1.23; sc.collection.objects.link(cam); sc.camera = cam
tgt = Vector((0, 0, .585)); cam.location = tgt + Vector((-.78, -3.0, .42)); cam.rotation_euler = (tgt - cam.location).to_track_quat('-Z', 'Y').to_euler()

shm = bpy.data.materials.new('shadow'); shm.use_nodes = True; n2 = shm.node_tree; n2.nodes.clear()
o_, mx, tr, em = (n2.nodes.new(t) for t in ('ShaderNodeOutputMaterial', 'ShaderNodeMixShader', 'ShaderNodeBsdfTransparent', 'ShaderNodeEmission'))
em.inputs[0].default_value = (.03, .02, .015, 1)
tc, gr, mr, mp = (n2.nodes.new(t) for t in ('ShaderNodeTexCoord', 'ShaderNodeTexGradient', 'ShaderNodeMapRange', 'ShaderNodeMapping'))
gr.gradient_type = 'SPHERICAL'; mr.interpolation_type = 'SMOOTHSTEP'; mr.inputs['To Max'].default_value = .34
n2.links.new(tc.outputs['Object'], gr.inputs[0]); n2.links.new(gr.outputs[1], mr.inputs[0]); n2.links.new(mr.outputs[0], mx.inputs[0])
n2.links.new(tr.outputs[0], mx.inputs[1]); n2.links.new(em.outputs[0], mx.inputs[2]); n2.links.new(mx.outputs[0], o_.inputs[0])
if hasattr(shm, 'surface_render_method'): shm.surface_render_method = 'BLENDED'
pm = bpy.data.meshes.new('floor'); pm.from_pydata([(-1, -1, 0), (1, -1, 0), (1, 1, 0), (-1, 1, 0)], [], [(0, 1, 2, 3)]); pm.materials.append(shm)
floor = bpy.data.objects.new('floor', pm); sc.collection.objects.link(floor); floor.visible_shadow = False

sc.render.engine = 'BLENDER_EEVEE'
sc.eevee.taa_render_samples = int(os.environ.get('MASCOT_SAMPLES', 16))
sc.render.use_persistent_data = True
sc.render.film_transparent = True
sc.view_settings.view_transform = 'Standard'
sc.render.resolution_x = sc.render.resolution_y = SIZE
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.image_settings.compression = 20

# 선·글자는 미리 메시로 바꾸고, 안 쓰는 물체는 아예 빼서 빠르게
bpy.context.view_layer.update()
_dg = bpy.context.evaluated_depsgraph_get()
for i, (o, bone, show) in enumerate(parts):
    if o.type == 'MESH': continue
    m = bpy.data.meshes.new_from_object(o.evaluated_get(_dg)); n = bpy.data.objects.new(o.name + '_m', m); n['rest'] = o['rest'][:]
    m.polygons.foreach_set('use_smooth', [True] * len(m.polygons)); sc.collection.objects.link(n)
    for k in FX:
        if FX[k] is o: FX[k] = n
    sc.collection.objects.unlink(o); parts[i] = (n, bone, show)

# ---------- 동작 ----------
S = lambda t, k=1, ph=0: math.sin(2 * math.pi * (t * k + ph))


def pose(mood, t, stage=0):
    """t: 0~1 (한 바퀴). 각도는 도. head/arm: (x 숙임, y 갸웃, z 돌림)"""
    p = dict(head=(0, 0, 0), armR=(0, 0, 0), armL=(0, 0, 0), tail=(0, 0, 10 * S(t, 2)), curl=(0, 6 * S(t, 2, .1), 0),
             lift=0, squash=1 + .012 * S(t), lean=0, eye='open', mouth='smile', brow=False)
    blink = .44 < t < .51
    if mood == 'wave':
        p.update(head=(0, 5 + 3 * S(t), 0), armR=(0, 26 + 15 * S(t, 2), 20, 1.5), armL=(0, 40 + 4 * S(t), -10, 1.05), lean=1.5 * S(t))
        if blink: p['eye'] = 'closed'
    elif mood == 'cheer':
        k = (t * 2) % 1; air = max(0, math.sin(math.pi * min(1, max(0, (k - .2) / .62))))
        land = max(0, 1 - abs(k - .08) / .13)
        p.update(lift=(.045 if stage >= 3 else .09) * air,  # 모자를 쓰면 화면 위로 잘리지 않게 낮게
                  squash=1 + .06 * air - .1 * land, head=(-6 * air, 5 * S(t), 0), armR=(0, 24 + 12 * air, 8, 1.55), armL=(0, -24 - 12 * air, -16, 1.55),
                 curl=(14 * air - 10 * land, 0, 0), eye='smile', mouth='open')
    elif mood == 'happy':
        p.update(head=(0, 7 * S(t), 0), lean=2.5 * S(t), armR=(0, -14 + 6 * S(t, 2), 58, 1.2), armL=(0, 14 - 6 * S(t, 2), -58, 1.2), eye='smile')
    elif mood == 'sad':
        p.update(head=(9 + 2 * S(t), -5, 0), armR=(0, -58, 12), armL=(0, 58, -12), tail=(-6, 0, 3 * S(t)), curl=(-6, 8, 0), squash=.985 + .01 * S(t), mouth='sad', brow=True)
        if blink: p['eye'] = 'closed'
    elif mood == 'think':
        p.update(head=(-3, 11 + 2.5 * S(t), 6), armL=(0, -20 - 3 * S(t, 2), -72, 1.42), armR=(0, -45, 10), mouth='flat')
        if blink or .54 < t < .6: p['eye'] = 'closed'
    elif mood == 'sleep':
        p.update(head=(10 + 3.5 * S(t), 9, 0), armR=(0, -30, 55, 1.1), armL=(0, 30, -55, 1.1), tail=(0, 0, 2 * S(t)), squash=1 + .022 * S(t), eye='closed', mouth='o')
    return p


GROW = [dict(head=1.09, all=.93), dict(head=1.05, all=.96), dict(head=1.01, all=.985), dict(head=.98, all=1.0), dict(head=.97, all=1.01)]
rad = math.radians


def rotm(piv, r, scale=1):
    T_ = Matrix.Translation(piv)
    return T_ @ Matrix.Rotation(rad(r[2]), 4, 'Z') @ Matrix.Rotation(rad(r[1]), 4, 'Y') @ Matrix.Rotation(rad(r[0]), 4, 'X') @ Matrix.Scale(scale, 4) @ T_.inverted()


VH = np.c_[V, np.ones(len(V), np.float32)]
app = lambda m: (VH @ np.array(m, np.float32).T)[:, :3]


def apply(mood, stage, t):
    p = pose(mood, t, stage); g = GROW[stage]
    q = p['squash']; wd = 1 / math.sqrt(q)
    root = Matrix.Translation((0, 0, p['lift'])) @ Matrix.Rotation(rad(p['lean']), 4, 'Y') @ Matrix.Diagonal((wd * g['all'], wd * g['all'], q * g['all'], 1))
    head = root @ rotm(PIV['head'], p['head'], g['head'])
    B = {'body': root, 'head': head, 'fx': Matrix(), 'headfx': head}
    for k in ('armR', 'armL', 'tail'): B[k] = root @ rotm(PIV[k], p[k], p[k][3] if len(p[k]) > 3 else 1)
    B['curl'] = head @ rotm(PIV['curl'], p['curl'])
    co = sum(app(B[k]) * wgt[:, None] for k, wgt in (('body', w_body), ('armR', w_armR), ('armL', w_armL), ('tail', w_tail)))
    hd = app(B['head']) * (1 - w_curl)[:, None] + app(B['curl']) * w_curl[:, None]
    co = co + hd * w_head[:, None]
    tot = (w_body + w_armR + w_armL + w_tail + w_head)[:, None]
    me.vertices.foreach_set('co', (co / tot).astype(np.float32).ravel()); me.update()

    # 곁들이는 것들의 자리 (카메라에서 본 가로 방향 = CX)
    CX = Vector((.968, -.25, 0)); face = Matrix.Rotation(math.radians(-14.5), 4, 'Z')
    up = Matrix.Rotation(math.radians(90), 4, 'X')
    at = lambda u, zz, r=0, s_=1: Matrix.Translation(CX * u + Vector((0, -.45, zz))) @ face @ Matrix.Rotation(rad(r), 4, 'Y') @ Matrix.Scale(s_, 4)
    fx = {'q': at(.42, .97 + .02 * S(t), 10 + 6 * S(t)) @ up}
    for key, ph, u0, s0 in (('z1', 0, .34, 1), ('z2', .5, .34, 1)):
        k = (t + ph) % 1; fx[key] = at(u0 + .13 * k, .86 + .3 * k, 12, max(.001, min(1, k * 4, (1 - k) * 4))) @ up
    for i, (u, zz) in enumerate(((-.47, .9), (.46, 1.0), (.44, .66))): fx[f's{i}'] = at(u, zz, 25 * S(t, 1, i / 3), .75 + .35 * S(t, 2, i / 3))
    k = (t * 1.0) % 1; pt, n = surf(.168, .69 - .085 * k, .008)
    fx['tear'] = Matrix.Translation(pt) @ Matrix.Diagonal((.015, .012, .02, 1)) @ Matrix.Scale(max(.001, min(1, k * 5, (1 - k) * 5)), 4)
    names = {o.name: k for k, o in FX.items()}

    st = dict(mood=mood, stage=stage, eye=p['eye'], mouth=p['mouth'], brow=p['brow'])
    for o, bone, show in parts:
        o.hide_render = o.hide_viewport = not show(st)
        if o.hide_render: continue
        if o.name in names:
            o.matrix_world = B[bone] @ fx[names[o.name]]
        else:
            r = o['rest']; o.matrix_world = B[bone] @ Matrix([r[i:i + 4] for i in range(0, 16, 4)])
    s_ = (1 - 1.8 * p['lift']) * g['all']
    floor.matrix_world = Matrix.Translation((.02, .02, .001)) @ Matrix.Diagonal((.4 * s_, .33 * s_, 1, 1))


import time
T0 = time.time()
for mood in moods:
    for stage in stages:
        if TEST:
            apply(mood, stage, .3); sc.render.filepath = f'{OUT}/test_{mood}_{stage}.png'; bpy.ops.render.render(write_still=True); continue
        d = f'{OUT}/{mood}-{stage}'; os.makedirs(d, exist_ok=True)
        for i in range(FRAMES):
            if os.path.exists(f'{d}/{i:02d}.png'): continue
            apply(mood, stage, i / FRAMES); sc.render.filepath = f'{d}/{i:02d}.png'; bpy.ops.render.render(write_still=True)
print('DONE', round(time.time() - T0, 1))
