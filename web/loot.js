import { distance } from './world.js'
import { weapons, gun, stock, price, lootName } from './weapons.js'
export function inShop(m, p, world = m.world) {
  return (
    !p.flight &&
    !p.down &&
    !p.ride &&
    p.alive &&
    ((m.quick && m.time < 10) || world.shops.some((o) => distance(o, p) < 4))
  )
}
function drop(m, p, kind, item) {
  const pos = { x: p.x + Math.cos(p.yaw) * 1.6, z: p.z + Math.sin(p.yaw) * 1.6 }
  m.loot.push({ ...pos, id: m.nextLoot++, kind, gun: item })
}
export function award(m, p, k, box = {}) {
  if (k < 10) {
    const slot = k === 4 || k >= 8 ? 2 : p.slot === 2 ? 0 : p.slot
    const old = p.guns[slot]
    p.guns[slot] = box.gun || gun(k)
    if (p.slot !== slot) p.previous = p.slot
    p.slot = slot
    p.task = null
    if (old.k !== k && old.k !== 4) m.loot.push({ id: m.nextLoot++, x: p.x, z: p.z, kind: old.k, gun: old })
  } else if (k === 10) {
    for (const g of p.guns) g.spare = Math.min(weapons[g.k].mag * 10, g.spare + weapons[g.k].mag * 2)
  } else if (k === 11 || k === 15) {
    const which = k === 11 ? 'vest' : 'helmet'
    const level = box.level || Math.min(3, p[which] + 1)
    if (level <= p[which]) return false
    p[which] = level
  } else if (k === 12) p.meds += box.qty || 1
  else if (k === 13) p.frags += box.qty || 1
  else if (k === 14) p.shields += box.qty || 1
  else if (k === 16) {
    if (p.ep >= 100) return false
    p.ep = Math.min(100, p.ep + 60)
  } else if (k === 17) p.cash += box.qty || 150
  else if (k === 19) {
    const w = p.guns[p.slot]
    if (weapons[w.k].category !== 'Rifle' || w.optic) return false
    w.optic = 4
  } else return false
  return true
}
export function bagAction(m, p, a) {
  const [action, num] = a.split(':')
  if (!/^\d{1,5}$/.test(num)) return
  const i = Number(num)
  if (action === 'buy' && stock.includes(i) && inShop(m, p)) {
    if (p.cash < price(i)) return m.message(p, 'Not enough credits')
    if (!award(m, p, i))
      return m.message(p, i === 19 ? 'Select a rifle without a 4× scope' : 'Already at maximum')
    p.cash -= price(i)
    m.message(p, 'Purchased ' + lootName(i))
  } else if (action === 'take') m.grab(p, i)
  else if (action === 'drop') {
    const key = { 12: 'meds', 13: 'frags', 14: 'shields' }[i]
    if (key && p[key] > 0) {
      if (i === 12 && p.task?.type === 'Healing') p.task = null
      p[key]--
      drop(m, p, i)
    } else if (i < 3 && p.guns[i].k !== 4) {
      const old = p.guns[i]
      p.guns[i] = gun(4)
      p.task = null
      drop(m, p, old.k, old)
    }
  }
}

export function capacity(p) {
  return Math.min(
    100,
    Math.round(
      ((p.meds +
        p.frags +
        p.shields +
        p.guns.reduce((n, g) => n + g.spare / Math.max(1, weapons[g.k].mag), 0)) *
        100) /
        24,
    ),
  )
}
