import { bridges, flightAt } from './mapGenerator.js'
import { TAU, rng, angle } from './world.js'
const S = 3,
  R = 450
export const colors = ['#ffaf2c', '#58e3f4', '#e9a3ff', '#99ff72']
const circle = (ctx, x, z, r, fill, stroke, width = 2) => {
  ctx.beginPath()
  ctx.arc(x, z, r, 0, TAU)
  if (fill) {
    ctx.fillStyle = fill
    ctx.fill()
  }
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = width
    ctx.stroke()
  }
}
const px = (x) => R + x * S
export function mapArt(world) {
  const b = document.createElement('canvas')
  b.width = b.height = 900
  const c = b.getContext('2d'),
    { theme: t, index } = world,
    rand = rng(t.seed)
  const sea = c.createRadialGradient(450, 450, 235, 450, 450, 605)
  sea.addColorStop(0, t.sea)
  sea.addColorStop(1, '#0a314e')
  c.fillStyle = sea
  c.fillRect(0, 0, 900, 900)
  c.save()
  c.beginPath()
  for (let j = 0; j < 120; j++) {
    const a = (TAU * j) / 120,
      d = 400 + 21 * Math.cos(a * 6 + index) + 22 * Math.sin(a * 9 + t.seed) + rand() * 27
    c.lineTo(450 + d * Math.cos(a), 450 + d * Math.sin(a))
  }
  c.closePath()
  for (const [size, color] of [
    [63, '#79faef22'],
    [25, '#c5fff638'],
    [8, '#faffffa6'],
  ]) {
    c.strokeStyle = color
    c.lineWidth = size
    c.stroke()
  }
  c.clip()
  c.fillStyle = t.sand
  c.fillRect(0, 0, 900, 900)
  c.strokeStyle = '#f0e1ba'
  c.lineWidth = 22
  c.stroke()
  c.fillStyle = t.land
  c.fill()
  for (let i = 0; i < 640; i++) {
    const x = rand() * 900,
      y = rand() * 900,
      r = rand() * 57
    c.fillStyle = rand() > 0.38 ? '#0a2b3b14' : '#fffcd323'
    c.beginPath()
    for (let k = 0; k < 7; k++) {
      const a = (k * TAU) / 7
      c.lineTo(x + Math.sin(a) * r * (0.71 + rand() * 0.51), y + Math.cos(a) * r)
    }
    c.closePath()
    c.fill()
  }
  for (const [p, q] of world.roads) {
    c.beginPath()
    c.moveTo(px(p.x), px(p.z))
    c.lineTo(px(q.x), px(q.z))
    c.strokeStyle = '#354d55a6'
    c.lineWidth = 15
    c.stroke()
    c.strokeStyle = '#ebdcba'
    c.lineWidth = 10
    c.stroke()
  }
  if (world.index === 2) {
    c.fillStyle = world.theme.sea
    c.fillRect(px(-8), 0, 48, 900)
    c.fillStyle = '#edbc72'
    for (const z of bridges) c.fillRect(px(-10), px(z - 5), 60, 30)
  }
  for (const b of world.blocks) {
    if (b.type === 'tree') circle(c, px(b.x), px(b.z), 7 + rand() * 8, t.foliage + 'b4')
    if (b.type === 'rock') circle(c, px(b.x), px(b.z), b.w * 1.9, '#1b293570')
    if (b.type === 'cargo' || b.type === 'box') {
      c.fillStyle = '#534332'
      c.fillRect(px(b.x - b.w / 2), px(b.z - b.d / 2), b.w * S, b.d * S)
    }
  }
  for (const b of world.buildings) {
    const x = px(b.x - b.w / 2),
      y = px(b.z - b.d / 2)
    c.fillStyle = '#243142'
    c.fillRect(x - 2, y - 2, b.w * S + 7, b.d * S + 7)
    c.fillStyle = t.roof
    c.fillRect(x, y, b.w * S, b.d * S)
    c.fillStyle = '#fffe'
    c.fillRect(x, y, b.w * S, 3)
  }
  c.restore()
  c.strokeStyle = '#fbffff32'
  c.lineWidth = 1.5
  for (let a = 0; a <= 900; a += 90) {
    c.beginPath()
    c.moveTo(a, 0)
    c.lineTo(a, 900)
    c.moveTo(0, a)
    c.lineTo(900, a)
    c.stroke()
  }
  return b
}
function mark(c, q, me, mini) {
  const x = px(q.x),
    z = px(q.z),
    color = colors[q.id % 4]
  circle(c, x, z, mini ? 11 : 19, color, '#091627', mini ? 3 : 4)
  if (!mini || q.id !== me) {
    c.fillStyle = '#071e32'
    c.font = mini ? 'bold 19px Arial' : 'bold 25px Arial'
    c.textAlign = 'center'
    c.fillText(q.id === me ? '★' : (q.id % 4) + 1, x, z + (mini ? 6 : 9))
  }
  if (mini && q.id === me) {
    c.save()
    c.translate(x, z)
    c.rotate(q.yaw)
    c.fillStyle = '#fff'
    c.beginPath()
    c.moveTo(-8, -14)
    c.lineTo(0, -26)
    c.lineTo(8, -14)
    c.closePath()
    c.fill()
    c.restore()
  }
}
function paint(c, s, p, mini) {
  if (s.phase === 'play') {
    const a = s.zone,
      b = a.next
    c.fillStyle = '#4054a672'
    c.beginPath()
    c.rect(-200, -200, 1300, 1300)
    c.arc(px(a.x), px(a.z), a.r * S, 0, TAU, true)
    c.fill('evenodd')
    circle(c, px(a.x), px(a.z), a.r * S, null, a.closing ? '#ff6565' : '#75eaff', mini ? 3 : 6)
    c.setLineDash([10, 7])
    circle(c, px(b.x), px(b.z), b.r * S, null, '#fff', mini ? 2 : 4)
    c.setLineDash([])
    for (const car of s.cars)
      if (car.driver < 0) {
        const x = px(car.x),
          z = px(car.z)
        c.fillStyle = '#071a2a'
        c.fillRect(x - 6, z - 9, 12, 18)
        c.fillStyle = '#ffc552'
        c.fillRect(x - 4, z - 5, 8, 8)
      }
  }
  if (!s.quick && s.time < 16) {
    const plane = flightAt(s.time)
    c.save()
    c.strokeStyle = '#ff7a14'
    c.setLineDash([23, 12])
    c.lineWidth = mini ? 10 : 5
    c.beginPath()
    c.moveTo(px(-122), px(-24))
    c.lineTo(px(122), px(24))
    c.stroke()
    c.translate(px(plane.x), px(plane.z))
    c.rotate(0.194)
    c.fillStyle = '#fff'
    c.fillRect(-26, -4, 56, 8)
    c.fillRect(-2, -27, 9, 54)
    c.fillRect(-23, -12, 5, 24)
    c.restore()
  }
  for (const m of s.pings)
    if (m.team === p.team) {
      circle(c, px(m.x), px(m.z), mini ? 7 : 13, '#ff4955', '#fff', 3)
    }
  const team = s.players.filter((q) => q.team === p.team && q.alive && q !== p && q.flight !== 'aboard')
  for (const q of team) mark(c, q, p.id, mini)
  if (p.flight !== 'aboard') mark(c, p, p.id, mini)
}
export function tactical(canvas, art, world, state, p) {
  const c = canvas.getContext('2d')
  c.drawImage(art, 0, 0)
  c.textAlign = 'center'
  c.lineJoin = 'round'
  for (const site of world.sites) {
    const x = px(site.x),
      y = px(site.z) - 20
    c.font = '700 36px Barlow, sans-serif'
    c.strokeStyle = '#0a1e2ed9'
    c.lineWidth = 9
    c.strokeText(site.name, x, y)
    c.fillStyle = '#fff'
    c.fillText(site.name, x, y)
  }
  features(c, world)
  paint(c, state, p, false)
  c.fillStyle = 'white'
  c.font = 'bold 33px Barlow, sans-serif'
  c.fillText('N', 450, 36)
}
function features(c, world) {
  for (const s of world.shops) {
    c.fillStyle = '#ffc22b'
    c.fillRect(px(s.x) - 7, px(s.z) - 7, 14, 14)
    c.strokeStyle = '#281604'
    c.lineWidth = 2
    c.strokeRect(px(s.x) - 7, px(s.z) - 7, 14, 14)
  }
  for (const s of world.pads) circle(c, px(s.x), px(s.z), 7, '#2aeaff', '#031423', 2)
}
export function miniature(canvas, art, state, p, yaw, world, fx) {
  const c = canvas.getContext('2d')
  c.fillStyle = '#133047'
  c.fillRect(0, 0, 320, 320)
  c.save()
  const wide = p.flight === 'aboard'
  if (wide) c.scale(320 / 900, 320 / 900)
  else c.translate(160 - px(p.x), 160 - px(p.z))
  c.drawImage(art, 0, 0)
  c.beginPath()
  c.moveTo(px(p.x), px(p.z))
  c.arc(px(p.x), px(p.z), 145, yaw - Math.PI / 2 - 0.58, yaw - Math.PI / 2 + 0.58)
  c.closePath()
  c.fillStyle = '#fff4'
  c.fill()
  features(c, world)
  c.textAlign = 'center'
  c.fillStyle = 'white'
  c.strokeStyle = '#061825dd'
  c.lineWidth = wide ? 12 : 5
  c.lineJoin = 'round'
  c.font = 'bold ' + (wide ? 47 : 27) + 'px Barlow,sans-serif'
  for (const site of world.sites) {
    const x = px(site.x),
      y = px(site.z) - (wide ? 26 : 32)
    c.strokeText(site.name, x, y)
    c.fillText(site.name, x, y)
  }
  paint(c, state, p, true)
  for (const ping of fx.radar)
    if (ping.exp > performance.now()) circle(c, px(ping.x), px(ping.z), 9, '#ff3029', '#fff', 2)
  c.restore()
  c.textAlign = 'center'
  c.fillStyle = 'white'
  c.font = 'bold 28px Barlow,sans-serif'
  c.fillText('N', 160, 32)
}
export function bearing(yaw) {
  return Math.round(((angle(yaw) / TAU) * 360 + 360) % 360) % 360
}
