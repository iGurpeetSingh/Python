import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { createArena } from '../server.mjs'
function wait(client, type, predicate = () => true) {
  return new Promise((ok, fail) => {
    const timeout = setTimeout(() => {
      client.off('message', check)
      fail(Error('Timeout waiting for ' + type))
    }, 5000)
    function check(raw) {
      const msg = JSON.parse(raw)
      if (msg.type !== type || !predicate(msg)) return
      clearTimeout(timeout)
      client.off('message', check)
      ok(msg)
    }
    client.on('message', check)
  })
}
const send = (c, msg) => c.send(JSON.stringify(msg))
test('Four separate connections can join, drop, move and ping together. A fifth cannot join.', async (t) => {
  const server = await createArena()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const clients = []
  t.after(() => {
    clients.forEach((c) => c.terminate())
    server.close()
  })
  const address = '127.0.0.1:' + server.address().port
  const res = await fetch('http://' + address + '/')
  assert.equal(res.status, 200)
  assert.match(await res.text(), /Skybreak/)
  for (let i = 0; i < 5; i++) {
    const c = new WebSocket('ws://' + address + '/api/arena')
    clients.push(c)
    await once(c, 'open')
  }
  const host = clients[0]
  send(host, { type: 'create', name: 'First', size: 4, map: 2, hero: 2, gun: 6 })
  const { code } = await wait(host, 'room')
  assert.equal(code.length, 6)
  for (let i = 1; i < 4; i++) {
    send(clients[i], { type: 'join', name: 'Pilot ' + i, code })
    const info = await wait(clients[i], 'room')
    assert.equal(info.me, i)
    assert.equal(info.roster.length, i + 1)
  }
  send(clients[4], { type: 'join', name: 'Extra', code })
  assert.match((await wait(clients[4], 'error')).message, /full/)
  const squad = clients.slice(0, 4)
  const started = Promise.all(squad.map((c) => wait(c, 'begin')))
  send(host, { type: 'start' })
  const starts = await started
  assert.deepEqual(
    starts.map((s) => s.me),
    [0, 1, 2, 3],
  )
  assert.ok(starts.every((s) => s.map === 2 && s.size === 4))
  const greeting = wait(clients[1], 'voice')
  send(host, { type: 'voice', to: 1, data: { hello: true } })
  assert.deepEqual(await greeting, { type: 'voice', from: 0, data: { hello: true, to: 1 } })
  const playing = Promise.all(
    squad.map((c) =>
      wait(
        c,
        'state',
        (m) => m.data.phase === 'play' && m.data.players.slice(0, 4).every((p) => p.flight === 'dive'),
      ),
    ),
  )
  squad.forEach((c) => send(c, { type: 'input', keys: { actions: ['jump'] } }))
  const [first] = await playing
  const roster = first.data.players.slice(0, 4)
  assert.ok(roster.every((p) => p.team === 0 && !p.bot))
  assert.equal(roster[0].hero, 2)
  assert.equal(roster[0].guns[0].k, 6)
  const z = roster[2].z
  send(clients[2], { type: 'input', keys: { mz: 1, yaw: 0, pitch: 0 } })
  send(clients[3], { type: 'ping', x: 22, z: 23 })
  const next = await wait(host, 'state', (m) => m.data.pings.length > 0 && m.data.players[2].z < z)
  assert.equal(next.data.pings[0].who, 3)
  clients[1].close()
  const replacement = await wait(host, 'state', (m) => m.data.players[1].bot)
  assert.ok(replacement.data.players[1].alive)
})

test('Hosted endpoint accepts a room and a second player on the same instance', async (t) => {
  const { default: server } = await import('../api/arena.js')
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = '127.0.0.1:' + server.address().port
  const url = 'ws://' + addr + '/api/arena'
  const host = new WebSocket(url, { origin: 'http://' + addr })
  const friend = new WebSocket(url, { origin: 'http://' + addr })
  t.after(() => {
    host.terminate()
    friend.terminate()
    server.close()
  })
  await Promise.all([once(host, 'open'), once(friend, 'open')])
  send(host, { type: 'create', size: 4 })
  const room = await wait(host, 'room')
  assert.equal(room.hosted, true)
  send(friend, { type: 'join', code: room.code })
  const joined = await wait(friend, 'room')
  assert.equal(joined.roster.length, 2)
  assert.equal(joined.me, 1)
})
