import { gun, loadouts } from './weapons.js'
import { elevation, flightAt, river, bridge } from './mapGenerator.js'
import { award, bagAction } from './loot.js'
import { activate, pilotId, updateSkills } from './skills.js'
import { shoot } from './combat.js'
import { deploy } from './glooWall.js'
import { flight, launchPad } from './flight.js'
import { think, clearPath } from './aiBots.js'
import { makeZone, zoneAt } from './safeZone.js'
import {
  buildWorld,
  clamp,
  COUNT,
  distance,
  EDGE,
  heading,
  height,
  inside,
  landing,
  lootName,
  radial,
  rng,
  TAU,
  weapons,
} from './world.js'

export const DROP_TIME = 16,
  STEP = 1 / 30
export const cleanName = (name) =>
  String(name || '')
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .trim()
    .slice(0, 14) || 'Rookie'
const names =
  'Atlas Juno Cedar Ace Orion Rook Knox Pike Echo Kira Phoenix Lynx Raj Alta Rio Nell Haze Grey Veda Flint Axel Luna Jet Kai Dev Nova Ghost Ember Cruz Sol Shan Zed'.split(
    ' ',
  )
const number = (v, lo, hi) => (Number.isFinite(v) ? clamp(v, lo, hi) : 0)
const grow = (n, want, speed) => n + clamp(want - n, -speed, speed)
export function promptFor(s, p, world = s.world) {
  if (p.flight || p.down || !p.alive) return null
  if (p.ride) return { type: 'ride', text: 'Exit buggy' }
  const friend = s.players.find(
    (q) => q.team === p.team && q.down && q.alive && q !== p && distance(q, p) < 3,
  )
  if (friend) return { type: 'revive', text: 'Revive ' + friend.name, id: friend.id }
  const pad = world.pads.findIndex((o) => distance(p, o) < 2.2)
  if (pad >= 0) return { type: 'pad', text: 'Launch pad', id: pad }
  const car = s.cars.find((c) => c.driver < 0 && distance(c, p) < 3.6)
  if (car) return { type: 'ride', text: 'Drive buggy', id: car.id }
  let best = null,
    d = 2.6
  for (const box of s.loot) {
    const n = distance(p, box)
    if (n < d) {
      best = box
      d = n
    }
  }
  if (best)
    return {
      type: 'grab',
      text:
        'Take ' + lootName(best.contents?.[0]?.kind ?? best.kind) + (best.level ? ' Lv.' + best.level : ''),
      id: best.id,
    }
  return null
}
export class Match {
  constructor(index = 0, size = 1, users = ['Rookie'], seed = Date.now(), config = {}) {
    this.quick = !!config.quick
    if (this.quick) size = 4
    this.buyTime = this.quick ? 10 : 0
    this.domes = []
    this.wallId = 0
    this.world = buildWorld(index)
    this.size = size
    this.rand = rng(seed)
    this.zones = makeZone(this.rand)
    this.zone = zoneAt(this.zones, 0)
    this.time = 0
    this.phase = 'play'
    this.left = DROP_TIME
    this.winner = -1
    this.players = []
    this.inputs = new Map()
    this.blocks = this.world.blocks.slice()
    this.loot = this.world.loot.slice()
    this.nextLoot = this.loot.length
    this.walls = []
    this.grenades = []
    this.events = []
    this.sequence = 0
    this.pings = []
    this.cars = this.world.sites.map((p, i) => ({
      ...landing(this.world, p.x - 4, p.z + 2, 2),
      id: i,
      driver: -1,
      yaw: 0,
    }))
    const offset = this.rand() * TAU
    for (let i = 0; i < (this.quick ? 8 : COUNT); i++) {
      const team = Math.floor(i / size),
        a = team * 2.4 + offset
      const r = 30 + Math.sqrt(this.rand()) * 94
      const origin = i % size === 0 ? { x: Math.sin(a) * r, z: Math.cos(a) * r } : this.players[team * size]
      const pos = landing(this.world, origin.x + this.rand() * 9 - 4.5, origin.z + this.rand() * 9 - 4.5)
      const bot = i >= users.length
      const p = {
        id: i,
        team,
        name: bot ? names[i] : cleanName(users[i]),
        bot,
        ...pos,
        y: 65,
        base: 0,
        flight: 'aboard',
        vy: 0,
        yaw: heading(pos, { x: 0, z: 0 }),
        pitch: -0.04,
        stance: 0,
        ads: false,
        moving: false,
        speed: 0,
        hp: 200,
        ep: 40,
        vest: bot ? 0 : 1,
        helmet: 0,
        cash: this.quick ? 1050 : 500,
        hero: bot ? i % 5 : pilotId(config.heroes?.[i]),
        active: 0,
        cool: 0,
        charges: 2,
        hits: 0,
        heads: 0,
        alive: true,
        down: false,
        bleed: 0,
        kills: 0,
        damage: 0,
        place: 0,
        slot: 0,
        guns: [
          gun(bot ? loadouts[i % loadouts.length] : loadouts.includes(config.guns?.[i]) ? config.guns[i] : 0),
          gun(2),
          gun(8),
        ],
        meds: 3,
        previous: 1,
        frags: 2,
        shields: 2,
        cd: 0,
        task: null,
        ride: 0,

        hit: 0,
        fire: 0,
        autoLootAt: 0,
      }
      this.players.push(p)
      this.inputs.set(i, {
        yaw: p.yaw,
        pitch: p.pitch,
        mx: 0,
        mz: 0,
        actions: [],
        fire: false,
        run: false,
        ads: false,
      })
    }
    this.brains = this.players.map(() => ({ think: 0, until: 0, target: -1, stuck: 0, turn: 0 }))
    this.teams = this.players.length / size
    this.launch()
  }
  event(type, data) {
    this.events.push({ id: ++this.sequence, type, ...data })
    if (this.events.length > 64) this.events.shift()
  }
  message(p, text) {
    this.event('info', { who: p.id, text })
  }
  launch() {
    const hub = this.world.sites[3]
    if (this.quick) {
      this.zones = [48, 36, 26, 16, 7, 0].map((r) => ({ x: hub.x, z: hub.z, r }))
      this.zone = zoneAt(this.zones, 0, true)
    }
    for (const p of this.players) {
      if (this.quick) {
        Object.assign(p, landing(this.world, hub.x + ((p.id % 4) - 1.5) * 3, hub.z + (p.team ? -21 : 21)))
        p.flight = ''
        p.y = 0
        p.base = elevation(this.world.index, p.x, p.z)
        p.yaw = heading(p, hub)
      } else {
        p.land = { x: p.x, z: p.z }
        p.depart = this.players.some((q) => !q.bot && q.team === p.team)
          ? 16
          : clamp((p.x + 122) / 15.25, 0.65, 15.35)
        Object.assign(p, flightAt(0))
        p.yaw = 1.765
      }
      this.inputs.get(p.id).yaw = p.yaw
    }
    this.event('start', {})
  }
  input(id, k) {
    const p = this.players[id],
      s = this.inputs.get(id)
    if (!p || p.bot || !p.alive || this.phase !== 'play' || !k || typeof k !== 'object') return
    s.mx = number(k.mx, -1, 1)
    s.mz = number(k.mz, -1, 1)
    s.yaw = number(k.yaw, -500, 500)
    s.pitch = number(k.pitch, -1.23, 1.17)
    s.tap ||= !!k.fire
    s.fire = !!k.fire
    s.ads = !!k.ads
    s.run = !!k.run
    s.assist = !!k.assist
    if (Array.isArray(k.actions))
      for (const a of k.actions.slice(0, 8))
        if (typeof a === 'string' && a.length <= 12 && s.actions.length < 16) s.actions.push(a)
  }
  ping(id, x, z) {
    const p = this.players[id]
    if (!p?.alive || this.phase !== 'play') return
    this.pings = this.pings.filter((e) => e.who !== id)
    this.pings.push({
      ...radial(number(x, -EDGE, EDGE), number(z, -EDGE, EDGE)),
      who: id,
      team: p.team,
      until: this.time + 22,
    })
  }
  exitCar(p) {
    if (!p.ride) return
    const car = this.cars[p.ride - 1]
    car.driver = -1
    p.ride = 0
    Object.assign(p, landing(this.world, p.x + 2 * Math.cos(p.yaw), p.z + 2 * Math.sin(p.yaw)))
  }
  action(p, a) {
    if (p.down || p.flight || !p.alive) return
    if (!p.ride && a.includes(':')) return bagAction(this, p, a)
    if (this.buyTime > 0 && !a.startsWith('slot') && a !== 'swap') return
    const item = p.guns[p.slot],
      def = weapons[item.k]
    if (a === 'use') {
      const hint = promptFor(this, p)
      if (!hint) {
        this.message(p, 'Move closer to loot or a buggy')
        return
      }
      if (hint.type === 'pad') return launchPad(this, p, hint.id)
      if (hint.type === 'ride') {
        if (p.ride) this.exitCar(p)
        else {
          const car = this.cars[hint.id]
          car.driver = p.id
          p.ride = car.id + 1
          p.x = car.x
          p.z = car.z
          p.stance = 0
          p.task = null
        }
      } else if (hint.type === 'revive') {
        p.task = { type: 'Reviving', left: 2.6, total: 2.6, target: hint.id }
      } else this.grab(p, hint.id)
      return
    }
    if (p.ride) return
    if (a === 'jump' && p.y === 0) {
      p.vy = 6.2
      p.stance = 0
    }
    if ((a === 'crouch' || a === 'prone') && p.y === 0) {
      const n = a === 'crouch' ? 1 : 2
      p.stance = p.stance === n ? 0 : n
    }
    if (a === 'slot0' || a === 'slot1' || a === 'slot2' || a === 'swap') {
      const next = a === 'swap' ? p.previous : Number(a[4])
      if (next === p.slot) return
      p.previous = p.slot
      p.slot = next
      p.task = null
      p.cd = Math.max(0.105, (p.guns[next].readyAt || 0) - this.time)
      this.inputs.get(p.id).pendingShot = 0
    }
    if (a === 'reload' && !p.task && item.mag < def.mag && item.spare > 0) {
      const total = def.reload * (p.hero === 0 && p.active > 0 ? 0.55 : 1)
      p.task = { type: 'Reloading', left: total, total }
      this.event('reload', { who: p.id })
    }
    if (a === 'heal' && !p.task) {
      if (p.hp >= 200 || !p.meds) this.message(p, p.meds ? 'Health full' : 'No medkits')
      else {
        p.task = { type: 'Healing', left: 3, total: 3 }
        this.event('heal', { who: p.id })
      }
    }
    const s = Math.sin(p.yaw),
      c = Math.cos(p.yaw)
    if (a === 'grenade' && p.frags > 0 && p.cd <= 0) {
      this.grenades.push({
        x: p.x,
        z: p.z,
        y: p.base + p.y + height(p) * 0.8,
        dx: s * 16,
        dz: -c * 16,
        dy: 6 + Math.sin(p.pitch) * 11,
        left: 2.25,
        who: p.id,
      })
      p.frags--
      p.cd = 0.5
      p.task = null
    }
    if (a === 'shield') deploy(this, p)
    if (a === 'skill') activate(this, p)
  }
  grab(p, id) {
    const i = this.loot.findIndex((o) => o.id === id || o.contents?.some((item) => item.id === id))
    if (i < 0) return
    const obj = this.loot[i],
      item = obj.contents ? (obj.id === id ? obj.contents[0] : obj.contents.find((e) => e.id === id)) : obj,
      k = item.kind
    if (distance(p, obj) > 2.7 || !clearPath(p, obj, this.blocks, 0.5, 0.35)) return
    if (!award(this, p, k, item)) {
      if (!p.bot && k === 19) this.message(p, 'Select a rifle without a 4× scope')
      return
    }
    if (k < 10) p.foundGun = true
    if (obj.contents) {
      obj.contents.splice(obj.contents.indexOf(item), 1)
      this.lootRevision = (this.lootRevision || 0) + 1
    }
    if (!obj.contents?.length) this.loot.splice(i, 1)
    if (!p.bot) this.message(p, '+ ' + lootName(k))
  }
  finishTask(p, dt) {
    const task = p.task
    if (!task) return
    if (task.type === 'Reviving') {
      const q = this.players[task.target]
      if (!q.alive || !q.down || distance(q, p) > 3 || !clearPath(p, q, this.blocks, 0.5, 0.5)) {
        p.task = null
        return
      }
    }
    if ((task.left -= dt) > 1e-6) return
    if (task.type === 'Reloading') {
      const w = p.guns[p.slot],
        n = Math.min(weapons[w.k].mag - w.mag, w.spare)
      w.spare -= n
      w.mag += n
    } else if (task.type === 'Healing') {
      p.hp = Math.min(200, p.hp + 85)
      p.meds--
    } else {
      const q = this.players[task.target]
      q.down = false
      q.hp = 50
      q.bleed = 0
      q.stance = 1
      this.message(q, 'Revived by ' + p.name)
    }
    p.task = null
  }
  reward(p, by) {
    p.killer = this.players[by]?.name || 'Storm'
    p.deadAt = this.time
    const k = this.players[by]
    if (k && k.team !== p.team) {
      k.kills++
      k.cash += 220
    }
    const contents = []
    const add = (kind, qty, extra = {}) => {
      if (qty) contents.push({ id: this.nextLoot++, kind, qty, ...extra })
    }
    for (const i of new Set([p.slot, 0, 1, 2])) add(p.guns[i].k, 1, { gun: { ...p.guns[i] } })
    add(12, p.meds)
    add(14, p.shields)
    add(13, p.frags)
    if (p.vest) add(11, 1, { level: p.vest })
    if (p.helmet) add(15, 1, { level: p.helmet })
    add(17, p.cash)
    this.loot.push({ id: this.nextLoot++, x: p.x, z: p.z, kind: 18, contents })
  }
  kill(p, by) {
    if (!p.alive) return
    p.alive = false
    p.hp = 0
    p.down = false
    p.task = null
    this.exitCar(p)
    this.reward(p, by)
    this.event('kill', { weapon: p.lastGun, who: by ?? -1, target: p.id })
    const team = this.players.filter((q) => q.team === p.team)
    if (team.some((q) => q.alive && !q.down)) return
    for (const q of team)
      if (q.alive) {
        q.alive = false
        q.hp = 0
        q.down = false
        q.task = null
        this.reward(q, q.downBy)
        this.event('kill', { weapon: q.lastGun, who: q.downBy ?? -1, target: q.id })
      }
    for (const q of team) q.place = this.teams
    this.teams--
  }
  hurt(p, amount, by, zone = false, head = false) {
    if (!p.alive || (!zone && this.players[by]?.team === p.team && p.id !== by)) return
    if (!zone && !p.down)
      amount *= (1 - (head ? p.helmet * 0.16 : p.vest * 0.125)) * (p.hero === 0 && p.active > 0 ? 0.57 : 1)
    const source = this.players[by]
    if (
      !zone &&
      source &&
      p.guns[p.slot].k === 8 &&
      (source.x - p.x) * Math.sin(p.yaw) - (source.z - p.z) * Math.cos(p.yaw) < 0
    )
      amount *= 0.84
    if (!zone && source) p.lastGun = weapons[source.guns[source.slot].k].name
    if (zone) p.lastGun = 'Storm'
    amount = Math.min(amount, p.hp)
    p.hp -= amount
    p.hit = 0.24
    if (!zone) {
      const attacker = this.players[by]
      if (attacker && attacker !== p) {
        attacker.damage += amount
        attacker.hits++
        if (head) attacker.heads++
      }
      this.event('hit', {
        head,
        who: by,
        target: p.id,
        n: Math.round(amount),
        x: p.x,
        y: p.base + p.y + height(p),
        z: p.z,
      })
      if (p.task?.type !== 'Reloading') p.task = null
    }
    if (p.hp > 0) return
    if (!p.down && this.players.some((q) => q.id !== p.id && q.team === p.team && q.alive && !q.down)) {
      this.exitCar(p)
      p.down = true
      p.hp = 65
      p.bleed = 19
      p.downBy = by
      p.task = null
      p.stance = 2
      p.ads = false
      this.event('down', { weapon: p.lastGun, target: p.id, who: by ?? -1 })
    } else this.kill(p, by ?? p.downBy)
  }
  shoot(p, k) {
    shoot(this, p, k)
  }
  move(p, k, dt) {
    p.yaw = k.yaw
    p.pitch = k.pitch
    p.ads = k.ads && !weapons[p.guns[p.slot].k].melee && !p.ride && !p.down && p.y < 2

    for (const a of k.actions) {
      if (a === 'tap') {
        k.tap = true
        if (!this.buyTime && !p.task && !p.down && !p.ride && p.cd > 0 && p.cd <= 0.15)
          k.pendingShot = this.time + 0.17
      } else this.action(p, a)
    }
    k.actions.length = 0
    if (p.flight || this.buyTime > 0) return
    const s = Math.sin(p.yaw),
      c = Math.cos(p.yaw)
    const len = Math.max(1, Math.hypot(k.mx, k.mz))
    let speed = p.ride
      ? 19
      : p.down
        ? 1.25
        : p.task?.type === 'Reviving'
          ? 0
          : p.stance === 2
            ? 1.6
            : p.stance === 1
              ? 3
              : p.ads || p.task?.type === 'Healing'
                ? 3.65
                : k.run
                  ? 8
                  : 5.45
    if (!p.ride && !p.down) {
      if (p.boost) speed *= 1.21
      if (speed >= 8 && p.hero === 3) speed *= 1.15
      if (weapons[p.guns[p.slot].k].melee) speed *= 1.12
      if (this.world.index === 2 && river(p.x) && !bridge(p.z)) speed *= 0.6
    }
    let dx = ((k.mx * c + k.mz * s) / len) * speed * dt,
      dz = ((k.mx * s - k.mz * c) / len) * speed * dt
    if (p.hero === 4 && p.active > 0 && !p.down && !p.ride) {
      dx = Math.sin(p.dashYaw) * 35 * dt
      dz = -Math.cos(p.dashYaw) * 35 * dt
    }
    p.speed = Math.hypot(dx, dz) / dt
    p.moving = p.speed > 0.3
    const margin = p.ride ? 1.25 : 0.4
    const blocked = (x, z) =>
      this.blocks.some((o) => o.type !== 'roof' && p.base + p.y < o.h && inside(o, x, z, margin))
    const before = { x: p.x, z: p.z }
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.38))
    for (let i = 0; i < steps; i++) {
      if (!blocked(p.x + dx / steps, p.z)) p.x += dx / steps
      if (!blocked(p.x, p.z + dz / steps)) p.z += dz / steps
    }
    Object.assign(p, radial(p.x, p.z, EDGE - margin))
    p.base = elevation(this.world.index, p.x, p.z)
    if (p.bot && p.moving) {
      const b = this.brains[p.id]
      if (distance(before, p) < speed * dt * 0.3) {
        b.stuck += dt
        if (b.stuck > 0.16) {
          b.turn = this.time + 1.15
          b.stuck = 0
          b.side = this.rand() < 0.5 ? -1 : 1
        }
      } else b.stuck = 0
    }
    if (p.ride) Object.assign(this.cars[p.ride - 1], { x: p.x, z: p.z, yaw: p.yaw })
    if (p.y > 0 || p.vy > 0) {
      p.vy -= 16 * dt
      p.y += p.vy * dt
      if (p.y <= 0) {
        p.y = 0
        p.vy = 0
      }
    }
  }
  tick(dt = STEP) {
    if (this.phase === 'end') return
    this.time += dt
    this.buyTime = this.quick ? Math.max(0, 10 - this.time) : 0
    this.left = Math.max(0, DROP_TIME - this.time)
    updateSkills(this, dt)
    this.zone = zoneAt(this.zones, Math.max(0, this.quick ? (this.time - 10) * 2.25 : this.time), this.quick)
    this.pings = this.pings.filter((q) => q.until > this.time)
    if (this.walls.some((o) => o.until <= this.time)) {
      this.walls = this.walls.filter((o) => o.until > this.time)
      this.blocks = this.world.blocks.concat(this.walls)
    }
    for (const p of this.players) {
      if (!p.alive) continue
      p.cd = grow(p.cd, 0, dt)
      p.hit = grow(p.hit, 0, dt)
      p.fire = grow(p.fire, 0, dt)
      if (p.down && (p.bleed -= dt) <= 0) {
        this.kill(p, p.downBy)
        continue
      }
      const k = this.inputs.get(p.id)
      if (p.flight) {
        flight(this, p, k, dt)
        continue
      }
      if (p.bot && !this.buyTime) think(this, p, k)
      if (p.y === 0 && !p.ride && !p.down && this.time > p.autoLootAt) {
        const nearby = this.loot.find(
          (o) =>
            o.kind >= 10 &&
            o.kind < 18 &&
            (o.kind !== 11 || p.vest < o.level) &&
            (o.kind !== 15 || p.helmet < o.level) &&
            (o.kind !== 16 || p.ep < 100) &&
            distance(p, o) < 1.4,
        )
        if (nearby) this.grab(p, nearby.id)
        p.autoLootAt = this.time + 0.24
      }
      this.move(p, k, dt)
      this.finishTask(p, dt)
      if (k.fire || k.tap || k.pendingShot >= this.time) {
        if (p.cd <= 0) k.pendingShot = 0
        this.shoot(p, k)
      }
      k.tap = false
      if (distance(p, this.zone) > this.zone.r || this.zone.r === 0)
        this.hurt(p, dt * (this.zone.stage === 6 ? 24 : 2.5 + this.zone.stage * 1.6), null, true)
    }
    for (const g of this.grenades) {
      if (g.y > elevation(this.world.index, g.x, g.z)) {
        const x = g.x + g.dx * dt,
          z = g.z + g.dz * dt
        if (this.blocks.some((o) => inside(o, x, z, 0.08) && o.h > g.y && (!o.bottom || o.bottom < g.y))) {
          g.dx *= -0.3
          g.dz *= -0.3
        } else {
          g.x = x
          g.z = z
        }
        g.y = Math.max(elevation(this.world.index, g.x, g.z), g.y + g.dy * dt)
        g.dy -= 12 * dt
      }
      if ((g.left -= dt) <= 0) {
        this.event('boom', { x: g.x, y: g.y, z: g.z })
        for (const p of this.players) {
          const d = distance(p, g)
          if (p.alive && !p.flight && p.y < 2 && d < 9 && clearPath(g, p, this.blocks, g.y + 0.25, 1))
            this.hurt(p, 155 * (1 - d / 9), g.who)
        }
      }
    }
    this.grenades = this.grenades.filter((g) => g.left > 0)
    if (
      this.teams <= 1 ||
      !this.players.some((q) => !q.bot && this.players.some((p) => p.team === q.team && p.alive))
    ) {
      this.phase = 'end'
      this.winner = this.teams === 1 ? (this.players.find((q) => q.alive)?.team ?? -1) : -1
      for (const p of this.players) if (p.team === this.winner) p.place = 1
    }
  }
  snapshot(from = 0, withLoot = true) {
    const { phase, left, time, zone, players, walls, grenades, cars, pings, winner, teams } = this
    return {
      phase,
      quick: this.quick,
      buyTime: this.buyTime,
      domes: this.domes,
      left,
      time,
      zone,
      players,
      walls,
      grenades,
      cars,
      pings,
      winner,
      teams,
      events: this.events.filter((e) => e.id > from),
      loot: withLoot ? this.loot : undefined,
    }
  }
}
