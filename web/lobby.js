import * as T from 'three'
import { Batch, ink, gunmetal, plain, unit, amber, cyan } from './mesh.js'
import { operator, pose } from './pilot.js'
import { pilots } from './skills.js'
import { weapons, loadouts } from './weapons.js'
import { SoftwareRenderer } from './software.js'
import { rng, TAU } from './world.js'
const el = (id) => document.getElementById(id)
function hangar(scene) {
  const b = new Batch(),
    light = new Batch(),
    r = rng(129)
  scene.background = new T.Color(0x071322)
  scene.fog = new T.Fog(0x082033, 4.4, 9)
  scene.add(new T.HemisphereLight(0xe5f6ff, 0x9697ca, 1.7))
  for (const [x, y, z, color, power] of [
    [-3, 4, -5, 0xfff1d8, 2.4],
    [3, 1, 1, 0x29cfff, 3.1],
    [-2, 1, 1, 0xff7619, 2.7],
  ]) {
    const l = new T.DirectionalLight(color, power)
    l.position.set(x, y, z)
    scene.add(l)
  }
  for (let j = 0; j < 5; j++) {
    const radius = 1.24 - j * 0.1
    const ring = unit(
      new T.TorusGeometry(radius, j === 1 ? 0.015 : 0.005, 6, 90, TAU * (j % 2 ? 0.87 : 1)),
      j % 2 ? 0x277d99 : 0x123951,
    )
    ring.position.set(0, 1.02, 1.12)
    ring.rotation.z = j * 2.33
    scene.add(ring)
  }
  for (let j = 0; j < 80; j++) {
    const a = (j * TAU) / 80
    light.box(
      j % 5 ? 0x19516a : cyan,
      Math.sin(a) * 1.08,
      1.02 + Math.cos(a) * 1.08,
      1.1,
      0.007,
      j % 5 ? 0.025 : 0.065,
      0.015,
      0,
      0,
      -a,
    )
  }
  for (let j = 0; j < 80; j++) {
    const x = r() * 8 - 4,
      y = r() * 1.9,
      z = 2 + r() * 2
    b.box(0x0f2a3d, x, y - 1, z, 0.29, 2, 0.32)
    light.box(j % 3 ? 0x284858 : amber, x, y, z, 0.035, 0.02, 0.035)
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      b.box(ink, s * (1.14 + i * 0.53), 1, 1 + i * 0.6, 0.19, 4, 0.28, 0, 0, -s * 0.16)
      light.box(
        i === 0 ? 0x1eaec5 : 0x134b63,
        s * (1.14 + i * 0.53),
        1,
        0.85 + i * 0.6,
        0.019,
        4,
        0.02,
        0,
        0,
        -s * 0.16,
      )
    }
    for (let j = 0; j < 7; j++)
      light.box(0x156577, s * 1.03, 0.1 + j * 0.034, 0.54, 0.096, 0.011, 0.008, 0, 0, s * 0.36)
  }
  b.box(0x07121c, 0, -0.21, 0, 16, 0.04, 8)
  for (let j = -10; j <= 10; j++) {
    light.box(0x0e394b, j * 0.42, -0.18, 0, 0.008, 0.004, 8)
    light.box(0x0e394b, 0, -0.18, j * 0.42, 8, 0.004, 0.008)
  }
  b.pole(ink, 0, -0.102, 0, 2.02, 0.158, 2.02)
  light.pole(0x17b4cf, 0, -0.062, 0, 2.04, 0.022, 2.04)
  b.pole(gunmetal, 0, -0.031, 0, 1.78, 0.06, 1.78)
  for (let i = 0; i < 28; i++) {
    const a = (i * TAU) / 28
    light.box(
      i % 7 ? 0x36687a : amber,
      0.8 * Math.sin(a),
      0.001,
      0.8 * Math.cos(a),
      0.107,
      0.009,
      0.039,
      0,
      a,
    )
  }
  for (const radius of [0.53, 0.72]) {
    const ring = unit(new T.TorusGeometry(radius, 0.006, 5, 80), 0x55c1cf)
    ring.rotation.x = Math.PI / 2
    scene.add(ring)
  }
  scene.add(b.mesh(), light.mesh(plain))
}
export class Lobby {
  constructor(opts) {
    this.opts = opts
    this.canvas = el('showcase')
    this.pilots = new Map()
    this.spin = -0.17
    const canvas = this.canvas,
      context = canvas.getContext('webgl2', { antialias: true })
    this.renderer = context
      ? new T.WebGLRenderer({ canvas, context, antialias: true })
      : new SoftwareRenderer(canvas)
    this.scene = new T.Scene()
    hangar(this.scene)
    this.cam = new T.PerspectiveCamera(39, 1, 0.06, 30)
    this.cam.position.set(0, 1.26, -3.46)
    this.cam.lookAt(0, 0.92, 0)
    this.resize()
    canvas.onpointerdown = (e) => {
      canvas.setPointerCapture(e.pointerId)
      this.grab = e.clientX
    }
    canvas.onpointermove = (e) => {
      if (this.grab == null) return
      this.spin += (e.clientX - this.grab) * 0.012
      this.grab = e.clientX
    }
    canvas.onlostpointercapture = () => (this.grab = null)
  }
  resize() {
    const w = innerWidth,
      h = innerHeight
    this.renderer.setPixelRatio(Math.min(1.75, devicePixelRatio, Math.sqrt(1400000 / (w * h))))
    this.renderer.setSize(w, h, false)
    this.cam.aspect = w / h
    this.cam.updateProjectionMatrix()
  }
  draw(now) {
    if (now - this.last < (this.grab == null ? 31 : 15)) return
    const { hero, gun } = this.opts
    if (!this.pilots.has(hero)) {
      const a = operator(hero, true)
      this.scene.add(a.root, a.shade)
      a.shade.position.y = 0.012
      a.shade.scale.y = 0.7
      this.pilots.set(hero, a)
    }
    if (this.hero !== hero) {
      for (const [id, actor] of this.pilots) actor.root.visible = actor.shade.visible = id === hero
      this.hero = hero
      this.spin = -0.14
    }
    const a = this.pilots.get(hero)
    if (this.grab == null) this.spin += Math.min(60, now - (this.last || now)) * 0.000145
    this.last = now
    a.root.rotation.y = this.spin
    pose(a, now * 0.001, { slot: 0, guns: [{ k: gun }] }, 0, true)
    this.renderer.render(this.scene, this.cam)
  }
}
export function bindLobby(opts, sync) {
  for (const [i, h] of pilots.entries()) {
    const b = document.createElement('button')
    b.title = h.name
    b.style.setProperty('--tone', '#' + h.color.toString(16).padStart(6, '0'))
    b.textContent = h.name.slice(0, 2).toUpperCase()
    b.onclick = () => {
      opts.hero = i
      sync()
    }
    el('pilotList').append(b)
  }
  el('loadout').onclick = () => {
    opts.gun = loadouts[(loadouts.indexOf(opts.gun) + 1) % loadouts.length]
    sync()
  }
  for (const b of document.querySelectorAll('[data-quick]'))
    b.onclick = () => {
      opts.quick = b.dataset.quick === 'yes'
      if (opts.quick) opts.size = 4
      sync()
    }
}
export function showHero(opts) {
  const hero = pilots[opts.hero],
    gun = weapons[opts.gun]
  el('role').textContent = hero.role
  el('heroName').textContent = hero.name
  el('skillName').textContent = hero.skill
  el('skillInfo').textContent = hero.info
  el('kitName').textContent = gun.name + '  /  ' + gun.category
  el('kitInfo').textContent =
    gun.damage + (gun.pellets > 1 ? ' × ' + gun.pellets : '') + ' DMG    •    ' + gun.mag + ' RDS'
  Array.from(el('pilotList').children).forEach((b, i) =>
    b.setAttribute('aria-pressed', String(i === opts.hero)),
  )
  for (const b of document.querySelectorAll('[data-quick]'))
    b.setAttribute('aria-pressed', String((b.dataset.quick === 'yes') === opts.quick))
  el('modes').hidden = opts.quick
}
