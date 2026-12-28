import { MeshBuilder, Mesh, VertexData, Color3, StandardMaterial, TransformNode, Vector3, VertexBuffer } from './babylon.js';

export function mat(scene, name, color, o = {}) {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.FromHexString(color);
  m.specularColor = new Color3(1, 1, 1).scale(o.spec ?? 0.08);
  m.specularPower = o.power ?? 40;
  if (o.emit) { m.emissiveColor = Color3.FromHexString(o.emit); m.disableLighting = true; }
  if (o.alpha) m.alpha = o.alpha;
  m.useLogarithmicDepth = true;
  return m;
}

export function tint(mesh, color) {
  const c = Color3.FromHexString(color), n = mesh.getTotalVertices(), a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b, 1], i * 4);
  mesh.setVerticesData(VertexBuffer.ColorKind, a);
  return mesh;
}

/** Scenery templates as flat-shaded VertexData. `r` is the collision radius at scale 1. */
export function propTemplates(scene) {
  const cyl = (h, b, t, y, col, tess = 6, x = 0, z = 0) => {
    const m = MeshBuilder.CreateCylinder('t', { height: h, diameterBottom: b, diameterTop: t, tessellation: tess }, scene);
    m.position.set(x, y + h / 2, z); return tint(m, col);
  };
  const ico = (sx, sy, sz, y, col, x = 0, z = 0) => {
    const m = MeshBuilder.CreateIcoSphere('t', { radius: 1, subdivisions: 1 }, scene);
    m.scaling.set(sx, sy, sz); m.position.set(x, y, z); m.rotation.y = x + y; return tint(m, col);
  };
  const lean = (m, x, z) => { m.rotation.x = x; m.rotation.z = z; return m; };
  const done = (parts, r) => {
    const m = Mesh.MergeMeshes(parts, true, true);
    m.convertToFlatShadedMesh();
    const data = VertexData.ExtractFromMesh(m); m.dispose();
    return { data, r };
  };
  // `low` is the same tree from far away: a few triangles instead of hundreds.
  const open = (h, b, t, y, col, tess) => { const m = MeshBuilder.CreateCylinder('t', { height: h, diameterBottom: b, diameterTop: t, tessellation: tess, cap: Mesh.NO_CAP }, scene); m.position.y = y + h / 2; return tint(m, col); };
  const gem = (r, h, y, col) => { const m = MeshBuilder.CreatePolyhedron('t', { type: 1, size: 1 }, scene); m.scaling.set(r, h, r); m.position.y = y; return tint(m, col); };
  const pine = (a, b, c) => ({ ...done([cyl(2.4, 0.9, 0.6, -0.6, '#6b4a30'), cyl(3.2, 4.4, 0.8, 1.6, a, 7), cyl(2.8, 3.4, 0.5, 3.6, b, 7), cyl(2.6, 2.4, 0, 5.4, c, 7)], 0.6), low: done([open(6.6, 4, 0, 1.4, b, 4)]).data });
  const box = (sx, sy, sz, y, col, x = 0, z = 0) => { const m = MeshBuilder.CreateBox('t', { width: sx, height: sy, depth: sz }, scene); m.position.set(x, y, z); return tint(m, col); };
  return {
    // Street furniture in real sizes. The front looks along +z, towards the road.
    lamp: { ...done([cyl(5.6, 0.2, 0.1, 0, '#4a4f55'), box(0.08, 0.08, 1.3, 5.55, '#4a4f55', 0, 0.6), box(0.26, 0.12, 0.6, 5.5, '#f3ead0', 0, 1.2)], 0.15), low: done([open(5.6, 0.18, 0.1, 0, '#4a4f55', 3), gem(0.3, 0.15, 5.55, '#f3ead0')]).data },
    signal: done([cyl(2.7, 0.14, 0.12, 0, '#3c4046'), box(0.34, 1, 0.26, 3.1, '#1d2023'), ...[['#4a1613', 3.42], ['#4a3712', 3.1], ['#123f1e', 2.78]].map(([c, y]) => box(0.2, 0.2, 0.06, y, c, 0, 0.15))], 0.15),
    busstop: done([cyl(2.7, 0.09, 0.09, 0, '#6d747c'), box(0.55, 0.55, 0.06, 2.6, '#1f5fae'), box(0.36, 0.24, 0.08, 2.62, '#ffffff'), box(0.4, 0.6, 0.05, 1.5, '#e9ecef')], 0.15),
    bench: done([box(1.7, 0.07, 0.45, 0.45, '#8a6238'), box(1.7, 0.4, 0.06, 0.75, '#8a6238', 0, -0.22), box(0.08, 0.45, 0.42, 0.22, '#3b3f44', -0.7), box(0.08, 0.45, 0.42, 0.22, '#3b3f44', 0.7)], 0.5),
    bin: done([cyl(0.85, 0.42, 0.5, 0, '#4c6b54', 8), cyl(0.08, 0.54, 0.5, 0.85, '#2e3d33', 8)], 0.25),
    postbox: done([box(0.5, 1.15, 0.42, 0.62, '#d8b01c'), box(0.36, 0.06, 0.04, 0.98, '#26282b', 0, 0.21)], 0.3),
    fountain: done([cyl(0.55, 3, 3, 0, '#a7a196', 12), cyl(0.05, 2.6, 2.6, 0.53, '#4f93b0', 12), cyl(1.3, 0.5, 0.3, 0.4, '#a7a196', 8), cyl(0.12, 0.4, 1.1, 1.6, '#a7a196', 10)], 1.6),
    hydrant: done([cyl(0.65, 0.24, 0.22, 0, '#c8352b', 7), cyl(0.12, 0.28, 0.08, 0.65, '#c8352b', 7), box(0.4, 0.12, 0.12, 0.45, '#c8352b')], 0.2),
    bollard: done([cyl(0.9, 0.14, 0.12, 0, '#5a5f66', 6)], 0.12),
    house: done([box(1, 1.3, 0.8, 0.3, '#cfc6b8'), box(1.04, 0.12, 0.84, 0.98, '#9a5a44')], 0.6),
    tower: done([box(1, 1.1, 1, 0.45, '#8f9aa6'), ...[0.2, 0.4, 0.6, 0.8].map((y) => box(1.015, 0.08, 1.015, y, '#3f4a58')), box(0.5, 0.06, 0.5, 1.02, '#6d7680')], 0.6),
    pine: pine('#2f6b3a', '#377a41', '#43894a'),
    snowpine: pine('#4d7a80', '#a9c9d4', '#eef6fa'),
    round: { ...done([cyl(3.6, 0.8, 0.5, -0.6, '#77543a'), ico(2, 1.7, 2, 4, '#5f9a3a'), ico(1.4, 1.2, 1.3, 5, '#72ad48', 0.9, 0.5), ico(1.2, 1, 1.2, 4.2, '#4f8a35', -1.2, -0.6)], 0.6), low: done([open(3, 0.7, 0.5, -0.4, '#77543a', 3), gem(2, 1.7, 4.3, '#61993c')]).data },
    rock: (col) => done([ico(1.3, 0.9, 1.1, 0.2, col), ico(0.7, 0.55, 0.8, 0.1, col, 1.2, 0.5)], 1.3),
    palm: { ...done([lean(cyl(6.2, 0.5, 0.32, -0.4, '#8a6a48', 6), 0.05, 0.06), ...[0, 1, 2, 3, 4, 5, 6].map((i) => { const m = ico(1.7, 0.1, 0.42, 5.6, i % 2 ? '#4f9a44' : '#62ad4e', Math.cos(i * 0.9) * 1.35 - 0.3, Math.sin(i * 0.9) * 1.35 + 0.25); m.rotation.y = -i * 0.9; m.rotation.z = -0.32; return m; })], 0.5), low: done([open(6, 0.5, 0.3, -0.4, '#8a6a48', 3), gem(2.2, 0.55, 5.5, '#58a449')]).data },
    cactus: done([cyl(4.6, 0.95, 0.75, -0.5, '#5d7a45', 7), cyl(0.5, 1.9, 1.7, 1.8, '#5d7a45', 5, 0.4), cyl(1.8, 0.6, 0.5, 2, '#6b8a50', 6, 1.2), cyl(0.7, 0.75, 0, 4.1, '#e07a6a', 6)], 0.7),
    shard: done([lean(cyl(6, 1.5, 0.2, -0.8, '#8fd3ee', 5), 0.12, 0.1), lean(cyl(4, 1.1, 0.1, -0.6, '#b9e8f7', 5, 1), 0.1, -0.5), lean(cyl(3, 0.9, 0.1, -0.5, '#6db7da', 5, -0.8, 0.5), 0.5, 0.35)], 1.1),
    spike: done([lean(cyl(7, 2.6, 0.2, -1, '#2c2628', 5), 0.1, 0.12), lean(cyl(4, 1.6, 0.1, -0.8, '#4a3c3c', 5, 1.4, 0.6), 0.1, -0.35)], 1.2),
    mushroom: done([cyl(5, 0.9, 0.6, -0.6, '#e6d8c8', 7), cyl(1.5, 5, 1.6, 3.9, '#d1477e', 9), cyl(0.35, 4.2, 5, 3.6, '#f0b3c8', 9), cyl(1.8, 0.4, 0.3, -0.4, '#e6d8c8', 6, 1.8, 0.7), cyl(0.7, 1.8, 0.4, 1.3, '#38b8a6', 7, 1.8, 0.7)], 0.6),
  };
}

