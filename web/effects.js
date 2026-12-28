import * as T from 'three'
import { unit } from './mesh.js'
// Hitscan has no projectile allocation. Reuse fixed visuals for combat bursts.
export function effectPool(scene) {
  const a = new T.Vector3(),
    b = new T.Vector3(),
    delta = new T.Vector3()
  const box = new T.BoxGeometry(),
    spark = new T.IcosahedronGeometry(1)
  const pool = Array.from({ length: 36 }, (_, i) => {
    const boom = i >= 30
    const obj = unit(boom ? spark : box, boom ? 0xff9128 : 0xffee87, { transparent: true, depthWrite: false })
    const flash = unit(spark, 0xffc541, { transparent: true, depthWrite: false })
    scene.add(obj, flash)
    obj.visible = flash.visible = false
    return { obj, flash, t: 0, life: boom ? 0.43 : 0.084, boom }
  })
  let tracer = 0,
    blast = 0
  return {
    emit(e) {
      const slot = pool[e.type === 'boom' ? 30 + (blast++ % 6) : tracer++ % 30]
      const { obj, flash, boom, life } = slot
      slot.t = life
      obj.visible = true
      a.set(e.x, e.y, e.z)
      if (boom) {
        obj.position.copy(a)
        return
      }
      b.set(e.tx, e.ty, e.tz)
      delta.subVectors(b, a)
      const len = delta.length()
      a.addScaledVector(delta, Math.min(0.9, 1.25 / (len || 1)))
      obj.scale.set(0.021, 0.021, a.distanceTo(b))
      obj.position.lerpVectors(a, b, 0.5)
      obj.lookAt(b)
      flash.position.copy(a)
      flash.scale.setScalar(0.175)
      flash.visible = true
    },
    tick(dt) {
      for (const s of pool)
        if (s.obj.visible) {
          const f = Math.max(0, s.t / s.life)
          s.obj.visible = f > 0
          s.obj.material.opacity = f
          if (s.boom) s.obj.scale.setScalar(1 + 7 * (1 - f))
          else {
            s.flash.visible = f > 0.38
            s.flash.material.opacity = f
          }
          s.t -= dt
        }
    },
  }
}
