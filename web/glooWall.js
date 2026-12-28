import { inside } from './world.js'
import { elevation } from './mapGenerator.js'
export function deploy(m, p) {
  if (!p.shields) return
  const parts = [],
    id = ++m.wallId
  for (let i = -4; i <= 4; i++) {
    const a = p.yaw + i * 0.205,
      x = p.x + 2.5 * Math.sin(a),
      z = p.z - 2.5 * Math.cos(a),
      base = elevation(m.world.index, x, z)
    const b = {
      id,
      x,
      z,
      base,
      w: 0.73,
      d: 0.73,
      type: 'shield',
      h: base + 2.85 - 0.026 * i * i,
      until: m.time + 28,
      angle: a,
      hp: 400,
    }
    if (
      m.blocks.some((o) => o.type !== 'roof' && inside(o, x, z, 0.36)) ||
      m.players.some((q) => q.alive && !q.flight && inside(b, q.x, q.z, 0.42))
    )
      return m.message(p, 'Wall blocked')
    parts.push(b)
  }
  m.walls.push(...parts)
  m.blocks.push(...parts)
  p.cast = m.time
  p.shields--
  m.event('wall', { who: p.id, x: p.x, z: p.z })
}
export function breakWall(m, id, damage) {
  for (const b of m.walls) if (b.id === id) b.hp -= damage
  if (m.walls.some((b) => b.hp <= 0)) {
    for (const b of m.walls.filter((b) => b.id === id).filter((_, i) => i % 4 === 0))
      m.event('shatter', { x: b.x, y: b.base + 1.4, z: b.z })
    m.walls = m.walls.filter((b) => b.hp > 0)
    m.blocks = m.world.blocks.concat(m.walls)
  }
}
