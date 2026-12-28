import { angle, clamp, cover, distance, heading, height, radial, TAU, weapons } from './world.js'
export function clearPath(a, b, blocks, ah = 1.35, bh = 1.18) {
  const x = b.x - a.x,
    z = b.z - a.z,
    d = Math.hypot(x, z) || 0.01
  ah += a.base || 0
  bh += b.base ?? a.base ?? 0
  return cover(blocks, a.x, ah, a.z, x / d, (bh - ah) / d, z / d, d) >= d
}
export function think(m, p, k) {
  if (p.flight) return
  const b = m.brains[p.id],
    t = m.time
  const danger = distance(p, m.zone) > m.zone.r - 4
  const dest = m.zone.next
  k.run = true
  k.mx = 0
  k.mz = 0
  k.fire = false
  if (p.down) {
    k.mz = 0.4
    k.yaw = heading(p, dest)
    return
  }
  if (b.think <= t) {
    b.think = t + 0.19 + m.rand() * 0.19
    const range = weapons[p.guns[p.slot].k].range
    let best = Math.min(!m.quick && t < 120 ? 27 : t < 25 ? 35 : 54, range * 0.94),
      ally = null
    const prev = b.target
    b.target = -1
    for (const q of m.players) {
      if (!q.alive || q === p || q.flight) continue
      const d = distance(p, q)
      if (p.team === q.team) {
        if (q.down && d < 23 && (!ally || d < distance(p, ally))) ally = q
        continue
      }
      if (d >= best || !clearPath(p, q, m.blocks, height(p) * 0.82, height(q) * 0.64)) continue
      best = d
      b.target = q.id
    }
    b.rescue = ally?.id
    if (b.target >= 0 && prev !== b.target) b.ready = t + 0.38 + m.rand() * 0.45
    if (b.target >= 0 && p.hit > 0 && m.rand() < 0.7) {
      if (!p.task && p.shields && m.rand() < 0.28) m.action(p, 'shield')
      const cover = m.blocks.find((o) => ['box', 'cargo', 'rock'].includes(o.type) && distance(o, p) < 9)
      if (cover) {
        const a = heading(m.players[b.target], cover)
        b.cover = {
          x: cover.x + Math.sin(a) * (cover.w * 0.5 + 1),
          z: cover.z - Math.cos(a) * (cover.d * 0.5 + 1),
        }
        b.hide = t + 1.5
      }
    }
    if (b.target >= 0 && !p.cool && m.rand() < 0.095) m.action(p, 'skill')
    b.loot = null
    if (!danger && b.target < 0 && !p.task) {
      let nearest = 16
      for (const o of m.loot) {
        if (o.kind === 19 && (weapons[p.guns[p.slot].k].category !== 'Rifle' || p.guns[p.slot].optic))
          continue
        if (o.contents && p.foundGun && o.contents[0].kind < 10) continue
        if (!(o.kind === 18 || o.kind >= 10 || (o.kind < 8 && o.kind !== 4 && !p.foundGun))) continue
        if (
          (o.kind === 11 && p.vest >= o.level) ||
          (o.kind === 15 && p.helmet >= o.level) ||
          (o.kind === 16 && p.ep >= 100)
        )
          continue
        const d = distance(p, o)
        if (d < nearest && clearPath(p, o, m.blocks, 0.8, 0.35)) {
          nearest = d
          b.loot = o
        }
      }
      if (nearest < 2.2) {
        m.grab(p, b.loot.id)
        b.loot = null
      }
    }
    if (!p.task && p.hp < 91 && p.meds && best > 12) m.action(p, 'heal')
    if (b.target < 0 && t > b.until) {
      b.until = t + 3 + m.rand() * 3
      const a = m.rand() * TAU,
        r = m.rand() * dest.r * 0.8
      b.goal =
        t < (m.quick ? 27 : 120)
          ? radial(p.x + Math.cos(a) * 15, p.z + Math.sin(a) * 15, 136)
          : { x: dest.x + Math.cos(a) * r, z: dest.z + Math.sin(a) * r }
    }
  }
  const enemy = m.players[b.target],
    pal = m.players[b.rescue]
  if (b.hide > t && !danger) {
    k.yaw = heading(p, b.cover)
    k.mz = distance(p, b.cover) > 0.8 ? 1 : 0
    k.ads = false
    return
  }
  if (pal?.alive && pal.down && (!enemy || distance(p, enemy) > 10)) {
    k.yaw = heading(p, pal)
    if (distance(p, pal) < 2.9) {
      if (!p.task) m.action(p, 'use')
      return
    }
    k.mz = 1
  } else if (enemy?.alive) {
    const d = distance(p, enemy),
      a = heading(p, enemy)
    k.yaw += clamp(angle(a - k.yaw), -0.21, 0.21)
    k.pitch =
      Math.atan2(enemy.base - p.base + height(enemy) * 0.62 - height(p) * 0.87, Math.max(d, 1)) +
      (m.rand() - 0.5) * 0.13
    k.ads = true
    k.yaw += (m.rand() - 0.5) * 0.116
    k.fire =
      t > b.ready && t > (enemy.landed || 0) + 1.6 && Math.abs(angle(k.yaw - a)) < 0.17 && m.rand() < 0.133
    k.mx = Math.sin(t * 1.9 + p.id) * 0.7
    k.mz = weapons[p.guns[p.slot].k].melee ? 1 : d > 19 ? 0.78 : d < 6 ? -0.7 : 0
    if (danger) {
      k.mx = Math.sin(heading(p, dest) - k.yaw)
      k.mz = Math.cos(heading(p, dest) - k.yaw)
    }
    if (!danger && b.turn <= t) return
  } else {
    k.ads = false
    const leader = m.players.find((q) => q.team === p.team && q.alive && !q.down)
    const friend = leader && leader !== p && distance(p, leader) > 7
    let to = danger ? dest : friend ? leader : b.loot || b.goal || dest
    if (leader && !leader.bot && leader !== p && !danger && !friend && !b.loot) to = leader
    if (to === leader && !leader.bot && !leader.flight) {
      const slot = (p.id - leader.id + 3) % 4
      const a = leader.yaw + [-1.18, 1.18, Math.PI, Math.PI][slot]
      const place = { x: leader.x + 4.6 * Math.sin(a), z: leader.z - 4.6 * Math.cos(a) }
      if (distance(place, m.zone) < m.zone.r - 1 && clearPath(leader, place, m.blocks)) to = place
    }
    k.yaw = heading(p, to)
    k.pitch = 0
    k.mz = distance(p, to) > (to === leader ? 4 : 2) ? 1 : 0
  }
  if (b.turn > t) {
    k.yaw += b.side * 1.58
    k.mz = 1
    k.mx = 0
    k.fire = false
  }
}
