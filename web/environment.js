import { finish, surface, shadows } from './landscape.js'
import * as T from 'three'
import { Batch, ink, gunmetal, white, amber, cyan, unit, mod, plain } from './mesh.js'
import { elevation, bridges } from './mapGenerator.js'
import { distance, TAU } from './world.js'
export function terrain(scene, ground, world, r) {
  const { theme: t, index } = world
  const hill = new T.PlaneGeometry(292, 292, 112, 112).rotateX(-Math.PI / 2)
  const pos = hill.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i)
    pos.setY(
      i,
      Math.hypot(x, z) > 146 ? -4 : index === 2 && Math.abs(x) < 9 ? -0.01 : elevation(index, x, z) - 0.006,
    )
  }
  const geo = hill.toNonIndexed()
  geo.computeVertexNormals()
  const dirt = new Batch()
  dirt.add(geo, t.land, 0, 0, 0, 1, 1, 1)
  for (let n = 0; n < dirt.c.length; n += 9) {
    const tint = 0.94 + r() * 0.12
    for (let j = 0; j < 9; j++) dirt.c[n + j] *= tint
  }
  const field = surface(dirt, finish('grass', index === 1), 9)
  scene.add(field)
  geo.dispose()
  hill.dispose()
  // Conform each road edge separately to the same height function used for hit tests.
  const track = new Batch()
  for (const [p, q] of world.roads) {
    const d = distance(p, q),
      steps = Math.ceil(d / 1.65)
    const dx = (q.x - p.x) / d,
      dz = (q.z - p.z) / d
    const vertex = (i, v) => {
      const x = p.x + (dx * d * i) / steps + dz * v,
        z = p.z + (dz * d * i) / steps - dx * v
      return [x, elevation(index, x, z) + 0.065, z]
    }
    for (let i = 0; i < steps; i++) {
      if (index === 2 && Math.abs(vertex(i, 0)[0]) < 10) continue
      for (const [l, h, col, raise = 0] of [
        ...(index === 1
          ? []
          : [
              [-2, -1.94, 0xece0be, 0.012],
              [1.94, 2, 0xece0be, 0.012],
              ...(i % 4 < 2 ? [[-0.05, 0.05, 0xe1bd79, 0.012]] : []),
            ]),
        [-2.7, -2.08, t.sand],
        [-2.08, 2.08, index === 1 ? 0xb77b55 : 0x666363],
        [2.08, 2.7, t.sand],
      ]) {
        const a = vertex(i, l),
          b = vertex(i + 1, l),
          c = vertex(i + 1, h),
          e = vertex(i, h)
        const color = new T.Color(col)
        for (const p of [a, b, c, a, c, e]) {
          track.p.push(p[0], p[1] + raise, p[2])
          track.n.push(0, 1, 0)
          track.c.push(color.r, color.g, color.b)
        }
      }
    }
  }
  const roads = surface(track, finish('road'), 6)
  scene.add(roads)
  shadows(world, roads, field)
  if (index === 2) {
    ground.box(t.sea, 0, 0.018, 0, 16, 0.05, 308)
    for (let i = 0; i < 145; i++)
      ground.box(0x65c8e6, r() * 15 - 7.5, 0.051, r() * 286 - 143, 0.07, 0.01, 0.4 + r() * 2)
    for (const z of bridges) {
      ground.box(gunmetal, 0, 0.125, z, 19, 0.42, 10.5)
      for (let i = -8; i <= 8; i++) ground.box(0xd6a06f, i, 0.34, z, 0.963, 0.04, 10.4)
      for (const s of [-1, 1])
        for (let i = -8; i <= 8; i += 4) {
          ground.box(ink, i, 0.64, z + s * 5, 0.3, 1.4, 0.3)
          ground.box(amber, i, 1.36, z + s * 5, 0.32, 0.2, 0.32)
        }
    }
  }
  const glow = new Batch()
  for (const { x, z } of world.pads) {
    const h = elevation(index, x, z)
    ground.pole(ink, x, h + 0.08, z, 3.6, 0.16, 3.6)
    glow.pole(cyan, x, h + 0.18, z, 3.21, 0.06, 3.21)
    ground.pole(gunmetal, x, h + 0.2, z, 2.72, 0.07, 2.72)
    for (const s of [-1, 1])
      for (const j of [-1, 1])
        glow.box(0x6cffff, x + s * 0.42, h + 0.25, z + j * 0.35, 0.99, 0.04, 0.21, 0, -s * 0.53)
  }
  for (const { x, z } of world.shops) {
    const h = elevation(index, x, z)
    ground.box(ink, x, h + 0.51, z, 1.68, 1, 1.15)
    ground.box(amber, x, h + 0.88, z, 1.8, 0.38, 1.25)
    glow.box(0xffdb4c, x, h + 0.66, z, 1.76, 0.075, 1.23)
    for (const s of [-1, 1]) ground.box(gunmetal, x + 0.55 * s, h + 0.57, z, 0.15, 1.13, 1.28)
    glow.rock(0xffdf39, x, h + 1.82, z, 0.56, 0.82, 0.56)
  }
  scene.add(glow.mesh(plain))
}
export function landmarks(b, x, z, index, j) {
  if (index !== 0) return
  if (j === 0) {
    b.box(0xf4e2c3, x, 6, z, 3, 12, 3)
    for (const h of [1, 8, 11.7]) b.box(ink, x, h, z, 3.62, 0.52, 3.62)
    b.cone(0xa33525, x, 13.71, z, 5, 4, 5)
    for (const s of [-1, 1]) {
      b.pole(ink, x, 9.85, z + 1.53 * s, 2.47, 0.09, 2.47, 1.57)
      b.pole(white, x, 9.85, z + 1.59 * s, 2.13, 0.08, 2.13, 1.57)
      b.box(ink, x + 0.17, 10.12, z + 1.69 * s, 0.11, 0.81, 0.065, 0, 0, -0.59)
      b.box(ink, x - 0.29, 9.87, z + 1.69 * s, 0.73, 0.11, 0.065)
    }
  }
  if (j === 1) {
    b.cone(white, x, 6, z, 5, 19, 5)
    b.pole(ink, x, 8, z + 1, 1.43, 1, 1.43, 1.57)
    for (let k = 0; k < 4; k++) {
      const a = (k * TAU) / 4 + 0.38
      b.box(0xb75b2d, x - 2.6 * Math.sin(a), 8 + 2.6 * Math.cos(a), z + 1.53, 0.85, 5.32, 0.19, 0, 0, a)
    }
  }
}
export function transport() {
  const b = new Batch()
  b.pole(0xc4d6d4, 0, 0.06, 0, 2.65, 10, 2.52, 1.57)
  b.rock(gunmetal, 0, 0.02, -4.88, 2.68, 2.56, 3.39)
  b.rock(0x153246, 0, 0.49, -5.27, 2.57, 1.67, 2.91)
  b.cone(0xaecccd, 0, 0.08, 6.41, 2.64, 4.64, 2.64, 1.57)
  b.box(amber, 0, 1.32, 6.37, 0.35, 3.4, 2.12, 0.39)
  b.box(ink, 0, 2.36, 6.74, 0.41, 0.36, 2.16, 0.39)
  for (const s of [-1, 1]) {
    b.box(0x9fb4bd, s * 4.85, 0.59, 0.45, 8.76, 0.37, 2.91, 0, -s * 0.19)
    b.box(amber, s * 8.97, 0.63, 1.27, 0.87, 0.42, 2.98, 0, -s * 0.19)
    b.box(white, s * 2, 0.88, 6.28, 3.95, 0.24, 1.48, 0, -s * 0.28)
    for (const x of [3, 6]) {
      b.pole(gunmetal, s * x, -0.06, -0.16, 1.34, 3.25, 1.34, 1.57)
      b.pole(amber, s * x, -0.06, -1.62, 1.38, 0.31, 1.38, 1.57)
      b.pole(ink, s * x, -0.06, -1.85, 1.23, 0.2, 1.23, 1.57)
      b.pole(0xffbc31, s * x, -0.06, 1.51, 1.07, 0.18, 1.07, 1.57)
    }
    for (let j = -4; j <= 4; j++) b.box(ink, 1.315 * s, 0.1, j, 0.08, 0.4, 0.49)
  }
  const plane = b.mesh()
  plane.rotation.y = -1.765
  return plane
}
