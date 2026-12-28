export const mapping = {
  Space: 'jump',
  KeyC: 'crouch',
  KeyZ: 'prone',
  Digit1: 'slot0',
  Digit2: 'slot1',
  Digit3: 'slot2',
  KeyR: 'reload',
  Digit4: 'heal',
  KeyH: 'heal',
  KeyF: 'use',
  KeyG: 'shield',
  KeyQ: 'skill',
  KeyX: 'grenade',
}
export function requestLandscape(mobile) {
  let entering
  const lock = () => {
    if (mobile)
      try {
        window.screen.orientation?.lock?.('landscape')?.catch(() => {})
      } catch {}
  }
  try {
    if (!document.fullscreenElement) entering = document.documentElement.requestFullscreen?.()
  } catch {}
  lock()
  entering?.then(lock, lock)
}
export function orientationGuard(mobile, reset) {
  let blocked = false
  const check = () => {
    const next = mobile && innerHeight > innerWidth
    if (next !== blocked) reset()
    blocked = next
    document.getElementById('rotate').hidden = !blocked
  }
  addEventListener('resize', check)
  window.visualViewport?.addEventListener('resize', check)
  addEventListener('orientationchange', check)
  document.addEventListener('fullscreenchange', check)
  check()
  return () => blocked
}
export function stickAxis(event, rect) {
  const x = event.clientX - rect.left - rect.width / 2,
    y = event.clientY - rect.top - rect.height / 2
  if (Math.hypot(x, y) < rect.width * 0.035) return { x: 0, z: 0, lock: false }
  const len = Math.max(rect.width * 0.35, Math.hypot(x, y))
  return { x: x / len, z: -y / len, lock: y < -rect.width * 0.44 && Math.abs(x) < -y * 0.47 }
}
