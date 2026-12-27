import { angle, clamp, distance, heading, height, TAU, weapons } from './world.js'
import { promptFor } from './match.js'
import { bearing, colors } from './map.js'
const el = (id) => document.getElementById(id)
const hud = el('hud'),
  c = hud.getContext('2d')
const night = '#041728b8',
  ice = '#7fe8ff',
  orange = '#ffb243'
const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const label = (msg, x, y, size = 16, col = '#fff', align = 'center') => {
  c.textAlign = align
  c.fillStyle = col
  c.font = '700 ' + size + 'px Barlow, sans-serif'
  c.strokeStyle = '#051424ae'
  c.lineWidth = 3
  c.lineJoin = 'round'
  c.strokeText(msg, x, y)
  c.fillText(msg, x, y)
}
function card(x, y, w, h, col = night) {
  c.fillStyle = col
  c.beginPath()
  c.roundRect(x, y, w, h, 4)
  c.fill()
}
const put = (e, value) => {
  if (e.textContent !== String(value)) e.textContent = value
}
export function resizeHud() {
  const r = Math.min(2, devicePixelRatio)
  hud.width = innerWidth * r
  hud.height = innerHeight * r
  c.setTransform(r, 0, 0, r, 0, 0)
}
const items = [...document.querySelectorAll('.items b')]
const gun = el('weapon')
const weaponName = gun.querySelector('span'),
  ammo = gun.querySelector('strong'),
  stock = gun.querySelector('small')
