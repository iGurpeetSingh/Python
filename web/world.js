// Coordinates are in metres. North is -Z. Both server and client build the same islands.
export const EDGE = 144,
  COUNT = 32,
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
    land: '#83b961',
    sand: '#efd69d',
    sea: '#269eb4',
    sky: '#309ad7',
    fog: '#c5e8ef',
    roof: '#cd573a',
    foliage: '#2c9665',
    light: '#fff1cc',
    places: [
      ['Port Echo', -70, -81],
      ['Overlook', 32, -98],
      ['Depot', 85, -35],
      ['Signal Hill', 0, 0],
      ['Lighthouse', 101, 50],
      ['Shipyard', -94, 24],
      ['Seabird', -28, 97],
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
    name: 'Frostline',
    climate: 'Alpine frontier',
    seed: 9012,
    land: '#d8e9f2',
    sand: '#b2cedd',
    sea: '#417498',
    sky: '#5172ae',
    fog: '#c8e8ff',
    roof: '#4882b0',
    foliage: '#2f686a',
    light: '#fff6ed',
    places: [
      ['Timber', -63, -80],
      ['Northstar', 8, -109],
      ['Summit', 100, -49],
      ['Relay', 14, -7],
      ['Ferry', -88, 0],
      ['Ice Lake', -58, 100],
      ['Lodge', 58, 81],
    ],
  },
]
export const weapons = [
  { name: 'Falcon AR', mag: 30, rate: 0.106, range: 103, damage: 22, spread: 0.015, reload: 1.65, zoom: 40 },
  { name: 'Pulse SMG', mag: 36, rate: 0.069, range: 65, damage: 15, spread: 0.029, reload: 1.35, zoom: 46 },
  {
    name: 'Comet SG',
    mag: 6,
    rate: 0.68,
    range: 28,
    damage: 16,
    pellets: 8,
    spread: 0.11,
    reload: 2,
    zoom: 48,
  },
  { name: 'Ridge DMR', mag: 9, rate: 0.49, range: 160, damage: 56, spread: 0.007, reload: 2.2, zoom: 24 },
  { name: 'Kite Pistol', mag: 14, rate: 0.235, range: 58, damage: 24, spread: 0.022, reload: 1.15, zoom: 44 },
]
export const supplies = ['Ammo', 'Armor', 'Medkit', 'Frag', 'Barrier']
export const lootName = (i) => weapons[i]?.name ?? supplies[i - weapons.length]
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
      buildings.push({ x, z, w, d, h: 3.9, style: (i + j) % 4 })
      for (const s of [-1, 1]) {
        block('wall', x + (s * w) / 2, z, 0.35, d + 0.3, 3.9)
        for (const t of [-1, 1])
          block('wall', x + (t * (w + 2.8)) / 4, z + (s * d) / 2, (w - 2.8) / 2, 0.35, 3.9)
      }
      add(x - 1.6, z, Math.floor(rand() * 4))
      add(x + 1.6, z, 5 + Math.floor(rand() * 5))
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
    add(p.x + 2, p.z, 6)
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
    if (free(x, z, 0.9)) add(x, z, Math.floor(rand() * 10))
  }
  // Keep the shoulder camera out of opaque canopies, without widening physical trunks.
  const cameraBlocks = blocks.map((b) => (b.type === 'tree' ? { ...b, w: b.h * 0.52, d: b.h * 0.52 } : b))
  return { index, theme, sites, roads, buildings, blocks, cameraBlocks, loot }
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
  const lo = -y * iy,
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
    eye = p.y + height(p) * 0.87
  const fx = s * v,
    fy = u,
    fz = -c * v
  let x = p.x,
    y = eye,
    z = p.z
  if (!ads || p.y > 2 || p.ride) {
    const air = p.y > 2,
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
    y = Math.max(0.24, y + dy * f)
  }
  return { x, y, z, fx, fy, fz }
}
