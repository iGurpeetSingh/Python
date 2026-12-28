import { voice } from './voice.js'
import { height, heading } from './world.js'
import { Lobby, showHero, bindLobby } from './lobby.js'
import { audioManager } from './audioManager.js'
import { mapping, orientationGuard, requestLandscape, stickAxis } from './playerController.js'
import { weapons, price, stock, lootName, loadouts } from './weapons.js'
import { pilotId } from './skills.js'
import { inShop } from './loot.js'
import { distance } from './world.js'
import {
  Mic,
  Backpack,
  Smartphone,
  Zap,
  LockKeyhole,
  createElement,
  Volume2,
  VolumeX,
  Pencil,
  Gamepad2,
  Settings,
  Maximize,
  ChevronRight,
  UserRound,
  UsersRound,
  Users,
  Play,
  Pause,
  ChevronsUp,
  Crosshair,
  Scan,
  RotateCw,
  BriefcaseMedical,
  Bomb,
  BrickWall,
  ArrowLeftRight,
  X,
  Check,
  Copy,
} from 'lucide'
import { buildWorld, islands, clamp, angle } from './world.js'
import { Match, STEP, cleanName } from './match.js'
import { mapArt, miniature, tactical } from './map.js'
import { drawHud, resizeHud } from './hudControls.js'
import { View } from './graphics.js'
const $ = (id) => document.getElementById(id)
const icons = {
  mic: Mic,
  lock: LockKeyhole,
  bag: Backpack,
  phone: Smartphone,
  skill: Zap,
  sound: Volume2,
  mute: VolumeX,
  pencil: Pencil,
  pad: Gamepad2,
  gear: Settings,
  expand: Maximize,
  right: ChevronRight,
  solo: UserRound,
  duo: UsersRound,
  squad: Users,
  play: Play,
  users: UsersRound,
  pause: Pause,
  fast: ChevronsUp,
  crosshair: Crosshair,
  aim: Scan,
  reload: RotateCw,
  med: BriefcaseMedical,
  bomb: Bomb,
  wall: BrickWall,
  swap: ArrowLeftRight,
  close: X,
  check: Check,
  copy: Copy,
}
const icon = (key) => createElement(icons[key])
function renderIcons() {
  document.querySelectorAll('i[data-icon]').forEach((el) => el.replaceWith(icon(el.dataset.icon)))
}
const modes = { 1: 'Solo', 2: 'Duo', 4: 'Squad' }
const preferTouch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1
let opts = {
  name: 'Rookie',
  hero: 0,
  gun: 0,
  quick: false,
  hudSize: 100,
  hudAlpha: 94,
  map: 0,
  size: 1,
  volume: true,
  sensitivity: 100,
  quality: preferTouch ? 0.81 : 1,
  touch: preferTouch,
  assist: true,
}
try {
  const prev = JSON.parse(localStorage.getItem('skybreak.pilot'))
  if (prev) Object.assign(opts, prev)
} catch {}
function save() {
  try {
    localStorage.setItem('skybreak.pilot', JSON.stringify(opts))
  } catch {}
}
let timeout
function toast(text, ms = 2050) {
  $('toast').textContent = text
  $('toast').hidden = false
  clearTimeout(timeout)
  timeout = setTimeout(() => ($('toast').hidden = true), ms)
}
opts.hero = pilotId(opts.hero)
if (!loadouts.includes(opts.gun)) opts.gun = 0
if (![1, 2, 4].includes(opts.size) || opts.quick) opts.size = 4
if (![0, 1, 2].includes(opts.map)) opts.map = 0
if (preferTouch) opts.touch = true
const { effect, enableAudio } = audioManager(opts)
let lobby,
  blocked = () => false
const firing = new Set()
const worlds = islands.map((_, i) => buildWorld(i)),
  maps = worlds.map(mapArt)
let view,
  world,
  game = null,
  state = null,
  room = null,
  socket = null,
  net = false,
  me = 0,
  watch = 0,
  screen = 'home',
  dialog = '',
  fx
let sent = 0,
  acc = 0,
  last = performance.now(),
  yaw = 0,
  pitch = 0,
  ads = false,
  run = false,
  held = false,
  mx = 0,
  mz = 0
let look = null,
  moving = null,
  shooting = null,
  drag = null,
  actions = [],
  keys = new Set(),
  prevPhase = '',
  frame = 0,
  lastSend = 0
