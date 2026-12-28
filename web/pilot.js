import * as T from 'three'
import { Batch, ink, gunmetal, white, amber, cyan, unit, mod } from './mesh.js'
import { pilots } from './skills.js'
const sphere = new T.SphereGeometry(0.5, 10, 7).toNonIndexed()
const taper = new T.CylinderGeometry(0.5, 0.38, 1, 9).toNonIndexed()
const black = 0x101725,
  strap = 0x7b898f,
  metal = 0xb2c3c6
const soft = (b, ...args) => b.add(sphere, ...args)
function link(b, col, start, end, width) {
  const [x, y, z] = start,
    dx = end[0] - x,
    dy = end[1] - y,
    dz = end[2] - z
  const len = Math.hypot(dx, dy, dz)
  b.pole(
    col,
    x + dx / 2,
    y + dy / 2,
    z + dz / 2,
    width,
    len + 0.035,
    width,
    Math.acos(dy / len),
    Math.atan2(dx, dz),
  )
}
export function operator(hero, showcase = false) {
  const col = pilots[hero].color
  const root = new T.Group(),
    pivot = new T.Group(),
    spine = new T.Group(),
    body = new Batch(),
    head = new Batch()
  const accent = [cyan, 0xffe857, 0x67fcff, 0xff4f23, 0xf5cfff][hero],
    suit = [0x283447, 0x373046, 0x263752, 0x233040, 0x302950][hero]
  const bulky = hero === 2 ? 1.13 : hero === 3 ? 0.92 : 1
  root.add(pivot)
  pivot.position.y = 0.93
  pivot.add(spine)
  soft(body, suit, 0, 0.005, 0, 0.439, 0.276, 0.32)
  body.add(taper, col, 0, 0.3, 0, 0.522, 0.54, 0.325)
  body.add(taper, ink, 0, 0.335, -0.024, 0.494, 0.415, 0.337)
  body.add(taper, gunmetal, 0, 0.393, -0.105, 0.405, 0.255, 0.212)
  body.pole(black, 0, 0.082, 0, 0.481, 0.095, 0.343)
  body.box(metal, 0, 0.079, -0.174, 0.105, 0.062, 0.038)
  soft(body, col, 0, 0.553, 0.025, 0.512, 0.212, 0.39)
  body.pole(suit, 0, 0.585, 0, 0.206, 0.2, 0.205)
  body.box(black, 0, 0.326, 0.23, 0.344, 0.443, 0.178)
  body.box(gunmetal, 0, 0.306, 0.303, 0.303, 0.34, 0.105)
  body.box(col, 0, 0.46, 0.28, 0.346, 0.09, 0.152)
  body.box(ink, 0, 0.325, 0.365, 0.225, 0.139, 0.032)
  for (const s of [-1, 1]) {
    body.box(accent, s * 0.043, 0.34, 0.384, 0.108, 0.025, 0.011, 0, 0, s * 0.56)
    body.box(col, s * 0.222, 0.095, 0.027, 0.105, 0.153, 0.19)
    body.box(black, s * 0.223, 0.133, 0.032, 0.119, 0.063, 0.192)
    body.box(strap, s * 0.16, 0.39, -0.166, 0.056, 0.332, 0.054, -0.13, 0, -s * 0.16)
    body.box(black, s * 0.118, 0.305, 0.352, 0.041, 0.419, 0.037)
    body.box(metal, s * 0.119, 0.211, 0.37, 0.048, 0.054, 0.019)
    body.box(suit, s * 0.093, 0.242, -0.19, 0.135, 0.149, 0.063)
    body.box(black, s * 0.093, 0.284, -0.205, 0.142, 0.055, 0.047)
    body.box(white, s * 0.16, 0.422, -0.204, 0.065, 0.041, 0.017)
    body.box(col, s * 0.055, 0.449, -0.217, 0.12, 0.026, 0.018, 0, 0, -s * 0.49)
  }
  body.pole(black, -0.15, 0.59, 0.245, 0.018, 0.32, 0.018, 0, 0, 0.08)
  body.pole(accent, -0.167, 0.742, 0.246, 0.019, 0.028, 0.02)
  for (let i = 0; i < 3; i++) body.box(black, 0, 0.193 + i * 0.022, 0.367, 0.17, 0.01, 0.018)
  const torso = body.mesh()
  torso.scale.x = bulky
  spine.add(torso)
  const hood = hero === 0 || hero === 4
  soft(head, hood ? col : suit, 0, 0.015, 0.025, 0.355, 0.396, 0.354)
  soft(head, ink, 0, 0.002, -0.035, 0.312, 0.334, 0.33)
  soft(head, black, 0, 0.032, -0.076, 0.324, 0.192, 0.294)
  soft(head, accent, 0, 0.043, -0.093, 0.301, 0.116, 0.278)
  soft(head, 0x124464, 0, 0.017, -0.114, 0.284, 0.069, 0.239)
  head.box(white, 0.04, 0.069, -0.222, 0.072, 0.009, 0.012, 0, -0.19, 0.18)
  head.rock(gunmetal, 0, -0.077, -0.13, 0.226, 0.176, 0.194, -0.1)
  head.box(black, 0, -0.085, -0.217, 0.092, 0.059, 0.017)
  if (hero === 3) {
    soft(head, col, 0, 0.15, 0.027, 0.369, 0.19, 0.35)
    head.box(col, 0, 0.116, -0.119, 0.352, 0.03, 0.312, -0.076)
  }
  if (hero === 1) {
    head.pole(col, 0, 0.195, 0.03, 0.132, 0.11, 0.143)
    soft(head, suit, 0, 0.234, 0.04, 0.144, 0.102, 0.177)
  }
  if (hero === 2) head.box(white, 0, 0.136, -0.01, 0.059, 0.115, 0.33)
  for (const s of [-1, 1]) {
    head.pole(black, s * 0.163, 0, 0, 0.159, 0.063, 0.159, 0, 0, Math.PI / 2)
    head.pole(col, s * 0.196, 0, 0, 0.112, 0.016, 0.112, 0, 0, Math.PI / 2)
    if (hero === 1 || hero === 2) head.pole(accent, s * 0.21, 0, 0, 0.078, 0.032, 0.078, 0, 0, Math.PI / 2)
    if (hero === 4) head.cone(ink, s * 0.105, 0.187, 0.044, 0.097, 0.179, 0.091, 0.15, 0.11, -s * 0.31)
    if (hood) head.box(mod(col, 0.7), s * 0.101, 0.025, 0.153, 0.014, 0.186, 0.013, 0, 0, s * 0.25)
  }
  const helmet = head.mesh()
  helmet.position.y = 0.75
  spine.add(helmet)
  const legs = [-1, 1].map((side) => {
    const thigh = new Batch(),
      shin = new Batch()
    thigh.add(taper, suit, 0, -0.196, 0, 0.199, 0.398, 0.206)
    soft(thigh, suit, 0, -0.075, 0, 0.206, 0.218, 0.219)
    thigh.pole(black, 0, -0.223, 0, 0.205, 0.066, 0.21)
    thigh.box(side < 0 ? 0x92653d : gunmetal, side * 0.088, -0.222, 0, 0.066, 0.167, 0.147)
    thigh.box(col, side * 0.122, -0.182, 0, 0.02, 0.034, 0.124)
    soft(shin, ink, 0, -0.038, 0, 0.171, 0.17, 0.192)
    shin.rock(gunmetal, 0, -0.041, -0.081, 0.177, 0.195, 0.107)
    shin.box(col, 0, -0.058, -0.132, 0.091, 0.023, 0.018)
    shin.add(taper, suit, 0, -0.2, 0, 0.16, 0.301, 0.16)
    shin.pole(black, 0, -0.32, 0, 0.166, 0.181, 0.171)
    shin.pole(col, 0, -0.275, 0, 0.173, 0.033, 0.179)
    soft(shin, ink, 0, -0.392, -0.045, 0.172, 0.147, 0.278)
    shin.box(black, 0, -0.434, -0.041, 0.169, 0.059, 0.266)
    shin.box(strap, 0, -0.388, 0.084, 0.117, 0.04, 0.026)
    const l = thigh.mesh(),
      knee = shin.mesh()
    l.position.set(side * 0.117, 0, 0)
    knee.position.y = -0.423
    l.add(knee)
    l.knee = knee
    pivot.add(l)
    return l
  })
  const arms = new Batch()
  // In the hangar the muzzle rests across the body. Both elbows still meet the shoulders.
  for (const side of [-1, 1]) {
    const shoulder = [side * 0.28, -0.03, -0.025],
      elbow = [side * 0.305, -0.238, -0.169]
    const hand =
      side > 0 ? [0.164, -0.066, -0.376] : showcase ? [-0.092, -0.108, -0.47] : [0.112, -0.082, -0.626]
    soft(arms, col, ...shoulder, 0.224, 0.22, 0.235)
    link(arms, col, shoulder, elbow, 0.177)
    soft(arms, black, ...elbow, 0.174, 0.165, 0.17)
    link(arms, suit, elbow, hand, 0.146)
    soft(arms, black, ...hand, 0.151, 0.159, 0.172)
    arms.pole(black, side * 0.294, -0.147, -0.118, 0.188, 0.058, 0.188, 0.62)
    arms.box(col, side * 0.37, -0.063, -0.061, 0.032, 0.107, 0.139, 0.65)
    arms.box(white, side * 0.39, -0.067, -0.059, 0.01, 0.035, 0.065, 0.65)
    if (hero === 2) arms.rock(gunmetal, side * 0.343, 0, -0.054, 0.21, 0.196, 0.293)
    if (hero === 4) arms.box(accent, side * 0.392, -0.096, -0.044, 0.012, 0.031, 0.121, 0.62)
  }
  const rifle = arms.mesh()
  rifle.position.y = 0.48
  spine.add(rifle)
  const weapon = new Batch()
  weapon.box(ink, 0.163, 0.008, -0.438, 0.129, 0.113, 0.648)
  weapon.box(gunmetal, 0.166, 0.051, -0.499, 0.136, 0.068, 0.385)
  weapon.box(black, 0.163, 0.023, -0.845, 0.067, 0.06, 0.311)
  weapon.pole(black, 0.163, 0.021, -1.032, 0.081, 0.156, 0.081, Math.PI / 2)
  weapon.box(col, 0.163, 0.063, -0.62, 0.143, 0.035, 0.19)
  weapon.box(ink, 0.163, -0.105, -0.507, 0.101, 0.181, 0.108, 0.217)
  weapon.box(gunmetal, 0.163, -0.171, -0.49, 0.106, 0.026, 0.112, 0.22)
  weapon.box(black, 0.163, 0.126, -0.401, 0.074, 0.086, 0.19)
  weapon.box(cyan, 0.163, 0.129, -0.304, 0.054, 0.05, 0.012)
  for (let i = 0; i < 4; i++) weapon.box(metal, 0.163, 0.009, -0.625 - i * 0.034, 0.137, 0.021, 0.015)
  const gun = weapon.mesh()
  rifle.add(gun)
  if (showcase) {
    gun.geometry.translate(-0.163, 0, 0.376)
    gun.position.set(0.163, 0, -0.376)
    gun.rotation.y = 1.13
    gun.rotation.x = -0.52
    gun.rotation.z = 0.21
  }
  const blade = new Batch()
  blade.pole(ink, 0.169, -0.017, -0.43, 0.056, 0.354, 0.058, 0.45)
  blade.box(col, 0.17, 0.131, -0.367, 0.169, 0.026, 0.105, 0.45)
  blade.box(white, 0.17, 0.504, -0.199, 0.054, 0.861, 0.029, 0.45)
  blade.box(accent, 0.197, 0.511, -0.198, 0.01, 0.86, 0.037, 0.45)
  const sword = blade.mesh()
  rifle.add(sword)
  const panShape = new Batch()
  panShape.pole(ink, 0.17, 0.05, -0.396, 0.057, 0.32, 0.057)
  panShape.pole(gunmetal, 0.17, 0.33, -0.4, 0.354, 0.063, 0.354, 1.57)
  const pan = panShape.mesh()
  rifle.add(pan)
  const scarfMesh = new Batch()
  scarfMesh.box(col, -0.122, 0, 0.217, 0.095, 0.034, 0.49, -0.1, 0.32)
  scarfMesh.box(white, -0.084, 0.014, 0.373, 0.096, 0.019, 0.046, -0.1, 0.32)
  const scarf = scarfMesh.mesh()
  scarf.position.set(-0.122, 0.57, 0.117)
  spine.add(scarf)
  const chute = new Batch()
  for (let j = -4; j <= 4; j++) {
    const a = j * 0.289
    chute.rock(
      Math.abs(j) === 2 ? white : Math.abs(j) === 3 ? ink : col,
      Math.sin(a) * 3.3,
      2.4 + Math.cos(a) * 3.1,
      0,
      1.63,
      0.97,
      3.12,
      0,
      0,
      -a,
    )
  }
  for (const s of [-1, 1])
    for (const z of [-1, 1])
      chute.box(ink, s * 1.66, 2.5, z * 0.39, 0.029, 3.74, 0.028, z * 0.22, 0, -s * 0.9)
  const parachute = chute.mesh()
  root.add(parachute)
  const shade = unit(new T.CircleGeometry(0.5, 14), 0x071426, {
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  })
  shade.rotation.x = -Math.PI / 2
  const distant = new Batch()
  distant.box(suit, 0, 0.45, 0, 0.38, 0.9, 0.23)
  distant.box(col, 0, 1.18, 0, 0.59, 0.64, 0.36)
  distant.rock(ink, 0, 1.64, 0, 0.4, 0.45, 0.43)
  distant.box(black, 0.18, 1.36, -0.53, 0.13, 0.14, 1)
  const lod = distant.mesh()
  root.add(lod)
  lod.visible = false
  return { root, pivot, spine, torso, helmet, rifle, gun, sword, pan, legs, scarf, parachute, shade, lod }
}
export function pose(a, t, q, pitch, show = false) {
  const mode = q.flight,
    flat = q.down || q.stance === 2 || mode === 'dive',
    low = q.stance === 1 || q.ride
  const step = q.moving && !mode ? Math.sin(t * (q.speed > 6 ? 13 : 9)) : 0,
    breath = Math.sin(t * 2.3)
  const k = q.guns[q.slot].k
  a.pivot.position.y = flat ? 0.29 : low ? 0.6 : 0.895 + Math.abs(step) * 0.04
  a.pivot.rotation.x = flat ? -1.445 : 0
  a.spine.rotation.x = low ? -0.22 : q.moving ? -0.12 : 0.018 * breath
  a.spine.rotation.y = show ? 0.28 : 0.085 * step
  a.helmet.rotation.x = flat ? 0.97 : -a.spine.rotation.x + pitch * 0.36
  a.helmet.rotation.y = show ? -0.37 + Math.sin(t * 0.65) * 0.17 : 0
  a.rifle.rotation.x = show ? -0.16 : flat ? 0.63 : pitch + (q.fire > 0 ? (k >= 8 ? -1.01 : 0.11) : 0)
  a.rifle.rotation.y = 0
  a.gun.visible = k < 8
  a.sword.visible = k === 9
  a.pan.visible = k === 8
  a.gun.scale.z = [1, 0.76, 0.82, 1.28, 0.55, 1.1, 0.98, 0.85][k] || 1
  a.scarf.rotation.x = 0.32 + Math.sin(t * 4) * 0.15 + (q.moving ? 0.17 : 0)
  a.parachute.visible = mode === 'chute'
  for (let j = 0; j < 2; j++) {
    const s = j ? 1 : -1,
      l = a.legs[j]
    l.rotation.z = s * (flat ? 0.19 : show ? 0.165 : 0.075)
    l.rotation.x = flat
      ? 0.045 * step * s
      : low
        ? 0.93 + 0.35 * step * s
        : mode === 'chute'
          ? 0.62
          : show
            ? 0.17 + s * 0.2
            : 0.17 + step * s * 0.63
    l.knee.rotation.x = flat
      ? 0
      : low
        ? -1.64
        : mode === 'chute'
          ? -0.85
          : show
            ? -0.29
            : -0.31 - Math.max(0, -step * s) * 0.43
    l.knee.rotation.y = s * 0.14
  }
}
