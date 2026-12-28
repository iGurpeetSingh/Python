import * as T from 'three'
import { rng } from './world.js'
// Periodic multiscale value noise, generated just once for each material.
function noise(seed) {
  const rand = rng(seed),
    table = Float32Array.from({ length: 65536 }, () => rand() - 0.5)
  return (x, y, n) => {
    const a = Math.floor(x),
      b = Math.floor(y),
      mask = n - 1
    const u = (x - a) ** 2 * (3 - 2 * (x - a)),
      v = (y - b) ** 2 * (3 - 2 * (y - b))
    const row = (j) =>
      table[((j & mask) << 8) + (a & mask)] * (1 - u) + table[((j & mask) << 8) + ((a + 1) & mask)] * u
    return row(b) * (1 - v) + row(b + 1) * v
  }
}
export function finish(kind, arid = false) {
  const size = 256,
    data = new Uint8Array(size * size * 4),
    n = noise(813),
    random = rng(438)
  for (let i = 0; i < size * size; i++) {
    const x = (i % size) / size,
      y = Math.floor(i / size) / size
    const cloud = n(x * 4, y * 4, 4) * 0.49 + n(x * 16, y * 16, 16) * 0.29 + n(x * 64, y * 64, 64) * 0.23
    const grain = random() - 0.5
    const tint =
      kind === 'grass'
        ? 0.82 + cloud + grain * 0.39
        : kind === 'road'
          ? 0.81 + cloud * 0.46 + grain * 0.45
          : 0.91 + cloud * 0.24 + grain * 0.16
    const dry = kind === 'grass' && !arid ? Math.max(0, cloud + 0.09) : 0
    data[4 * i] = Math.min(255, (tint + dry * 0.94) * 255)
    data[4 * i + 1] = Math.min(255, (tint - dry * 0.32) * 255)
    data[4 * i + 2] = Math.min(255, (tint - dry * 0.13) * 255)
    data[4 * i + 3] = 255
  }
  const map = new T.DataTexture(data, size, size)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 2
  map.needsUpdate = true
  return new T.MeshLambertMaterial({ map, vertexColors: true })
}
export function surface(batch, mat, scale) {
  const mesh = batch.mesh(mat),
    uv = new Float32Array((batch.p.length / 3) * 2)
  for (let i = 0, j = 0; i < batch.p.length; i += 3) {
    const up = Math.abs(batch.n[i + 1]) > 0.6
    uv[j++] = (up || Math.abs(batch.n[i + 2]) > 0.6 ? batch.p[i] : batch.p[i + 2]) / scale
    uv[j++] = (up ? batch.p[i + 2] : batch.p[i + 1]) / scale
  }
  mesh.geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
  return mesh
}
// Fixed sunlight makes it possible to bake contact shadows into a single mask for the entire island.
export function shadows(world, ...meshes) {
  const c = document.createElement('canvas')
  c.width = c.height = 1536
  const ctx = c.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.scale(c.width / 300, c.height / 300)
  ctx.translate(150, 150)
  ctx.fillStyle = '#263757a8'
  for (const { x, z, w, d, h } of world.buildings) {
    ctx.beginPath()
    ctx.moveTo(x - w / 2, z - d / 2)
    ctx.lineTo(x + w / 2, z - d / 2)
    ctx.lineTo(x + w / 2 + h * 0.55, z - d / 2 + h * 0.42)
    ctx.lineTo(x + w / 2 + h * 0.55, z + d / 2 + h * 0.42)
    ctx.lineTo(x - w / 2 + h * 0.55, z + d / 2 + h * 0.42)
    ctx.lineTo(x - w / 2, z + d / 2)
    ctx.fill()
  }
  for (const o of world.blocks) {
    const h = o.h - o.base
    if (o.type === 'tree') {
      ctx.beginPath()
      ctx.ellipse(o.x + h * 0.34, o.z + h * 0.29, h * 0.38, h * 0.22, 0.68, 0, 2 * Math.PI)
      ctx.fill()
    } else if (['rock', 'box', 'cargo'].includes(o.type))
      ctx.fillRect(o.x - o.w / 2, o.z - o.d / 2, o.w + h * 0.55, o.d + h * 0.43)
  }
  const ao = new T.CanvasTexture(c)
  ao.flipY = false
  for (const mesh of meshes) {
    const pos = mesh.geometry.attributes.position,
      uv = new Float32Array(pos.count * 2)
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = 0.5 + pos.getX(i) / 300
      uv[i * 2 + 1] = 0.5 + pos.getZ(i) / 300
    }
    mesh.geometry.setAttribute('uv1', new T.BufferAttribute(uv, 2))
    mesh.material.aoMap = ao
    ao.channel = 1
  }
}

