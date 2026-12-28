// Ephemeral game rooms. Each process owns a set of live simulations.
import { randomInt } from 'node:crypto'
import { WebSocketServer, WebSocket } from 'ws'
import { cleanName, Match, STEP } from './web/match.js'
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const send = (client, data) => {
  if (client.readyState === WebSocket.OPEN && client.bufferedAmount < 512 * 1024)
    client.send(JSON.stringify(data))
}
const problem = (client, message) => send(client, { type: 'error', message })
export function attachRooms(server, { hosted = false } = {}) {
  const ws = new WebSocketServer({
    server,
    ...(hosted ? {} : { path: '/api/arena' }),
    maxPayload: 2048,
    perMessageDeflate: {
      threshold: 1024,
      serverNoContextTakeover: true,
      clientNoContextTakeover: true,
      zlibDeflateOptions: { level: 1 },
    },
  })
  const rooms = new Map()
  function waiting(r) {
    r.members.forEach((p, i) =>
      send(p, {
        type: 'room',
        code: r.code,
        map: r.map,
        size: r.size,
        quick: r.quick,
        roster: r.members.map((q) => q.nick),
        me: i,
        hosted,
      }),
    )
  }
  function leave(client) {
    const r = client.room
    if (!r) return
    client.room = null
    if (r.game) {
      const p = r.game.players[client.pid]
      p.bot = true
      if (!r.members.some((q) => q.room === r)) rooms.delete(r.code)
    } else {
      r.members = r.members.filter((p) => p !== client)
      if (!r.members.length) rooms.delete(r.code)
      else waiting(r)
    }
  }
  function onMessage(c, msg) {
    if (!msg || typeof msg !== 'object') return
    const r = c.room
    if (msg.type === 'leave') {
      leave(c)
      return
    }
    if (!r) {
      c.nick = cleanName(msg.name)
      c.hero = msg.hero
      c.gun = msg.gun
      if (msg.type === 'create') {
        if (rooms.size >= 24) return problem(c, 'Rooms are busy. Try again shortly.')
        let code
        do {
          code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('')
        } while (rooms.has(code))
        c.room = {
          code,
          members: [c],
          map: [0, 1, 2].includes(msg.map) ? msg.map : 0,
          quick: msg.quick === true,
          size: msg.quick === true ? 4 : [1, 2, 4].includes(msg.size) ? msg.size : 4,
          created: Date.now(),
        }
        rooms.set(code, c.room)
        waiting(c.room)
      } else if (msg.type === 'join') {
        const other = rooms.get(String(msg.code).toUpperCase())
        if (!other) return problem(c, 'Room not found. Check the code and server.')
        if (other.game || other.members.length >= 4) return problem(c, 'Room is full or already playing.')
        c.room = other
        other.members.push(c)
        waiting(other)
      }
      return
    }
    if (!r.game) {
      if (msg.type === 'start' && r.members[0] === c) {
        r.game = new Match(
          r.map,
          r.size,
          r.members.map((m) => m.nick),
          Date.now(),
          { quick: r.quick, heroes: r.members.map((m) => m.hero), guns: r.members.map((m) => m.gun) },
        )
        r.members.forEach((m, i) => {
          m.pid = i
          m.sent = 0
          m.loot = null
          send(m, { type: 'begin', me: i, map: r.map, size: r.size })
        })
        publish(r, true)
      }
      return
    }
    if (msg.type === 'voice' && Number.isInteger(msg.to)) {
      const other = r.members[msg.to]
      if (other?.room === r && other !== c && r.game.players[c.pid].team === r.game.players[msg.to].team)
        send(other, { type: 'voice', from: c.pid, data: { ...msg.data, to: msg.to } })
      return
    }
    if (msg.type === 'input') r.game.input(c.pid, msg.keys)
    if (msg.type === 'ping') r.game.ping(c.pid, msg.x, msg.z)
  }
  function publish(r, force = false) {
    const game = r.game,
      key = game.loot.length + '-' + game.nextLoot + '-' + (game.lootRevision || 0)
    for (const c of r.members) {
      if (c.room !== r || c.bufferedAmount > 150000) continue
      const pack = game.snapshot(c.sent, force || key !== c.loot)
      pack.pings = pack.pings.filter((p) => p.team === game.players[c.pid].team)
      pack.events = pack.events.filter((e) => e.type !== 'info' || e.who === c.pid)
      send(c, { type: 'state', data: pack })
      c.sent = game.sequence
      c.loot = key
    }
  }
  ws.on('connection', (c, req) => {
    if (ws.clients.size > 112) return c.close(1013)
    if (req.headers.origin && req.headers.origin !== 'null') {
      try {
        if (new URL(req.headers.origin).host !== req.headers.host) return c.close(1008)
      } catch {
        return c.close(1008)
      }
    }
    c.count = 0
    c.live = true
    c.on('error', () => leave(c))
    c.on('close', () => leave(c))
    c.on('pong', () => (c.live = true))
    c.on('message', (raw, binary) => {
      if (binary || ++c.count > 110) return c.close(1008)
      let msg
      try {
        msg = JSON.parse(raw.toString())
      } catch {
        return c.close(1007)
      }
      onMessage(c, msg)
    })
  })
  let frame = 0
  const timer = setInterval(() => {
    frame++
    if (frame % 30 === 0)
      for (const c of ws.clients) {
        c.count = 0
        if (frame % 450 === 0) {
          if (!c.live) c.terminate()
          else {
            c.live = false
            c.ping()
          }
        }
      }
    for (const r of rooms.values()) {
      if (Date.now() - r.created > (hosted ? (r.game ? 295000 : 65000) : 1200000)) {
        rooms.delete(r.code)
        r.members.forEach((m) => {
          if (m.room === r) m.close(1000, 'Room expired')
        })
        continue
      }
      if (!r.game || r.done) continue
      r.game.tick()
      if (frame % 2 === 0 || r.game.phase === 'end') publish(r)
      if (r.game.phase === 'end') r.done = true
    }
  }, STEP * 1000)
  timer.unref()
  server.on('close', () => {
    clearInterval(timer)
    ws.close()
  })
  return server
}
