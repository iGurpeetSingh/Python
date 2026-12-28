function define(name, category, mag, rate, range, damage, spread, reload, zoom, kick, price, pellets = 1) {
  return { name, category, mag, rate, range, damage, spread, reload, zoom, kick, price, pellets, melee: !mag }
}
export const weapons = [
  define('M4A1', 'Rifle', 30, 0.101, 115, 29, 0.014, 1.65, 35.34, 0.013, 360),
  define('MP40', 'SMG', 32, 0.061, 53, 19, 0.034, 1.3, 45, 0.009, 320),
  define('M1887', 'Shotgun', 2, 0.39, 27, 24, 0.126, 1.7, 49, 0.054, 440, 9),
  define('AWM', '8× Sniper', 5, 1.21, 205, 132, 0.002, 2.4, 9.106, 0.062, 840),
  define('Pistol', 'Sidearm', 14, 0.228, 60, 26, 0.023, 1.2, 44, 0.017, 0),
  define('AK-47', 'Rifle', 30, 0.126, 124, 39, 0.021, 2, 35.34, 0.026, 470),
  define('SCAR', 'Rifle', 32, 0.11, 113, 32, 0.016, 1.85, 35.34, 0.016, 410),
  define('UMP', 'SMG', 36, 0.079, 74, 23, 0.022, 1.45, 43, 0.011, 350),
  define('Pan', 'Melee', 0, 0.53, 2.6, 62, 0, 0, 65, 0, 80),
  define('Katana', 'Melee', 0, 0.42, 3.1, 78, 0, 0, 65, 0, 180),
]
export const supplies = [
  'Ammo',
  'Vest',
  'Medkit',
  'Frag',
  'Gloo wall',
  'Helmet',
  'Energy',
  'Credits',
  'Loot case',
  '4× Scope',
]
export const price = (i) => weapons[i]?.price ?? [60, 160, 90, 100, 90, 140, 90, 0, 0, 180][i - 10]
export const stock = [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 19]
export const loadouts = [0, 1, 2, 5, 6, 7]
export const lootName = (i) => weapons[i]?.name ?? supplies[i - weapons.length]
export const gun = (k) => ({ k, mag: weapons[k].mag, spare: weapons[k].mag * 3 })
