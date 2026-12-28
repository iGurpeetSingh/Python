import { pilots } from './skills.js'
import { inShop } from './loot.js'
import { sight } from './combat.js'
import { elevation } from './mapGenerator.js'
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
const slots = [...el('slots').querySelectorAll('button')]
const counts = ['heal', 'frag', 'shield'].map((id) => el(id).querySelector('b'))
const skill = el('skill')
const cooldown = skill.querySelector('b')
const ammo = el('reload').querySelector('strong')
function progress(cx, cy, f) {
  c.beginPath()
  c.arc(cx, cy, 30, -Math.PI / 2, -Math.PI / 2 + TAU * f)
  c.strokeStyle = '#9bffbb'
  c.lineWidth = 4
  c.stroke()
}
function scope(w, h, x, y) {
  const r = h * 0.465
  c.beginPath()
  c.rect(0, 0, w, h)
  c.arc(x, y, r, 0, TAU, true)
  c.fillStyle = '#010915ec'
  c.fill('evenodd')
  c.beginPath()
  c.arc(x, y, r, 0, TAU)
  c.strokeStyle = '#040b16'
  c.lineWidth = 8
  c.stroke()
  c.fillStyle = '#040b16'
  for (const s of [-1, 1]) {
    c.fillRect(x + 14 * s, y - 1, s * (r - 14), 2)
    c.fillRect(x - 1, y + 14 * s, 2, s * (r - 14))
    for (let i = 1; i < 8; i++) c.fillRect(x - 6, y + (i * r * s) / 9, 12, 1)
  }
  label('8×', x + r * 0.61, y + r * 0.43, 17)
}
export function drawHud(view, s, me, p, yaw, ads, mobile, fx, assist) {
  const w = innerWidth,
    h = innerHeight,
    cx = w / 2,
    cy = h / 2,
    portrait = w < h,
    tiny = h < 550
  c.clearRect(0, 0, w, h)
  const gun = p.guns[p.slot],
    def = weapons[gun.k]
  if (ads && gun.k === 3) scope(w, h, cx, cy)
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
  if (p.flight)
    label(
      p.flight === 'aboard'
        ? 'EJECT IN  ' + Math.ceil(s.left) + 's'
        : p.flight.toUpperCase() + '  /  ' + Math.ceil(p.y) + ' M',
      cx,
      cy0 + 49,
      tiny ? 15 : 19,
    )
  else if (s.buyTime > 0)
    label('BUY TIME  /  ' + Math.ceil(s.buyTime) + 's', cx, cy0 + 49, tiny ? 15 : 19, orange)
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
  const rx = el('pause').offsetLeft - 7,
    sy = el('pause').offsetTop
  card(rx - 100, sy, 100, 33)
  label(s.players.filter((q) => q.alive).length + ' LEFT', rx - 72, sy + 22, 16)
  label(p.kills + ' K', rx - 21, sy + 22, 16, orange)
  const mm = el('mini'),
    mx = mm.offsetLeft,
    my = mm.offsetTop + mm.offsetHeight + 7
  let row = 0
  for (const q of s.players)
    if (q.team === p.team && q.id !== me) {
      const tw = tiny ? 76 : 100,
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
          c.fillRect(mx, ty + (tiny ? 14 : 20), tw * clamp(q.hp / 200, 0, 1), 2))
      if (q.alive && q !== p && q.flight !== 'aboard') {
        const screen = view.project(q.x, q.base + q.y + height(q) + 0.38, q.z)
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
  if (!p.flight && !ads) {
    for (const point of view.world.shops) {
      const d = distance(p, point)
      if (d > 4 && d <= 22) {
        const a = view.project(point.x, elevation(view.world.index, point.x, point.z) + 2.5, point.z)
        if (a) label('SHOP  ' + Math.round(d) + 'm', a[0], a[1], tiny ? 12 : 15, '#ffdf62')
      }
    }
  }
  for (const ping of s.pings) {
    if (ping.team !== p.team) continue
    const a = view.project(ping.x, 2.8 + elevation(view.world.index, ping.x, ping.z), ping.z)
    if (a) label('◆ ' + Math.round(distance(p, ping)) + 'm', a[0], a[1], 19, '#ff8d68')
  }
  const now = performance.now()
  fx.feed = fx.feed.filter((e) => e.exp > now)
  fx.feed
    .slice(tiny ? -1 : -2)
    .forEach((e, i) => label(e.text, cx, cy0 + 68 + 19 * i, tiny ? 13 : 15, e.mine ? orange : '#f3f7fd'))
  for (const e of fx.damage)
    if (e.exp > now) {
      const a = view.project(e.x, e.y, e.z)
      if (a)
        label(
          e.n,
          a[0] + e.drift,
          a[1] - 46 + (e.exp - now) * 0.055,
          e.head ? 31 : 23,
          e.head ? '#ff3330' : '#ffe340',
        )
    }
  if (!p.flight && !p.ride && !p.down) {
    const locked =
      !def.melee &&
      sight(s, view.world, s.blocks || view.world.blocks.concat(s.walls), p, view.aim, def.range, assist)
        .victim
    c.save()
    c.translate(cx, cy)
    const hit = fx.mark > now
    if (hit) c.rotate(Math.PI / 4)
    for (let i = 0; i < 4; i++) {
      c.fillStyle = '#06162590'
      c.fillRect(6, -2, 12, 4)
      c.fillStyle = locked ? '#ff2424' : hit ? '#ff7938' : 'white'
      c.fillRect(6, -1, 11, 2)
      c.rotate(Math.PI / 2)
    }
    c.fillStyle = locked || ads ? '#ff1919' : 'white'
    c.fillRect(-1.7, -1.7, 3.4, 3.4)
    c.restore()
  }
  const width = Math.min(325, w * 0.272)
  const y = h - (tiny ? 30 : 46) - Math.max(0, parseFloat(getComputedStyle(el('game')).paddingBottom) || 0),
    x = cx - width / 2
  card(x - 6, y - 5, width + 12, 27)
  c.fillStyle = '#7593ac66'
  c.fillRect(x, y, width, 4)
  c.fillRect(x, y + 8, width, 9)
  c.fillStyle = '#ffbc44'
  c.fillRect(x, y, (width * p.ep) / 100, 4)
  c.fillStyle = p.down || p.hp < 50 ? '#ff6354' : '#66edcb'
  c.fillRect(x, y + 8, width * clamp(p.hp / 200, 0, 1), 9)
  label('HP ' + Math.ceil(p.hp), x, y - 9, tiny ? 13 : 16, 'white', 'left')
  if (width > 171) label('EP ' + Math.floor(p.ep), cx - 10, y - 9, tiny ? 12 : 15, orange)
  // A shaped vest and helmet remain distinguishable on narrow phones.
  const gearY = y - 14
  c.save()
  c.translate(x + width - 51, gearY)
  c.beginPath()
  c.moveTo(-8, -6)
  c.lineTo(-3, -7)
  c.lineTo(0, -3)
  c.lineTo(3, -7)
  c.lineTo(8, -6)
  c.lineTo(6, 0)
  c.lineTo(6, 6)
  c.lineTo(-6, 6)
  c.lineTo(-6, 0)
  c.closePath()
  c.fillStyle = ice
  c.strokeStyle = '#08233b'
  c.lineWidth = 2
  c.stroke()
  c.fill()
  c.beginPath()
  c.arc(31, 0, 7, Math.PI, TAU)
  c.lineTo(39, 2)
  c.lineTo(28, 2)
  c.lineTo(28, 6)
  c.lineTo(24, 6)
  c.closePath()
  c.stroke()
  c.fill()
  label(p.vest, 10, 5, 14)
  label(p.helmet, 47, 5, 14)
  c.restore()
  if (p.down)
    label('DOWN  /  ' + Math.ceil(p.bleed) + 's  •  Stay near your squad', cx, y - 31, 18, '#ffd598')
  else if (p.task) {
    progress(cx, cy, 1 - p.task.left / p.task.total)
    label(p.task.type + '  ' + p.task.left.toFixed(1) + 's', cx, cy + 50, 17, orange)
  } else if (p.ride) label('DRIVING', cx, y - 31, 18, orange)
  else if (p.stance) label(p.stance === 2 ? 'PRONE' : 'CROUCHED', cx, y - 27, 13)
  if (!s.players[me].alive) label('SPECTATING  /  ' + p.name, cx, cy0 + 79, 18, orange)
  const active = s.players[me].alive
  el('combat').hidden = !active
  el('spectate').hidden = active
  const hint = active ? promptFor(s, p, view.world) : null
  const canShop = active && inShop(s, p, view.world)
  const combat = el('combat')
  if (combat.dataset.flight !== p.flight) combat.dataset.flight = p.flight
  el('use').hidden = !hint
  if (hint) put(el('use'), (mobile ? '' : 'F  ') + hint.text)
  el('shop').hidden = !canShop
  if (canShop) put(el('shop'), (mobile ? '' : 'E  ') + 'SHOP  •  ' + p.cash)
  const eject = el('eject')
  eject.hidden = !['aboard', 'dive'].includes(p.flight)
  if (!eject.hidden)
    put(eject, (mobile ? '' : 'SPACE  /  ') + (p.flight === 'aboard' ? 'JUMP' : 'OPEN CHUTE'))
  p.guns.forEach((g, i) => {
    put(slots[i], (mobile ? '' : i + 1 + '  ') + weapons[g.k].name)
    slots[i].classList.toggle('active', p.slot === i)
  })
  put(ammo, def.melee ? 'MELEE' : gun.mag + ' / ' + gun.spare)
  ;[p.meds, p.frags, p.shields].forEach((n, i) => put(counts[i], n))
  const pilot = pilots[p.hero],
    dash = p.hero === 4
  if (skill.title !== pilot.skill) skill.title = pilot.skill
  skill.classList.toggle('active', p.active > 0)
  skill.style.setProperty('--cool', Math.round((p.cool / (pilot.cool || 1)) * 360) + 'deg')
  put(
    cooldown,
    !pilot.cool
      ? 'ON'
      : dash
        ? p.charges + '×' + (p.cool ? ' ' + Math.ceil(p.cool) : '')
        : p.active > 0
          ? Math.ceil(p.active) + 's'
          : p.cool
            ? Math.ceil(p.cool)
            : '',
  )
  el('scope').classList.toggle('active', ads)
  el('crouch').classList.toggle('active', p.stance === 1)
  el('prone').classList.toggle('active', p.stance === 2)
}
