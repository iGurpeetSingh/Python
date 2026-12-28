import { finish, surface, undergrowth } from './landscape.js'
import { firearm } from './armory.js'
import { barriers } from './crystal.js'
import { SoftwareRenderer } from './software.js'
import * as T from 'three'
import { camera, clamp, distance, EDGE, rng, TAU, weapons } from './world.js'

import { operator, pose } from './pilot.js'
import { terrain, transport, landmarks } from './environment.js'
import { elevation, flightAt } from './mapGenerator.js'
import { effectPool } from './effects.js'
import {
  Batch,
  ink,
  gunmetal,
  white,
  amber,
  cyan,
  unit,
  mod,
  lit,
  plain,
  facet,
  matrix,
  tmp,
} from './mesh.js'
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
    for (const a of [-1, 1]) {
      const wx = x + sign * (w / 2 + 0.19),
        wz = z + d * 0.235 * a
      b.box(ink, wx, 2, wz, 0.056, 1.47, 1.89)
      b.box(0x5b7479, wx + sign * 0.036, 2, wz, 0.031, 1.26, 1.68)
      b.box(white, wx + sign * 0.043, 1.28, wz, 0.27, 0.108, 2.04)
      b.box(ink, wx + sign * 0.065, 2, wz, 0.03, 1.31, 0.073)
    }
    b.box(trim, x + (sign * w) / 2, 3.5, z, 0.42, 0.27, d)
    for (const side of [-1, 1]) {
      const cx = x + (side * (w + 2.8)) / 4,
        cz = z + (sign * d) / 2
      b.box(paint, cx, h / 2, cz, (w - 2.8) / 2, h, 0.35)
      b.box(trim, cx, 0.45, cz, (w - 2.8) / 2, 0.86, 0.42)
      b.box(ink, cx, 1.95, cz + sign * 0.2, 1.55, 1.36, 0.1)
      b.box(0x59899f, cx, 2, cz + sign * 0.26, 1.32, 1.15, 0.04)
      b.box(0x344248, cx, 1.95, cz + sign * 0.289, 0.062, 1.19, 0.05)
      b.box(0x344248, cx, 2.18, cz + sign * 0.289, 1.38, 0.057, 0.05)
      b.box(0xa8c1bf, cx, 2.38, cz + sign * 0.281, 1.28, 0.3, 0.01)
      b.box(white, cx, 1.3, cz + sign * 0.27, 1.82, 0.12, 0.25)
      b.box(trim, x + side * 1.42, 1.45, cz, 0.12, 2.9, 0.44)
      b.box(trim, x + (side * w) / 2, 2, cz, 0.46, 4, 0.46)
    }
    b.box(paint, x, 3.37, z + (sign * d) / 2, w, 1.12, 0.35)
    b.box(trim, x, 2.86, z + sign * (d / 2 + 0.34), 3.45, 0.17, 1.1)
    b.box(white, x, 3.45, z + sign * (d / 2 + 0.215), 1.16, 0.31, 0.1)
  }
  if (o.factory) {
    for (let i = -1; i <= 1; i++) b.box(0xed9d30, x, h, z + i * d * 0.42, w + 0.8, 0.42, 0.24)
    for (const side of [-1, 1]) b.box(gunmetal, x + w * 0.5 * side, h, z, 0.38, 0.49, d + 0.76)
    return
  }
  if (o.manor) {
    for (const s of [-1, 1]) {
      b.pole(white, x + s * 2.33, 2, z + d * 0.5 + 1, 0.68, 4, 0.68)
      b.box(0xefe3cd, x + s * (w / 2 - 1.3), h + 1.3, z, 2.75, 2.7, 3.32)
      b.cone(t.roof, x + s * (w / 2 - 1.3), h + 3.6, z, 4.65, 2.24, 4.65)
    }
    b.box(0xf3cf84, x, h, z + d * 0.5 + 0.5, 6.24, 0.39, 2.3)
  }
  b.box(ink, x, h, z, w + 0.95, 0.22, d + 0.95)
  if (i % 2 === 0) {
    for (const s of [-1, 1])
      b.box(t.roof, x, h + 0.65, z + s * (d / 4 + 0.19), w + 1.05, 0.24, d * 0.55 + 0.57, s * 0.27)
    b.box(0x67372c, x, h + 0.71 + d * 0.067, z, w + 1.12, 0.22, 0.32)
    for (let j = -w / 2; j < w / 2; j += 0.74)
      for (const dsign of [-1, 1])
        b.box(
          mod(t.roof, 0.68),
          x + j,
          h + 0.78,
          z + dsign * (d / 4 + 0.19),
          0.049,
          0.029,
          d * 0.55 + 0.59,
          dsign * 0.27,
        )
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
      b.cone(mod(t.foliage, 0.67 + j * 0.2), x, y, z, w * 0.86, h * 0.54, w * 0.86)
      for (let k = 0; k < 6; k++) {
        const a1 = k * 1.047 + j * 1.3 + a * 12,
          rad = w * (0.29 + 0.055 * Math.sin(k * 9))
        b.add(
          facet,
          mod(t.foliage, 0.59 + j * 0.17 + k * 0.055),
          x + Math.sin(a1) * rad,
          y - h * 0.15,
          z + Math.cos(a1) * rad,
          w * 0.26,
          h * 0.36,
          w * 0.33,
          -0.62,
          a1,
        )
      }
    }
  } else {
    b.pole(0x81593a, x, h * 0.4, z, 0.68, h * 0.8, 0.68)
    if (a > 0.68) {
      for (let j = 0; j < 8; j++) {
        const r = (j * TAU) / 8 + a,
          dist = h * 0.209
        b.add(
          facet,
          j % 2 ? 0x6c863d : 0x405e31,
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
      b.rock(0x304e27, x, 0.64 * h, z, h * 0.53, h * 0.39, h * 0.52)
      b.rock(0x537434, x - 0.65, 0.82 * h, z, h * 0.42, h * 0.39, h * 0.42)
      b.rock(0x698637, x + 1.09, 0.71 * h, z + 0.55, h * 0.38, h * 0.34, h * 0.35)
    }
  }
}
function decor(b, o, i, t) {
  const { x, z, w, h, d, style } = o
  if (o.type === 'tree') return vegetation(b, o, i, t)
  if (o.type === 'rock') {
    shadow(b, x + 0.4, z, w * 1.28, d * 1.2, t.land)
    b.rock([0x737e7e, 0x964428, 0x758798][i], x, h * 0.34, z, w * 1.25, h * 1.28, d * 1.35, 0, style, 0.3)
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
   float hash(vec2 p){return fract(sin(dot(p,vec2(15.93,73.89)))*14567.99);}
   float noise(vec2 p){vec2 a=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(a),hash(a+vec2(1,0)),f.x),mix(hash(a+vec2(0,1)),hash(a+1.),f.x),f.y);}
   void main(){vec3 d=normalize(v); float a=clamp(d.y*1.75,0.,1.);vec3 col=mix(horizon,top,pow(a,.64));
   float p=max(0.,dot(d,normalize(vec3(-.57,.48,-.69))));col+=vec3(.95,.69,.31)*pow(p,17.)*.46+vec3(2.)*pow(p,650.);
   vec2 uv=d.xz/max(.04,d.y)*1.4;
   float cloud=.52*noise(uv)+.27*noise(uv*2.7)+.14*noise(uv*5.8)+.07*noise(uv*13.);
   col=mix(col,vec3(.97,.97,.95),smoothstep(.48,.72,cloud)*smoothstep(.04,.25,d.y)*.84);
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
      far.rock(color, x, h * 0.14, z, 65 + r() * 56, h * 0.87, 77, 0.4, a, 0.36)
      far.cone(index === 2 ? 0xffffff : 0xa6c8ca, x, h * 0.48, z, 37, h * 0.235, 29, 0, a)
    }
  }
  const mountains = far.mesh(new T.MeshLambertMaterial({ vertexColors: true, fog: false }))
  scene.add(mountains)
  const ground = new Batch()
  // Ring of sand, irregular coast and low-poly colour variation.
  const disk = new T.CylinderGeometry(0.5, 0.5, 1, 96).toNonIndexed()
  ground.add(disk, t.sand, 0, -0.565, 0, 310, 1, 310)
  terrain(scene, ground, world, r)
  for (let i = 0; i < 85; i++) {
    const a = (TAU * i) / 85,
      d = 151 + r() * 6
    ground.rock(mod(t.sand, 0.74), Math.sin(a) * d, -0.61, Math.cos(a) * d, 5 + r() * 8, 2.2 + r() * 5, 8)
  }
  for (let i = 0; i < 900; i++) {
    const a = r() * TAU,
      d = Math.sqrt(r()) * 144
    ground.add(
      facet,
      mod(t.land, 0.68 + r() * 0.73),
      Math.sin(a) * d,
      elevation(index, Math.sin(a) * d, Math.cos(a) * d),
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
    const batch = chunks.get(key)
    batch.offset = o.base ?? elevation(index, o.x, o.z)
    return batch
  }
  world.buildings.forEach((o) => building(chunk(o), o, t))
  world.blocks.forEach((o) => decor(chunk(o), { ...o, h: o.h - o.base }, index, t))
  for (const [j, p] of world.sites.entries()) {
    if (j % 2 && !(j === 1 && index === 0)) continue
    const b = chunk(p),
      x = p.x + 3,
      z = p.z - 3
    if (index === 0 && j < 2) {
      landmarks(b, x, z, index, j)
      continue
    }
    for (const s of [-1, 1]) {
      b.box(ink, x + s * 0.75, 6, z, 0.21, 12, 0.21)
      for (let n = 0; n < 6; n++)
        b.box(n % 2 ? white : 0xe5522e, x, n * 2 + 1, z, 0.12, 2.55, 0.12, 0, 0, s * 0.65)
    }
    b.box(gunmetal, x, 12, z, 2.35, 0.4, 1.95)
    b.pole(white, x, 14, z, 0.13, 4, 0.13)
    b.rock(0xf94327, x, 16, z, 0.54, 0.56, 0.54)
  }
  const masonry = finish('stone')
  for (const b of chunks.values()) scene.add(surface(b, masonry, 4))
  return sky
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
    col =
      kind < 10
        ? kind === 3
          ? 0xff7753
          : 0x60ceff
        : [
            0xffda3b, 0x51cefd, 0xff6860, 0x94cd55, 0xae76ff, 0x65ffff, 0xcfef6a, 0xffff55, 0xff9d17,
            0x59d7eb,
          ][kind - 10]
  b.pole(col, 0, 0.07, 0, 0.92, 0.02, 0.92)
  if (kind === 19) {
    b.pole(ink, 0, 0.32, 0, 0.21, 0.49, 0.21, 0, 0, 1.57)
    for (const s of [-1, 1]) {
      b.pole(gunmetal, s * 0.25, 0.32, 0, 0.31, 0.13, 0.31, 0, 0, 1.57)
      b.pole(cyan, s * 0.32, 0.32, 0, 0.24, 0.014, 0.24, 0, 0, 1.57)
    }
    return b.mesh()
  }
  if (kind === 18) {
    b.box(amber, 0, 0.55, 0, 1.32, 0.92, 0.89)
    b.box(ink, 0, 0.53, 0, 1.33, 0.31, 0.92)
    for (const s of [-1, 1]) b.box(white, s * 0.44, 0.55, 0, 0.13, 0.96, 0.94)
    b.rock(0xffeb64, 0, 1.4, 0, 0.45, 0.56, 0.45)
    return b.mesh(plain)
  }
  if (kind < 8) {
    const model = firearm(kind),
      { position, normal, color } = model.attributes
    for (let j = 0; j < position.count; j++) {
      b.p.push(-position.getZ(j) - 0.142, 0.51 + position.getY(j), position.getX(j))
      b.n.push(-normal.getZ(j), normal.getY(j), normal.getX(j))
      b.c.push(color.getX(j), color.getY(j), color.getZ(j))
    }
    b.pole(col, 0, 0.08, 0, 0.72, 0.04, 0.72)
    return b.mesh()
  }
  b.box(ink, 0, 0.215, 0, 0.739, 0.372, 0.523)
  b.box(col, 0, 0.385, 0, 0.762, 0.124, 0.54)
  b.box(col, 0, 0.203, 0, 0.098, 0.39, 0.546)
  b.box(col, 0, 0.216, 0, 0.749, 0.08, 0.542)
  b.cone(col, 0, 0.95, 0, 0.3, 0.26, 0.3, Math.PI)
  return b.mesh(plain)
}
function dispose(root) {
  const geos = new Set(),
    mats = new Set()
  root.traverse((o) => {
    if (o.isInstancedMesh) o.dispose()
    if (o.geometry) geos.add(o.geometry)
    if (o.material) mats.add(o.material)
  })
  geos.forEach((g) => g.dispose())
  mats.forEach((m) => {
    m.map?.dispose()
    m.aoMap?.dispose()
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
    this.adaptive = 1
    this.duration = 0
    this.samples = 0
    this.resize()
  }
  resize() {
    const w = innerWidth,
      h = innerHeight
    this.renderer.setPixelRatio(
      Math.min(devicePixelRatio, 1.7, Math.sqrt(1450000 / (w * h))) * this.quality * this.adaptive,
    )
    this.renderer.setSize(w, h, false)
    this.cam.aspect = w / h
    this.cam.updateProjectionMatrix()
  }
  init(world, players, me) {
    this.clear()
    this.world = world
    const scene = (this.scene = new T.Scene())
    this.sky = backdrop(scene, world)
    if (this.renderer.isWebGLRenderer) undergrowth(scene, world, elevation)
    this.samples = this.duration = 0
    this.actors = players.map((p) => {
      const a = operator(p.hero)
      scene.add(a.root, a.shade)
      return a
    })
    this.cars = world.sites.map(() => {
      const car = vehicle()
      scene.add(car)
      return car
    })
    this.parcels = Array.from({ length: 20 }, (_, i) => {
      const b = parcel(i),
        m = new T.InstancedMesh(b.geometry, b.material, 384)
      m.frustumCulled = false
      scene.add(m)
      return m
    })
    this.shields = barriers(scene)
    this.bombs = []
    this.effects = effectPool(scene)
    this.plane = transport()
    scene.add(this.plane)
    this.fields = []

    this.ring = unit(new T.CylinderGeometry(1, 1, 60, 112, 1, true), 0x45caff, {
      side: T.DoubleSide,
      transparent: true,
      opacity: 0.29,
      depthWrite: false,
    })
    this.line = unit(new T.CylinderGeometry(1, 1, 0.25, 112, 1, true), 0x5effff, { side: T.DoubleSide })
    this.wave = unit(new T.CylinderGeometry(1, 1, 0.16, 112, 1, true), 0x74faff, {
      transparent: true,
      opacity: 0.57,
      depthWrite: false,
      side: T.DoubleSide,
    })
    scene.add(this.ring, this.line, this.wave)
  }
  clear() {
    if (this.scene) dispose(this.scene)
    this.scene =
      this.sky =
      this.world =
      this.effects =
      this.shields =
      this.bombs =
      this.fields =
      this.cars =
      this.actors =
      this.plane =
      this.parcels =
      this.ring =
      this.line =
      this.wave =
        null
    this.renderer.renderLists?.dispose()
  }
  event(e) {
    if (!this.scene) return
    if (e.type === 'shatter' || e.type === 'impact') this.shields.burst(e)
    else this.effects.emit(e)
  }
  project(x, y, z) {
    tmp.set(x, y, z).project(this.cam)
    if (tmp.z < 0 || tmp.z >= 1 || Math.abs(tmp.x) > 1.1 || Math.abs(tmp.y) > 1.1) return null
    return [((tmp.x + 1) * innerWidth) / 2, ((1 - tmp.y) * innerHeight) / 2]
  }
  draw(state, p, yaw, pitch, dt, ads) {
    if (!this.scene) return
    // Hysteresis prevents a single expensive material compilation from changing resolution.
    if (dt > 0 && dt < 0.12) {
      this.duration += dt
      if (++this.samples >= 90) {
        const avg = this.duration / this.samples
        const scale = clamp(this.adaptive + (avg > 0.022 ? -0.09 : avg < 0.0175 ? 0.04 : 0), 0.64, 1)
        if (Math.abs(scale - this.adaptive) > 0.001) {
          this.adaptive = scale
          this.resize()
        }
        this.samples = this.duration = 0
      }
    }
    const { cam, scene } = this,
      air = !!p.flight
    const view = camera(
      p,
      yaw,
      air ? clamp(pitch - 0.62, -1.32, -0.19) : pitch,
      this.world.cameraBlocks.concat(state.walls),
      ads,
    )
    this.aim = view
    this.plane.visible = !state.quick && state.time < 16.2
    if (this.plane.visible) {
      const plane = flightAt(state.time)
      this.plane.position.set(plane.x, 65, plane.z)
    }
    scene.fog.near = air ? 105 : 56
    scene.fog.far = air ? 290 : 183
    cam.position.set(view.x, view.y, view.z)
    cam.lookAt(view.x + view.fx, view.y + view.fy, view.z + view.fz)
    if (p.flight === 'aboard') {
      cam.position.set(p.x - 16, 75, p.z + 6)
      cam.lookAt(p.x + 3, 62, p.z)
    }
    const targetFov =
      (ads ? (p.guns[p.slot].optic === 4 ? 18.098 : weapons[p.guns[p.slot].k].zoom) : air ? 72 : 65) +
      (cam.aspect < 1 ? 15 : 0)
    cam.fov += (targetFov - cam.fov) * (1 - Math.exp(-dt * 23))
    cam.updateProjectionMatrix()
    this.sky.position.copy(cam.position)
    for (const q of state.players) {
      const a = this.actors[q.id],
        self = q === p
      const d = distance(q, p)
      a.root.visible =
        q.alive &&
        q.flight !== 'aboard' &&
        !(self && (ads || (distance(p, view) < 0.63 && view.y < p.base + 2.3))) &&
        d < 145
      a.shade.visible = a.root.visible && d < 85 && !q.flight
      if (!a.root.visible) continue
      a.root.position.set(q.x, q.y + q.base + (q.ride ? 0.58 : 0), q.z)
      a.root.rotation.y = -(self ? yaw : q.yaw)
      a.lod.visible = d > (ads ? 85 : 36) && !q.flight && !q.stance
      a.pivot.visible = !a.lod.visible
      a.parachute.visible = q.flight === 'chute'
      if (!a.lod.visible) pose(a, state.time, q, self ? pitch : q.pitch)
      a.shade.position.set(q.x, q.base + 0.117, q.z)
      a.shade.scale.set(1, 1.36, 1)
    }
    state.cars.forEach((car, i) => {
      this.cars[i].position.set(car.x, elevation(this.world.index, car.x, car.z), car.z)
      this.cars[i].rotation.y = -car.yaw
    })
    for (const m of this.parcels) m.count = 0
    for (const o of state.loot) {
      if (distance(o, p) > 53 || p.flight === 'aboard') continue
      const m = this.parcels[o.kind]
      m.setMatrixAt(
        m.count++,
        matrix
          .makeRotationY(o.id * 4.3)
          .setPosition(
            o.x,
            elevation(this.world.index, o.x, o.z) + 0.103 + Math.sin(state.time * 3 + o.id) * 0.06,
            o.z,
          ),
      )
    }
    this.parcels.forEach((m) => (m.instanceMatrix.needsUpdate = true))
    this.shields.draw(state, dt)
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
    this.ring.material.opacity = 0.235 + Math.sin(state.time * 3) * 0.045
    for (const mesh of [this.ring, this.line, this.wave]) {
      mesh.visible = state.zone.r < EDGE - 0.1
      mesh.position.set(state.zone.x, mesh === this.wave ? (state.time * 4) % 17 : 0.15, state.zone.z)
      mesh.scale.set(state.zone.r, 1, state.zone.r)
    }
    this.effects.tick(dt)
    for (const f of this.fields) f.visible = false
    let count = 0
    const field = (x, y, z, r, color, flat = false) => {
      let mesh = this.fields[count++]
      if (!mesh) {
        mesh = unit(new T.SphereGeometry(1, 28, 16), cyan, {
          transparent: true,
          side: T.DoubleSide,
          depthWrite: false,
          opacity: 0.2,
        })
        const edge = unit(new T.TorusGeometry(0.99, 0.018, 6, 60), cyan)
        edge.rotation.x = Math.PI / 2
        mesh.add(edge)
        this.fields.push(mesh)
        scene.add(mesh)
      }
      mesh.visible = true
      mesh.material.color.setHex(color)
      mesh.children[0].material.color.setHex(color)
      mesh.position.set(x, y, z)
      mesh.scale.set(r, flat ? 0.21 : r, r)
    }
    for (const d of state.domes) field(d.x, d.y + 0.1, d.z, d.r, 0x39bcff)
    for (const q of state.players)
      if (q.active > 0 && q.alive) {
        if (q.hero === 0) field(q.x, q.base + q.y + 1, q.z, 1.19, 0xff8528)
        if (q.hero === 1) field(q.x, q.base + 0.14, q.z, 5, 0x23f6ab, true)
      }
    this.renderer.render(scene, cam)
  }
}