export function buildShip(scene) {
  const root = new TransformNode('ship', scene);
  const hull = mat(scene, 'hull', '#e4e2dc', { spec: 0.35 }), dark = mat(scene, 'hullDark', '#39414d', { spec: 0.25 });
  const trim = mat(scene, 'trim', '#e2622b', { spec: 0.2 }), glass = mat(scene, 'glass', '#123248', { spec: 1, power: 120 });
  const fire = mat(scene, 'fire', '#000000', { emit: '#7fd4ff', alpha: 0.85 }), core = mat(scene, 'core', '#000000', { emit: '#e8faff' });
  const add = (m, material, x, y, z) => { m.material = material; m.parent = root; m.position.set(x, y, z); return m; };
  const flat = (m) => { m.convertToFlatShadedMesh(); return m; };

  // Fuselage: a turned profile laid along +Z and slightly flattened.
  const prof = [[0, -4], [0.95, -3.9], [1.25, -2.5], [1.35, -0.5], [1.15, 1.6], [0.7, 3.6], [0.28, 5], [0, 5.3]].map(([r, y]) => new Vector3(r, y, 0));
  const body = add(flat(MeshBuilder.CreateLathe('body', { shape: prof, tessellation: 12, sideOrientation: Mesh.DOUBLESIDE }, scene)), hull, 0, 0, 0);
  body.rotation.x = Math.PI / 2; body.scaling.z = 0.78;
  const canopy = add(MeshBuilder.CreateSphere('canopy', { diameter: 1, segments: 12 }, scene), glass, 0, 0.72, 1.5);
  canopy.scaling.set(1.35, 1.25, 3.2); canopy.rotation.x = 0.14;
  add(MeshBuilder.CreateBox('spine', { width: 0.5, height: 0.4, depth: 3.2 }, scene), dark, 0, 1, -1.9);
  add(MeshBuilder.CreateBox('belly', { width: 1.5, height: 0.35, depth: 4.6 }, scene), dark, 0, -0.95, -0.8);

  const flames = [];
  for (const s of [-1, 1]) {
    // Swept wing: top and bottom outlines joined into a thin wedge.
    const top = [[1, .1, 1], [5.2, -.25, -2], [5.2, -.25, -3.2], [1, .1, -3.2]], bot = top.map(([x, y, z]) => [x, y - (x < 2 ? .3 : .1), z]);
    const pos = [...top, ...bot].flatMap(([x, y, z]) => [x * s, y, z]);
    const idx = [0,1,2, 0,2,3, 4,6,5, 4,7,6, 0,4,5, 0,5,1, 1,5,6, 1,6,2, 2,6,7, 2,7,3];
    const vd = new VertexData(); vd.positions = pos; vd.indices = s > 0 ? idx : idx.slice().reverse();
    vd.normals = []; VertexData.ComputeNormals(vd.positions, vd.indices, vd.normals);
    const wing = new Mesh('wing', scene); vd.applyToMesh(wing); add(flat(wing), hull, 0, 0, 0);
    wing.material = hull.clone('wingMat'); wing.material.backFaceCulling = false; wing.material.twoSidedLighting = true;
    const stripe = add(MeshBuilder.CreateBox('stripe', { width: 0.5, height: 0.14, depth: 1.7 }, scene), trim, s * 4.6, -0.24, -2.5);
    stripe.rotation.z = -s * 0.085;
    const fin = add(MeshBuilder.CreateBox('fin', { width: 0.12, height: 1.5, depth: 1.3 }, scene), trim, s * 5.2, 0.25, -2.8);
    fin.rotation.x = -0.35;
    const eng = add(flat(MeshBuilder.CreateCylinder('eng', { height: 3.4, diameterTop: 1.15, diameterBottom: 1.4, tessellation: 12 }, scene)), dark, s * 1.75, 0, -2.5);
    eng.rotation.x = Math.PI / 2;
    const ring = add(MeshBuilder.CreateTorus('ring', { diameter: 1.25, thickness: 0.22, tessellation: 16 }, scene), trim, s * 1.75, 0, -0.85);
    ring.rotation.x = Math.PI / 2;
    const noz = add(MeshBuilder.CreateCylinder('noz', { height: 0.1, diameter: 1, tessellation: 16 }, scene), core, s * 1.75, 0, -4.22);
    noz.rotation.x = Math.PI / 2;
    const fl = add(MeshBuilder.CreateCylinder('flame', { height: 1, diameterTop: 0.95, diameterBottom: 0, tessellation: 12 }, scene), fire, s * 1.75, 0, -4.2);
    fl.rotation.x = Math.PI / 2; fl.setPivotPoint(new Vector3(0, 0.5, 0)); fl.position.z = -4.7; flames.push(fl);
  }
  // Landing gear, folded away in flight.
  const gear = new TransformNode('gear', scene); gear.parent = root;
  for (const [x, z] of [[0, 2.6], [-1.9, -2], [1.9, -2]]) {
    const leg = MeshBuilder.CreateCylinder('leg', { height: 1.5, diameter: 0.18 }, scene), pad = MeshBuilder.CreateCylinder('pad', { height: 0.14, diameter: 0.8, tessellation: 10 }, scene);
    leg.material = pad.material = dark; leg.parent = pad.parent = gear; leg.position.set(x, -1.2, z); pad.position.set(x, -1.93, z);
  }
  return { root, flames, gear, canopy, hull, dark };
}

