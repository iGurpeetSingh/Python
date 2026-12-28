import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Match, STEP, promptFor } from '../web/match.js'
import { buildWorld, COUNT, EDGE, inside, landing, weapons } from '../web/world.js'
const tick = (m, n) => {
  for (let i = 0; i < n; i++) m.tick()
}
function arena(size = 1) {
  const m = new Match(0, size, ['Human', 'Partner'], 127)
  m.world.blocks = []
  m.world.cameraBlocks = []
  m.world.pads = []
  m.blocks = []
  m.loot = []
  m.cars = []
  for (const p of m.players) {
    p.bot = false
    p.x = 93
    p.z = 32
    p.vy = p.y = 0
    p.vest = p.helmet = p.ep = 0
    p.flight = ''
    p.base = 0
  }
  Object.assign(m.players[0], { x: 0, z: 0, base: 10 })
  Object.assign(m.players[1], { x: 0, z: -12, base: 10 })
  return m
}
test('All islands and team sizes have valid squads, drops, loot and ground collision', () => {
  const layouts = new Set()
  for (const i of [0, 1, 2]) {
    const world = buildWorld(i)
    layouts.add(JSON.stringify(world.sites))
    assert.ok(world.loot.length > 130 && world.buildings.length > 16)
    for (const size of [1, 2, 4]) {
      const m = new Match(i, size, ['You'], 123)
      assert.equal(m.players.length, COUNT)
      assert.equal(m.teams, COUNT / size)
      assert.equal(m.players.filter((q) => q.team === 0).length, size)
      assert.ok(m.players.every((p) => p.flight === 'aboard'))
      m.input(0, { actions: ['jump'] })
      assert.equal(m.phase, 'play')
      tick(m, 230)
      for (const p of m.players.filter((p) => p.id === 0)) {
        assert.equal(p.y, 0)
        assert.ok(!m.blocks.some((o) => o.type !== 'roof' && inside(o, p.x, p.z, 0.38)))
        assert.ok(Math.hypot(p.x, p.z) <= EDGE)
      }
    }
  }
  assert.equal(layouts.size, 3)
})
test('Drop timeout, restricted controls and bounds', () => {
  const m = new Match(2, 2, ['A', 'B'], 26)
  assert.equal(m.players[0].flight, 'aboard')
  assert.ok(m.players[0].x <= EDGE)
  tick(m, 486)
  assert.equal(m.players[0].flight, 'dive')
  assert.equal(m.phase, 'play')
  m.input(0, { yaw: Infinity, pitch: 90, mx: 2, mz: NaN, actions: ['notreal'] })
  m.tick()
  assert.equal(m.players[0].yaw, 0)
  assert.equal(m.players[0].pitch, 1.17)
  assert.ok(Number.isFinite(m.players[0].x))
})
test('ADS hits, spends ammo, reloads and counts the elimination', () => {
  const m = arena(),
    [p, q] = m.players
  m.input(0, { ads: true, pitch: -0.04, fire: true })
  tick(m, 32)
  assert.equal(q.alive, false)
  assert.equal(p.kills, 1)
  assert.ok(p.damage >= 200)
  m.input(0, { actions: ['reload'] })
  tick(m, 60)
  assert.equal(p.guns[0].mag, weapons[0].mag)
  assert.ok(p.guns[0].spare < 90)
})
test('A barrier blocks shots and expires', () => {
  const m = arena(),
    [p, q] = m.players
  m.input(0, { ads: true, pitch: -0.04, fire: true, actions: ['shield'] })
  tick(m, 17)
  assert.equal(q.hp, 200)
  assert.equal(p.shields, 1)
  assert.equal(m.walls.length, 9)
  m.input(0, {})
  tick(m, 845)
  assert.equal(m.walls.length, 0)
})
test('Sprint, jump, stances, swapping, loot, heal, grenade, driving and leaving a vehicle', () => {
  const m = arena(),
    p = m.players[0]
  m.input(0, { run: true, mz: 1, actions: ['jump'] })
  m.tick()
  assert.ok(p.y > 0 && p.z < -0.2)
  tick(m, 31)
  assert.equal(p.y, 0)
  m.input(0, { actions: ['crouch', 'swap'] })
  m.tick()
  assert.equal(p.stance, 1)
  assert.equal(p.slot, 1)
  m.input(0, { actions: ['prone'] })
  m.tick()
  assert.equal(p.stance, 2)
  p.hp = 30
  m.loot = [{ x: p.x, z: p.z, id: 90, kind: 11, level: 2 }]
  m.input(0, { actions: ['use', 'heal'] })
  tick(m, 89)
  assert.equal(p.hp, 30)
  m.tick()
  assert.equal(p.vest, 2)
  assert.equal(p.hp, 115)
  assert.equal(p.meds, 2)
  m.input(0, { actions: ['grenade'] })
  m.tick()
  assert.equal(m.grenades.length, 1)
  tick(m, 72)
  assert.ok(m.events.some((e) => e.type === 'boom'))
  m.cars = [{ x: p.x, z: p.z, driver: -1, id: 0 }]
  m.input(0, { mz: 1, actions: ['use'] })
  m.tick()
  assert.equal(p.ride, 1)
  assert.equal(p.speed, 19)
  m.input(0, { actions: ['use'] })
  m.tick()
  assert.equal(p.ride, 0)
  assert.equal(m.cars[0].driver, -1)
})
test('Squads do not damage allies and can revive a nearby knocked player', () => {
  const m = arena(4),
    [p, q] = m.players
  m.hurt(q, 150, p.id)
  assert.equal(q.hp, 200)
  q.z = -1.7
  m.hurt(q, 210, 4)
  assert.ok(q.down)
  assert.equal(promptFor(m, p).type, 'revive')
  m.input(0, { actions: ['use'] })
  tick(m, 85)
  assert.ok(q.alive && !q.down)
  assert.equal(q.hp, 50)
  m.hurt(q, 220, 4)
  for (const slot of [2, 3, 0]) m.hurt(m.players[slot], 400, 4)
  for (const bot of m.players.slice(4)) bot.bot = true
  m.tick()
  assert.equal(m.phase, 'end')
  assert.equal(p.place, 7)
})
test('Victory, winner and post-match state are final', () => {
  const m = arena(4)
  for (const p of m.players.slice(4)) m.kill(p, 0)
  m.tick()
  assert.equal(m.phase, 'end')
  assert.equal(m.winner, 0)
  assert.equal(m.players[0].place, 1)
  const t = m.time
  m.tick()
  assert.equal(m.time, t)
})
test('Closing zone moves inward and a full round resolves', () => {
  const m = new Match(1, 4, ['Human'], 68)
  m.input(0, { actions: ['jump'] })
  let prev = EDGE
  for (let i = 0; i < 645 / STEP && m.phase !== 'end'; i++) {
    m.tick()
    assert.ok(m.zone.r <= prev)
    prev = m.zone.r
  }
  assert.ok(prev < EDGE)
  assert.equal(m.phase, 'end')
  assert.ok(m.players[0].place > 0)
})
test('Steered dive, manual chute, automatic landing and launch pad', () => {
  const m = new Match(0, 1, ['T'], 77),
    p = m.players[0]
  tick(m, 236)
  m.input(0, { actions: ['jump'] })
  m.tick()
  assert.equal(p.flight, 'dive')
  const x = p.x
  m.input(0, { mx: 1 })
  tick(m, 10)
  assert.ok(p.x > x + 4)
  m.input(0, { actions: ['jump'] })
  m.tick()
  assert.equal(p.flight, 'chute')
  tick(m, 300)
  assert.equal(p.flight, '')
  assert.equal(p.base, 10)
  Object.assign(p, m.world.pads[0])
  m.action(p, 'use')
  assert.equal(p.flight, 'pad')
  tick(m, 85)
  assert.equal(p.flight, '')
  assert.ok(Math.hypot(p.x - 31, p.z + 86) < 5)
})
test('Dome, wall destruction, hit events, helmet protection and death case', () => {
  const m = arena(),
    [p, q] = m.players
  q.hero = 2
  m.action(q, 'skill')
  assert.equal(m.domes.length, 1)
  m.input(0, { ads: true, fire: true })
  tick(m, 15)
  assert.equal(q.hp, 200)
  m.input(0, {})
  tick(m, 170)
  assert.equal(m.domes.length, 0)
  m.action(p, 'shield')
  assert.equal(m.walls.length, 9)
  assert.ok(new Set(m.walls.map((w) => w.z)).size > 3)
  m.input(0, { ads: true, fire: true })
  tick(m, 54)
  assert.equal(m.walls.length, 0)
  q.helmet = 3
  m.input(0, { ads: true, fire: true })
  tick(m, 5)
  assert.ok(q.hp < 200 && p.heads > 0)
  assert.ok(m.events.some((e) => e.type === 'hit' && e.head && e.n < 33))
  tick(m, 36)
  assert.equal(q.alive, false)
  assert.ok(m.loot.some((o) => o.kind === 18 && o.contents.some((i) => i.gun)))
  assert.equal(q.killer, p.name)
})
test('Five abilities, speed, timed effects, two dashes and charge refill', () => {
  const m = arena(4),
    [a, b, c, d, e] = m.players
  ;[a, b, c, d, e].forEach((q, i) => (q.hero = i))
  b.z = -3
  a.hp = 100
  m.action(a, 'skill')
  m.action(b, 'skill')
  a.guns[0].mag = 0
  m.action(a, 'reload')
  assert.ok(a.task.left < 1)
  m.input(3, { run: true, mz: 1 })
  tick(m, 30)
  assert.ok(a.hp >= 107 && a.boost)
  assert.ok(d.speed >= 9.19)
  const old = e.z
  m.input(e.id, { yaw: 0, actions: ['skill'] })
  tick(m, 9)
  m.input(e.id, { yaw: 0, actions: ['skill'] })
  tick(m, 9)
  assert.equal(e.charges, 0)
  assert.ok(old - e.z >= 13)
  tick(m, 360)
  assert.equal(e.charges, 1)
  assert.equal(a.active, 0)
  assert.equal(a.boost, false)
  assert.equal(b.active, 0)
  assert.ok(a.cool > 0)
})
test('Shop checks budget, backpack operations, pickup range and item levels', () => {
  const m = arena(),
    p = m.players[0]
  m.action(p, 'buy:5')
  assert.equal(p.cash, 500)
  Object.assign(p, m.world.shops[3])
  m.action(p, 'buy:3')
  assert.equal(p.cash, 500)
  m.action(p, 'buy:5')
  assert.equal(p.cash, 30)
  assert.equal(p.guns[0].k, 5)
  m.action(p, 'drop:0')
  assert.equal(p.guns[0].k, 4)
  const item = m.loot.at(-1)
  const action = 'take:' + item.id
  p.x += 30
  m.action(p, action)
  assert.equal(p.guns[0].k, 4)
  p.x -= 30
  m.action(p, action)
  assert.equal(p.guns[0].k, 5)
  p.cash = 1000
  for (let i = 0; i < 4; i++) m.action(p, 'buy:15')
  assert.equal(p.cash, 580)
  assert.equal(p.helmet, 3)
  m.action(p, 'buy:9')
  assert.equal(p.guns[2].k, 9)
})
test('Clash is 4v4 with limited buy time, combat lockout and a single winner', () => {
  const m = new Match(0, 1, ['Rookie'], 43, { quick: true, heroes: [4], guns: [1] })
  const p = m.players[0]
  assert.equal(m.players.length, 8)
  assert.equal(m.teams, 2)
  assert.equal(m.size, 4)
  assert.equal(p.flight, '')
  assert.equal(p.hero, 4)
  assert.equal(p.guns[0].k, 1)
  m.input(0, { fire: true, actions: ['buy:3'] })
  tick(m, 140)
  assert.equal(p.guns[0].mag, 5)
  assert.equal(p.cash, 210)
  m.input(0, {})
  tick(m, 163)
  assert.equal(m.buyTime, 0)
  m.action(p, 'buy:12')
  assert.equal(p.cash, 210)
  m.action(p, 'shield')
  assert.equal(m.walls.length, 9)
  tick(m, 3720)
  assert.equal(m.phase, 'end')
  assert.ok([0, 1].includes(m.winner))
})