const mobile = () => opts.touch
function sync() {
  showHero(opts)
  $('game').style.setProperty('--hudSize', opts.hudSize / 100)
  $('game').style.setProperty('--hudAlpha', opts.hudAlpha / 100)
  $('speaker').replaceChildren(icon(opts.volume ? 'sound' : 'mute'))
  comms.mute()
  $('callsign').textContent = opts.name
  $('mapName').textContent = islands[opts.map].name
  $('mapThumb').getContext('2d').drawImage(maps[opts.map], 267, 295, 360, 216, 0, 0, 300, 180)
  document.querySelectorAll('[data-size]').forEach((b) => {
    const on = +b.dataset.size === opts.size
    b.classList.toggle('active', on)
    b.setAttribute('aria-pressed', on)
  })
  $('sound').replaceChildren(icon(opts.volume ? 'sound' : 'mute'))
  $('matchInfo').textContent = opts.quick
    ? '4 vs 4   •   10s buy phase'
    : '28 players   •   ' +
      (opts.size === 1 ? 'Solo vs bots' : opts.size === 2 ? 'You + 1 AI teammate' : 'You + 3 AI teammates')
  document.body.classList.toggle('mobile', mobile())
  if (view && view.quality !== opts.quality) {
    view.quality = opts.quality
    view.resize()
  }
  save()
}
function sprint(on) {
  const b = $('sprint')
  if (b.classList.contains('active') === on) return
  b.classList.toggle('active', on)
  b.replaceChildren(icon(on ? 'lock' : 'fast'))
}
function reset() {
  firing.clear()
  held = ads = run = false
  mx = mz = 0
  keys.clear()
  actions = []
  look = moving = shooting = drag = null
  $('stick').firstElementChild.style.transform = ''
  sprint(false)
}
function unlock() {
  if (document.pointerLockElement) document.exitPointerLock()
}
async function lock(force = false) {
  if (
    !mobile() &&
    screen === 'play' &&
    !dialog &&
    !document.pointerLockElement &&
    !blocked() &&
    (force || state?.players[me].flight !== 'aboard') &&
    !state?.buyTime
  ) {
    try {
      await $('world').requestPointerLock()
    } catch {}
  }
}
function modal(title, content, kind = 'normal', wide = false, closable = true) {
  dialog = kind
  $('panel').classList.remove('win')
  reset()
  unlock()
  $('overlay').hidden = false
  $('caption').textContent = title
  $('close').hidden = !closable
  $('panel').classList.toggle('wide', wide)
  $('content').innerHTML = content
  $('panel').scrollTop = 0
  renderIcons()
}
function closeModal() {
  if (dialog === 'result' || dialog === 'lost') {
    home()
    return
  }
  if (dialog === 'room' || dialog === 'connecting') disconnect()
  dialog = ''
  $('overlay').hidden = true
  if (screen === 'play') lock()
}
function editPilot() {
  modal(
    'Pilot name',
    '<input type="text" id="pilot" maxlength="14" aria-label="Pilot name" autocomplete="off"><button class="primary" id="save">Save</button>',
  )
  $('pilot').value = opts.name
  $('pilot').focus()
  $('pilot').select()
  $('save').onclick = () => {
    opts.name = cleanName($('pilot').value)
    sync()
    closeModal()
  }
  $('pilot').onkeydown = (e) => {
    if (e.key === 'Enter') $('save').click()
  }
}
function settings() {
  modal(
    'Settings',
    '<label>Sound effects<input type="checkbox" id="vol"></label><label>Camera sensitivity <span id="sense"></span></label><input type="range" min="35" max="185" id="speed" aria-label="Camera sensitivity"><label>Button size <span id="sizeValue"></span></label><input id="sizeRange" type="range" min="85" max="110" aria-label="Button size"><label>HUD opacity <span id="alphaValue"></span></label><input id="alphaRange" type="range" min="50" max="100" aria-label="HUD opacity"><label>Touch controls<input type="checkbox" id="touch"></label><label>Aim assist<input type="checkbox" id="assist"></label><label>Performance mode • lower resolution<input type="checkbox" id="quality"></label><label>Battery saver • 30 FPS<input type="checkbox" id="battery"></label><button id="save" class="primary">Done</button>',
  )
  for (const [id, key] of [
    ['vol', 'volume'],
    ['touch', 'touch'],
    ['assist', 'assist'],
  ]) {
    $(id).checked = opts[key]
    $(id).onchange = () => {
      opts[key] = $(id).checked
      sync()
    }
  }
  for (const [prefix, key] of [
    ['size', 'hudSize'],
    ['alpha', 'hudAlpha'],
  ]) {
    const slider = $(prefix + 'Range')
    slider.value = opts[key]
    slider.oninput = () => {
      opts[key] = +slider.value
      $(prefix + 'Value').textContent = slider.value + '%'
      sync()
    }
    slider.oninput()
  }
  $('touch').disabled = preferTouch
  if (screen === 'play') {
    $('content').insertAdjacentHTML(
      'beforeend',
      '<div class="pair"><button id="tips">Controls</button><button id="backHome">Exit to lobby</button></div>',
    )
    $('tips').onclick = help
    $('backHome').onclick = home
  }
  $('battery').checked = !!opts.battery
  $('battery').onchange = () => {
    opts.battery = $('battery').checked
    save()
  }
  $('quality').checked = opts.quality < 0.9
  $('quality').onchange = () => {
    opts.quality = $('quality').checked ? 0.73 : 1
    sync()
  }
  $('speed').value = opts.sensitivity
  $('speed').oninput = () => {
    opts.sensitivity = +$('speed').value
    $('sense').textContent = opts.sensitivity + '%'
    save()
  }
  $('speed').oninput()
  $('save').onclick = closeModal
}
function help() {
  const list = [
    ['Move', 'W A S D'],
    ['Look', 'Mouse / drag'],
    ['Fire', 'Left click'],
    ['Aim', 'Right click'],
    ['Eject / chute / jump', 'Space'],
    ['Sprint', 'Shift'],
    ['Crouch / prone', 'C / Z'],
    ['Switch gun', '1 / 2 / 3'],
    ['Reload', 'R'],
    ['Take / drive / revive', 'F'],
    ['Heal', '4'],
    ['Throw frag', 'X'],
    ['Gloo wall', 'G'],
    ['Pilot skill', 'Q'],
    ['Backpack / shop', 'B / E'],
    ['Map / ping', 'M + click'],
    ['Pause menu', 'Esc / P'],
    ['Spectate ally', 'N'],
  ]
  modal(
    'Field guide',
    '<p>Eject over an island, steer in flight and stay inside the safe zone. In Clash, buy gear before the round starts. The dashed line shows the next safe zone. The last team standing wins. BR starts closing at 02:00 and ends the final circle at 10:00. Select a rifle to mount a 4× scope from the side panel.</p><div class="keys">' +
      list.map(([a, b]) => '<div>' + a + '<kbd>' + b + '</kbd></div>').join('') +
      '</div><p><b>Touch</b> · Move with the left stick. Swipe on the right to look, hold the bullet to fire, tap the reticle to zoom, and tap a slot to switch. Drag fully up to run hands-free. Tap the stick to stop. Tap the map to mark a location. Move close to loot, a buggy or a downed teammate for the action button. Gold squares are shops. Blue dots are launch pads. V is vest and H is helmet.</p><button id="save" class="primary">Got it</button>',
    'guide',
    true,
  )
  $('save').onclick = closeModal
}
function chooseMap() {
  modal('Choose island', '<div id="maps"></div>', 'maps', true)
  for (const [i, theme] of islands.entries()) {
    const b = document.createElement('button')
    b.classList.toggle('active', opts.map === i)
    b.innerHTML = '<b>' + theme.name + '</b><small>' + theme.climate + '</small>'
    b.prepend(maps[i])
    if (i === opts.map) b.append(icon('check'))
    b.onclick = () => {
      opts.map = i
      sync()
      closeModal()
    }
    $('maps').append(b)
  }
}
function fullscreen() {
  if (document.fullscreenElement && !preferTouch) document.exitFullscreen().catch(() => {})
  else requestLandscape(preferTouch)
}
function inventory(shop = false) {
  if (!state || dialog || screen !== 'play' || blocked()) return
  const p = state.players[me]
  if (!p.alive || p.down || p.flight || p.ride) return
  if (shop && !inShop(state, p, world)) return toast('Move to a gold supply chest')
  const row = (a, name, label, disabled = false) =>
    '<button data-bag="' +
    a +
    '" ' +
    (disabled ? 'disabled' : '') +
    '>' +
    name +
    '<small>' +
    label +
    '</small></button>'
  const item = (i) => lootName(i)
  const shelf = shop
    ? stock.map((i) => row('buy:' + i, item(i), price(i) + ' CR', price(i) > p.cash)).join('')
    : p.guns.map((g, i) => row('drop:' + i, item(g.k), 'Drop slot ' + (i + 1), g.k === 4)).join('') +
      [
        [12, p.meds],
        [13, p.frags],
        [14, p.shields],
      ]
        .map(([i, n]) => row('drop:' + i, item(i) + ' ×' + n, 'Drop one', !n))
        .join('') +
      state.loot
        .filter((o) => distance(o, p) < 2.65)
        .flatMap((o) => o.contents || [o])
        .map((o) => row('take:' + o.id, item(o.kind) + (o.level ? ' Lv.' + o.level : ''), 'Pick up'))
        .join('')
  modal(
    (shop ? 'Supply chest' : 'Backpack') + '  /  ' + p.cash + ' CR',
    '<p>' +
      (shop
        ? 'Guns replace your selected weapon. Melee and pistol use slot 3.'
        : 'Vest Lv. ' + p.vest + '    •    Helmet Lv. ' + p.helmet + '    •    ' + Math.floor(p.ep) + ' EP') +
      '</p><div class="shelf">' +
      shelf +
      '</div>',
    shop ? 'shop' : 'bag',
    true,
  )
  document.querySelectorAll('[data-bag]').forEach(
    (b) =>
      (b.onclick = () => {
        closeModal()
        actions.push(b.dataset.bag)
      }),
  )
}
function pause() {
  if (screen !== 'play' || dialog || blocked()) return
  modal(
    net ? 'Match menu' : 'Paused',
    '<p>' +
      world.theme.name +
      ' · ' +
      (net ? 'Friends match continues while this menu is open.' : 'Match clock stopped.') +
      '</p><button class="primary" id="resume">Resume</button><div class="pair"><button id="guide">Controls</button><button id="preferences">Settings</button></div><button id="quit">Leave match</button>',
    'pause',
  )
  $('resume').onclick = closeModal
  $('quit').onclick = home
  $('guide').onclick = help
  $('preferences').onclick = settings
}
function disconnect() {
  comms.stop()
  if (socket) {
    const old = socket
    socket = null
    old.close()
  }
  room = null
  net = false
}
function home() {
  reset()
  unlock()
  disconnect()
  game = state = world = null
  screen = 'home'
  dialog = ''
  prevPhase = ''
  view?.clear()
  $('lobby').hidden = false
  $('game').hidden = $('tactical').hidden = $('overlay').hidden = $('toast').hidden = true
  sync()
}
function readyView() {
  try {
    if (!view) {
      view = new View($('world'))
      view.quality = opts.quality
      view.resize()
    }
    return true
  } catch {
    toast('Unable to initialize the renderer. Please open the game in Chrome.', 5000)
    return false
  }
}
function solo() {
  if (!readyView()) return
  enableAudio()
  disconnect()
  game = new Match(opts.map, opts.size, [opts.name], Date.now(), {
    quick: opts.quick,
    heroes: [opts.hero],
    guns: [opts.gun],
  })
  begin(0, opts.map)
  receive(game)
}
function begin(id, index) {
  me = watch = id
  world = worlds[index]
  fx = {
    mark: 0,
    feed: [],
    damage: Array.from({ length: 24 }, () => ({ exp: 0 })),
    cursor: 0,
    radar: [],
    step: 0,
    warning: 0,
  }
  sent = 0
  acc = 0
  prevPhase = ''
  lastSend = 0
  reset()
  dialog = ''
  screen = 'waiting'
  $('lobby').hidden = $('overlay').hidden = $('tactical').hidden = true
  $('zoneName').textContent = world.theme.name
  resizeHud()
}
function renderTactical() {
  if (!state) return
  tactical($('largeMap'), maps[world.index], world, state, state.players[me])
  $('mapStatus').textContent = 'TACTICAL MAP'
}
function mapMode() {
  if (dialog || !state || state.phase !== 'play') return
  reset()
  if (screen === 'map') {
    screen = 'play'
    $('tactical').hidden = true
    lock()
    return
  }
  screen = 'map'
  unlock()
  $('tactical').hidden = false
  $('teamList').replaceChildren()
  $('instruction').textContent =
    'Tap to mark a location. The solid circle is safe now. The dashed one is next. Gold squares are shops. Blue dots are launch pads. The match continues.'
  $('land').textContent = 'Back to match'
  $('land').disabled = false
  renderTactical()
}
function events(data) {
  const p = data.players[me],
    now = performance.now()
  for (const e of data.events) {
    if (e.id <= sent) continue
    sent = e.id
    if (['impact', 'shatter'].includes(e.type)) view.event(e)
    else if (e.type === 'shot' || e.type === 'boom') {
      view.event(e)
      const d = distance(e, p)
      effect(e.type, Math.max(0, 1 - d / 60), e.gun)
      if (e.type === 'shot' && e.who === me) {
        pitch = clamp(
          pitch + weapons[e.gun].kick * (p.hero === 0 && p.active > 0 ? 0.35 : 1) * (ads ? 0.55 : 1),
          -1.2,
          1.15,
        )
      } else if (e.type === 'shot' && d < 53 && data.players[e.who].team !== p.team) {
        fx.radar = fx.radar.filter((o) => o.who !== e.who && o.exp > now)
        fx.radar.push({ who: e.who, x: e.x, z: e.z, exp: now + 1000 })
      }
    } else if (e.type === 'hit' && e.who === me) {
      Object.assign(fx.damage[fx.cursor++ % fx.damage.length], e, {
        exp: now + 680,
        drift: ((fx.cursor % 3) - 1) * 13,
      })
      fx.mark = now + 130
      effect(e.head ? 'head' : 'hit')
    } else if (e.who === me && ['reload', 'heal', 'wall', 'skill', 'swing', 'eject'].includes(e.type)) {
      effect(e.type)
    } else if (e.type === 'info' && e.who === me) toast(e.text, 1150)
    else if (e.type === 'kill' || e.type === 'down') {
      const from = data.players[e.who]?.name || 'Zone',
        q = data.players[e.target],
        mine = e.who === me
      const text =
        from +
        (e.type === 'down' ? ' downed ' : ' eliminated ') +
        q.name +
        (e.weapon ? ' (' + e.weapon + ')' : '')
      fx.feed.push({ text, mine, exp: now + 3850 })
      if (mine) toast((e.type === 'kill' ? 'Eliminated ' : 'Downed ') + q.name, 1560)
    }
  }
}
function receive(data) {
  if (screen === 'result') return
  if (net && !data.loot) data.loot = state?.loot || []
  state = data
  if (prevPhase !== state.phase) {
    prevPhase = state.phase
    if (state.phase === 'play') {
      view.init(world, state.players, me)
      screen = 'play'
      $('game').hidden = false
      $('tactical').hidden = true
      const p = state.players[me]
      yaw = p.yaw
      pitch = -0.045
      reset()
      acc = 0
      last = performance.now()
      if (!net) lock()
    } else if (state.phase === 'end') {
      result()
      return
    }
  }
  if (net && state.phase === 'play' && state.players[me].place > 1) {
    result()
    return
  }
  if (
    (dialog === 'shop' && !inShop(state, state.players[me], world)) ||
    (dialog === 'bag' && !state.players[me].alive)
  )
    closeModal()
  events(state)
}
function result() {
  comms.stop()
  const p = state.players[me],
    win = state.winner === p.team
  screen = 'result'
  $('tactical').hidden = true
  const time = Math.floor(p.deadAt ?? state.time)
  const stats = [
    ['Rank', '#' + (p.place || state.teams)],
    ['Kills', p.kills],
    ['Damage', Math.round(p.damage)],
    ['Survival', Math.floor(time / 60) + ':' + String(time % 60).padStart(2, '0')],
    ['Headshots', Math.round((100 * p.heads) / Math.max(1, p.hits)) + '%'],
    ['Team kills', state.players.reduce((v, q) => v + (q.team === p.team ? q.kills : 0), 0)],
  ]
  modal(
    win ? 'BOOYAH!' : p.killer ? 'Eliminated' : 'Squad out',
    '<p>' +
      world.theme.name +
      ' • ' +
      (win ? 'Victory' : 'Eliminated by ' + (p.killer || 'Storm')) +
      '</p><div class="keys">' +
      stats.map(([label, value]) => '<div>' + label + '<b>' + value + '</b></div>').join('') +
      '</div><div class="pair"><button id="again" class="primary">' +
      (net ? 'New room' : 'Play Again') +
      '</button><button id="exit">Back to Lobby</button></div>',
    'result',
    false,
    false,
  )
  if (win) {
    $('panel').classList.add('win')
    effect('victory')
  }
  $('again').onclick = () => {
    const online = net
    home()
    if (online) friends()
    else solo()
  }
  $('exit').onclick = home
}
function send(obj) {
  if (socket?.readyState === 1) socket.send(JSON.stringify(obj))
}
function friends() {
  const local = location.protocol === 'file:'
  modal(
    'Play with friends',
    '<p>' +
      islands[opts.map].name +
      ' · ' +
      (opts.quick ? 'Clash 4v4' : modes[opts.size]) +
      ' · Up to 4 friends</p><p>' +
      (opts.size === 1
        ? 'Fight each other in Solo.'
        : opts.size === 2
          ? 'Players 1–2 and 3–4 form two teams.'
          : 'Join the same squad.') +
      ' AI fills the remaining slots.</p><button class="primary" id="create">Create room</button><hr><div class="pair"><input type="text" id="codeField" placeholder="Room code" maxlength="6" autocomplete="off"><button id="join">Join</button></div><details ' +
      (local ? 'open' : '') +
      '><summary>Game server</summary><p>Use the same Skybreak server as your friends. A standalone file or static site needs a running server for rooms.</p><input type="url" id="endpoint" placeholder="http://192.168.1.10:8080" aria-label="Server URL"></details>',
    'friends',
  )
  $('endpoint').value = local ? '' : location.origin
  $('create').onclick = () => connect('create')
  $('join').onclick = () => connect('join')
  $('codeField').onkeydown = (e) => {
    if (e.key === 'Enter') connect('join')
  }
}
function connect(type, attempt = 0) {
  const code = $('codeField').value.toUpperCase().trim()
  if (type === 'join' && code.length !== 6) {
    toast('Enter the six-character room code.')
    return
  }
  let url
  try {
    url = new URL($('endpoint').value.trim())
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) || url.username || url.password)
      throw Error()
    url.protocol = ['https:', 'wss:'].includes(url.protocol) ? 'wss:' : 'ws:'
    url.pathname = '/api/arena'
    url.search = url.hash = ''
  } catch {
    toast('Enter the game server address under Game server.', 3500)
    return
  }
  if (!readyView()) return
  enableAudio()
  disconnect()
  let client
  try {
    client = socket = new WebSocket(url)
  } catch {
    toast('Open the game on the server URL, or use a secure server.')
    return
  }
  const fail = (msg) => {
    if (socket !== client) return
    disconnect()
    if (screen === 'home') {
      friends()
      $('endpoint').value = url.origin.replace(/^ws/, 'http')
      $('codeField').value = code
      toast(msg, 4400)
    } else if (screen !== 'result') {
      screen = 'lost'
      modal(
        'Disconnected',
        '<p>The connection to the room ended.</p><button id="exit">Return to lobby</button>',
        'lost',
      )
      $('exit').onclick = home
    }
  }
  modal('Connecting', '<p>Opening a connection to the game server…</p>', 'connecting')
  const timer = setTimeout(() => {
    if (!room) fail('No reply. Use a running Skybreak server for rooms.')
  }, 6500)
  client.onopen = () => {
    if (socket === client)
      send({
        type,
        code,
        name: opts.name,
        map: opts.map,
        size: opts.size,
        quick: opts.quick,
        hero: opts.hero,
        gun: opts.gun,
      })
  }
  client.onclose = (evt) =>
    fail(
      evt.reason === 'Room expired'
        ? 'Room expired. Create a new room.'
        : 'Could not connect. Open the game from the same Skybreak server as your friends.',
    )
  client.onmessage = (evt) => {
    if (client !== socket) return
    const msg = JSON.parse(evt.data)
    clearTimeout(timer)
    if (msg.type === 'error') {
      if (msg.message.startsWith('Room not found') && type === 'join' && attempt < 2) {
        const endpoint = url.origin.replace(/^ws/, 'http')
        disconnect()
        friends()
        $('endpoint').value = endpoint
        $('codeField').value = code
        connect('join', attempt + 1)
        return
      }
      fail(msg.message)
    }
    if (msg.type === 'room') {
      room = msg
      showRoom()
    }
    if (msg.type === 'begin') {
      net = true
      begin(msg.me, msg.map)
    }
    if (msg.type === 'voice') comms.receive(msg)
    if (msg.type === 'state') receive(msg.data)
  }
}
function showRoom() {
  modal(
    'Friends lobby',
    '<small>Room code</small><div class="pair"><span id="roomCode"></span><button id="copy"><i data-icon="copy"></i> Copy</button></div><p>' +
      islands[room.map].name +
      ' · ' +
      (room.quick ? 'Clash 4v4' : modes[room.size]) +
      ' · ' +
      room.roster.length +
      '/4 friends</p><div class="roster" id="roster"></div>' +
      (room.hosted
        ? '<p>Hosted Friends rooms expire in under five minutes. For a full ten-minute battle, use a local room server or play against bots.</p>'
        : '') +
      (room.me === 0
        ? '<button id="start" class="primary">Start match</button>'
        : '<p>Waiting for the host to start.</p>') +
      '<button id="leave">Leave room</button>',
    'room',
  )
  $('roomCode').textContent = room.code
  $('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(room.code)
      toast('Code copied')
    } catch {
      toast('Room code  ' + room.code)
    }
  }
  for (let i = 0; i < 4; i++) {
    const row = document.createElement('span')
    row.append(
      icon('solo'),
      room.roster[i] ? (i === room.me ? 'You' : room.roster[i]) + (i === 0 ? ' · Host' : '') : 'Open',
    )
    $('roster').append(row)
  }
  if (!room.me) $('start').onclick = () => send({ type: 'start' })
  $('leave').onclick = closeModal
}
function turning(dx, dy, phone = false) {
  const rate =
    ((phone ? 0.0052 : 0.0024) *
      (ads
        ? state?.players[me].guns[state.players[me].slot].k === 3
          ? 0.125
          : state?.players[me].guns[state.players[me].slot].optic
            ? 0.25
            : 0.5
        : 1) *
      opts.sensitivity) /
    100
  if (phone && held && opts.assist && fx?.target != null && state) {
    const q = state.players[fx.target],
      p = state.players[me]
    if (q?.alive && !p.flight && view.aim) {
      const cam = view.aim
      yaw += clamp(angle(heading(cam, q) - yaw) * 0.17, -0.009, 0.009)
      if (dy < 0) {
        const head = Math.atan2(q.base + q.y + height(q) * 0.9 - cam.y, distance(q, cam))
        if (head > pitch && head - pitch < 0.15) pitch += Math.min(0.012, (head - pitch) * 0.24)
      }
    }
  }
  yaw = angle(yaw + dx * rate)
  pitch = clamp(pitch - dy * rate, -1.2, 1.15)
}
function setupInput() {
  const canvas = $('world')
  window.addEventListener('keydown', (e) => {
    if (blocked()) return
    if (e.code === 'Escape') {
      if (dialog) closeModal()
      else if (screen === 'map') mapMode()
      else pause()
      return
    }
    if (dialog || e.repeat) return
    if (e.code === 'KeyM') {
      mapMode()
      return
    }
    if (screen !== 'play') return
    if (e.code === 'KeyP') {
      pause()
      return
    }
    if (e.code === 'KeyB' || e.code === 'KeyE') {
      inventory(e.code === 'KeyE')
      return
    }
    if (e.code === 'KeyN') cycle()
    if (mapping[e.code]) actions.push(mapping[e.code])
    keys.add(e.code)
    if (e.code === 'Space') {
      e.preventDefault()
      lock(true)
    }
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
  window.addEventListener('blur', () => {
    reset()
    if (screen === 'play' && !net) pause()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      reset()
      if (net && screen === 'play') send({ type: 'input', keys: input() })
    }
  })
  let lockAt = 0
  document.addEventListener('pointerlockchange', () => {
    lockAt = performance.now()
    if (!document.pointerLockElement) held = ads = false
  })
  document.addEventListener('mousemove', (e) => {
    // A fullscreen transition may report the cursor warp as relative motion.
    if (performance.now() - lockAt < 90 || Math.abs(e.movementX) > 275 || Math.abs(e.movementY) > 200) return
    if (!blocked() && document.pointerLockElement && screen === 'play' && !dialog)
      turning(e.movementX, e.movementY)
  })
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!dialog && screen === 'play') {
        e.preventDefault()
        actions.push('swap')
      }
    },
    { passive: false },
  )
  $('game').oncontextmenu = (e) => e.preventDefault()
  // Mouse events preserve the second button when holding scope and fire together.
  canvas.onmousedown = (e) => {
    if (screen !== 'play' || dialog || blocked() || e.sourceCapabilities?.firesTouchEvents) return
    if (state.players[me].flight === 'aboard') {
      actions.push('jump')
      lock(true)
      return
    }
    if (e.button === 2) ads = true
    if (e.button === 0) {
      held = true
      actions.push('tap')
      if (!document.pointerLockElement) lock()
    }
  }
  addEventListener('mouseup', (e) => {
    if (e.sourceCapabilities?.firesTouchEvents) return
    if (e.button === 0) held = firing.size > 0
    if (e.button === 2) ads = false
  })
  canvas.onpointerdown = (e) => {
    if (screen !== 'play' || dialog || blocked()) return
    if (e.pointerType === 'mouse') {
      if (!document.pointerLockElement) drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
    } else if (!look) {
      e.preventDefault()
      look = { id: e.pointerId, x: e.clientX, y: e.clientY }
      canvas.setPointerCapture(e.pointerId)
    }
  }
  canvas.onpointermove = (e) => {
    const r = e.pointerType === 'mouse' ? drag : look
    if (!r || e.pointerId !== r.id || document.pointerLockElement || dialog || screen !== 'play') return
    turning(e.clientX - r.x, e.clientY - r.y, e.pointerType !== 'mouse')
    r.x = e.clientX
    r.y = e.clientY
  }
  $('nearby').onclick = (e) => {
    const pick = e.target.closest('[data-take]')
    if (pick && !blocked() && !dialog && screen === 'play') actions.push('take:' + pick.dataset.take)
  }
  const stick = $('stick')
  function moveStick(e) {
    if (moving !== e.pointerId) return
    const r = stick.getBoundingClientRect(),
      v = stickAxis(e, r)
    mx = v.x
    mz = v.z
    run = v.lock
    sprint(run)
    stick.firstElementChild.style.transform =
      'translate(' + mx * r.width * 0.32 + 'px,' + -mz * r.height * 0.32 + 'px)'
  }
  stick.onpointerdown = (e) => {
    if (blocked() || dialog) return
    moving = e.pointerId
    stick.setPointerCapture(moving)
    moveStick(e)
  }
  stick.onpointermove = moveStick
  document.querySelectorAll('[data-key]').forEach((b) => {
    b.onpointerdown = (e) => {
      if (screen !== 'play' || dialog || blocked()) return
      e.preventDefault()
      b.setPointerCapture(e.pointerId)
      const a = b.dataset.key
      if (b.id === 'eject') lock(true)
      if (a === 'fire') {
        held = true
        actions.push('tap')
        firing.add(e.pointerId)
        if (b.id === 'fire') shooting = { id: e.pointerId, x: e.clientX, y: e.clientY }
      } else if (a === 'ads') ads = !ads
      else if (a === 'run') {
        run = !run
        sprint(run)
      } else actions.push(a)
    }
  })
  $('fire').onpointermove = (e) => {
    if (e.pointerId === shooting?.id) {
      turning(e.clientX - shooting.x, e.clientY - shooting.y, true)
      shooting.x = e.clientX
      shooting.y = e.clientY
    }
  }
  const release = (e) => {
    if (e.pointerId === moving) {
      moving = null
      mx = mz = 0
      stick.firstElementChild.style.transform = ''
    }
    if (firing.delete(e.pointerId)) held = firing.size > 0
    if (shooting?.id === e.pointerId) shooting = null
    if (look?.id === e.pointerId) look = null
    if (e.pointerType === 'mouse') {
      drag = null
      if (e.button === 0) held = false
      if (e.button === 2 && !mobile()) ads = false
    }
  }
  window.addEventListener('pointerup', release)
  window.addEventListener('pointercancel', release)
}
function cycle() {
  if (!state || state.players[me].alive) return
  const list = state.players.filter((q) => q.alive && q.team === state.players[me].team)
  if (list.length) watch = list[(list.findIndex((q) => q.id === watch) + 1) % list.length].id
}
function input() {
  const paused = blocked() || dialog || screen !== 'play',
    on = (k) => (keys.has(k) ? 1 : 0)
  return {
    mx: paused ? 0 : mx + on('KeyD') - on('KeyA'),
    mz: paused ? 0 : (run && moving == null ? 1 : mz) + on('KeyW') - on('KeyS'),
    yaw,
    pitch,
    ads: !paused && ads,
    run: !paused && (run || keys.has('ShiftLeft') || keys.has('ShiftRight')),
    fire: !paused && held,
    actions: actions.splice(0),
    assist: opts.assist,
  }
}
function loop(now) {
  requestAnimationFrame(loop)
  if (opts.battery && now - last < 32) return
  const dt = clamp((now - last) / 1000, 0, 0.15)
  last = now
  if (screen === 'home' && lobby && !blocked() && !dialog) lobby.draw(now)
  if (
    !state ||
    screen === 'result' ||
    screen === 'lost' ||
    (!net && (blocked() || (dialog && !['bag', 'shop'].includes(dialog))))
  )
    return
  frame++
  if (!net) {
    acc += dt
    while (acc >= STEP) {
      if (state.phase === 'play') game.input(me, input())
      game.tick()
      acc -= STEP
      receive(game)
      if (state.phase === 'end') return
    }
  } else if (state.phase === 'play' && (now - lastSend >= 1000 / 30 || actions.length)) {
    send({ type: 'input', keys: input() })
    lastSend = now
  }
  if (blocked()) return
  if (screen === 'map') {
    if (frame % 6 === 0) renderTactical()
    return
  }
  if (screen !== 'play') return
  if (!state.players[watch]?.alive) cycle()
  const p = state.players[watch]
  if (!p) return
  const lookYaw = watch === me ? yaw : p.yaw,
    lookPitch = watch === me ? pitch : p.pitch
  if (p.flight || p.down || p.ride || weapons[p.guns[p.slot].k].melee) ads = false
  const aiming =
    watch === me ? ads && !p.down && !p.flight && !p.ride && !weapons[p.guns[p.slot].k].melee : p.ads
  if (p.moving && !p.flight && !p.ride && state.time >= fx.step) {
    effect('step')
    fx.step = state.time + (p.speed > 6 ? 0.29 : 0.44)
  }
  if (
    !p.flight &&
    state.time >= fx.warning &&
    (distance(p, state.zone) > state.zone.r || state.zone.left <= 3)
  ) {
    effect('zone')
    fx.warning = state.time + 1
  }
  fx.radar = fx.radar.filter((o) => o.exp > now)
  view.draw(state, p, lookYaw, lookPitch, dt, aiming)
  drawHud(view, state, me, p, lookYaw, aiming, mobile(), fx, opts.assist)
  if (frame % 3 === 0) miniature($('minimap'), maps[world.index], state, p, lookYaw, world, fx)
}
const comms = voice(send, toast, $('mic'), opts)
$('mic').onclick = () =>
  comms.toggle(
    net ? state.players.filter((q) => q.team === state.players[me].team && q.id !== me && !q.bot) : [],
  )
