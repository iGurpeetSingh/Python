import {
  angle,
  buildWorld,
  camera,
  clamp,
  COUNT,
  cover,
  distance,
  EDGE,
  heading,
  height,
  inside,
  landing,
  lootName,
  radial,
  rayBox,
  rng,
  TAU,
  weapons,
} from './world.js'

export const DROP_TIME = 14,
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
const gun = (k) => ({ k, mag: weapons[k].mag, spare: weapons[k].mag * 3 })
const number = (v, lo, hi) => (Number.isFinite(v) ? clamp(v, lo, hi) : 0)
const STAGES = [
  [18, 35, 99],
  [12, 33, 62],
  [10, 28, 33],
  [8, 23, 13],
  [5, 18, 0],
]
const grow = (n, want, speed) => n + clamp(want - n, -speed, speed)
function makeZone(rand) {
  const zones = [{ x: 0, z: 0, r: EDGE }]
  for (const [, , r] of STAGES) {
    const a = rand() * TAU,
      last = zones.at(-1),
      shift = (last.r - r) * (0.3 + rand() * 0.5)
    zones.push({ x: last.x + Math.sin(a) * shift, z: last.z + Math.cos(a) * shift, r })
  }
  return zones
}
function zoneAt(zones, t) {
  for (let i = 0; i < STAGES.length; i++) {
    const [hold, close] = STAGES[i],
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
export function promptFor(s, p) {
  if (p.ride) return { type: 'ride', text: 'Exit buggy' }
  const friend = s.players.find(
    (q) => q.team === p.team && q.down && q.alive && q !== p && distance(q, p) < 3,
  )
  if (friend) return { type: 'revive', text: 'Revive ' + friend.name, id: friend.id }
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
  if (best) return { type: 'grab', text: 'Take ' + lootName(best.kind), id: best.id }
  return null
}
function clearPath(a, b, blocks, ah = 1.35, bh = 1.18) {
  const x = b.x - a.x,
    z = b.z - a.z,
    d = Math.hypot(x, z) || 0.01
  return cover(blocks, a.x, ah, a.z, x / d, (bh - ah) / d, z / d, d) >= d
}
export class Match {
  constructor(index = 0, size = 1, users = ['Rookie'], seed = Date.now()) {
    this.world = buildWorld(index)
    this.size = size
    this.rand = rng(seed)
    this.zones = makeZone(this.rand)
    this.zone = zoneAt(this.zones, 0)
    this.time = 0
    this.phase = 'drop'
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
    for (let i = 0; i < COUNT; i++) {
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
        y: 32,
        vy: 0,
        yaw: heading(pos, { x: 0, z: 0 }),
        pitch: -0.04,
        stance: 0,
        ads: false,
        moving: false,
        speed: 0,
        hp: 100,
        armor: bot ? 0 : 25,
        alive: true,
        down: false,
        bleed: 0,
        kills: 0,
        damage: 0,
        place: 0,
        slot: 0,
        guns: [gun(bot ? Math.floor(this.rand() * 4) : 0), gun(4)],
        meds: 2,
        frags: 2,
        shields: 2,
        cd: 0,
        task: null,
        ride: 0,
        ready: bot,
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
    this.teams = COUNT / size
  }
  event(type, data) {
    this.events.push({ id: ++this.sequence, type, ...data })
    if (this.events.length > 64) this.events.shift()
  }
  message(p, text) {
    this.event('info', { who: p.id, text })
  }
  choose(id, x, z, lock = false) {
    const p = this.players[id]
    if (!p || p.bot || this.phase !== 'drop') return
    const pos = landing(this.world, number(x, -EDGE, EDGE), number(z, -EDGE, EDGE))
    for (const ally of this.players) {
      if (ally.id === id || (ally.bot && ally.team === p.team && id % this.size === 0)) {
        const a = (ally.id - id) * 2.2,
          r = ally === p ? 0 : 4
        Object.assign(ally, landing(this.world, pos.x + r * Math.sin(a), pos.z + r * Math.cos(a)))
        ally.yaw = heading(ally, { x: 0, z: 0 })
        this.inputs.get(ally.id).yaw = ally.yaw
      }
    }
    p.ready = !!lock
    if (this.players.every((q) => q.ready)) this.launch()
  }
  launch() {
    this.phase = 'play'
    this.time = 0
    const humans = this.players.filter((q) => !q.bot)
    // Keep opposing AI away from human landing sites at the start.
    for (const p of this.players) {
      if (!p.bot || humans.some((q) => q.team === p.team)) continue
      if (humans.some((q) => distance(p, q) < 48)) {
        const lead = this.players[p.team * this.size]
        for (let n = 0; n < 24; n++) {
          const a = this.rand() * TAU,
            r = 68 + this.rand() * 62
          const x = p === lead ? Math.sin(a) * r : lead.x + Math.sin(a) * 6
          const z = p === lead ? Math.cos(a) * r : lead.z + Math.cos(a) * 6
          Object.assign(p, landing(this.world, x, z))
          if (humans.every((q) => distance(p, q) >= 48)) break
        }
      }
    }
    for (const p of this.players) {
      p.y = 32
      p.vy = -6.8
      if (p.bot && this.players.some((q) => !q.bot && q.team === p.team)) {
        const q = humans.find((q) => q.team === p.team)
        Object.assign(p, landing(this.world, q.x + 9 * Math.cos(p.id * 2), q.z + 9 * Math.sin(p.id * 2)))
      }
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
    if (p.down || p.y > 2) return
    const item = p.guns[p.slot],
      def = weapons[item.k]
    if (a === 'use') {
      const hint = promptFor(this, p)
      if (!hint) {
        this.message(p, 'Move closer to loot or a buggy')
        return
      }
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
    if (a === 'slot0' || a === 'slot1' || a === 'swap') {
      p.slot = a === 'swap' ? 1 - p.slot : Number(a[4])
      p.task = null
      p.cd = Math.max(0.18, p.cd)
    }
    if (a === 'reload' && !p.task && item.mag < def.mag && item.spare > 0)
      p.task = { type: 'Reloading', left: def.reload, total: def.reload }
    if (a === 'heal' && !p.task) {
      if (p.hp >= 100 || !p.meds) this.message(p, p.meds ? 'Health full' : 'No medkits')
      else p.task = { type: 'Healing', left: 2.4, total: 2.4 }
    }
    const s = Math.sin(p.yaw),
      c = Math.cos(p.yaw)
    if (a === 'grenade' && p.frags > 0 && p.cd <= 0) {
      this.grenades.push({
        x: p.x,
        z: p.z,
        y: p.y + height(p) * 0.8,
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
    if (a === 'shield' && p.shields > 0) {
      const alongX = Math.abs(c) > 0.7
      const b = {
        type: 'shield',
        x: p.x + s * 3,
        z: p.z - c * 3,
        w: alongX ? 4.8 : 0.4,
        d: alongX ? 0.4 : 4.8,
        h: 2.65,
        until: this.time + 16,
      }
      if (
        this.blocks.some(
          (o) => Math.abs(o.x - b.x) < (o.w + b.w) / 2 && Math.abs(o.z - b.z) < (o.d + b.d) / 2,
        ) ||
        this.players.some((q) => q.alive && inside(b, q.x, q.z, 0.5))
      ) {
        this.message(p, 'Barrier blocked')
        return
      }
      this.walls.push(b)
      this.blocks.push(b)
      p.shields--
    }
  }
  grab(p, id) {
    const i = this.loot.findIndex((o) => o.id === id)
    if (i < 0) return
    const obj = this.loot[i],
      k = obj.kind
    if (!clearPath(p, obj, this.blocks, 0.45, 0.3)) return
    if (k < 5) {
      const old = p.guns[p.slot]
      p.guns[p.slot] = obj.gun || gun(k)
      p.task = null
      this.loot.push({ id: this.nextLoot++, x: obj.x, z: obj.z, kind: old.k, gun: old })
    }
    if (k === 5) for (const g of p.guns) g.spare += weapons[g.k].mag * 2
    if (k === 6) {
      if (p.armor >= 100) return
      p.armor = Math.min(100, p.armor + 55)
    }
    if (k === 7) p.meds++
    if (k === 8) p.frags++
    if (k === 9) p.shields++
    this.loot.splice(i, 1)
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
    if ((task.left -= dt) > 0) return
    if (task.type === 'Reloading') {
      const w = p.guns[p.slot],
        n = Math.min(weapons[w.k].mag - w.mag, w.spare)
      w.spare -= n
      w.mag += n
    } else if (task.type === 'Healing') {
      p.hp = Math.min(100, p.hp + 65)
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
  kill(p, by) {
    if (!p.alive) return
    p.alive = false
    p.hp = 0
    p.down = false
    p.task = null
    this.exitCar(p)
    const killer = by != null ? this.players[by] : null
    if (killer && killer.team !== p.team) killer.kills++
    const g = p.guns[p.slot]
    this.loot.push(
      { id: this.nextLoot++, x: p.x, z: p.z, kind: g.k, gun: g },
      { id: this.nextLoot++, x: p.x + 0.85, z: p.z, kind: 5 },
    )
    this.event('kill', { who: by ?? -1, target: p.id })
    const team = this.players.filter((q) => q.team === p.team)
    if (team.some((q) => q.alive && !q.down)) return
    for (const q of team)
      if (q.alive) {
        q.alive = false
        q.hp = 0
        q.down = false
        q.task = null
        const k = this.players[q.downBy]
        if (k && k.team !== q.team) k.kills++
        this.event('kill', { who: q.downBy ?? -1, target: q.id })
      }
    for (const q of team) q.place = this.teams
    this.teams--
  }
  hurt(p, amount, by, zone = false) {
    if (!p.alive || (!zone && this.players[by]?.team === p.team && p.id !== by)) return
    const blocked = zone || p.down ? 0 : Math.min(p.armor, amount * 0.58)
    p.armor -= blocked
    p.hp -= amount - blocked
    p.hit = 0.24
    if (!zone) {
      const attacker = this.players[by]
      if (attacker && attacker !== p) attacker.damage += amount
      this.event('hit', { who: by, target: p.id, n: Math.round(amount), x: p.x, y: p.y + height(p), z: p.z })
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
      this.event('down', { target: p.id, who: by ?? -1 })
    } else this.kill(p, by ?? p.downBy)
  }
  shoot(p, k) {
    const w = p.guns[p.slot],
      def = weapons[w.k]
    if (p.cd > 0 || p.task || p.down || p.ride || p.y > 2) return
    if (!w.mag) {
      if (w.spare) this.action(p, 'reload')
      else if (p.guns[1 - p.slot].mag) this.action(p, 'swap')
      return
    }
    w.mag--
    p.cd = def.rate
    p.fire = 0.08
    const eye = p.y + height(p) * 0.86
    const cam = camera(
      p,
      p.yaw,
      p.pitch,
      p.ads ? this.blocks : this.world.cameraBlocks.concat(this.walls),
      p.ads,
    )
    const dmg = new Map()
    for (let shot = 0; shot < (def.pellets || 1); shot++) {
      const spread =
        def.spread * (p.ads && !def.pellets ? 0.32 : 1) * (p.moving ? 1.18 : 1) * (p.stance ? 0.7 : 1)
      let dx = cam.fx + (this.rand() - 0.5) * spread,
        dy = cam.fy + (this.rand() - 0.5) * spread,
        dz = cam.fz + (this.rand() - 0.5) * spread
      const d = Math.hypot(dx, dy, dz)
      dx /= d
      dy /= d
      dz /= d
      let max = cover(this.blocks, cam.x, cam.y, cam.z, dx, dy, dz, def.range)
      if (dy < 0) max = Math.min(max, -cam.y / dy)
      let victim = null,
        head = false
      for (const q of this.players) {
        if (!q.alive || q.team === p.team || q.y > 2) continue
        const dist = distance(q, p),
          h = height(q)
        const assist = !p.bot && k.assist ? Math.min(dist * 0.035, 1.1) : 0
        const extent = (q.ride ? 1.55 : 0.82) + assist * 2
        const box = { x: q.x, z: q.z, w: extent, d: extent, h: h + assist * 2 }
        const hit = rayBox(cam.x, cam.y - q.y + assist, cam.z, dx, dy, dz, box, max)
        if (hit >= max || !clearPath(p, q, this.blocks, eye, q.y + h * 0.69)) continue
        max = hit
        victim = q
        head = cam.y + hit * dy - q.y > h * 0.79 && cam.y + hit * dy - q.y <= h
      }
      if (victim) {
        const n = def.damage * (head ? 1.65 : 1) * (p.bot ? 0.42 : 1) * (max > def.range * 0.65 ? 0.8 : 1)
        dmg.set(victim, (dmg.get(victim) || 0) + n)
      }
      if (!shot)
        this.event('shot', {
          who: p.id,
          x: p.x,
          y: eye,
          z: p.z,
          tx: cam.x + dx * max,
          ty: cam.y + dy * max,
          tz: cam.z + dz * max,
        })
    }
    for (const [q, n] of dmg) this.hurt(q, n, p.id)
    if (w.mag === 0 && w.spare) this.action(p, 'reload')
  }
  move(p, k, dt) {
    p.yaw = k.yaw
    p.pitch = k.pitch
    p.ads = k.ads && !p.ride && !p.down && p.y < 2
    const air = p.y > 2
    if (!air)
      for (const a of k.actions) {
        if (a === 'tap') k.tap = true
        else this.action(p, a)
      }
    k.actions = []
    const s = Math.sin(p.yaw),
      c = Math.cos(p.yaw)
    const len = Math.max(1, Math.hypot(k.mx, k.mz))
    const speed = air
      ? 8
      : p.ride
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
    const dx = ((k.mx * c + k.mz * s) / len) * speed * dt,
      dz = ((k.mx * s - k.mz * c) / len) * speed * dt
    p.speed = Math.hypot(dx, dz) / dt
    p.moving = p.speed > 0.3
    const margin = p.ride ? 1.25 : 0.4
    const blocked = (x, z) => this.blocks.some((o) => p.y < o.h && inside(o, x, z, margin))
    const before = { x: p.x, z: p.z }
    if (air || !blocked(p.x + dx, p.z)) p.x += dx
    if (air || !blocked(p.x, p.z + dz)) p.z += dz
    Object.assign(p, radial(p.x, p.z, EDGE - margin))
    if (p.bot && p.moving && !air) {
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
      if (!air) p.vy -= 16 * dt
      p.y += p.vy * dt
      if (air && p.y <= 2) {
        Object.assign(p, landing({ ...this.world, blocks: this.blocks }, p.x, p.z, 0.7))
        p.y = 0
        p.vy = 0
      }
      if (p.y <= 0) {
        p.y = 0
        p.vy = 0
      }
    }
  }
  bot(p, k) {
    if (p.y > 2) return
    const b = this.brains[p.id],
      t = this.time
    const danger = distance(p, this.zone) > this.zone.r - 4
    const dest = this.zone.next
    k.run = true
    k.mx = 0
    k.mz = 0
    k.fire = false
    if (p.down) {
      k.mz = 0.4
      k.yaw = heading(p, dest)
      return
    }
    if (b.think <= t) {
      b.think = t + 0.19 + this.rand() * 0.19
      const range = weapons[p.guns[p.slot].k].range
      let best = Math.min(t < 25 ? 35 : 48, range * 0.94),
        ally = null
      b.target = -1
      for (const q of this.players) {
        if (!q.alive || q === p || q.y > 2) continue
        const d = distance(p, q)
        if (p.team === q.team) {
          if (q.down && d < 23 && (!ally || d < distance(p, ally))) ally = q
          continue
        }
        if (d >= best || !clearPath(p, q, this.blocks, height(p) * 0.82, height(q) * 0.64)) continue
        best = d
        b.target = q.id
      }
      b.rescue = ally?.id
      if (!p.task && p.hp < 48 && p.meds && best > 12) this.action(p, 'heal')
      if (b.target < 0 && t > b.until) {
        b.until = t + 3 + this.rand() * 3
        const a = this.rand() * TAU,
          r = this.rand() * dest.r * 0.8
        b.goal =
          t < 27
            ? radial(p.x + Math.cos(a) * 15, p.z + Math.sin(a) * 15, 136)
            : { x: dest.x + Math.cos(a) * r, z: dest.z + Math.sin(a) * r }
      }
    }
    const enemy = this.players[b.target],
      pal = this.players[b.rescue]
    if (pal?.alive && pal.down && (!enemy || distance(p, enemy) > 10)) {
      k.yaw = heading(p, pal)
      if (distance(p, pal) < 2.9) {
        if (!p.task) this.action(p, 'use')
        return
      }
      k.mz = 1
    } else if (enemy?.alive) {
      const d = distance(p, enemy),
        a = heading(p, enemy)
      k.yaw += clamp(angle(a - k.yaw), -0.21, 0.21)
      k.pitch =
        Math.atan2(height(enemy) * 0.62 - height(p) * 0.87, Math.max(d, 1)) + (this.rand() - 0.5) * 0.13
      k.ads = true
      k.yaw += (this.rand() - 0.5) * 0.116
      k.fire = t > 5.65 && Math.abs(angle(k.yaw - a)) < 0.17 && this.rand() < 0.098
      k.mx = Math.sin(t * 1.9 + p.id) * 0.7
      k.mz = d > 19 ? 0.78 : d < 6 ? -0.7 : 0
      if (danger) {
        k.mx = Math.sin(heading(p, dest) - k.yaw)
        k.mz = Math.cos(heading(p, dest) - k.yaw)
      }
      if (!danger) return
    } else {
      k.ads = false
      const leader = this.players.find((q) => q.team === p.team && q.alive && !q.down)
      const friend = leader && leader !== p && distance(p, leader) > 7
      let to = danger ? dest : friend ? leader : b.goal || dest
      if (leader && !leader.bot && leader !== p && !danger && !friend) to = leader
      k.yaw = heading(p, to)
      k.pitch = 0
      k.mz = distance(p, to) > (to === leader ? 4 : 2) ? 1 : 0
    }
    if (b.turn > t) {
      k.yaw += b.side * 1.58
      k.mz = 1
      k.mx = 0
      k.fire = false
    }
  }
  tick(dt = STEP) {
    if (this.phase === 'end') return
    if (this.phase === 'drop') {
      this.left -= dt
      if (this.left <= 0) this.launch()
      return
    }
    this.time += dt
    this.zone = zoneAt(this.zones, Math.max(0, this.time - 5))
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
      if (p.bot) this.bot(p, k)
      if (!p.bot && p.y === 0 && !p.ride && !p.down && this.time > p.autoLootAt) {
        const nearby = this.loot.find(
          (o) => o.kind >= 5 && (o.kind !== 6 || p.armor < 100) && distance(p, o) < 1.4,
        )
        if (nearby) this.grab(p, nearby.id)
        p.autoLootAt = this.time + 0.24
      }
      this.move(p, k, dt)
      this.finishTask(p, dt)
      if (k.fire || k.tap) this.shoot(p, k)
      k.tap = false
      if (distance(p, this.zone) > this.zone.r || this.zone.r === 0)
        this.hurt(p, dt * (this.zone.stage === 6 ? 24 : 2.5 + this.zone.stage * 1.6), null, true)
    }
    for (const g of this.grenades) {
      if (g.y > 0) {
        const x = g.x + g.dx * dt,
          z = g.z + g.dz * dt
        if (this.blocks.some((o) => inside(o, x, z, 0.08) && o.h > g.y)) {
          g.dx *= -0.3
          g.dz *= -0.3
        } else {
          g.x = x
          g.z = z
        }
        g.y = Math.max(0, g.y + g.dy * dt)
        g.dy -= 12 * dt
      }
      if ((g.left -= dt) <= 0) {
        this.event('boom', { x: g.x, y: g.y, z: g.z })
        for (const p of this.players) {
          const d = distance(p, g)
          if (p.alive && p.y < 2 && d < 9 && clearPath(g, p, this.blocks, g.y + 0.25, 1))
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