test('Quick switch tracks the last two slots and the pan guards only rear hits', () => {
  const m = arena(),
    [p, q] = m.players
  p.yaw = 0
  m.action(p, 'swap')
  assert.equal(p.slot, 1)
  m.action(p, 'slot2')
  q.z = 6
  m.hurt(p, 50, 1)
  assert.equal(p.hp, 158)
  q.z = -6
  m.hurt(p, 50, 1)
  assert.equal(p.hp, 108)
  m.action(p, 'swap')
  assert.equal(p.slot, 1)
  m.action(p, 'swap')
  assert.equal(p.slot, 2)
})
test('Jump placement consumes one wall and centers the arc at 2.5m', () => {
  const m = arena(),
    [p] = m.players
  p.y = 1
  p.yaw = Math.PI / 2
  m.action(p, 'shield')
  assert.equal(p.shields, 1)
  assert.equal(m.walls.length, 9)
  assert.equal(m.walls[4].x, 2.5)
  assert.ok(m.walls.every((o) => o.hp === 400))
})
import { zoneAt, makeZone } from '../web/safeZone.js'
test('BR waits two minutes and closes at ten, independent of Clash', () => {
  const zones = makeZone(() => 0.33)
  assert.equal(zoneAt(zones, 119).closing, false)
  assert.equal(zoneAt(zones, 121).closing, true)
  assert.ok(zoneAt(zones, 599).r > 0)
  assert.equal(zoneAt(zones, 600).r, 0)
  assert.equal(zoneAt(zones, 20, true).closing, true)
})
test('Loot case allows selective pickups exactly once and checks distance', () => {
  const m = arena(),
    [p, q] = m.players
  q.x = 0
  q.z = -1
  q.meds = 4
  q.vest = 2
  m.kill(q, 0)
  const box = m.loot[0],
    id = box.contents.find((i) => i.kind === 12).id
  assert.equal(box.contents.filter((i) => i.gun).length, 3)
  p.x = 10
  m.action(p, 'take:' + id)
  assert.equal(p.meds, 3)
  p.x = 0
  m.action(p, 'take:' + id)
  m.action(p, 'take:' + id)
  assert.equal(p.meds, 7)
  assert.ok(m.loot.includes(box))
  assert.equal(m.lootRevision, 1)
  assert.ok(box.contents.some((i) => i.kind === 11 && i.level === 2))
})
test('Hip fire never enters ADS, switching from a sniper buffers a quick second shot', () => {
  const m = arena(),
    p = m.players[0]
  p.guns[0] = { k: 3, mag: 5, spare: 15 }
  m.input(0, { actions: ['tap'] })
  m.tick()
  assert.equal(p.guns[0].mag, 4)
  assert.equal(p.ads, false)
  m.input(0, { actions: ['slot1', 'tap'] })
  tick(m, 6)
  assert.equal(p.guns[1].mag, 1)
  assert.equal(p.ads, false)
  m.input(0, { actions: ['slot0', 'tap'] })
  tick(m, 8)
  assert.equal(p.guns[0].mag, 4)
})
test('4× scope stays on the chosen rifle, including in a loot case', () => {
  const m = arena(),
    p = m.players[0]
  m.loot.push({ x: 0, z: 0, id: 828, kind: 19 })
  m.action(p, 'slot1')
  m.action(p, 'take:828')
  assert.equal(m.loot.length, 1)
  m.action(p, 'slot0')
  m.action(p, 'take:828')
  assert.equal(p.guns[0].optic, 4)
  assert.equal(m.loot.length, 0)
  m.kill(p, 1)
  assert.equal(m.loot[0].contents[0].gun.optic, 4)
})
