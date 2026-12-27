import {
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
  ArrowBigUpDash,
  ChevronsDown,
  ArrowDownToLine,
  RotateCw,
  BriefcaseMedical,
  Bomb,
  BrickWall,
  ArrowLeftRight,
  X,
  Check,
  Copy,
} from 'lucide'
import { buildWorld, islands, clamp, heading, angle, TAU } from './world.js'
import { Match, STEP, cleanName } from './match.js'
import { mapArt, miniature, tactical, colors } from './map.js'
import { drawHud, resizeHud } from './hud.js'
import { View } from './graphics.js'
const $ = (id) => document.getElementById(id)
const icons = {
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
  jump: ArrowBigUpDash,
  crouch: ChevronsDown,
  prone: ArrowDownToLine,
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
let audio
function enableAudio() {
  if (!opts.volume) return
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') audio.resume()
  } catch {}
}
// Short transients for combat feedback. No soundtrack or network audio.
function effect(type, level = 1) {
  if (!audio || !opts.volume || audio.state !== 'running' || level < 0.04) return
  const t = audio.currentTime,
    amp = audio.createGain(),
    dur = type === 'boom' ? 0.57 : type === 'shot' ? 0.13 : 0.08
  let src
  if (type === 'boom' || type === 'shot') {
    const buf = audio.createBuffer(1, Math.ceil(audio.sampleRate * dur), audio.sampleRate),
      data = buf.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    src = audio.createBufferSource()
    src.buffer = buf
    const f = audio.createBiquadFilter()
    f.frequency.value = type === 'boom' ? 289 : 1350
    src.connect(f)
    f.connect(amp)
  } else {
    src = audio.createOscillator()
    src.frequency.setValueAtTime(type === 'hit' ? 750 : 350, t)
    src.frequency.exponentialRampToValueAtTime(124, t + dur)
    src.connect(amp)
  }
  amp.gain.setValueAtTime(level * (type === 'shot' ? 0.18 : 0.1), t)
  amp.gain.exponentialRampToValueAtTime(0.001, t + dur)
  amp.connect(audio.destination)
  src.start()
  src.stop(t + dur)
}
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
  $('callsign').textContent = opts.name
  $('mapName').textContent = islands[opts.map].name
  $('mapThumb').getContext('2d').drawImage(maps[opts.map], 267, 295, 360, 216, 0, 0, 300, 180)
  document.querySelectorAll('[data-size]').forEach((b) => {
    const on = +b.dataset.size === opts.size
    b.classList.toggle('active', on)
    b.setAttribute('aria-pressed', on)
  })
  $('sound').replaceChildren(icon(opts.volume ? 'sound' : 'mute'))
  $('matchInfo').textContent =
    '32 players   •   ' +
    (opts.size === 1 ? 'Solo vs bots' : opts.size === 2 ? 'You + 1 AI teammate' : 'You + 3 AI teammates')
  document.body.classList.toggle('mobile', mobile())
  if (view && view.quality !== opts.quality) {
    view.quality = opts.quality
    view.resize()
  }
  save()
}
function reset() {
  held = ads = run = false
  mx = mz = 0
  keys.clear()
  actions = []
  look = moving = shooting = drag = null
  $('stick').firstElementChild.style.transform = ''
  $('sprint').classList.remove('active')
}
function unlock() {
  if (document.pointerLockElement) document.exitPointerLock()
}
async function lock() {
  if (!mobile() && screen === 'play' && !dialog && !document.pointerLockElement) {
    try {
      await $('world').requestPointerLock()
    } catch {}
  }
}
function modal(title, content, kind = 'normal', wide = false, closable = true) {
  dialog = kind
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
    '<label>Sound effects<input type="checkbox" id="vol"></label><label>Camera sensitivity <span id="sense"></span></label><input type="range" min="35" max="185" id="speed" aria-label="Camera sensitivity"><label>Touch controls<input type="checkbox" id="touch"></label><label>Aim assist<input type="checkbox" id="assist"></label><label>Low resolution<input type="checkbox" id="quality"></label><button id="save" class="primary">Done</button>',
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
    ['Jump', 'Space'],
    ['Sprint', 'Shift'],
    ['Crouch / prone', 'C / Z'],
    ['Switch gun', '1 / 2 / Wheel'],
    ['Reload', 'R'],
    ['Take / drive / revive', 'F'],
    ['Heal', 'H'],
    ['Throw frag', 'G'],
    ['Place barrier', 'Q'],
    ['Map / ping', 'M + click'],
    ['Pause menu', 'Esc / P'],
    ['Spectate ally', 'N'],
  ]
  modal(
    'Field guide',
    '<p>Pick a landing spot, find gear and stay inside the blue circle. The dashed line shows the next safe zone. The last team standing wins.</p><div class="keys">' +
      list.map(([a, b]) => '<div>' + a + '<kbd>' + b + '</kbd></div>').join('') +
      '</div><p><b>Touch</b> · Move with the left stick. Swipe on the right to look, hold the crosshair to fire, and tap the weapon to switch. Tap the map to mark a location. Move close to loot, a buggy or a downed teammate for the action button.</p><button id="save" class="primary">Got it</button>',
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
  try {
    if (document.fullscreenElement) document.exitFullscreen()
    else document.documentElement.requestFullscreen().catch(() => toast('Fullscreen unavailable here.'))
  } catch {
    toast('Fullscreen unavailable here.')
  }
}
function pause() {
  if (screen !== 'play' || dialog) return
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
    toast('Skybreak needs WebGL 2. Open in Chrome with hardware acceleration enabled.', 5000)
    return false
  }
}
function solo() {
  if (!readyView()) return
  enableAudio()
  disconnect()
  game = new Match(opts.map, opts.size, [opts.name])
  begin(0, opts.map)
  receive(game)
}
function begin(id, index) {
  me = watch = id
  world = worlds[index]
  fx = { mark: 0, feed: [], damage: [] }
  sent = 0
  acc = 0
  prevPhase = ''
  lastSend = 0
  reset()
  dialog = ''
  screen = 'drop'
  $('lobby').hidden = $('overlay').hidden = true
  $('tactical').hidden = false
  $('zoneName').textContent = world.theme.name
  $('instruction').textContent =
    'Tap the map to pick your landing spot. Steer with ' +
    (mobile() ? 'the joystick' : 'WASD') +
    ' as you glide down.'
  $('land').disabled = false
  $('land').textContent = 'Drop in'
  resizeHud()
}
function renderTactical() {
  if (!state) return
  const drop = state.phase === 'drop',
    p = state.players[me]
  tactical($('largeMap'), maps[world.index], world, state, p)
  $('mapStatus').textContent = drop
    ? 'PICK YOUR DROP   /   ' + Math.max(0, Math.ceil(state.left)) + 's'
    : 'TACTICAL MAP'
  if (!drop) return
  $('land').disabled = p.ready
  $('land').textContent = p.ready ? 'Waiting for team' : 'Drop in'
  const list = $('teamList')
  list.replaceChildren()
  for (const q of state.players)
    if (q.team === p.team) {
      const row = document.createElement('div')
      const dot = document.createElement('i'),
        mode = document.createElement('b')
      dot.style.background = colors[q.id % 4]
      mode.textContent = q.bot ? 'AI' : q.ready ? 'READY' : q === p ? 'YOU' : 'PICKING'
      row.append(dot, q.name, mode)
      list.append(row)
    }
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
    'Tap to mark a location. The solid circle is safe now. The dashed one is next. The match continues while the map is open.'
  $('land').textContent = 'Back to match'
  $('land').disabled = false
  renderTactical()
}
function drop(x, z, lock) {
  if (net) send({ type: 'drop', x, z, lock })
  else {
    game.choose(me, x, z, lock)
    receive(game)
  }
}
function events(data) {
  const p = data.players[me],
    now = performance.now()
  for (const e of data.events) {
    if (e.id <= sent) continue
    sent = e.id
    if (e.type === 'shot' || e.type === 'boom') {
      view.event(e)
      effect(e.type, Math.max(0, 1 - Math.hypot(e.x - p.x, e.z - p.z) / 50))
    } else if (e.type === 'hit' && e.who === me) {
      fx.damage.push({ ...e, exp: now + 680 })
      fx.mark = now + 130
      effect('hit')
    } else if (e.type === 'info' && e.who === me) toast(e.text, 1150)
    else if (e.type === 'kill' || e.type === 'down') {
      const from = data.players[e.who]?.name || 'Zone',
        q = data.players[e.target],
        mine = e.who === me
      const text = from + (e.type === 'down' ? ' downed ' : ' eliminated ') + q.name
      fx.feed.push({ text, mine, exp: now + 3850 })
      if (mine) toast((e.type === 'kill' ? 'Eliminated ' : 'Downed ') + q.name, 1560)
    }
  }
}
function receive(data) {
  if (net && !data.loot) data.loot = state?.loot || []
  state = data
  if (prevPhase !== state.phase) {
    prevPhase = state.phase
    if (state.phase === 'drop') {
      view.init(world, state.players, me)
      renderTactical()
    } else if (state.phase === 'play') {
      screen = 'play'
      $('game').hidden = false
      $('tactical').hidden = true
      const p = state.players[me]
      yaw = p.yaw
      pitch = -0.059
      reset()
      acc = 0
      last = performance.now()
      if (!net) lock()
    } else if (state.phase === 'end') {
      result()
      return
    }
  }
  if (net && screen === 'drop') renderTactical()
  events(state)
}
function result() {
  const p = state.players[me],
    win = state.winner === p.team
  screen = 'result'
  $('tactical').hidden = true
  const again = net ? 'New room' : 'Play again'
  modal(
    win
      ? 'Victory'
      : state.players.filter((q) => q.team === p.team).length === 1
        ? 'Eliminated'
        : 'Squad out',
    '<h3 style="color:var(--orange)">#' +
      (p.place || state.teams) +
      ' / ' +
      new Set(state.players.map((q) => q.team)).size +
      '   ·   ' +
      world.theme.name +
      '</h3><div class="keys"><div>Eliminations<b>' +
      p.kills +
      '</b></div><div>Damage<b>' +
      Math.round(p.damage) +
      '</b></div><div>Time<b>' +
      Math.floor(state.time / 60) +
      ':' +
      String(Math.floor(state.time % 60)).padStart(2, '0') +
      '</b></div><div>Team kills<b>' +
      state.players.reduce((v, q) => v + (q.team === p.team ? q.kills : 0), 0) +
      '</b></div></div><button id="again" class="primary">' +
      again +
      '</button><button id="exit">Lobby</button>',
    'result',
    false,
    false,
  )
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
      modes[opts.size] +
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
    if (socket === client) send({ type, code, name: opts.name, map: opts.map, size: opts.size })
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
    if (msg.type === 'state') receive(msg.data)
  }
}
function showRoom() {
  modal(
    'Friends lobby',
    '<small>Room code</small><div class="pair"><span id="roomCode"></span><button id="copy"><i data-icon="copy"></i> Copy</button></div><p>' +
      islands[room.map].name +
      ' · ' +
      modes[room.size] +
      ' · ' +
      room.roster.length +
      '/4 friends</p><div class="roster" id="roster"></div>' +
      (room.hosted
        ? '<p>Start within a minute of creating the room. If the code is unavailable, re-create the room or use a local server.</p>'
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
const mapping = {
  Space: 'jump',
  KeyC: 'crouch',
  KeyZ: 'prone',
  Digit1: 'slot0',
  Digit2: 'slot1',
  KeyR: 'reload',
  KeyH: 'heal',
  KeyF: 'use',
  KeyQ: 'shield',
  KeyG: 'grenade',
}
function turning(dx, dy, phone = false) {
  const rate = ((phone ? 0.0052 : 0.0024) * (ads ? 0.5 : 1) * opts.sensitivity) / 100
  yaw = angle(yaw + dx * rate)
  pitch = clamp(pitch - dy * rate, -1.2, 1.15)
}
function setupInput() {
  const canvas = $('world')
  window.addEventListener('keydown', (e) => {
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
    if (e.code === 'KeyN') cycle()
    if (mapping[e.code]) actions.push(mapping[e.code])
    keys.add(e.code)
    if (e.code === 'Space') e.preventDefault()
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
  window.addEventListener('blur', () => {
    reset()
    if (screen === 'play' && !net) pause()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) reset()
  })
  document.addEventListener('pointerlockchange', () => {
    if (!document.pointerLockElement) held = ads = false
  })
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement && screen === 'play' && !dialog) turning(e.movementX, e.movementY)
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
  canvas.onpointerdown = (e) => {
    if (screen !== 'play' || dialog) return
    if (e.pointerType === 'mouse') {
      if (e.button === 2) ads = true
      else if (e.button === 0) {
        held = true
        actions.push('tap')
        if (!document.pointerLockElement) lock()
      }
      if (!document.pointerLockElement) drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
    } else if (!look) {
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
  const stick = $('stick')
  function moveStick(e) {
    if (moving !== e.pointerId) return
    const r = stick.getBoundingClientRect(),
      x = e.clientX - r.left - r.width / 2,
      y = e.clientY - r.top - r.height / 2
    const len = Math.max(r.width * 0.35, Math.hypot(x, y))
    mx = x / len
    mz = -y / len
    stick.firstElementChild.style.transform =
      'translate(' + mx * r.width * 0.32 + 'px,' + -mz * r.height * 0.32 + 'px)'
  }
  stick.onpointerdown = (e) => {
    moving = e.pointerId
    stick.setPointerCapture(moving)
    moveStick(e)
  }
  stick.onpointermove = moveStick
  document.querySelectorAll('[data-key]').forEach((b) => {
    b.onpointerdown = (e) => {
      if (screen !== 'play' || dialog) return
      e.preventDefault()
      b.setPointerCapture(e.pointerId)
      const a = b.dataset.key
      if (a === 'fire') {
        held = true
        actions.push('tap')
        shooting = { id: e.pointerId, x: e.clientX, y: e.clientY }
      } else if (a === 'ads') ads = !ads
      else if (a === 'run') {
        run = !run
        b.classList.toggle('active', run)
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
    if (shooting?.id === e.pointerId) {
      held = false
      shooting = null
    }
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
  const paused = dialog || screen !== 'play',
    on = (k) => (keys.has(k) ? 1 : 0)
  return {
    mx: paused ? 0 : mx + on('KeyD') - on('KeyA'),
    mz: paused ? 0 : mz + on('KeyW') - on('KeyS'),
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
  const dt = clamp((now - last) / 1000, 0, 0.15)
  last = now
  if (!state || screen === 'result' || screen === 'lost' || (!net && dialog)) return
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
  if (screen === 'drop' || screen === 'map') {
    if (frame % 6 === 0) renderTactical()
    return
  }
  if (screen !== 'play') return
  if (!state.players[watch]?.alive) cycle()
  const p = state.players[watch]
  if (!p) return
  const lookYaw = watch === me ? yaw : p.yaw,
    lookPitch = watch === me ? pitch : p.pitch
  const aiming = watch === me ? ads && !p.down && p.y <= 2 && !p.ride : p.ads
  view.draw(state, p, lookYaw, lookPitch, dt, aiming)
  drawHud(view, state, me, p, lookYaw, aiming, mobile(), fx)
  if (frame % 3 === 0) miniature($('minimap'), maps[world.index], state, p, lookYaw)
}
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
$('land').onclick = () => {
  if (screen === 'map') {
    mapMode()
    return
  }
  if (state) {
    const p = state.players[me]
    drop(p.x, p.z, true)
  }
}
$('largeMap').onclick = (e) => {
  if (!state) return
  const r = e.currentTarget.getBoundingClientRect(),
    x = ((e.clientX - r.left) / r.width - 0.5) * 300,
    z = ((e.clientY - r.top) / r.height - 0.5) * 300
  if (screen === 'drop') {
    drop(x, z, false)
    effect('tap')
  } else if (screen === 'map') {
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
  resizeHud()
})
setupInput()
renderIcons()
sync()
requestAnimationFrame(loop)