$('preferencesLive').onclick = settings
$('speaker').onclick = () => {
  opts.volume = !opts.volume
  enableAudio()
  sync()
}
$('pack').onclick = () => inventory()
$('profile').onclick = editPilot
$('full').onclick = fullscreen
$('help').onclick = help
$('settings').onclick = settings
$('sound').onclick = () => {
  opts.volume = !opts.volume
  enableAudio()
  effect('tap')
  sync()
}
$('mapChoice').onclick = chooseMap
$('play').onclick = solo
$('party').onclick = friends
$('close').onclick = closeModal
$('pause').onclick = pause
$('mini').onclick = mapMode
$('abort').onclick = home
$('spectate').onclick = cycle
$('land').onclick = mapMode
$('shop').onclick = () => inventory(true)
$('bag').onclick = () => inventory()
$('largeMap').onclick = (e) => {
  if (!state) return
  const r = e.currentTarget.getBoundingClientRect(),
    x = ((e.clientX - r.left) / r.width - 0.5) * 300,
    z = ((e.clientY - r.top) / r.height - 0.5) * 300
  if (screen === 'map') {
    if (net) send({ type: 'ping', x, z })
    else game.ping(me, x, z)
    renderTactical()
  }
}
document.querySelectorAll('[data-size]').forEach(
  (b) =>
    (b.onclick = () => {
      opts.size = +b.dataset.size
      sync()
    }),
)
window.addEventListener('resize', () => {
  view?.resize()
  lobby?.resize()
  resizeHud()
})
$('gate').onclick = () => {
  requestLandscape(preferTouch)
  enableAudio()
  blocked = orientationGuard(preferTouch, reset)
  $('lobby').hidden = false
  lobby ??= new Lobby(opts)
  $('gate').hidden = true
  effect('tap')
}
$('retry').onclick = () => requestLandscape(true)
bindLobby(opts, sync)
setupInput()
renderIcons()
sync()
requestAnimationFrame(loop)
