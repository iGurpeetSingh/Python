import { weapons } from './weapons.js'
export function audioManager(opts) {
  let audio, noise
  function enableAudio() {
    if (!opts.volume) return
    try {
      audio ??= new AudioContext()
      if (audio.state === 'suspended') audio.resume().catch(() => {})
      if (!noise) {
        noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate)
        const n = noise.getChannelData(0)
        for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1
      }
    } catch {}
  }
  function effect(type, level = 1, gun = 0) {
    if (!audio || !opts.volume || audio.state !== 'running' || level < 0.035) return
    const t = audio.currentTime
    function pulse(hz, end, dur, vol, delay = 0, wave = 'sine') {
      const at = t + delay,
        amp = audio.createGain()
      let src
      if (wave === 'noise') {
        src = audio.createBufferSource()
        src.buffer = noise
        const filter = audio.createBiquadFilter()
        filter.frequency.value = hz
        filter.frequency.exponentialRampToValueAtTime(end, at + dur)
        src.connect(filter)
        filter.connect(amp)
      } else {
        src = audio.createOscillator()
        src.type = wave
        src.frequency.setValueAtTime(hz, at)
        src.frequency.exponentialRampToValueAtTime(end, at + dur)
        src.connect(amp)
      }
      amp.gain.setValueAtTime(level * vol, at)
      amp.gain.exponentialRampToValueAtTime(0.0002, at + dur)
      amp.connect(audio.destination)
      src.start(at)
      src.stop(at + dur)
    }
    if (type === 'shot') {
      const w = weapons[gun],
        d = gun === 3 ? 0.49 : gun === 2 ? 0.31 : w.category === 'SMG' ? 0.096 : 0.18
      pulse(3400 - 13 * w.damage, 120, d, 0.33, 0, 'noise')
      pulse(126 + gun * 12, 42, d * 0.87, 0.15, 0, 'triangle')
      pulse(3900, 590, 0.046, 0.08, 0.033, 'noise')
    } else if (type === 'step') pulse(460, 130, 0.105, 0.11, 0, 'noise')
    else if (type === 'head') {
      pulse(1480, 1395, 0.28, 0.13)
      pulse(2960, 2870, 0.19, 0.041)
    } else if (type === 'reload') {
      pulse(3800, 880, 0.09, 0.21, 0, 'noise')
      pulse(4200, 1240, 0.1, 0.22, 0.28, 'noise')
    } else if (type === 'wall' || type === 'boom') {
      pulse(178, 37, 0.48, 0.28)
      pulse(840, 110, 0.58, 0.45, 0, 'noise')
    } else if (type === 'zone') pulse(760, 760, 0.23, 0.082)
    else if (type === 'heal') pulse(244, 502, 2.9, 0.065)
    else if (type === 'victory') {
      for (const [delay, hz] of [
        [0, 329.63],
        [0.13, 493.88],
        [0.32, 739.99],
        [0.53, 659.25],
        [0.53, 987.77],
        [0.53, 415.3],
      ])
        pulse(hz, hz * 1.001, delay > 0.5 ? 1.45 : 0.37, 0.089, delay, 'triangle')
    } else if (type === 'skill' || type === 'eject') pulse(183, 881, 0.47, 0.095, 0, 'triangle')
    else if (type === 'swing') pulse(1870, 110, 0.24, 0.15, 0, 'noise')
    else pulse(type === 'hit' ? 821 : 355, 126, 0.091, 0.092)
  }
  return { effect, enableAudio }
}
