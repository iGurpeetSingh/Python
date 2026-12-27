import { SoftwareRenderer } from './software.js'
import * as T from 'three'
import { camera, clamp, distance, EDGE, rng, TAU, weapons } from './world.js'

const box = new T.BoxGeometry().toNonIndexed(),
  stone = new T.DodecahedronGeometry(0.5),
  facet = new T.IcosahedronGeometry(0.5, 0)
const cone = new T.ConeGeometry(0.5, 1, 7).toNonIndexed(),
  pipe = new T.CylinderGeometry(0.5, 0.5, 1, 9).toNonIndexed()
const tint = new T.Color(),
  matrix = new T.Matrix4(),
  normal = new T.Matrix3(),
  tmp = new T.Vector3(),
  rot = new T.Euler()
const lit = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true })
const plain = new T.MeshBasicMaterial({ vertexColors: true })
// Merge decorations up front. Each chunk or joint is one draw, independent of detail.
class Batch {
  constructor() {
    this.p = []
    this.n = []
    this.c = []
  }
  add(g, col, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0) {
    matrix
      .makeRotationFromEuler(rot.set(rx, ry, rz, 'YXZ'))
      .scale(tmp.set(w, h, d))
      .setPosition(x, y, z)
    normal.getNormalMatrix(matrix)
    tint.set(col)
    const { position, normal: n } = g.attributes
    for (let i = 0; i < position.count; i++) {
      tmp.fromBufferAttribute(position, i).applyMatrix4(matrix)
      this.p.push(tmp.x, tmp.y, tmp.z)
      tmp.fromBufferAttribute(n, i).applyNormalMatrix(normal)
      this.n.push(tmp.x, tmp.y, tmp.z)
      this.c.push(tint.r, tint.g, tint.b)
    }
  }
  box(...a) {
    this.add(box, ...a)
  }
  rock(...a) {
    this.add(stone, ...a)
  }
  pole(...a) {
    this.add(pipe, ...a)
  }
  cone(...a) {
    this.add(cone, ...a)
  }
  mesh(material = lit) {
    const geo = new T.BufferGeometry()
    for (const [k, values] of [
      ['position', this.p],
      ['normal', this.n],
      ['color', this.c],
    ])
      geo.setAttribute(k, new T.Float32BufferAttribute(values, 3))
    return new T.Mesh(geo, material)
  }
}
const ink = 0x172336,
  gunmetal = 0x34455a,
  white = 0xf5f1d8,
  amber = 0xff761f,
  cyan = 0x2ee8ff
