import test from 'node:test'
import assert from 'node:assert/strict'
import { mapping, requestLandscape, stickAxis, orientationGuard } from '../web/playerController.js'
test('Stick locks only on a full upward drag and normalizes diagonal input', () => {
  const rect = { left: 0, top: 0, width: 100, height: 100 }
  const move = (clientX, clientY) => stickAxis({ clientX, clientY }, rect)
  assert.ok(move(52, 2).lock)
  assert.ok(!move(80, 8).lock && !move(50, 25).lock)
  const v = move(130, 80)
  assert.ok(Math.abs(1 - Math.hypot(v.x, v.z)) < 1e-7)
  assert.deepEqual(
    [mapping.KeyG, mapping.KeyQ, mapping.Digit4, mapping.Digit3],
    ['shield', 'skill', 'heal', 'slot2'],
  )
})
test('First tap requests fullscreen and landscape, denied lock blocks portrait and resets input', async () => {
  const events = [],
    listeners = {},
    overlay = { hidden: true }
  const deny = () => Promise.reject(Error('permission denied'))
  const window = {
    screen: {
      orientation: {
        lock(mode) {
          events.push(mode)
          return deny()
        },
      },
    },
  }
  const document = {
    documentElement: {
      requestFullscreen() {
        events.push('full')
        return deny()
      },
    },
    getElementById: () => overlay,
    addEventListener() {},
  }
  Object.assign(globalThis, {
    window,
    document,
    innerWidth: 390,
    innerHeight: 844,
    addEventListener: (name, f) => (listeners[name] = f),
  })
  try {
    requestLandscape(true)
    assert.deepEqual(events, ['full', 'landscape'])
    let resets = 0
    const blocked = orientationGuard(true, () => resets++)
    assert.ok(blocked() && !overlay.hidden)
    Object.assign(globalThis, { innerWidth: 844, innerHeight: 390 })
    listeners.resize()
    assert.ok(!blocked() && overlay.hidden)
    assert.equal(resets, 2)
    await Promise.resolve()
  } finally {
    for (const name of ['window', 'document', 'innerWidth', 'innerHeight', 'addEventListener'])
      delete globalThis[name]
  }
})