export function buildAstronaut(scene) {
  const root = new TransformNode('astro', scene);
  const suit = mat(scene, 'suit', '#f1efe9', { spec: 0.15 }), dark = mat(scene, 'suitDark', '#4a5260'), org = mat(scene, 'suitTrim', '#e2622b');
  const visor = mat(scene, 'visor', '#e0a23c', { spec: 1, power: 90 }), fire = mat(scene, 'jet', '#000000', { emit: '#7fd4ff', alpha: 0.85 });
  const put = (m, material, parent, x, y, z) => { m.material = material; m.parent = parent; m.position.set(x, y, z); return m; };
  const box = (w, h, d) => MeshBuilder.CreateBox('b', { width: w, height: h, depth: d }, scene);
  const cap = (r, h) => MeshBuilder.CreateCapsule('c', { radius: r, height: h, tessellation: 12 }, scene);
  put(cap(0.3, 0.95), suit, root, 0, 1.08, 0);
  put(MeshBuilder.CreateTorus('belt', { diameter: 0.56, thickness: 0.1, tessellation: 16 }, scene), org, root, 0, 0.86, 0);
  put(MeshBuilder.CreateSphere('head', { diameter: 0.58, segments: 12 }, scene), suit, root, 0, 1.68, 0);
  const v = put(MeshBuilder.CreateSphere('visor', { diameter: 0.48, segments: 12 }, scene), visor, root, 0, 1.69, 0.1); v.scaling.y = 0.78;
  put(box(0.5, 0.62, 0.24), dark, root, 0, 1.18, -0.36);
  const jets = [-1, 1].map((s) => {
    put(MeshBuilder.CreateCylinder('tank', { height: 0.6, diameter: 0.2 }, scene), org, root, s * 0.17, 1.12, -0.5);
    return put(MeshBuilder.CreateCylinder('jet', { height: 0.7, diameterTop: 0.16, diameterBottom: 0 }, scene), fire, root, s * 0.17, 0.47, -0.5);
  });
  const limb = (x, y, r, h, end) => {
    const p = new TransformNode('limb', scene); p.parent = root; p.position.set(x, y, 0);
    put(cap(r, h), suit, p, 0, -h / 2 + r, 0);
    put(end === 'boot' ? box(0.22, 0.16, 0.36) : MeshBuilder.CreateSphere('hand', { diameter: 0.2, segments: 8 }, scene), dark, p, 0, -h + r + 0.02, end === 'boot' ? 0.05 : 0);
    return p;
  };
  const legs = [limb(-0.16, 0.72, 0.13, 0.78, 'boot'), limb(0.16, 0.72, 0.13, 0.78, 'boot')];
  const arms = [limb(-0.39, 1.36, 0.1, 0.68), limb(0.39, 1.36, 0.1, 0.68)];
  arms[0].rotation.z = -0.18; arms[1].rotation.z = 0.18;
  return { root, legs, arms, jets };
}