// Crossed clusters retain parallax and a broken silhouette without a mesh for every leaf.
export function undergrowth(scene, world, elevation) {
  const r = rng(165 + world.index),
    dry = world.index === 1
  const canvas = document.createElement('canvas')
  canvas.width = 768
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  const leaf = (x, y, w, h, a, color) => {
    ctx.beginPath()
    ctx.ellipse(x, y, w, h, a, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
  }
  for (let j = 0; j < 44; j++) {
    const a = r() * Math.PI * 2,
      d = Math.sqrt(r()) * 83,
      x = 128 + d * Math.cos(a),
      y = 128 + d * Math.sin(a)
    for (let i = 0; i < 95; i++) {
      const angle = r() * 6.28,
        l = r() * 31
      const tone = 27 + r() * 16 - j * 0.32 + (118 - y) * 0.12
      leaf(
        x + l * Math.sin(angle),
        y + l * Math.cos(angle),
        3 + r() * 5,
        2 + r() * 2,
        angle,
        'hsl(' + (79 + r() * 25) + ' 36% ' + tone + '%)',
      )
    }
  }
  for (let j = 0; j < 15; j++) {
    const y = 14 + j * 14,
      d = 15 + 6.15 * j
    for (const sign of [-1, 1]) {
      const slope = r() * 0.19 + 0.32
      for (let i = 0; i < 530; i++) {
        const t = r(),
          l = t * d,
          shade = 18 + r() * 21 + (1 - t) * 6 - j * 0.28
        leaf(
          384 + sign * l,
          y + l * slope + (r() - 0.55) * 29 * (1 - t * 0.6),
          3 + r() * 9,
          1 + r() * 3,
          sign * (r() * 0.8 + 0.28),
          'hsl(108 31% ' + shade + '%)',
        )
      }
    }
  }
  for (let i = 0; i < 190; i++) {
    const x = 540 + r() * 192,
      y = 72 + r() * 164
    ctx.fillStyle = dry ? 'hsl(37 48% ' + (35 + r() * 25) + '%)' : 'hsl(72 37% ' + (20 + r() * 32) + '%)'
    ctx.beginPath()
    ctx.moveTo(x, 256)
    ctx.lineTo(x + 5, 256)
    ctx.lineTo(x + (r() - 0.5) * 48, y)
    ctx.fill()
  }
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  const pos = [],
    uv = []
  function cluster(x, y, z, w, h, angle, tile) {
    const dx = w * Math.cos(angle) * 0.5,
      dz = w * Math.sin(angle) * 0.5
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const s = i === 0 || i === 3 ? -1 : 1,
        v = i >= 2 ? 1 : 0
      pos.push(x + s * dx, y + h * v, z + s * dz)
      uv.push((tile + 0.5 + s * 0.49) / 3, v)
    }
  }
  if (!dry)
    for (const o of world.blocks) {
      if (o.type !== 'tree') continue
      const pine = world.index === 2 || o.style < 0.39,
        h = o.h - o.base
      if (!pine && o.style > 0.68) continue
      for (let j = 0; j < (pine ? 2 : 8); j++) {
        const a = j * 2.4 + o.style,
          d = pine ? 0 : h * 0.23
        cluster(
          o.x + d * Math.cos(a),
          o.base + h * (pine ? 0.13 : 0.39 + r() * 0.27),
          o.z + d * Math.sin(a),
          h * (pine ? 0.87 : 0.58),
          h * (pine ? 0.99 : 0.46),
          pine ? o.style + j * 1.57 : a + 1.57,
          pine ? 1 : 0,
        )
      }
    }
  for (let j = 0; j < 3200; j++) {
    const x = r() * 288 - 144,
      z = r() * 288 - 144
    if (
      x * x + z * z > 20000 ||
      (world.index === 2 && Math.abs(x) < 9) ||
      world.buildings.some((b) => Math.abs(b.x - x) < b.w * 0.5 + 1 && Math.abs(b.z - z) < b.d * 0.5 + 1)
    )
      continue
    if (
      world.roads.some(([a, b]) => {
        const dx = b.x - a.x,
          dz = b.z - a.z,
          t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)))
        return (a.x + t * dx - x) ** 2 + (a.z + t * dz - z) ** 2 < 9
      })
    )
      continue
    for (let k = 0; k < 3; k++) {
      const u = x + r() - 0.5,
        v = z + r() - 0.5
      cluster(u, elevation(world.index, u, v) - 0.026, v, 0.48 + r() * 0.48, 0.22 + r() * 0.42, r() * 3.14, 2)
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  scene.add(new T.Mesh(geo, new T.MeshBasicMaterial({ map: texture, side: T.DoubleSide, alphaTest: 0.41 })))
}
