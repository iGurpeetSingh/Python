// Plateaus under each compound, with sloping approaches.
const ridges = [
  [
    [0, 0, 10, 26, 45],
    [32, -98, 6, 25, 40],
    [-94, 24, 4, 26, 41],
  ],
  [
    [-33, -100, 10, 25, 43],
    [62, -72, 8, 26, 42],
    [51, 81, 9, 26, 48],
    [-107, -10, 6, 25, 42],
    [-45, -38, 12, 5, 23],
    [23, 42, 14, 6, 26],
    [10, -69, 9, 5, 23],
  ],
  [
    [-63, -80, 7, 26, 40],
    [94, -49, 8, 26, 43],
    [-73, 88, 7, 26, 42],
    [64, 81, 5, 26, 40],
  ],
]
export const bridges = [-84, 0, 82]
export const river = (x) => Math.abs(x) < 8
export const bridge = (z) => bridges.some((a) => Math.abs(z - a) < 5.2)
export function elevation(index, x, z) {
  if (index === 2 && river(x)) return bridge(z) ? 0.34 : 0.045
  let h = 0
  for (const [a, b, y, flat, end] of ridges[index]) {
    const d2 = (x - a) ** 2 + (z - b) ** 2
    if (d2 < end * end) h = Math.max(h, d2 <= flat * flat ? y : (y * (end - Math.sqrt(d2))) / (end - flat))
  }
  return h
}
export function terrainRay(index, x, y, z, dx, dy, dz, limit) {
  if (y > 15 && y + dy * limit > 15) return limit
  for (let t = 0.5; t < limit; t += 1.2) if (y + t * dy < elevation(index, x + dx * t, z + dz * t)) return t
  return limit
}
export const flightAt = (time) => ({ x: -122 + Math.min(time, 16) * 15.25, z: -24 + Math.min(time, 16) * 3 })
export const padSites = [
  [
    [0, 5],
    [31, -86],
    [-88, 24],
  ],
  [
    [-33, -94],
    [60, -68],
    [54, 78],
  ],
  [
    [-69, -80],
    [88, -50],
    [65, 86],
  ],
]
