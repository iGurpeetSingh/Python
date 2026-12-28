import { height, rayBox, cover, distance, camera } from './world.js'
import { domeStop } from './skills.js'
import { terrainRay } from './mapGenerator.js'
import { breakWall } from './glooWall.js'
import { weapons } from './weapons.js'
export function sight(state, world, blocks, p, cam, range, assist, dx = cam.fx, dy = cam.fy, dz = cam.fz) {
  let max = terrainRay(world.index, cam.x, cam.y, cam.z, dx, dy, dz, range)
  max = domeStop(state.domes, p.team, cam, dx, dy, dz, max)
  const stop = cover(blocks, cam.x, cam.y, cam.z, dx, dy, dz, max)
  let wall = null
  if (stop < max) wall = state.walls.find((b) => rayBox(cam.x, cam.y, cam.z, dx, dy, dz, b, max) <= stop)
  max = stop
  let victim = null,
    head = false
  for (const q of state.players) {
    if (!q.alive || q.team === p.team || q.flight) continue
    const dist = distance(q, p),
      h = height(q),
      margin = assist ? Math.min(dist * 0.023, 0.59) : 0
    const span = (q.ride ? 1.6 : 0.76) + margin * 2
    const hit = rayBox(
      cam.x,
      cam.y - q.base - q.y + margin,
      cam.z,
      dx,
      dy,
      dz,
      { x: q.x, z: q.z, w: span, d: span, h: h + margin * 2 },
      max,
    )
    if (hit >= max) continue
    const at = cam.y + hit * dy - q.y - q.base
    const ground = p.base + p.y + height(p) * 0.86
    const l = dist || 0.01
    const sy = (q.base + q.y + Math.min(h, Math.max(0.2, at)) - ground) / l,
      sx = (q.x - p.x) / l,
      sz = (q.z - p.z) / l
    if (
      cover(blocks, p.x, ground, p.z, sx, sy, sz, l) < l ||
      terrainRay(world.index, p.x, ground, p.z, sx, sy, sz, l) < l
    )
      continue
    victim = q
    wall = null
    max = hit
    head = at >= h * 0.79 && at <= h + 0.095
  }
  return { victim, head, max, wall }
}
export function shoot(m, p, k) {
  const w = p.guns[p.slot],
    def = weapons[w.k]
  if (p.cd > 0 || (w.readyAt || 0) > m.time || p.task || p.down || p.ride || p.flight || m.buyTime > 0) return
  if (!def.melee && !w.mag) {
    if (w.spare) m.action(p, 'reload')
    else m.action(p, 'swap')
    return
  }
  w.readyAt = m.time + def.rate
  p.cd = def.rate
  p.fire = 0.09
  const eye = p.base + p.y + height(p) * 0.86
  if (def.melee) {
    for (const q of m.players) {
      if (q.team === p.team || q.flight || !q.alive) continue
      const d = distance(q, p)
      if (d > def.range || Math.abs(q.base - p.base) > 2.4) continue
      const x = (q.x - p.x) / (d || 1),
        z = (q.z - p.z) / (d || 1)
      if (x * Math.sin(p.yaw) - z * Math.cos(p.yaw) > 0.16 && cover(m.blocks, p.x, eye, p.z, x, 0, z, d) >= d)
        m.hurt(q, def.damage, p.id)
    }
    m.event('swing', { who: p.id })
    return
  }
  w.mag--
  const cam = camera(p, p.yaw, p.pitch, m.world.cameraBlocks.concat(m.walls), p.ads)
  const damage = new Map()
  for (let shot = 0; shot < def.pellets; shot++) {
    const spread =
      def.spread * (p.ads && def.pellets === 1 ? 0.32 : 1) * (p.moving ? 1.18 : 1) * (p.stance ? 0.7 : 1)
    let dx = cam.fx + (m.rand() - 0.5) * spread,
      dy = cam.fy + (m.rand() - 0.5) * spread,
      dz = cam.fz + (m.rand() - 0.5) * spread
    const d = Math.hypot(dx, dy, dz)
    dx /= d
    dy /= d
    dz /= d
    const { victim, head, max, wall } = sight(
      m,
      m.world,
      m.blocks,
      p,
      cam,
      def.range,
      !p.bot && k.assist,
      dx,
      dy,
      dz,
    )
    if (wall) {
      if (!shot) m.event('impact', { x: cam.x + dx * max, y: cam.y + dy * max, z: cam.z + dz * max })
      breakWall(m, wall.id, def.damage)
    }
    if (victim) {
      const n = def.damage * (head ? 1.95 : 1) * (p.bot ? 0.57 : 1) * (max > def.range * 0.65 ? 0.8 : 1)
      const old = damage.get(victim)
      damage.set(victim, { n: n + (old?.n || 0), head: head || old?.head })
    }
    if (!shot)
      m.event('shot', {
        who: p.id,
        gun: w.k,
        x: p.x,
        y: eye,
        z: p.z,
        tx: cam.x + dx * max,
        ty: cam.y + dy * max,
        tz: cam.z + dz * max,
      })
  }
  for (const [q, hit] of damage) m.hurt(q, hit.n, p.id, false, hit.head)
  if (!w.mag && w.spare) m.action(p, 'reload')
}