const mod = (hex, f) => new T.Color(hex).multiplyScalar(f)
const unit = (geo, hex, opt = {}) => new T.Mesh(geo, new T.MeshBasicMaterial({ color: hex, ...opt }))
function shadow(b, x, z, w, d, land, y = 0.032) {
  b.pole(mod(land, 0.6), x, y, z, w, 0.009, d)
}
function building(b, o, t) {
  const { x, z, w, d, h, style: i } = o
  const paint = [0xebe6d0, 0x94b2b5, 0xe0b071, 0xf1dbbc][i]
  const trim = [0x336083, 0xb64a30, 0x445369, 0x227480][i]
  b.box(0x8e8d84, x, 0.046, z, w + 0.4, 0.09, d + 0.4)
  b.box(mod(t.land, 0.64), x + 0.9, 0.022, z + 0.6, w + 1.4, 0.012, d + 0.8)
  for (const sign of [-1, 1]) {
    b.box(paint, x + (sign * w) / 2, h / 2, z, 0.35, h, d)
    b.box(trim, x + (sign * w) / 2, 0.45, z, 0.4, 0.85, d)
    b.box(trim, x + (sign * w) / 2, 3.5, z, 0.42, 0.27, d)
    for (const side of [-1, 1]) {
      const cx = x + (side * (w + 2.8)) / 4,
        cz = z + (sign * d) / 2
      b.box(paint, cx, h / 2, cz, (w - 2.8) / 2, h, 0.35)
      b.box(trim, cx, 0.45, cz, (w - 2.8) / 2, 0.86, 0.42)
      b.box(ink, cx, 1.95, cz + sign * 0.2, 1.55, 1.36, 0.1)
      b.box(0x59899f, cx, 2, cz + sign * 0.26, 1.32, 1.15, 0.04)
      b.box(white, cx, 1.3, cz + sign * 0.27, 1.82, 0.12, 0.25)
      b.box(trim, x + side * 1.42, 1.45, cz, 0.12, 2.9, 0.44)
      b.box(trim, x + (side * w) / 2, 2, cz, 0.46, 4, 0.46)
    }
    b.box(paint, x, 3.37, z + (sign * d) / 2, w, 1.12, 0.35)
    b.box(trim, x, 2.86, z + sign * (d / 2 + 0.34), 3.45, 0.17, 1.1)
    b.box(white, x, 3.45, z + sign * (d / 2 + 0.215), 1.16, 0.31, 0.1)
  }
  b.box(ink, x, h, z, w + 0.95, 0.22, d + 0.95)
  if (i % 2 === 0) {
    for (const s of [-1, 1])
      b.box(t.roof, x, h + 0.65, z + s * (d / 4 + 0.19), w + 1.05, 0.24, d * 0.55 + 0.57, s * 0.27)
    b.box(0x6c7f87, x + w * 0.3, h + 1.3, z - 0.85, 0.75, 2.5, 0.76)
  } else {
    b.box(t.roof, x, h + 0.19, z, w + 0.74, 0.21, d + 0.74)
    b.box(0xb5c0b6, x - w * 0.24, h + 0.69, z, 2.35, 1.1, 1.7)
    for (let j = 0; j < 4; j++) b.box(gunmetal, x - w * 0.24, h + 0.37 + j * 0.19, z + 0.86, 1.89, 0.09, 0.05)
    b.pole(ink, x + 2, h + 2, z - 2, 0.09, 3.6, 0.09)
    b.pole(white, x + 2, h + 3.5, z - 2, 1.27, 0.18, 1.27, 0.8, 0, 0.6)
  }
}
function vegetation(b, o, index, t) {
  const { x, z, h, style: a } = o
  shadow(b, x + 0.35, z + 0.25, h * 0.67, h * 0.56, t.land)
  if (index === 1) {
    b.pole(0x437450, x, h * 0.32, z, 0.79, h * 0.64, 0.79)
    for (const s of [-1, 1]) {
      const y = (0.26 + s * 0.06) * h
      b.pole(0x51845b, x + s * 0.52, y, z, 0.41, 1.18, 0.41, 0, 0, Math.PI / 2)
      b.pole(0x51845b, x + s * 0.99, y + 0.57, z, 0.47, 1.54, 0.47)
    }
    b.rock(0xf38542, x, h * 0.65, z, 0.46, 0.5, 0.46)
  } else if (index === 2 || a < 0.39) {
    b.pole(0x694839, x, h * 0.22, z, 0.68, h * 0.48, 0.68)
    for (let j = 0; j < 3; j++) {
      const w = h * (0.65 - j * 0.11),
        y = h * (0.4 + j * 0.216)
      b.cone(mod(t.foliage, 0.72 + j * 0.25), x, y, z, w, h * 0.59, w)
      if (index === 2) b.cone(0xe6f6ff, x, y + h * 0.098, z, w * 0.82, h * 0.44, w * 0.82)
    }
  } else {
    b.pole(0x81593a, x, h * 0.4, z, 0.68, h * 0.8, 0.68)
    if (a > 0.68) {
      for (let j = 0; j < 8; j++) {
        const r = (j * TAU) / 8 + a,
          dist = h * 0.209
        b.add(
          facet,
          j % 2 ? 0x4ba04d : 0x2c8655,
          x + Math.sin(r) * dist,
          0.78 * h + (j % 2) * 0.49,
          z + Math.cos(r) * dist,
          h * 0.34,
          0.94,
          h * 0.67,
          0.21,
          r,
          0.12,
        )
      }
    } else {
      b.rock(0x287a51, x, 0.64 * h, z, h * 0.78, h * 0.52, h * 0.73)
      b.rock(0x52a34f, x - 0.65, 0.82 * h, z, h * 0.61, h * 0.55, h * 0.59)
      b.rock(0x7aba4d, x + 1.09, 0.71 * h, z + 0.55, h * 0.56, h * 0.48, h * 0.5)
    }
  }
}
function decor(b, o, i, t) {
  const { x, z, w, h, d, style } = o
  if (o.type === 'tree') return vegetation(b, o, i, t)
  if (o.type === 'rock') {
    shadow(b, x + 0.4, z, w * 1.28, d * 1.2, t.land)
    b.rock([0x737e7e, 0x964428, 0x758798][i], x, h * 0.34, z, w * 1.25, h * 1.28, d * 1.35, 0, style, 0.3)
    if (i === 2) b.rock(0xf3fcff, x, h * 0.79, z, w * 1.06, h * 0.51, d, 0.12)
  } else if (o.type === 'cargo') {
    const color = [0xca5137, 0x3885af, 0xe69939, 0x27877b][style]
    b.box(color, x, h / 2, z, w, h, d)
    for (const s of [-1, 1]) {
      for (let j = -2.5; j < 2.55; j += 0.45)
        b.box(mod(color, 0.74), x + j, h / 2, z + (s * d) / 2, 0.13, h - 0.19, 0.11)
      b.box(ink, x, h - 0.03, z + (s * d) / 2, w + 0.12, 0.13, 0.14)
      b.box(white, x + 1, 1.75, z + s * (d / 2 + 0.09), 0.73, 0.3, 0.06)
      for (const a of [-1, 1]) b.box(white, x + (s * w) / 2, h / 2, z + a * 0.49, 0.12, h, 0.09)
    }
  } else if (o.type === 'box') {
    b.box(0xba8551, x, h / 2, z, w, h, d)
    for (const s of [-1, 1]) {
      b.box(0x705036, x, h / 2 + s * (h / 2 - 0.14), z, w + 0.08, 0.19, d + 0.08)
      b.box(0x966334, x + s * 0.56, h / 2, z, 0.16, h + 0.03, d + 0.05)
    }
  } else return
  b.box(mod(t.land, 0.57), x + 0.49, 0.029, z + 0.23, w + 0.6, 0.012, d + 0.55)
}
function backdrop(scene, world) {
  const { theme: t, index } = world,
    r = rng(t.seed + 57)
  scene.background = new T.Color(t.fog)
  scene.fog = new T.Fog(t.fog, 56, 183)
  scene.add(new T.HemisphereLight(0xfffaff, 0xb6c9ea, 1.8))
  const sun = new T.DirectionalLight(t.light, 1.84)
  sun.position.set(-60, 110, -48)
  scene.add(sun)
  const sky = new T.Mesh(
    new T.SphereGeometry(425, 36, 18),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { top: { value: new T.Color(t.sky) }, horizon: { value: new T.Color(t.fog) } },
      vertexShader:
        'varying vec3 v; void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec3 v; uniform vec3 top,horizon;
   void main(){vec3 d=normalize(v); float a=clamp(d.y*1.75,0.,1.);vec3 col=mix(horizon,top,pow(a,.64));
   float p=max(0.,dot(d,normalize(vec3(-.57,.48,-.69))));col+=vec3(.95,.69,.31)*pow(p,17.)*.46+vec3(2.)*pow(p,650.);
   gl_FragColor=vec4(col,1.);
   #include <colorspace_fragment>
   }`,
    }),
  )
  scene.add(sky)
  const far = new Batch()
  far.pole(t.sea, 0, -0.74, 0, 680, 0.72, 680)
  for (let i = 0; i < 46; i++) {
    const a = (TAU * i) / 46,
      x = Math.sin(a) * 205,
      z = Math.cos(a) * 205,
      h = 22 + r() * 66
    const color = [0x487582, 0xae6557, 0x576f91][index]
    if (index === 1) {
      far.pole(color, x, h * 0.33, z, 30, h * 0.79, 37)
      far.pole(0xd88361, x, h * 0.7, z, 32, 6, 39)
    } else {
      far.cone(color, x, h * 0.37, z, 55 + r() * 46, h, 74, 0, a)
      far.cone(index === 2 ? 0xffffff : 0xa6c8ca, x, h * 0.737, z, 29, h * 0.302, 29, 0, a)
    }
    if (i % 2 === 0) {
      const y = 39 + r() * 48
      for (let j = 0; j < 4; j++)
        far.rock(0xfffbf0, x + j * 9, y + r() * 5, z + r() * 7, 31 + r() * 24, 9 + r() * 11, 21)
    }
  }
  const mountains = far.mesh(new T.MeshLambertMaterial({ vertexColors: true, fog: false }))
  scene.add(mountains)
  const ground = new Batch()
  // Ring of sand, irregular coast and low-poly colour variation.
  const disk = new T.CylinderGeometry(0.5, 0.5, 1, 96).toNonIndexed()
  ground.add(disk, t.sand, 0, -0.565, 0, 310, 1, 310)
  ground.add(disk, t.land, 0, -0.505, 0, 292, 1, 292)
  for (let i = 0; i < 440; i++) {
    const a = r() * TAU,
      d = r() * 143,
      x = d * Math.sin(a),
      z = d * Math.cos(a)
    ground.add(
      facet,
      mod(t.land, 0.86 + r() * 0.25),
      x,
      -0.015,
      z,
      4 + r() * 17,
      0.055,
      3 + r() * 13,
      0,
      r() * TAU,
    )
  }
  for (const [p, q] of world.roads) {
    const a = Math.atan2(q.x - p.x, q.z - p.z)
    ground.box(mod(t.sand, 0.8), (p.x + q.x) / 2, 0.009, (p.z + q.z) / 2, 5, 0.009, distance(p, q), 0, a)
    ground.box(mod(t.sand, 0.89), (p.x + q.x) / 2, 0.016, (p.z + q.z) / 2, 3.85, 0.005, distance(p, q), 0, a)
  }
  for (let i = 0; i < 85; i++) {
    const a = (TAU * i) / 85,
      d = 151 + r() * 6
    ground.rock(mod(t.sand, 0.74), Math.sin(a) * d, -0.61, Math.cos(a) * d, 5 + r() * 8, 2.2 + r() * 5, 8)
  }
  for (let i = 0; i < 3200; i++) {
    const a = r() * TAU,
      d = Math.sqrt(r()) * 144
    ground.add(
      facet,
      mod(t.land, 0.68 + r() * 0.73),
      Math.sin(a) * d,
      0,
      Math.cos(a) * d,
      0.2 + r() * 0.6,
      0.18 + r() * 0.62,
      0.25,
      0,
      r() * TAU,
      0.27,
    )
  }
  scene.add(ground.mesh())
  const chunks = new Map()
  const chunk = (o) => {
    const key = Math.floor(o.x / 48) + ',' + Math.floor(o.z / 48)
    if (!chunks.has(key)) chunks.set(key, new Batch())
    return chunks.get(key)
  }
  world.buildings.forEach((o) => building(chunk(o), o, t))
  world.blocks.forEach((o) => decor(chunk(o), o, index, t))
  for (const [j, p] of world.sites.entries()) {
    if (j % 2 === 1) continue
    const b = chunk(p),
      x = p.x + 3,
      z = p.z - 3
    for (const s of [-1, 1]) {
      b.box(ink, x + s * 0.75, 6, z, 0.21, 12, 0.21)
      for (let n = 0; n < 6; n++)
        b.box(n % 2 ? white : 0xe5522e, x, n * 2 + 1, z, 0.12, 2.55, 0.12, 0, 0, s * 0.65)
    }
    b.box(gunmetal, x, 12, z, 2.35, 0.4, 1.95)
    b.pole(white, x, 14, z, 0.13, 4, 0.13)
    b.rock(0xf94327, x, 16, z, 0.54, 0.56, 0.54)
  }
  for (const b of chunks.values()) scene.add(b.mesh())
  return sky
}
function operator(col) {
  const root = new T.Group(),
    body = new Batch(),
    gun = new Batch()
  // A hood, layered carrier, pack, radio, scarf and articulated boots.
  body.rock(col, 0, 1.18, 0, 0.73, 0.92, 0.48)
  body.box(ink, 0, 1.18, 0, 0.55, 0.57, 0.42)
  body.rock(col, 0, 1.64, 0.018, 0.513, 0.565, 0.54)
  body.rock(ink, 0, 1.62, -0.111, 0.438, 0.442, 0.47)
  body.rock(0x26b6ce, 0, 1.69, -0.202, 0.423, 0.169, 0.289)
  body.box(0x0e1927, 0, 1.55, -0.28, 0.23, 0.12, 0.14)
  body.rock(col, 0, 1.425, 0.139, 0.66, 0.34, 0.55)
  body.box(gunmetal, 0, 1.18, 0.25, 0.486, 0.57, 0.32)
  body.box(ink, 0, 1.13, 0.365, 0.44, 0.34, 0.12)
  body.box(col, 0, 1.29, 0.438, 0.25, 0.039, 0.018)
  body.box(white, 0, 1.208, 0.438, 0.121, 0.024, 0.018)
  body.box(ink, 0.2, 1.48, 0.3, 0.027, 0.4, 0.03)
  body.box(gunmetal, 0, 0.88, 0, 0.56, 0.25, 0.36)
  body.box(ink, 0, 0.973, 0, 0.63, 0.115, 0.45)
  for (const side of [-1, 1]) {
    body.box(0xb2ae92, side * 0.207, 1.21, 0.394, 0.046, 0.444, 0.05, 0.03)
    body.box(0x384453, side * 0.28, 0.96, 0.039, 0.143, 0.16, 0.313)
    body.rock(col, side * 0.3, 1.29, -0.076, 0.293, 0.326, 0.391)
    body.box(ink, side * 0.29, 1.21, -0.215, 0.178, 0.179, 0.305, -0.54)
    body.box(gunmetal, side * 0.128, 1.158, -0.256, 0.204, 0.238, 0.11)
  }
  gun.box(ink, 0.212, 0, -0.457, 0.16, 0.168, 0.74)
  gun.box(gunmetal, 0.215, 0.06, -0.65, 0.172, 0.137, 0.402)
  gun.box(ink, 0.208, 0.149, -0.472, 0.103, 0.112, 0.208)
  gun.box(ink, 0.21, -0.137, -0.493, 0.12, 0.24, 0.154, 0.24)
  gun.box(ink, 0.21, 0, -0.92, 0.07, 0.069, 0.487)
  gun.box(col, 0.21, 0.04, -0.762, 0.18, 0.043, 0.181)
  gun.box(ink, 0.211, 0, -1.162, 0.109, 0.116, 0.16)
  gun.box(col, -0.088, -0.12, -0.473, 0.663, 0.149, 0.171, 0, 0.53)
  gun.box(gunmetal, 0.277, -0.112, -0.341, 0.157, 0.157, 0.38)
  const torso = body.mesh(),
    rifle = gun.mesh()
  rifle.position.set(0, 1.304, 0)
  root.add(torso, rifle)
  const legs = [-1, 1].map((side) => {
    const b = new Batch()
    b.box(gunmetal, 0, -0.189, 0, 0.205, 0.442, 0.281, 0.1)
    b.box(ink, 0, -0.575, 0.04, 0.18, 0.411, 0.21, -0.08)
    b.box(0x314052, 0, -0.484, -0.092, 0.196, 0.217, 0.12)
    b.box(ink, 0, -0.77, -0.04, 0.219, 0.196, 0.383)
    b.box(col, 0, -0.656, 0.045, 0.203, 0.047, 0.25)
    const l = b.mesh()
    l.position.set(side * 0.14, 0.861, 0)
    root.add(l)
    return l
  })
  const cloth = new Batch()
  cloth.box(col, -0.18, 0, 0.287, 0.142, 0.051, 0.68, -0.42, 0.1)
  const scarf = cloth.mesh()
  scarf.position.set(0, 1.45, 0.24)
  root.add(scarf)
  const chute = new Batch()
  for (let j = -4; j <= 4; j++) {
    const a = j * 0.289
    chute.rock(
      Math.abs(j) === 2 ? white : Math.abs(j) === 3 ? ink : col,
      Math.sin(a) * 3.3,
      2.4 + Math.cos(a) * 3.1,
      0,
      1.63,
      0.97,
      3.12,
      0,
      0,
      -a,
    )
  }
  for (const s of [-1, 1])
    for (const z of [-1, 1])
      chute.box(ink, s * 1.66, 2.5, z * 0.39, 0.029, 3.74, 0.028, z * 0.22, 0, -s * 0.9)
  const parachute = chute.mesh()
  root.add(parachute)
  const shade = unit(new T.CircleGeometry(0.56, 14), 0x152339, {
    transparent: true,
    opacity: 0.33,
    depthWrite: false,
  })
  shade.rotation.x = -Math.PI / 2
  return { root, torso, rifle, legs, scarf, parachute, shade }
}
function vehicle() {
  const b = new Batch()
  b.box(ink, 0, 0.604, 0, 1.86, 0.532, 3.21)
  b.box(0xf59c24, 0, 0.941, -0.96, 1.96, 0.31, 1.37)
  b.box(amber, 0, 0.954, 1.03, 1.93, 0.29, 1.22)
  for (const a of [-1, 1]) {
    for (const s of [-1, 1]) {
      b.pole(ink, s * 0.97, 0.55, a * 1.07, 0.99, 0.41, 0.99, 0, 0, 1.571)
      b.pole(gunmetal, s * 1.187, 0.55, a * 1.07, 0.61, 0.09, 0.61, 0, 0, 1.571)
      b.box(ink, s * 0.861, 1.357, a * 0.61, 0.098, 1.172, 0.092, -a * 0.38)
    }
    b.box(ink, a * 0.817, 1.926, 0, 0.115, 0.136, 1.07)
    b.box(white, a * 0.65, 0.9, -1.666, 0.32, 0.19, 0.08)
    b.box(0xff3521, a * 0.763, 0.868, 1.65, 0.354, 0.156, 0.08)
  }
  b.box(0x293849, 0, 1.9, 0, 1.78, 0.135, 1.086)
  b.pole(0x484d45, 0, 0.041, 0, 2.27, 0.011, 3.94)
  return b.mesh()
}
function parcel(kind) {
  const b = new Batch(),
    col = kind < 5 ? 0x60ceff : [0xffda3b, 0x51cefd, 0xff6860, 0x94cd55, 0xae76ff][kind - 5]
  b.box(ink, 0, 0.215, 0, 0.739, 0.372, 0.523)
  b.box(col, 0, 0.385, 0, 0.762, 0.124, 0.54)
  b.box(col, 0, 0.203, 0, 0.098, 0.39, 0.546)
  b.box(col, 0, 0.216, 0, 0.749, 0.08, 0.542)
  b.cone(col, 0, 0.814, 0, 0.3, 0.26, 0.3, Math.PI)
  return b.mesh(plain)
}
function dispose(root) {
  const geos = new Set(),
    mats = new Set()
  root.traverse((o) => {
    if (o.geometry) geos.add(o.geometry)
    if (o.material) mats.add(o.material)
  })
  geos.forEach((g) => g.dispose())
  mats.forEach((m) => {
    if (m !== plain && m !== lit) m.dispose()
  })
}
export class View {
  constructor(canvas) {
    const context = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    })
    this.renderer = context
      ? new T.WebGLRenderer({ canvas, context, antialias: true, powerPreference: 'high-performance' })
      : new SoftwareRenderer(canvas)
    this.cam = new T.PerspectiveCamera(65, 1, 0.065, 550)
    this.quality = 1
    this.resize()
  }
  resize() {
    const w = innerWidth,
      h = innerHeight
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7, Math.sqrt(1450000 / (w * h))) * this.quality)
    this.renderer.setSize(w, h, false)
    this.cam.aspect = w / h
    this.cam.updateProjectionMatrix()
  }
  init(world, players, me) {
    this.clear()
    this.world = world
    const scene = (this.scene = new T.Scene())
    this.sky = backdrop(scene, world)
    this.actors = players.map((p) => {
      const a = operator(
        p.id === me
          ? amber
          : p.team === players[me].team
            ? 0x12c4bb
            : [0xd8473a, 0x964db9, 0x2b6fa8, 0xd18629][p.team % 4],
      )
      scene.add(a.root, a.shade)
      return a
    })
    this.cars = world.sites.map(() => {
      const car = vehicle()
      scene.add(car)
      return car
    })
    this.parcels = Array.from({ length: 10 }, (_, i) => {
      const b = parcel(i),
        m = new T.InstancedMesh(b.geometry, b.material, 384)
      m.frustumCulled = false
      scene.add(m)
      return m
    })
    this.shields = []
    this.bombs = []
    this.effects = []
    this.ring = unit(new T.CylinderGeometry(1, 1, 60, 112, 1, true), 0x45caff, {
      side: T.DoubleSide,
      transparent: true,
      opacity: 0.29,
      depthWrite: false,
    })
    this.line = unit(new T.CylinderGeometry(1, 1, 0.25, 112, 1, true), 0x5effff, { side: T.DoubleSide })
    scene.add(this.ring, this.line)
  }
  clear() {
    if (this.scene) dispose(this.scene)
    this.scene = null
  }
  event(e) {
    if (!this.scene) return
    if (e.type === 'shot') {
      const a = new T.Vector3(e.x, e.y, e.z),
        b = new T.Vector3(e.tx, e.ty, e.tz)
      const line = unit(new T.BoxGeometry(0.028, 0.028, a.distanceTo(b)), 0xffed87, { transparent: true })
      line.position.lerpVectors(a, b, 0.5)
      line.lookAt(b)
      this.scene.add(line)
      this.effects.push({ mesh: line, t: 0.084, total: 0.084 })
    }
    if (e.type === 'boom') {
      const obj = unit(new T.IcosahedronGeometry(1, 1), 0xff9827, { transparent: true })
      obj.position.set(e.x, e.y, e.z)
      this.scene.add(obj)
      this.effects.push({ mesh: obj, t: 0.43, total: 0.43, boom: true })
    }
  }
  project(x, y, z) {
    tmp.set(x, y, z).project(this.cam)
    if (tmp.z < 0 || tmp.z >= 1 || Math.abs(tmp.x) > 1.1 || Math.abs(tmp.y) > 1.1) return null
    return [((tmp.x + 1) * innerWidth) / 2, ((1 - tmp.y) * innerHeight) / 2]
  }
  draw(state, p, yaw, pitch, dt, ads) {
    if (!this.scene) return
    const { cam, scene } = this,
      air = p.y > 2
    const view = camera(
      p,
      yaw,
      air ? Math.min(pitch, -0.59) : pitch,
      this.world.cameraBlocks.concat(state.walls),
      ads,
    )
    cam.position.set(view.x, view.y, view.z)
    cam.lookAt(view.x + view.fx, view.y + view.fy, view.z + view.fz)
    cam.fov = (ads ? weapons[p.guns[p.slot].k].zoom : air ? 72 : 65) + (cam.aspect < 1 ? 15 : 0)
    cam.updateProjectionMatrix()
    this.sky.position.copy(cam.position)
    for (const q of state.players) {
      const a = this.actors[q.id],
        self = q === p
      a.root.visible =
        q.alive && !(self && (ads || (distance(p, view) < 0.63 && view.y < 2.3))) && distance(p, q) < 133
      a.shade.visible = a.root.visible && distance(p, q) < 105
      if (!a.root.visible) continue
      const t = state.time,
        step = q.moving ? Math.sin(t * (q.speed > 6 ? 15 : 10)) : 0
      a.root.position.set(q.x, q.y + (q.ride ? 0.58 : 0) + Math.abs(step) * 0.038, q.z)
      a.root.rotation.y = -(self ? yaw : q.yaw)
      a.root.scale.y = q.down || q.stance === 2 ? 0.35 : q.stance === 1 ? 0.68 : 1
      a.legs[0].rotation.x = step * 0.72
      a.legs[1].rotation.x = -step * 0.72
      a.rifle.rotation.x = (self ? pitch : q.pitch) + (q.fire > 0 ? 0.14 : 0)
      a.scarf.rotation.x = Math.sin(t * 5) * 0.14 + (q.moving ? 0.42 : 0)
      a.shade.position.set(q.x, 0.115, q.z)
      a.shade.scale.set(1, 1.36, 1)
      a.parachute.visible = q.y > 2
    }
    state.cars.forEach((car, i) => {
      this.cars[i].position.set(car.x, 0, car.z)
      this.cars[i].rotation.y = -car.yaw
    })
    for (const m of this.parcels) m.count = 0
    for (const o of state.loot) {
      if (distance(o, p) > 53 && !air) continue
      const m = this.parcels[o.kind]
      m.setMatrixAt(m.count++, matrix.makeRotationY(o.id * 4.3).setPosition(o.x, 0.124, o.z))
    }
    this.parcels.forEach((m) => (m.instanceMatrix.needsUpdate = true))
    for (const mesh of this.shields) mesh.visible = false
    for (const [i, b] of state.walls.entries()) {
      let shield = this.shields[i]
      if (!shield) {
        shield = unit(new T.BoxGeometry(), 0x34caff, { transparent: true, opacity: 0.85 })
        this.shields.push(shield)
        scene.add(shield)
      }
      shield.visible = true
      shield.scale.set(b.w, b.h, b.d)
      shield.position.set(b.x, b.h / 2, b.z)
    }
    for (const m of this.bombs) m.visible = false
    state.grenades.forEach((g, i) => {
      let obj = this.bombs[i]
      if (!obj) {
        obj = unit(new T.IcosahedronGeometry(0.23), 0xff4e13)
        this.bombs.push(obj)
        scene.add(obj)
      }
      obj.position.set(g.x, g.y + 0.2, g.z)
      obj.visible = true
    })
    for (const mesh of [this.ring, this.line]) {
      mesh.visible = state.zone.r < EDGE - 0.1
      mesh.position.set(state.zone.x, 0.15, state.zone.z)
      mesh.scale.set(state.zone.r, 1, state.zone.r)
    }
    this.effects = this.effects.filter((e) => {
      e.t -= dt
      e.mesh.material.opacity = Math.max(0, e.t / e.total)
      if (e.boom) e.mesh.scale.setScalar(1 + 7 * (1 - e.t / e.total))
      if (e.t <= 0) {
        scene.remove(e.mesh)
        dispose(e.mesh)
        return false
      }
      return true
    })
    this.renderer.render(scene, cam)
  }
}