export function drawHud(view, s, me, p, yaw, ads, mobile, fx) {
  const w = innerWidth,
    h = innerHeight,
    cx = w / 2,
    cy = h / 2,
    portrait = w < h,
    tiny = h < 550
  c.clearRect(0, 0, w, h)
  const z = s.zone,
    unsafe = distance(p, z) > z.r
  if (p.hit > 0 || unsafe) {
    const v = c.createRadialGradient(cx, cy, Math.min(cx, cy) * 0.55, cx, cy, Math.max(cx, cy) * 1.12)
    v.addColorStop(0, '#071d3200')
    v.addColorStop(1, p.hit > 0 ? '#ed2516b5' : '#286dd3a3')
    c.fillStyle = v
    c.fillRect(0, 0, w, h)
  }
  const deg = bearing(yaw),
    nw = portrait ? 106 : tiny ? 186 : 286,
    cy0 = tiny ? 9 : 16
  card(cx - nw / 2, cy0, nw, 29)
  for (let i = -75; i <= 75; i++) {
    const a = (deg + i + 360) % 360
    if (a % 15 !== 0 || Math.abs(i) * 2.22 > nw / 2 - 10 || Math.abs(i) < 14) continue
    label(a % 45 === 0 ? names[a / 45] : '·', cx + i * 2.22, cy0 + 20, 16, '#dceaf4')
  }
  label(deg + '°', cx, cy0 + 21, 19, orange)
  if (p.y > 2) label('GLIDING  /  ' + Math.ceil(p.y) + ' M', cx, cy0 + 53, 19)
  else {
    const target = unsafe ? z : z.next
    const diff = angle(heading(p, target) - yaw)
    const arrow = unsafe ? (Math.abs(diff) < 0.45 ? '↑ ' : diff > 0 ? '→ ' : '← ') : ''
    const zoneMsg = unsafe
      ? arrow + 'RETURN  ' + Math.ceil(distance(p, z) - z.r) + ' m'
      : z.closing
        ? 'ZONE CLOSING  ' + z.left + 's'
        : 'ZONE  ' + z.stage + '   /   ' + z.left + 's'
    label(zoneMsg, cx, cy0 + 49, tiny ? 15 : 17, unsafe ? '#ffb379' : ice)
  }
  const rx = w - 70,
    sy = portrait ? 14 : tiny ? 10 : 16
  card(rx - 100, sy, 100, 33)
  label(s.players.filter((q) => q.alive).length + ' LEFT', rx - 72, sy + 22, 16)
  label(p.kills + ' K', rx - 21, sy + 22, 16, orange)
  const mm = el('mini'),
    mx = mm.offsetLeft,
    my = mm.offsetTop + mm.offsetHeight + 7
  let row = 0
  for (const q of s.players)
    if (q.team === p.team && q.id !== me) {
      const tw = tiny ? 85 : 112,
        ty = my + row++ * (tiny ? 18 : 24),
        color = colors[q.id % 4]
      card(mx, ty, tw, tiny ? 16 : 22)
      label(
        q.name.slice(0, 12),
        mx + 5,
        ty + (tiny ? 12 : 16),
        tiny ? 13 : 16,
        q.alive ? color : '#a1abb4',
        'left',
      )
      if (q.alive)
        ((c.fillStyle = q.down ? '#ff6754' : color),
          c.fillRect(mx, ty + (tiny ? 14 : 20), tw * clamp(q.hp / 100, 0, 1), 2))
      if (q.alive && q !== p) {
        const screen = view.project(q.x, q.y + height(q) + 0.38, q.z)
        if (screen)
          label(
            (q.down ? '✚ ' : '') + q.name + '  ' + Math.round(distance(q, p)) + 'm',
            screen[0],
            screen[1],
            15,
            color,
          )
      }
    }
  for (const ping of s.pings) {
    if (ping.team !== p.team) continue
    const a = view.project(ping.x, 2.8, ping.z)
    if (a) label('◆ ' + Math.round(distance(p, ping)) + 'm', a[0], a[1], 19, '#ff8d68')
  }
  const now = performance.now()
  fx.feed = fx.feed.filter((e) => e.exp > now)
  if (!portrait)
    fx.feed
      .slice(-3)
      .forEach((e, i) =>
        label(e.text, w - 16, (mobile ? 123 : 78) + 20 * i, 15, e.mine ? orange : '#f3f7fd', 'right'),
      )
  fx.damage = fx.damage.filter((e) => e.exp > now)
  fx.damage.forEach((e) => {
    const a = view.project(e.x, e.y, e.z)
    if (a) label(e.n, a[0], a[1] - 38 + (e.exp - now) * 0.045, 23, orange)
  })
  if (p.y <= 2 && !p.ride && !p.down) {
    c.save()
    c.translate(cx, cy)
    const hit = fx.mark > now
    if (hit) c.rotate(Math.PI / 4)
    for (let i = 0; i < 4; i++) {
      c.fillStyle = '#06162590'
      c.fillRect(6, -2, 12, 4)
      c.fillStyle = hit ? '#ff7938' : 'white'
      c.fillRect(6, -1, 11, 2)
      c.rotate(Math.PI / 2)
    }
    c.fillStyle = ads ? '#ef2e23' : 'white'
    c.fillRect(-1.7, -1.7, 3.4, 3.4)
    c.restore()
  }
  const width = portrait ? w * 0.54 : tiny ? w * 0.28 : Math.min(330, w * 0.3)
  const y = h - (portrait && mobile ? 85 : tiny && mobile ? 58 : tiny ? 25 : 44),
    x = cx - width / 2
  card(x - 6, y - 6, width + 12, 31)
  c.fillStyle = '#7593ac66'
  c.fillRect(x, y, width, 4)
  c.fillRect(x, y + 9, width, 9)
  c.fillStyle = ice
  c.fillRect(x, y, (width * p.armor) / 100, 4)
  c.fillStyle = p.down || p.hp < 26 ? '#ff6354' : '#66edcb'
  c.fillRect(x, y + 9, width * clamp(p.hp / 100, 0, 1), 9)
  label('HP ' + Math.ceil(p.hp), x, y - 9, 16, 'white', 'left')
  label('ARMOR ' + Math.ceil(p.armor), x + width, y - 9, 15, ice, 'right')
  if (p.down)
    label('DOWN  /  ' + Math.ceil(p.bleed) + 's  •  Stay near your squad', cx, y - 31, 18, '#ffd598')
  else if (p.task) label(p.task.type + '  ' + p.task.left.toFixed(1) + 's', cx, cy + 47, 19, orange)
  else if (p.ride) label('DRIVING', cx, y - 31, 18, orange)
  else if (p.stance) label(p.stance === 2 ? 'PRONE' : 'CROUCHED', cx, y - 9, 13)
  if (!s.players[me].alive) label('SPECTATING  /  ' + p.name, cx, cy0 + 79, 18, orange)
  const active = s.players[me].alive
  el('combat').hidden = !active
  el('spectate').hidden = active
  const hint = active && !p.down && p.y <= 2 ? promptFor(s, p) : null
  el('use').hidden = !hint
  if (hint) put(el('use'), (mobile ? '' : 'F   ') + hint.text)
  const weapon = p.guns[p.slot]
  put(weaponName, weapons[weapon.k].name)
  put(ammo, weapon.mag)
  put(stock, '/ ' + weapon.spare)
  ;[p.meds, p.frags, p.shields].forEach((n, i) => put(items[i], n))
  el('scope').classList.toggle('active', ads)
  el('crouch').classList.toggle('active', p.stance === 1)
  el('prone').classList.toggle('active', p.stance === 2)
}
