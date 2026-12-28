import { EDGE, TAU, clamp } from './world.js'
const STAGES = [
  [120, 75, 99],
  [65, 65, 62],
  [55, 60, 33],
  [45, 50, 13],
  [30, 35, 0],
]
const FAST = [
  [18, 35, 99],
  [12, 33, 62],
  [10, 28, 33],
  [8, 23, 13],
  [5, 18, 0],
]
export function makeZone(rand) {
  const zones = [{ x: 0, z: 0, r: EDGE }]
  for (const [, , r] of STAGES) {
    const a = rand() * TAU,
      last = zones.at(-1),
      shift = (last.r - r) * (0.3 + rand() * 0.5)
    zones.push({ x: last.x + Math.sin(a) * shift, z: last.z + Math.cos(a) * shift, r })
  }
  return zones
}
export function zoneAt(zones, t, quick = false) {
  const stages = quick ? FAST : STAGES
  for (let i = 0; i < stages.length; i++) {
    const [hold, close] = stages[i],
      a = zones[i],
      b = zones[i + 1]
    if (t < hold + close) {
      const f = clamp((t - hold) / close, 0, 1)
      return {
        x: a.x + (b.x - a.x) * f,
        z: a.z + (b.z - a.z) * f,
        r: a.r + (b.r - a.r) * f,
        next: b,
        stage: i + 1,
        closing: t >= hold,
        left: Math.ceil(t < hold ? hold - t : hold + close - t),
      }
    }
    t -= hold + close
  }
  return { ...zones.at(-1), stage: 6, left: 0, closing: true, next: zones.at(-1) }
}
