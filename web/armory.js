import { Batch, gunmetal, ink } from './mesh.js'
const models = new Map()
const black = 0x121a22,
  steel = 0x6b7c89
// Origin at the firing hand, muzzle along -Z. The same geometry is used in hand and on the ground.
export function firearm(k) {
  if (models.has(k)) return models.get(k)
  const b = new Batch(),
    wood = 0xa85129
  const finish = [0x435465, 0x242c38, wood, 0x6f8256, 0x364352, wood, 0xb79665, 0x384859][k]
  const tube = (c, y, z, d, l, x = 0) => b.pole(c, x, y, z, d, l, d, Math.PI / 2)
  const block = (c, y, z, w, h, d, a = 0) => b.box(c, 0, y, z, w, h, d, a)
  const len = [0.69, 0.43, 0.59, 0.96, 0.21, 0.72, 0.65, 0.49][k]
  const tip = len * (k === 3 ? 0.48 : 0.73)
  if (k !== 4) {
    block(k === 1 ? steel : finish, 0, 0.143, k === 1 ? 0.025 : 0.072, k === 1 ? 0.026 : 0.076, 0.235, -0.11)
    block(black, -0.028, 0.257, 0.084, 0.142, 0.036, -0.12)
    if (k !== 1) block(finish, -0.04, 0.208, 0.076, 0.076, 0.099)
  }
  block(black, -0.072, 0.012, 0.061, 0.161, 0.074, -0.21)
  block(finish, 0.019, -0.055, 0.089, 0.093, k === 4 ? 0.237 : 0.291)
  block(gunmetal, 0.062, -0.062, 0.082, 0.035, 0.239)
  block(black, -0.052, -0.065, 0.026, 0.013, 0.113)
  block(black, -0.033, -0.098, 0.024, 0.043, 0.014)
  if (k !== 4) {
    tube(black, 0.038, -len / 2, 0.038, len)
    tube(black, 0.038, -len, 0.055, k === 3 ? 0.135 : 0.064)
    tube(steel, 0.038, -len + 0.045, 0.046, 0.012)
    if (k === 2) {
      tube(steel, -0.006, -0.348, 0.042, 0.443)
      block(wood, -0.011, -0.31, 0.08, 0.069, 0.194)
      block(steel, -0.077, -0.012, 0.025, 0.019, 0.157, 0.14)
    } else {
      block(finish, 0.026, -(tip + 0.16) / 2, 0.082, 0.085, tip - 0.13)
      for (let z = 0.19; z < tip; z += 0.036) block(black, 0.042, -z, 0.085, 0.023, 0.019)
      block(black, 0.075, -tip, 0.028, 0.092, 0.024)
      block(black, -0.063, -0.14, 0.065, k === 3 ? 0.086 : 0.138, 0.078, k === 5 ? -0.18 : 0.12)
      if (k !== 3)
        block(
          gunmetal,
          -0.159,
          k === 5 ? -0.177 : -0.123,
          0.07,
          k === 1 ? 0.136 : 0.09,
          0.079,
          k === 5 ? -0.48 : 0.13,
        )
      if (k === 7) block(black, -0.05, -0.284, 0.049, 0.13, 0.051)
    }
  }
  if ([0, 3, 5, 6].includes(k)) {
    const size = k === 3 ? 0.34 : 0.192
    for (const z of [-0.128, -0.034]) block(black, 0.095, z, 0.058, 0.061, 0.041)
    tube(black, 0.132, -0.08, 0.056, size)
    for (const s of [-1, 1]) {
      const z = -0.08 + s * size * 0.46
      tube(ink, 0.132, z, 0.085, 0.068)
      tube(0x64dcea, 0.132, z + s * 0.035, 0.064, 0.005)
      tube(steel, 0.132, z - s * 0.022, 0.088, 0.007)
    }
    b.pole(black, 0, 0.17, -0.08, 0.036, 0.05, 0.036)
  } else if (k !== 2) {
    block(black, 0.103, -0.03, 0.072, 0.056, 0.045)
    block(0xc03928, 0.107, -0.006, 0.049, 0.031, 0.005)
  }
  const geo = b.mesh().geometry
  models.set(k, geo)
  return geo
}
