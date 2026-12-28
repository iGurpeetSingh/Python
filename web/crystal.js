import * as T from 'three'
import { Batch, unit, plain } from './mesh.js'
import { rng } from './world.js'
function crystal(i) {
  const b = new Batch(),
    r = rng(i + 55),
    glow = new Batch()
  b.box(0x76aee4, 0, 0.46, 0, 0.78, 0.94, 0.71)
  b.rock(0x8fbbed, 0, 0.49, 0, 1.16, 1.12, 1.04)
  for (let j = 0; j < 8; j++) {
    const x = (r() - 0.5) * 0.55
    b.rock(
      j < 3 ? 0xc9ecff : j % 2 ? 0x81b8f4 : 0x5488c8,
      x,
      0.85 - j * 0.091,
      (r() - 0.5) * 0.31,
      0.48 + r() * 0.41,
      0.28 + r() * 0.22,
      0.79,
      0,
      0.4 * r(),
      x * 0.48,
    )
  }
  b.rock(0xddf8ff, 0, 0.045, 0, 1.38, 0.26, 1.24)
  for (const s of [-1, 1]) {
    let x = 0
    for (let j = 0; j < 8; j++) {
      const next = x + (j % 2 ? -0.16 : 0.16) + (r() - 0.5) * 0.16
      glow.box(
        0x73ffff,
        (x + next) * 0.5,
        0.18 + j * 0.088,
        0.495 * s,
        0.034,
        Math.hypot(next - x, 0.09),
        0.028,
        0,
        0,
        -Math.atan2(next - x, 0.09),
      )
      x = next
    }
  }
  const mesh = b.mesh(),
    lines = glow.mesh(new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }))
  mesh.add(lines)
  return mesh
}
export function barriers(scene) {
  const chunks = [],
    particles = [],
    geo = new T.IcosahedronGeometry(1)
  let cursor = 0
  for (let i = 0; i < 60; i++) {
    const piece = unit(geo, 0xe3fbff, { transparent: true, depthWrite: false })
    piece.visible = false
    particles.push(piece)
    scene.add(piece)
  }
  const bolts = new Batch(),
    random = rng(716)
  for (let i = 0; i < 74; i++) {
    let a = (i * 2 * Math.PI) / 74
    for (let j = 0; j < 9; j++) {
      const b = a + (random() - 0.5) * 0.036
      const x = Math.sin(a),
        z = Math.cos(a),
        dx = Math.sin(b) - x,
        dz = Math.cos(b) - z
      bolts.box(
        i % 3 ? 0x55ddff : 0xdbffff,
        x + dx * 0.5,
        1.5 + j * 3,
        z + dz * 0.5,
        0.00145,
        Math.hypot(3, dx, dz),
        0.00145,
        Math.atan2(Math.hypot(dx, dz), 3),
        Math.atan2(dx, dz),
      )
      a = b
    }
  }
  const field = bolts.mesh(
    new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }),
  )
  scene.add(field)
  return {
    burst(e) {
      const smashed = e.type === 'shatter'
      for (let n = 0; n < (smashed ? 38 : 9); n++) {
        const o = particles[cursor++ % particles.length]
        o.visible = true
        o.position.set(e.x, e.y, e.z)
        o.v = new T.Vector3((Math.random() - 0.5) * 9, Math.random() * 5, (Math.random() - 0.5) * 8)
        o.t = 0
        o.life = smashed ? 0.73 : 0.34
        o.size = smashed ? 0.17 : n % 2 ? 0.036 : 0.13
        o.material.color.setHex(smashed ? 0xabeaff : n % 2 ? 0xffdc77 : 0xf4ffff)
      }
    },
    draw(state, dt) {
      while (chunks.length < state.walls.length) {
        const o = crystal(chunks.length)
        chunks.push(o)
        scene.add(o)
      }
      chunks.forEach((o, i) => {
        const b = state.walls[i]
        o.visible = !!b
        if (!b) return
        o.position.set(b.x, b.base - 0.06, b.z)
        o.scale.y = b.h - b.base
        o.rotation.y = -b.angle
        o.children[0].material.opacity = 0.36 + 0.64 * (1 - b.hp / 400)
      })
      for (const o of particles)
        if (o.visible) {
          o.t += dt
          o.v.y -= dt * 12
          o.position.addScaledVector(o.v, dt)
          o.rotation.x += dt * 8
          o.scale.setScalar(o.size * (1 + o.t))
          o.material.opacity = Math.max(0, 1 - o.t / o.life)
          o.visible = o.t < o.life
        }
      const z = state.zone
      field.visible = z.r > 0 && z.r < 144
      field.position.set(z.x, 0, z.z)
      field.scale.set(z.r, 1, z.r)
      field.rotation.y = state.time * 0.006
      field.material.opacity = 0.52 + 0.32 * Math.sin(state.time * 10)
    },
  }
}
