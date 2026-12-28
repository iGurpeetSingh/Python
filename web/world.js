import { elevation, padSites } from './mapGenerator.js'
export { weapons, lootName } from './weapons.js'
// Coordinates are in metres. North is -Z. Both server and client build the same islands.
export const EDGE = 144,
  COUNT = 28,
  TAU = Math.PI * 2
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
export const heading = (a, b) => Math.atan2(b.x - a.x, a.z - b.z)
export const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a))
export function rng(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
export const islands = [
  {
    name: 'Azure Cay',
    climate: 'Tropical coast',
    seed: 1937,
    land: '#899858',
    sand: '#efd69d',
    sea: '#269eb4',
    sky: '#397fbd',
    fog: '#c5e8ef',
    roof: '#cd573a',
    foliage: '#446237',
    light: '#fff1cc',
    places: [
      ['Clocktower Quay', -70, -81],
      ['Windmill', 32, -98],
      ['Foundry', 85, -35],
      ['Crown Manor', 0, 0],
      ['Lighthouse', 101, 50],
      ['Dockyards', -94, 24],
      ['Beacon Strip', -28, 97],
    ],
  },
  {
    name: 'Red Mesa',
    climate: 'Sunset canyon',
    seed: 4501,
    land: '#d89c64',
    sand: '#f5c985',
    sea: '#479899',
    sky: '#797ab8',
    fog: '#ffcf99',
    roof: '#3e8e94',
    foliage: '#728844',
    light: '#ffdfa6',
    places: [
      ['Oasis', -107, -10],
      ['Quarry', -33, -100],
      ['Dry Wells', 62, -72],
      ['Outpost', 95, 3],
      ['Crossroads', -18, 14],
      ['Mirage', -57, 91],
      ['Dustbowl', 51, 81],
    ],
  },
  {
    name: 'Verdant Vale',
    climate: 'River highlands',
    seed: 9012,
    land: '#73894a',
    sand: '#dec498',
    sea: '#2788b7',
    sky: '#5172ae',
    fog: '#c8e8ff',
    roof: '#4882b0',
    foliage: '#33583c',
    light: '#fff6ed',
    places: [
      ['Timber', -63, -80],
      ['Northstar', 35, -109],
      ['Summit', 94, -49],
      ['Relay', 28, -7],
      ['Ferry', -88, 0],
      ['West Bank', -73, 88],
      ['Lodge', 64, 81],
    ],
  },
]
export function radial(x, z, limit = EDGE) {
  const s = Math.min(1, limit / (Math.hypot(x, z) || 1))
  return { x: x * s, z: z * s }
}
export function inside(o, x, z, r = 0) {
  return Math.abs(x - o.x) < o.w / 2 + r && Math.abs(z - o.z) < o.d / 2 + r
}
export function buildWorld(index) {
  const theme = islands[index],
    rand = rng(theme.seed)
  const buildings = [],
    blocks = [],
    roads = [],
    loot = [],
    sites = theme.places.map(([name, x, z]) => ({ name, x, z }))
  const block = (type, x, z, w, d, h, style = 0) => blocks.push({ type, x, z, w, d, h, style })
  const free = (x, z, r) =>
    Math.hypot(x, z) < EDGE - r &&
    (index !== 2 || Math.abs(x) > 9 + r) &&
    !blocks.some((o) => inside(o, x, z, r)) &&
    !buildings.some((o) => inside(o, x, z, r))
  const add = (x, z, kind) => loot.push({ id: loot.length, x, z, kind })
  const hub = sites.find((p) => Math.hypot(p.x, p.z) < 30)
  const ring = sites.filter((p) => p !== hub).sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x))
  ring.forEach((p, i) => roads.push([p, ring[(i + 1) % ring.length]], [p, hub]))
  for (const [i, p] of sites.entries()) {
    // Front and back doors are actual openings in the collision data.
    for (const [j, [a, b]] of [
      [-1, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
    ].entries()) {
      if (j === 3 && i % 2) continue
      const x = p.x + a * (10 + rand() * 6),
        z = p.z + b * (10 + rand() * 5),
        w = 8 + Math.floor(rand() * 5),
        d = 7 + Math.floor(rand() * 4)
      if (!free(x, z, Math.max(w, d) / 2 + 0.4)) continue
      const factory = index === 0 && i === 2 && j === 0
      const h = factory ? 7 : 3.9,
        style = (i + j) % 4
      buildings.push({ x, z, w, d, h, style, factory, manor: index === 0 && i === 3 && j === 0 })
      if (!factory) blocks.push({ type: 'roof', x, z, w, d, h: h + 0.4, bottom: h - 0.1 })
      for (const s of [-1, 1]) {
        block('wall', x + (s * w) / 2, z, 0.35, d + 0.3, h)
        for (const t of [-1, 1])
          block('wall', x + (t * (w + 2.8)) / 4, z + (s * d) / 2, (w - 2.8) / 2, 0.35, h)
      }
      add(x - 1.6, z, Math.floor(rand() * 10))
      add(x + 1.6, z, 10 + Math.floor(rand() * 8))
    }
    for (let j = 0; j < 13; j++) {
      const x = p.x + (rand() - 0.5) * 57,
        z = p.z + (rand() - 0.5) * 55
      if (free(x, z, 3.4) && distance({ x, z }, p) > 5) {
        if (j < 4) block('cargo', x, z, 5.6, 2.5, 2.6, j)
        else block('box', x, z, 1.8, 1.8, j % 2 ? 1.25 : 2.1, j)
      }
    }
    add(p.x, p.z, 1 + (i % 3))
    add(p.x + 2, p.z, 11)
    add(p.x - 1.8, p.z, 19)
  }
  for (let i = 0; i < 280; i++) {
    let x = rand() * 280 - 140,
      z = rand() * 280 - 140
    if (!free(x, z, 3) || sites.some((p) => distance(p, { x, z }) < 7)) continue
    if (rand() < 0.3) {
      const r = 2 + rand() * 2.2
      block('rock', x, z, r, r * 0.85, r * 0.75, rand())
    } else block('tree', x, z, 0.72, 0.72, 5 + rand() * 4, rand())
  }
  for (let i = 0; i < 180; i++) {
    const x = rand() * 280 - 140,
      z = rand() * 280 - 140
    if (free(x, z, 0.9)) add(x, z, Math.floor(rand() * 18))
  }
  // Preserve identical cover online and offline, with clear approaches to both squad starts.
  const center = sites[3]
  for (let j = blocks.length - 1; j >= 0; j--) {
    const o = blocks[j]
    if (
      !['wall', 'roof'].includes(o.type) &&
      Math.abs(o.x - center.x) < 7 + o.w / 2 &&
      Math.abs(Math.abs(o.z - center.z) - 21) < 5.6 + o.d / 2
    )
      blocks.splice(j, 1)
  }
  if (index === 0) block('tower', -67, -84, 3, 3, 14)
  const pads = padSites[index].map(([x, z]) => landing({ blocks, buildings, sites }, x, z, 1.4))
  const shops = sites.map((p) => landing({ blocks, buildings, sites }, p.x + 4, p.z + 2, 1))
  for (const o of blocks) {
    o.base = elevation(index, o.x, o.z)
    o.h += o.base
    if (o.bottom) o.bottom += o.base
  }
  for (const o of loot) if (o.kind === 11 || o.kind === 15) o.level = 1 + Math.floor(rand() * 3)
  // Keep the shoulder camera out of opaque canopies, without widening physical trunks.
  const cameraBlocks = blocks.map((b) =>
    b.type === 'tree' ? { ...b, w: (b.h - b.base) * 0.52, d: (b.h - b.base) * 0.52 } : b,
  )
  return { index, theme, sites, roads, buildings, blocks, cameraBlocks, loot, pads, shops }
}
export function landing(world, x, z, margin = 1) {
  for (let i = 0; i < 150; i++) {
    const r = i === 0 ? 0 : 1.1 * Math.sqrt(i),
      a = i * 2.4
    const p = radial(x + r * Math.cos(a), z + r * Math.sin(a), EDGE - margin)
    if (
      !world.blocks.some((o) => inside(o, p.x, p.z, margin)) &&
      !world.buildings.some((o) => inside(o, p.x, p.z, margin))
    )
      return p
  }
  return { ...world.sites[0] }
}
// Slab intersections for cover, camera obstruction and hitscan.
export function rayBox(x, y, z, dx, dy, dz, b, limit, pad = 0) {
  const ax = b.w / 2 + pad,
    az = b.d / 2 + pad
  const ix = 1 / (dx || 1e-9),
    iz = 1 / (dz || 1e-9),
    iy = 1 / (dy || 1e-9)
  const l = (b.x - ax - x) * ix,
    r = (b.x + ax - x) * ix,
    f = (b.z - az - z) * iz,
    t = (b.z + az - z) * iz
  const lo = ((b.bottom ?? 0) - y) * iy,
    hi = (b.h + pad - y) * iy
  const near = Math.max(Math.min(l, r), Math.min(f, t), Math.min(lo, hi), 0)
  const far = Math.min(Math.max(l, r), Math.max(f, t), Math.max(lo, hi), limit)
  return near <= far ? near : limit
}
export function cover(blocks, x, y, z, dx, dy, dz, limit, pad = 0) {
  for (const o of blocks) limit = rayBox(x, y, z, dx, dy, dz, o, limit, pad)
  return limit
}
export const height = (p) =>
  p.down ? 0.66 : p.ride ? 2.08 : p.stance === 2 ? 0.62 : p.stance === 1 ? 1.23 : 1.83
export function camera(p, yaw, pitch, blocks, ads) {
  const s = Math.sin(yaw),
    c = Math.cos(yaw),
    v = Math.cos(pitch),
    u = Math.sin(pitch),
    eye = (p.base || 0) + p.y + height(p) * 0.87
  const fx = s * v,
    fy = u,
    fz = -c * v
  let x = p.x,
    y = eye,
    z = p.z
  if (!ads || !!p.flight || p.ride) {
    const air = !!p.flight,
      back = air ? 8 : p.ride ? 7 : 3.6,
      side = air || p.ride ? 0 : 0.65
    const dx = -fx * back + side * c,
      dy = -fy * back + (air ? 1.6 : p.ride ? 1.2 : 0.43),
      dz = -fz * back + side * s
    const len = Math.hypot(dx, dy, dz)
    const f = air
      ? 1
      : Math.max(0, cover(blocks, x, y, z, dx / len, dy / len, dz / len, len, 0.15) - 0.08) / len
    x += dx * f
    z += dz * f
    y = Math.max((p.base || 0) + 0.24, y + dy * f)
  }
  return { x, y, z, fx, fy, fz }
}
