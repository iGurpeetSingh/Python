import { firearm } from './armory.js'
import * as T from 'three'
import { Batch, ink, gunmetal, white, amber, cyan, unit, mod } from './mesh.js'
import { pilots } from './skills.js'
const skinMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.76 })
function contour(rows) {
  return new T.LatheGeometry(
    rows.map(([y, r]) => new T.Vector2(r, y)),
    16,
  ).toNonIndexed()
}
const chest = contour([
  [0, 0.17],
  [0.09, 0.19],
  [0.17, 0.17],
  [0.28, 0.196],
  [0.42, 0.245],
  [0.494, 0.25],
  [0.548, 0.188],
  [0.59, 0.093],
])
const quad = contour([
  [-0.44, 0.067],
  [-0.365, 0.082],
  [-0.23, 0.096],
  [-0.12, 0.11],
  [-0.032, 0.106],
  [0.044, 0.072],
])
const calf = contour([
  [-0.39, 0.053],
  [-0.28, 0.058],
  [-0.15, 0.084],
  [-0.083, 0.085],
  [0, 0.071],
])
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
  body.add(chest, col, 0, 0, 0, 1, 1, 0.699)
  soft(body, suit, 0, 0.36, -0.057, 0.457, 0.409, 0.272)
  soft(body, col, 0, 0.518, 0.115, 0.456, 0.215, 0.29)
  for (const side of [-1, 1]) {
    link(body, accent, [side * 0.19, 0.472, -0.137], [side * 0.075, 0.32, -0.191], 0.016)
    link(body, black, [side * 0.145, 0.5, -0.146], [side * 0.145, 0.1, -0.124], 0.032)
  }
  body.pole(black, 0, 0.082, 0, 0.481, 0.095, 0.343)
  body.box(metal, 0, 0.079, -0.174, 0.105, 0.062, 0.038)
  soft(body, col, 0, 0.553, 0.025, 0.403, 0.119, 0.3)
  body.pole(hero === 0 ? 0xb57654 : suit, 0, 0.626, 0, 0.148, 0.177, 0.151)
  for (const d of [-1, 1]) {
    link(body, hero === 1 ? 0x49f5cd : col, [d * 0.107, 0.53, -0.11], [d * 0.112, 0.617, 0.002], 0.058)
    link(body, metal, [d * 0.096, 0.544, -0.126], [0, 0.439, -0.212], 0.009)
    link(body, black, [d * 0.188, 0.316, -0.136], [d * 0.165, 0.17, -0.1], 0.02)
  }
  body.box(0xffc368, 0, 0.422, -0.22, 0.034, 0.056, 0.009)
  for (let j = 0; j < 9; j++) body.box(metal, 0, 0.126 + j * 0.031, -0.136 - j * 0.008, 0.012, 0.015, 0.016)
  soft(body, black, 0, 0.306, 0.199, 0.386, 0.518, 0.257)
  soft(body, 0x566254, 0, 0.312, 0.262, 0.369, 0.491, 0.233)
  soft(body, 0x333f37, 0, 0.216, 0.327, 0.311, 0.236, 0.122)
  soft(body, col, 0, 0.476, 0.264, 0.314, 0.109, 0.19)
  for (let j = 0; j < 4; j++) body.box(black, 0, 0.16 + 0.04 * j, 0.388, 0.219, 0.018, 0.014)
  // Offset the slung weapon so its stock clears the neck and shoulder.
  link(body, black, [-0.339, -0.174, 0.303], [0.276, 0.699, 0.285], 0.048)
  link(body, gunmetal, [-0.178, 0.047, 0.303], [0.154, 0.52, 0.29], 0.088)
  body.box(black, -0.27, -0.094, 0.31, 0.098, 0.24, 0.082, 0, 0, -0.61)
  body.box(black, 0.002, 0.185, 0.31, 0.15, 0.067, 0.081, 0, 0, -0.4)
  body.box(accent, 0.109, 0.457, 0.34, 0.079, 0.028, 0.018, 0, 0, -0.61)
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
  const torso = body.mesh(skinMaterial)
  torso.scale.x = bulky
  spine.add(torso)
  const hood = hero === 4
  const skin = [0xbd7149, 0x81462e, 0xb57854, 0xce8964, 0x955431][hero]
  const jaw = contour([
    [-0.157, 0.034],
    [-0.142, 0.073],
    [-0.108, 0.1],
    [-0.056, 0.114],
    [0.002, 0.122],
    [0.055, 0.119],
    [0.1, 0.107],
    [0.145, 0.067],
    [0.157, 0.017],
  ])
  const v = jaw.attributes.position
  for (let n = 0; n < v.count; n++) {
    const y = v.getY(n),
      z = v.getZ(n)
    v.setZ(n, z * 1.12 + Math.min(0, y + 0.065) * 0.88)
  }
  jaw.computeVertexNormals()
  head.add(jaw, skin, 0, 0, 0, 1, 1, 1)
  jaw.dispose()
  soft(head, skin, 0, -0.034, -0.135, 0.034, 0.077, 0.036, -0.2)
  soft(head, skin, 0, -0.06, -0.149, 0.042, 0.026, 0.032)
  soft(head, 0x60352c, 0, -0.091, -0.135, 0.074, 0.009, 0.009)
  const hair = hero === 3 ? 0x452416 : 0x211d24
  soft(head, hair, 0, 0.085, 0.026, 0.268, 0.172, 0.284)
  soft(head, hair, 0, 0.018, 0.086, 0.246, 0.214, 0.149)
  for (let i = -4; i <= 4; i++) {
    const x = i * 0.026
    soft(
      head,
      i % 2 ? hair : 0x322932,
      x,
      0.133 - 0.003 * i * i,
      -0.026,
      0.052,
      0.117,
      0.223,
      -0.34,
      i * 0.076,
      -0.54,
    )
  }
  for (const d of [-1, 1]) {
    soft(head, skin, d * 0.118, -0.02, 0, 0.035, 0.079, 0.043)
    soft(head, hair, d * 0.111, 0.036, -0.013, 0.035, 0.119, 0.105)
    soft(head, 0x392625, d * 0.049, 0.014, -0.125, 0.079, 0.017, 0.014, 0, -d * 0.39, d * 0.17)
    soft(head, white, d * 0.046, -0.009, -0.128, 0.052, 0.014, 0.013, 0, -d * 0.38, d * 0.1)
    soft(head, black, d * 0.044, -0.008, -0.135, 0.017, 0.017, 0.011)
    if (hero === 0) {
      soft(head, hair, d * 0.083, -0.099, -0.083, 0.041, 0.116, 0.03, 0, -d * 0.71, -d * 0.57)
      soft(head, hair, d * 0.046, -0.135, -0.115, 0.086, 0.031, 0.027, 0, -d * 0.4, d * 0.22)
      soft(head, hair, d * 0.024, -0.079, -0.139, 0.059, 0.011, 0.011, 0, -d * 0.23, -d * 0.14)
    } else {
      soft(head, black, d * 0.055, -0.006, -0.133, 0.113, 0.062, 0.032, 0, -d * 0.27, -d * 0.09)
      soft(head, hero === 1 ? 0x176154 : 0x144870, d * 0.055, -0.005, -0.14, 0.101, 0.05, 0.031, 0, -d * 0.27)
      head.box(accent, d * 0.053, 0.008, -0.156, 0.063, 0.004, 0.005, 0, -d * 0.27)
    }
    if (hero === 1 || hero === 2) {
      head.pole(black, d * 0.137, -0.013, 0, 0.101, 0.049, 0.101, 0, 0, 1.57)
      head.pole(accent, d * 0.164, -0.013, 0, 0.076, 0.008, 0.076, 0, 0, 1.57)
    }
  }
  if (hero === 0) soft(head, hair, 0, -0.143, -0.119, 0.087, 0.043, 0.034)
  if (hero === 1) soft(head, hair, 0, 0.159, 0.108, 0.126, 0.134, 0.139)
  if (hero === 3) soft(head, col, 0, 0.091, -0.13, 0.291, 0.029, 0.216)
  if (hood) soft(head, col, 0, 0.03, 0.065, 0.344, 0.384, 0.319)
  if (hero === 2 || hero === 4) soft(head, ink, 0, -0.088, -0.079, 0.262, 0.156, 0.225)
  const helmet = head.mesh(skinMaterial)
  helmet.position.y = 0.788
  helmet.scale.set(0.91, 0.93, 0.91)
  spine.add(helmet)
  const legs = [-1, 1].map((side) => {
    const thigh = new Batch(),
      shin = new Batch()
    thigh.add(quad, suit, 0, 0, 0, 0.94, 1, 1.13)
    thigh.pole(black, 0, -0.223, 0, 0.205, 0.066, 0.21)
    thigh.box(side < 0 ? 0x92653d : gunmetal, side * 0.088, -0.222, 0, 0.066, 0.167, 0.147)
    thigh.box(col, side * 0.122, -0.182, 0, 0.02, 0.034, 0.124)
    soft(shin, ink, 0, -0.038, 0, 0.171, 0.17, 0.192)
    shin.rock(gunmetal, 0, -0.041, -0.081, 0.177, 0.195, 0.107)
    shin.box(col, 0, -0.058, -0.132, 0.091, 0.023, 0.018)
    shin.add(calf, suit, 0, 0, 0, 1, 1, 1.1)
    shin.pole(black, 0, -0.319, 0, 0.147, 0.084, 0.151)
    shin.pole(col, 0, -0.29, 0, 0.151, 0.023, 0.156)
    soft(shin, ink, 0, -0.38, -0.05, 0.165, 0.149, 0.286)
    soft(shin, white, 0, -0.432, -0.055, 0.174, 0.058, 0.3)
    soft(shin, col, 0, -0.398, -0.119, 0.166, 0.07, 0.177)
    for (let j = 0; j < 3; j++)
      link(
        shin,
        strap,
        [-0.045, -0.319 - j * 0.013, -0.07 - j * 0.023],
        [0.045, -0.319 - j * 0.013, -0.07 - j * 0.023],
        0.012,
      )
    const l = thigh.mesh(skinMaterial),
      knee = shin.mesh(skinMaterial)
    l.position.set(side * 0.098, 0, 0)
    knee.position.y = -0.423
    l.add(knee)
    l.knee = knee
    pivot.add(l)
    return l
  })
  const rifle = new T.Group(),
    sleeves = []
  // In the hangar the muzzle rests across the body. Both elbows still meet the shoulders.
  for (const side of [-1, 1]) {
    const arms = new Batch()
    const shoulder = [side * 0.24, -0.03, -0.025],
      elbow = [side * 0.305, -0.238, -0.169]
    const hand =
      side > 0 ? [0.164, -0.066, -0.376] : showcase ? [-0.092, -0.108, -0.47] : [0.112, -0.082, -0.626]
    soft(arms, col, ...shoulder, 0.199, 0.202, 0.208)
    link(arms, col, shoulder, elbow, 0.15)
    soft(arms, black, ...elbow, 0.174, 0.165, 0.17)
    link(arms, hero === 0 ? skin : suit, elbow, hand, 0.107)
    for (let j = 0; j < 4; j++)
      soft(arms, strap, hand[0] + side * 0.044, hand[1] + 0.029 - j * 0.019, hand[2], 0.027, 0.017, 0.073)
    soft(arms, black, ...hand, 0.115, 0.122, 0.131)
    arms.pole(black, side * 0.294, -0.147, -0.118, 0.188, 0.058, 0.188, 0.62)
    soft(arms, col, side * 0.275, -0.101, -0.076, 0.165, 0.221, 0.166, 0.55)
    arms.pole(accent, side * 0.291, -0.165, -0.125, 0.172, 0.014, 0.176, 0.62)
    const sleeve = arms.mesh(skinMaterial)
    sleeves.push(sleeve)
    rifle.add(sleeve)
  }
  rifle.position.y = 0.48
  spine.add(rifle)
  const gun = new T.Mesh(firearm(0), skinMaterial)
  gun.position.set(0.163, 0, -0.376)
  rifle.add(gun)
  if (showcase) gun.rotation.y = 1.13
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
  for (const side of [-1, 1]) {
    distant.pole(suit, side * 0.103, 0.46, 0, 0.162, 0.885, 0.187)
    distant.pole(col, side * 0.24, 1.26, -0.1, 0.141, 0.37, 0.171, 0.6)
  }
  distant.add(taper, col, 0, 1.197, 0, 0.483, 0.564, 0.325)
  distant.rock(ink, 0, 1.64, 0, 0.302, 0.366, 0.337)
  distant.box(black, 0.18, 1.36, -0.53, 0.13, 0.14, 1)
  const lod = distant.mesh()
  root.add(lod)
  lod.visible = false
  return {
    sleeves,
    root,
    pivot,
    spine,
    torso,
    helmet,
    rifle,
    gun,
    sword,
    pan,
    legs,
    scarf,
    parachute,
    shade,
    lod,
  }
}
export function pose(a, t, q, pitch, show = false) {
  const mode = q.flight,
    flat = q.down || q.stance === 2 || mode === 'dive',
    low = q.stance === 1 || q.ride
  const dt = Math.min(0.075, Math.max(0, t - (a.then ?? t - 0.06)))
  a.then = t
  const damp = (v, target) => T.MathUtils.lerp(v, target, 1 - Math.exp(-dt * 17))
  const sprint = q.speed > 6,
    jump = !mode && q.y > 0
  a.stride = (a.stride || 0) + dt * (flat ? 6 : sprint ? 13 : 9)
  a.walk = damp(a.walk || 0, q.moving && !mode && !jump ? 1 : 0)
  const step = Math.sin(a.stride) * a.walk,
    breath = Math.sin(t * 2.3)
  const k = q.guns[q.slot].k,
    reload = q.task?.type === 'Reloading' ? Math.sin((Math.PI * q.task.left) / q.task.total) : 0
  const cast = Math.max(0, 1 - (t - (q.cast ?? -1)) / 0.43)
  const pump = step * (sprint ? 0.74 : 0.39) * (q.fire || q.ads || reload ? 0 : 1)
  const recoil = (q.fire || 0) / 0.09
  a.pivot.position.y = damp(
    a.pivot.position.y,
    flat ? 0.264 : low ? 0.595 : 0.895 + Math.abs(step) * 0.037 + breath * 0.005,
  )
  a.pivot.rotation.x = damp(a.pivot.rotation.x, flat ? -1.48 : 0)
  a.spine.rotation.x = damp(
    a.spine.rotation.x,
    low ? -0.24 : jump ? -0.21 : breath * 0.022 - a.walk * (sprint ? 0.245 : 0.11) + 0.055 * recoil,
  )
  a.spine.rotation.y = show ? 0.26 + 0.029 * breath : pump * 0.23 + reload * 0.34
  a.helmet.rotation.x = flat ? 1.15 : -a.spine.rotation.x + pitch * 0.37 - reload * 0.35
  a.helmet.rotation.y = show ? -0.33 + 0.15 * Math.sin(t * 0.65) : 0
  a.rifle.rotation.x = damp(
    a.rifle.rotation.x,
    show
      ? -0.22
      : flat
        ? 1.28
        : pitch - a.spine.rotation.x * 0.76 - reload * 0.68 - cast * 0.72 - Math.abs(pump) * 0.38,
  )
  a.rifle.position.z = recoil * 0.055
  a.rifle.position.y = show ? 0.435 : 0.48
  a.rifle.rotation.z = reload * 0.69
  a.sleeves[0].rotation.x = -pump * 0.76 + cast * 1.02 - reload * 0.5
  a.sleeves[1].rotation.x = pump * 0.49
  a.gun.rotation.x = show ? -0.52 : pump * 0.49 + recoil * 0.115
  a.gun.visible = k < 8
  a.sword.visible = k === 9
  a.pan.visible = k === 8
  a.sword.rotation.x = a.pan.rotation.x = -1.4 * recoil
  if (k < 8) a.gun.geometry = firearm(k)
  a.scarf.rotation.x = 0.28 + 0.12 * Math.sin(4 * t) + a.walk * 0.3
  a.parachute.visible = mode === 'chute'
  a.legs.forEach((leg, i) => {
    const s = i ? 1 : -1,
      v = s * step
    leg.rotation.z = s * (flat ? 0.22 : show ? 0.152 : 0.049)
    leg.rotation.x = damp(
      leg.rotation.x,
      flat
        ? 0.11 * v
        : jump
          ? 0.69 + s * 0.39
          : low
            ? 1.02 + 0.26 * v
            : mode === 'chute'
              ? 0.61
              : show
                ? 0.17 + s * 0.16
                : 0.155 + v * (sprint ? 0.87 : 0.65),
    )
    leg.knee.rotation.x = damp(
      leg.knee.rotation.x,
      flat
        ? -0.25 * Math.max(0, v)
        : jump
          ? -1.03
          : low
            ? -1.65
            : mode === 'chute'
              ? -0.8
              : -0.297 - Math.max(0, -Math.cos(a.stride) * s) * a.walk * (sprint ? 1.05 : 0.67),
    )
    leg.knee.rotation.y = s * 0.1
  })
}
