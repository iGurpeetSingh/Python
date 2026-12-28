// Voice is opt-in. Signalling stays inside the team room. Audio travels directly between browsers.
export function voice(send, toast, button, opts) {
  let stream,
    epoch = 0
  const peers = new Map()
  const signal = (to, data) => send({ type: 'voice', to, data })
  function stop() {
    epoch++
    stream?.getTracks().forEach((t) => t.stop())
    stream = null
    for (const [id, v] of peers) {
      v.pc.close()
      v.audio.srcObject = null
      signal(id, { leave: true })
    }
    peers.clear()
    button.classList.remove('active')
    button.setAttribute('aria-pressed', 'false')
  }
  function create(id) {
    const pc = new RTCPeerConnection(),
      audio = new Audio()
    const v = { pc, audio, pending: [] }
    peers.set(id, v)
    audio.muted = !opts.volume
    pc.ontrack = (e) => {
      audio.srcObject = e.streams[0]
      audio.play().catch(() => toast('Tap speaker to hear teammates'))
    }
    pc.onicecandidate = (e) => {
      if (e.candidate && peers.get(id) === v) signal(id, { ice: e.candidate })
    }
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') toast('Voice connection failed on this network')
    }
    for (const track of stream.getTracks()) pc.addTrack(track, stream)
    return v
  }
  async function receive({ from, data }) {
    if (!stream || !data) return
    try {
      if (data.leave) {
        const old = peers.get(from)
        if (old) {
          old.pc.close()
          old.audio.srcObject = null
          peers.delete(from)
        }
        return
      }
      const v = peers.get(from) || create(from),
        pc = v.pc
      if (data.hello) {
        if (pc.signalingState !== 'stable' || pc.localDescription) return
        await pc.setLocalDescription(await pc.createOffer())
        signal(from, { desc: pc.localDescription })
      } else if (data.desc) {
        if (data.desc.type === 'offer' && pc.signalingState !== 'stable' && from > data.to) return
        await pc.setRemoteDescription(data.desc)
        if (data.desc.type === 'offer') {
          await pc.setLocalDescription(await pc.createAnswer())
          signal(from, { desc: pc.localDescription })
        }
        for (const c of v.pending.splice(0)) await pc.addIceCandidate(c)
      } else if (data.ice) {
        if (pc.remoteDescription) await pc.addIceCandidate(data.ice)
        else v.pending.push(data.ice)
      }
    } catch {
      toast('Voice connection unavailable')
    }
  }
  async function toggle(team) {
    if (stream) {
      stop()
      return
    }
    if (!team.length) return toast('Voice needs a human teammate in Friends mode')
    const request = ++epoch
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (epoch !== request) {
        mic.getTracks().forEach((t) => t.stop())
        return
      }
      stream = mic
      button.classList.add('active')
      button.setAttribute('aria-pressed', 'true')
      team.forEach((q) => signal(q.id, { hello: true }))
      toast('Mic on • Teammates must enable voice too')
    } catch {
      toast('Microphone unavailable. Check site permissions.')
    }
  }
  return {
    stop,
    toggle,
    receive,
    mute() {
      for (const v of peers.values()) {
        v.audio.muted = !opts.volume
        if (opts.volume && v.audio.srcObject) v.audio.play().catch(() => {})
      }
    },
  }
}
