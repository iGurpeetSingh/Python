export const pilots = [
  {
    name: 'Arjun',
    role: 'Field captain',
    skill: 'Overdrive',
    color: 0xff721c,
    duration: 8,
    cool: 32,
    info: '8s of shielding, steady aim and faster reloads.',
  },
  {
    name: 'Lyra',
    role: 'Field medic',
    skill: 'Bass wave',
    color: 0x15dfc0,
    duration: 10,
    cool: 36,
    info: 'Heal 8 HP/s and boost speed for allies within 5 m for 10s.',
  },
  {
    name: 'Ion',
    role: 'Defender',
    skill: 'Orbital dome',
    color: 0x428bff,
    duration: 6,
    cool: 34,
    info: 'Deploy a 4 m field that stops enemy fire for 6s.',
  },
  {
    name: 'Kite',
    role: 'Runner',
    skill: 'Tailwind',
    color: 0xffbf23,
    duration: 0,
    cool: 0,
    info: 'Passive • Sprint 15% faster for the entire match.',
  },
  {
    name: 'Vex',
    role: 'Flanker',
    skill: 'Double dash',
    color: 0xb373ff,
    duration: 0.2,
    cool: 12,
    info: 'Burst forward 7 m. Store two charges, refill one every 12s.',
  },
]
export const pilotId = (id) => (Number.isInteger(id) && pilots[id] ? id : 0)
export function activate(m, p) {
  const def = pilots[p.hero]
  if (!def.cool || p.active > 0 || (p.hero === 4 ? !p.charges : p.cool > 0)) return
  if (p.hero === 4) {
    p.charges--
    if (!p.cool) p.cool = def.cool
    p.dashYaw = p.yaw
  } else p.cool = def.cool
  p.active = def.duration
  if (p.hero === 2) m.domes.push({ x: p.x, z: p.z, y: p.base, team: p.team, r: 4, end: m.time + 6 })
  m.event('skill', { who: p.id })
}
export function updateSkills(m, dt) {
  m.domes = m.domes.filter((d) => d.end > m.time)
  for (const p of m.players) {
    p.boost = false
    p.active = !p.alive || p.down ? 0 : Math.max(0, p.active - dt)
    if (p.active < 1e-7) p.active = 0
    p.cool = Math.max(0, p.cool - dt)
    if (p.cool < 1e-7) p.cool = 0
    if (p.hero === 4 && p.charges < 2 && !p.cool) {
      p.charges++
      if (p.charges < 2) p.cool = 12
    }
    if (p.alive && !p.down && !p.flight && p.ep > 0 && p.hp < 200) {
      const n = Math.min(dt * 1.3, p.ep, 200 - p.hp)
      p.hp += n
      p.ep -= n
    }
  }
  for (const a of m.players)
    if (a.hero === 1 && a.active > 0)
      for (const q of m.players)
        if (q.alive && !q.down && !q.boost && q.team === a.team && Math.hypot(a.x - q.x, a.z - q.z) <= 5) {
          q.boost = true
          q.hp = Math.min(200, q.hp + 8 * dt)
        }
}
export function domeStop(domes, team, cam, dx, dy, dz, limit) {
  for (const o of domes) {
    if (o.team === team) continue
    const x = cam.x - o.x,
      y = cam.y - o.y,
      z = cam.z - o.z
    const b = x * dx + y * dy + z * dz,
      c = x * x + y * y + z * z - o.r * o.r
    if (c > 0 && b < 0 && b * b >= c) limit = Math.min(limit, -b - Math.sqrt(b * b - c))
  }
  return limit
}
