import { clamp, landing, radial, heading, distance } from './world.js'
import { elevation, flightAt } from './mapGenerator.js'
export function flight(m, p, k, dt) {
  p.yaw = k.yaw
  p.pitch = k.pitch
  const jump = k.actions.includes('jump')
  k.actions.length = 0
  k.tap = false
  if (p.flight === 'aboard') {
    Object.assign(p, flightAt(m.time))
    if (!jump && m.time < 16 && !(p.bot && m.time >= p.depart)) return
    p.flight = 'dive'
    p.y = 65
    p.vy = -12
    if (!p.bot)
      for (const ally of m.players)
        if (ally.team === p.team && ally.bot && ally.flight === 'aboard') {
          ally.depart = m.time + 0.17
          ally.land = { x: p.x + 8 * Math.sin(ally.id * 2.1), z: p.z + 8 * Math.cos(ally.id * 2.1) }
        }
    m.event('eject', { who: p.id })
    return
  }
  if (p.flight === 'pad') {
    const f = clamp((m.time - p.padStart) / 2.7, 0, 1)
    p.x = p.from.x + (p.to.x - p.from.x) * f
    p.z = p.from.z + (p.to.z - p.from.z) * f
    p.y = p.from.h + (p.to.h - p.from.h) * f + Math.sin(f * Math.PI) * 22
    if (f >= 1) land(m, p)
    return
  }
  if (p.bot) {
    k.yaw = heading(p, p.land)
    k.mx = 0
    k.mz = distance(p, p.land) > 2 ? 1 : 0
  }
  const ground = elevation(m.world.index, p.x, p.z)
  if (p.flight === 'dive' && (jump || p.y <= ground + 21 || (p.bot && distance(p, p.land) > 66 && p.y < 45)))
    p.flight = 'chute'
  const dive = p.flight === 'dive',
    v = dive ? 15 : 9,
    s = Math.sin(k.yaw),
    c = Math.cos(k.yaw)
  p.vy = dive ? -14 : -5.8
  const d = (v * dt) / Math.max(1, Math.hypot(k.mx, k.mz))
  Object.assign(p, radial(p.x + (k.mx * c + k.mz * s) * d, p.z + (k.mx * s - k.mz * c) * d, 141))
  p.y += p.vy * dt
  if (p.y <= elevation(m.world.index, p.x, p.z) + 0.4) land(m, p)
}
function land(m, p) {
  Object.assign(p, landing({ ...m.world, blocks: m.blocks }, p.x, p.z, 0.65))
  p.base = elevation(m.world.index, p.x, p.z)
  p.y = p.vy = 0
  p.flight = ''
  p.landed = m.time
}
export function launchPad(m, p, i) {
  const pads = m.world.pads,
    target = pads[(i + 1) % pads.length]
  const to = landing(m.world, target.x + 2, target.z + 1)
  p.from = { x: p.x, z: p.z, h: p.base }
  p.to = { ...to, h: elevation(m.world.index, to.x, to.z) }
  p.flight = 'pad'
  p.padStart = m.time
  p.y = p.base
  p.base = 0
  p.ads = false
  p.task = null
}
