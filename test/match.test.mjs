import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Match, STEP, promptFor } from '../web/match.js'
import { buildWorld, COUNT, EDGE, inside, landing, weapons } from '../web/world.js'
const tick = (m, n) => {
  for (let i = 0; i < n; i++) m.tick()
}
function arena(size = 1) {
  const m = new Match(0, size, ['Human', 'Partner'], 127)
  m.launch()
  m.blocks = []
  m.loot = []
  m.cars = []
  for (const p of m.players) {
    p.bot = false
    p.x = 93
    p.z = 32
    p.vy = p.y = 0
    p.armor = 0
  }
  Object.assign(m.players[0], { x: 0, z: 0 })
  Object.assign(m.players[1], { x: 0, z: -12 })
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
      const home = world.buildings[0]
      m.choose(0, home.x, home.z, true)
      assert.equal(m.phase, 'play')
      tick(m, 136)
      for (const p of m.players) {
        assert.equal(p.y, 0)
        assert.ok(!m.blocks.some((o) => inside(o, p.x, p.z, 0.38)))
        assert.ok(Math.hypot(p.x, p.z) <= EDGE)
      }
    }
  }
  assert.equal(layouts.size, 3)
})
test('Drop timeout, restricted controls and bounds', () => {
  const m = new Match(2, 2, ['A', 'B'], 26)
  m.choose(0, 100000, 0, true)
  assert.equal(m.phase, 'drop')
  assert.ok(m.players[0].x <= EDGE)
  tick(m, 424)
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
  tick(m, 19)
  assert.equal(q.alive, false)
  assert.equal(p.kills, 1)
  assert.ok(p.damage >= 100)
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
  assert.equal(q.hp, 100)
  assert.equal(p.shields, 1)
  assert.equal(m.walls.length, 1)
  m.input(0, {})
  tick(m, 480)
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
  m.loot = [{ x: p.x, z: p.z, id: 90, kind: 6 }]
  m.input(0, { actions: ['use', 'heal'] })
  tick(m, 78)
  assert.equal(p.armor, 55)
  assert.equal(p.hp, 95)
  assert.equal(p.meds, 1)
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
  assert.equal(q.hp, 100)
  q.z = -1.7
  m.hurt(q, 110, 4)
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
  assert.equal(p.place, 8)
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
  m.choose(0, 0, 0, true)
  let prev = EDGE
  for (let i = 0; i < 260 / STEP && m.phase !== 'end'; i++) {
    m.tick()
    assert.ok(m.zone.r <= prev)
    prev = m.zone.r
  }
  assert.ok(prev < EDGE)
  assert.equal(m.phase, 'end')
  assert.ok(m.players[0].place > 0)
})
