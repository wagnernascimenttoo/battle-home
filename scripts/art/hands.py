"""Gera as mãos enluvadas em primeira pessoa (arte original do Battle Home).

Modelagem por campo de distância (SDF): cápsulas e elipsoides fundidos, triangulados por
marching cubes. Eixos em metros, iguais aos de client/src/gl/deagle.js: cano para -Z, cima +Y.

    pip install numpy scikit-image trimesh fast-simplification
    python scripts/art/hands.py client/src/assets      # grava hands.glb e hand-support.glb
    (depois: npx @gltf-transform/cli meshopt ARQUIVO ARQUIVO --level medium)
"""
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import trimesh
from skimage.measure import marching_cubes

GLOVE = np.array([0.022, 0.021, 0.020])
PAD = np.array([0.012, 0.013, 0.015])
CUFF = np.array([0.008, 0.130, 0.100])
SLEEVE = np.array([0.060, 0.070, 0.050])


def capsule(P, a, b, ra, rb=None):
    rb = ra if rb is None else rb
    a, b = np.asarray(a, float), np.asarray(b, float)
    ab = b - a
    t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(P - (a + t[..., None] * ab), axis=-1) - (ra + (rb - ra) * t)


def ellipsoid(P, c, r):
    q = (P - np.asarray(c)) / np.asarray(r)
    k = np.linalg.norm(q, axis=-1)
    return (k - 1) * min(r)


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def chain(P, pts, radii, k=0.004):
    d = None
    for i in range(len(pts) - 1):
        c = capsule(P, pts[i], pts[i + 1], radii[i], radii[i + 1])
        d = c if d is None else smin(d, c, k)
    return d


def glove(P, palm, fingers, thumb, pads, wrist):
    d = None
    for a, b, ra, rb in palm:
        c = capsule(P, a, b, ra, rb)
        d = c if d is None else smin(d, c, 0.016)
    d = smin(d, chain(P, *wrist), 0.018)
    for pts, radii in fingers:
        d = smin(d, chain(P, pts, radii), 0.0035)
    d = smin(d, chain(P, *thumb), 0.007)
    pad = np.min([ellipsoid(P, c, r) for c, r in pads], axis=0)
    return d, pad


def right():
    ys = [-0.056, -0.075, -0.093]
    fingers = [([(.034, y + .004, -.030), (.030, y, -.056), (.006, y, -.071), (-.019, y, -.058), (-.026, y, -.040)],
                [.0112, .0108, .0100, .0096, .0088]) for y in ys]
    fingers.append(([(.032, -.038, -.028), (.029, -.033, -.056), (.017, -.038, -.080), (.002, -.043, -.082)],
                    [.0112, .0102, .0092, .0084]))
    palm = [((.014, -.046, .014), (.018, -.098, .026), .022, .023), ((.030, -.046, -.018), (.031, -.092, -.014), .0165, .0165),
            ((.002, -.036, .010), (.020, -.044, .006), .0125, .017)]
    thumb = ([(.006, -.038, .012), (-.014, -.036, .006), (-.024, -.031, -.018), (-.023, -.027, -.042)], [.0135, .0128, .0110, .0092])
    pads = [((.0445, y + .006, -.026), (.0055, .0078, .0110)) for y in [-.040] + ys]
    wrist = ([(.018, -.088, .026), (.032, -.118, .070), (.044, -.142, .105)], [.026, .026, .029])
    sleeve = [(.027, -.108, .054), (.060, -.172, .155), (.112, -.250, .330)], [.032, .040, .052]
    return dict(palm=palm, fingers=fingers, thumb=thumb, pads=pads, wrist=wrist), sleeve


def left():
    ys = [-0.060, -0.079, -0.097, -0.113]
    fingers = [([(-.041, y + .002, -.022), (-.037, y, -.056), (-.012, y, -.086), (.020, y, -.083), (.038, y, -.064)],
                [.0116, .0110, .0104, .0098, .0090]) for y in ys]
    palm = [((-.034, -.054, .008), (-.036, -.104, .010), .020, .021), ((-.042, -.062, -.018), (-.043, -.106, -.016), .0150, .0145)]
    thumb = ([(-.032, -.050, .008), (-.037, -.040, -.018), (-.034, -.031, -.046), (-.029, -.026, -.072)], [.0150, .0128, .0112, .0094])
    pads = [((-.0535, y + .003, -.022), (.0055, .0078, .0110)) for y in ys]
    wrist = ([(-.036, -.092, .012), (-.048, -.120, .060), (-.060, -.146, .098)], [.025, .026, .029])
    sleeve = [(-.043, -.108, .040), (-.076, -.174, .145), (-.130, -.252, .325)], [.032, .040, .052]
    return dict(palm=palm, fingers=fingers, thumb=thumb, pads=pads, wrist=wrist), sleeve


def support():
    """Mão esquerda por baixo do guarda-mão do fuzil: palma para cima, dedos subindo pela direita."""
    zs = [-.306, -.286, -.267, -.249]
    fingers = [([(-.029, .000, z), (-.010, -.011, z), (.021, -.004, z), (.0365, .020, z), (.032, .043, z)],
                [.0118, .0114, .0106, .0098, .0088]) for z in zs]
    palm = [((-.022, -.013, -.302), (-.020, -.016, -.250), .0165, .0180), ((-.028, -.006, -.296), (-.030, -.014, -.244), .0150, .0170)]
    thumb = ([(-.030, -.004, -.248), (-.040, .018, -.262), (-.037, .038, -.282), (-.028, .052, -.300)], [.0150, .0128, .0112, .0094])
    pads = [((-.0415, -.006, z), (.0060, .0100, .0078)) for z in zs]
    wrist = ([(-.027, -.018, -.244), (-.044, -.046, -.195), (-.062, -.076, -.140)], [.024, .025, .028])
    sleeve = [(-.049, -.055, -.178), (-.098, -.133, -.030), (-.155, -.220, .150)], [.032, .040, .050]
    return dict(palm=palm, fingers=fingers, thumb=thumb, pads=pads, wrist=wrist), sleeve


def build(hand, sleeve, lo, hi, step=0.0017, target=5000):
    axes = [np.arange(l, h, step) for l, h in zip(lo, hi)]
    P = np.stack(np.meshgrid(*axes, indexing='ij'), -1).astype(np.float32)

    def parts(Q):
        g, pad = glove(Q, **hand)
        pts, rad = sleeve
        s = chain(Q, pts, rad, 0.02)
        a, b = np.array(pts[0]), np.array(pts[-1])
        along = (Q - a) @ ((b - a) / np.linalg.norm(b - a))
        # dobras do tecido
        s = s + 0.0016 * np.sin(along * 150 + 9 * Q[..., 0] * 10) * np.clip(along * 14, 0, 1) \
              + 0.0010 * np.sin(Q[..., 1] * 210 + along * 60)
        s = np.maximum(s, -along)  # boca da manga reta
        cuff = np.maximum(chain(Q, pts, [r + 0.0028 for r in rad], 0.02), np.abs(along - 0.008) - 0.0075)
        return g, pad, s, cuff

    g, pad, s, cuff = parts(P)
    vol = np.minimum(np.minimum(smin(g, pad, 0.0015), s), cuff)
    v, f, _, _ = marching_cubes(vol, 0, spacing=(step,) * 3)
    v += np.array(lo)
    m = trimesh.Trimesh(v, f[:, ::-1], process=True)
    if m.volume < 0:
        m.invert()
    m = max(m.split(only_watertight=False), key=lambda x: len(x.faces))
    trimesh.smoothing.filter_taubin(m, iterations=6)
    m = m.simplify_quadric_decimation(face_count=target)
    V = np.asarray(m.vertices)
    g, pad, s, cuff = parts(V)
    kind = np.argmin(np.stack([g, pad - 0.0006, s, cuff - 0.0004]), axis=0)
    col = np.stack([GLOVE, PAD, SLEEVE, CUFF])[kind]
    # oclusão ambiente: quanto do volume ocupa a vizinhança na direção da normal
    N = np.asarray(m.vertex_normals)
    occ = np.zeros(len(V))
    for h in (0.004, 0.009, 0.016, 0.026):
        q = parts(V + N * h)
        occ += np.clip(h - np.minimum(np.minimum(q[0], q[1]), np.minimum(q[2], q[3])), 0, None) / h
    ao = np.clip(1 - 0.42 * occ, 0.18, 1)
    rgba = np.concatenate([np.clip(col * ao[:, None], 0, 1), np.ones((len(V), 1))], 1)
    m.visual = trimesh.visual.ColorVisuals(m, vertex_colors=(rgba * 255).astype(np.uint8))
    _ = m.vertex_normals
    return m


JOBS = {
    'hands.glb': {
        'right': (right, (-.05, -.31, -.105), (.175, -.012, .335)),
        'left': (left, (-.195, -.31, -.110), (.060, -.012, .330)),
    },
    'hand-support.glb': {'left': (support, (-.215, -.280, -.330), (.056, .070, .155))},
}

if __name__ == '__main__':
    with ProcessPoolExecutor(3) as pool:
        running = {f: {n: pool.submit(build, *pose(), lo, hi) for n, (pose, lo, hi) in parts.items()} for f, parts in JOBS.items()}
        for file, parts in running.items():
            scene = trimesh.Scene()
            for name, job in parts.items():
                scene.add_geometry(job.result(), node_name=name, geom_name=name)
            with open(f'{sys.argv[1]}/{file}', 'wb') as out:
                out.write(scene.export(file_type='glb'))
            print(file, {k: len(g.faces) for k, g in scene.geometry.items()})
