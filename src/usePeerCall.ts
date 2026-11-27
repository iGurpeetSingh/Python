import { useCallback, useEffect, useRef, useState } from 'react';
import { getRtcSignalChannel } from './realtime';

export type CallMode = 'voice' | 'video';
export type CallStatus = 'idle' | 'calling' | 'ringing' | 'connecting' | 'active';

type CallSignal = {
  type: 'offer' | 'answer' | 'ice' | 'end' | 'reject' | 'busy';
  callId: string;
  from: string;
  to: string;
  mode: CallMode;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
};

type Options = {
  chatId: string;
  myUserId: string;
  remoteUserId: string;
  enabled: boolean;
};

const GOOGLE_STUN = [{ urls: 'stun:stun.l.google.com:19302' }];

export function usePeerCall({ chatId, myUserId, remoteUserId, enabled }: Options) {
  const [status, setStatusState] = useState<CallStatus>('idle');
  const [mode, setMode] = useState<CallMode>('voice');
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [incoming, setIncoming] = useState<{ mode: CallMode; callId: string } | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(true);
  const [error, setError] = useState('');

  const statusRef = useRef<CallStatus>('idle');
  const modeRef = useRef<CallMode>('voice');
  const channelRef = useRef<any>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const remoteRef = useRef<MediaStream | null>(null);
  const callIdRef = useRef('');
  const incomingRef = useRef<CallSignal | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const facingModeRef = useRef<'user' | 'environment'>('user');

  const updateStatus = useCallback((next: CallStatus) => {
    statusRef.current = next;
    setStatusState(next);
  }, []);

  const publish = useCallback(async (signal: Omit<CallSignal, 'from' | 'to'>) => {
    const channel = channelRef.current;
    if (!channel) throw new Error('Call signaling is not connected. Reopen this private chat and try again.');
    await channel.publish('rtc-signal', {
      ...signal,
      from: myUserId,
      to: remoteUserId,
    });
  }, [myUserId, remoteUserId]);

  const clearCall = useCallback(() => {
    const peer = peerRef.current;
    if (peer) {
      peer.onicecandidate = null;
      peer.ontrack = null;
      peer.onconnectionstatechange = null;
      peer.close();
    }
    peerRef.current = null;
    localRef.current?.getTracks().forEach((track) => track.stop());
    remoteRef.current?.getTracks().forEach((track) => track.stop());
    localRef.current = null;
    remoteRef.current = null;
    callIdRef.current = '';
    incomingRef.current = null;
    pendingIceRef.current = [];
    setLocalStream(null);
    setRemoteStream(null);
    setIncoming(null);
    setMuted(false);
    setCameraOn(true);
    setError('');
    updateStatus('idle');
  }, [updateStatus]);

  const flushPendingIce = useCallback(async (peer: RTCPeerConnection) => {
    const candidates = pendingIceRef.current.splice(0);
    for (const candidate of candidates) {
      try { await peer.addIceCandidate(new RTCIceCandidate(candidate)); }
      catch (candidateError) { console.warn('Ignoring an invalid early ICE candidate', candidateError); }
    }
  }, []);

  const makePeer = useCallback(async (callId: string, callMode: CallMode, stream: MediaStream) => {
    let iceServers: RTCIceServer[] = GOOGLE_STUN;
    try {
      const response = await fetch('/api/rtc-config', { credentials: 'include', cache: 'no-store' });
      if (response.ok) {
        const config = await response.json() as { iceServers?: RTCIceServer[] };
        if (Array.isArray(config.iceServers) && config.iceServers.length) {
          iceServers = [...GOOGLE_STUN, ...config.iceServers];
        }
      }
    } catch (configError) {
      console.warn('Using STUN-only calling because TURN configuration is unavailable', configError);
    }

    const peer = new RTCPeerConnection({ iceServers });
    peerRef.current = peer;
    stream.getTracks().forEach((track) => peer.addTrack(track, stream));
    peer.onicecandidate = (event) => {
      if (!event.candidate || callIdRef.current !== callId) return;
      void publish({
        type: 'ice',
        callId,
        mode: callMode,
        candidate: event.candidate.toJSON(),
      }).catch((publishError) => setError(publishError instanceof Error ? publishError.message : 'Call network candidate could not be sent.'));
    };
    peer.ontrack = (event) => {
      const next = event.streams?.[0] || new MediaStream([event.track]);
      remoteRef.current = next;
      setRemoteStream(next);
    };
    peer.onconnectionstatechange = () => {
      if (callIdRef.current !== callId) return;
      if (peer.connectionState === 'connected') updateStatus('active');
      if (peer.connectionState === 'failed') setError('Network connection failed. Try again on another network or enable TURN relay.');
      if (peer.connectionState === 'disconnected') setError('Network interrupted. Trying to reconnect…');
    };
    return peer;
  }, [publish, updateStatus]);

  const startCall = useCallback(async (callMode: CallMode) => {
    if (!enabled || !remoteUserId || statusRef.current !== 'idle') return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This installed browser does not provide camera/microphone access. Update Android System WebView and retry.');
      return;
    }
    try {
      setError('');
      const callId = crypto.randomUUID();
      callIdRef.current = callId;
      modeRef.current = callMode;
      setMode(callMode);
      updateStatus('calling');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: callMode === 'video' ? { facingMode: { ideal: facingModeRef.current } } : false,
      });
      localRef.current = stream;
      setLocalStream(stream);
      setCameraOn(callMode === 'video');
      const peer = await makePeer(callId, callMode, stream);
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await publish({ type: 'offer', callId, mode: callMode, sdp: peer.localDescription || offer });
    } catch (callError) {
      clearCall();
      setError(callError instanceof Error ? callError.message : 'Could not start the call. Check microphone/camera permissions.');
    }
  }, [clearCall, enabled, makePeer, publish, remoteUserId, updateStatus]);

  const acceptCall = useCallback(async () => {
    const offer = incomingRef.current;
    if (!offer || !offer.sdp || statusRef.current !== 'ringing') return;
    try {
      setError('');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: offer.mode === 'video' ? { facingMode: { ideal: facingModeRef.current } } : false,
      });
      localRef.current = stream;
      setLocalStream(stream);
      setCameraOn(offer.mode === 'video');
      const peer = await makePeer(offer.callId, offer.mode, stream);
      await peer.setRemoteDescription(new RTCSessionDescription(offer.sdp));
      await flushPendingIce(peer);
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      await publish({ type: 'answer', callId: offer.callId, mode: offer.mode, sdp: peer.localDescription || answer });
      updateStatus('connecting');
    } catch (callError) {
      setError(callError instanceof Error ? callError.message : 'Could not accept the call. Check microphone/camera permissions.');
      try { await publish({ type: 'reject', callId: offer.callId, mode: offer.mode }); } catch { /* best effort */ }
      clearCall();
    }
  }, [clearCall, flushPendingIce, makePeer, publish, updateStatus]);

  const rejectCall = useCallback(async () => {
    const offer = incomingRef.current;
    if (offer) {
      try { await publish({ type: 'reject', callId: offer.callId, mode: offer.mode }); } catch { /* best effort */ }
    }
    clearCall();
  }, [clearCall, publish]);

  const endCall = useCallback(async () => {
    const callId = callIdRef.current;
    if (callId && statusRef.current !== 'idle') {
      try { await publish({ type: 'end', callId, mode: modeRef.current }); } catch { /* best effort */ }
    }
    clearCall();
  }, [clearCall, publish]);

  const toggleMute = useCallback(() => {
    const tracks = localRef.current?.getAudioTracks() || [];
    if (!tracks.length) return;
    const next = !muted;
    tracks.forEach((track) => { track.enabled = !next; });
    setMuted(next);
  }, [muted]);

  const toggleCamera = useCallback(() => {
    const tracks = localRef.current?.getVideoTracks() || [];
    if (!tracks.length) return;
    const next = !cameraOn;
    tracks.forEach((track) => { track.enabled = next; });
    setCameraOn(next);
  }, [cameraOn]);

  const switchCamera = useCallback(async () => {
    if (!localRef.current || !peerRef.current) return;
    try {
      const nextFacing = facingModeRef.current === 'user' ? 'environment' : 'user';
      const cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { exact: nextFacing } },
        audio: false,
      });
      const nextTrack = cameraStream.getVideoTracks()[0];
      if (!nextTrack) throw new Error('The selected camera is not available on this device.');
      const sender = peerRef.current.getSenders().find((item) => item.track?.kind === 'video');
      if (!sender) throw new Error('This is an audio-only call.');
      await sender.replaceTrack(nextTrack);
      const current = localRef.current;
      const previousTrack = current.getVideoTracks()[0];
      if (previousTrack) {
        current.removeTrack(previousTrack);
        previousTrack.stop();
      }
      current.addTrack(nextTrack);
      facingModeRef.current = nextFacing;
      setLocalStream(new MediaStream(current.getTracks()));
    } catch (switchError) {
      setError(switchError instanceof Error ? switchError.message : 'Could not switch camera.');
    }
  }, []);

  useEffect(() => {
    if (!enabled || !chatId || !myUserId || !remoteUserId) return;
    const channel = getRtcSignalChannel(chatId);
    channelRef.current = channel;
    let disposed = false;
    const onSignal = async (message: any) => {
      const signal = message?.data as CallSignal | undefined;
      if (!signal || signal.from !== remoteUserId || signal.to !== myUserId || !signal.callId) return;
      try {
        if (signal.type === 'offer') {
          if (!signal.sdp) return;
          if (statusRef.current !== 'idle') {
            await publish({ type: 'busy', callId: signal.callId, mode: signal.mode });
            return;
          }
          callIdRef.current = signal.callId;
          modeRef.current = signal.mode;
          incomingRef.current = signal;
          setMode(signal.mode);
          setIncoming({ callId: signal.callId, mode: signal.mode });
          updateStatus('ringing');
        } else if (signal.callId === callIdRef.current && signal.type === 'answer' && signal.sdp) {
          const peer = peerRef.current;
          if (!peer) return;
          await peer.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          await flushPendingIce(peer);
          updateStatus('connecting');
        } else if (signal.callId === callIdRef.current && signal.type === 'ice' && signal.candidate) {
          const peer = peerRef.current;
          if (!peer || !peer.remoteDescription) pendingIceRef.current.push(signal.candidate);
          else await peer.addIceCandidate(new RTCIceCandidate(signal.candidate));
        } else if (signal.callId === callIdRef.current && signal.type === 'busy') {
          setError('The other person is already on a call.');
          clearCall();
        } else if (signal.callId === callIdRef.current && (signal.type === 'end' || signal.type === 'reject')) {
          clearCall();
        }
      } catch (signalError) {
        if (!disposed) setError(signalError instanceof Error ? signalError.message : 'Call signaling failed.');
      }
    };
    channel.subscribe('rtc-signal', onSignal).catch((subscribeError: unknown) => {
      if (!disposed) setError(subscribeError instanceof Error ? subscribeError.message : 'Could not subscribe to call signaling.');
    });

    return () => {
      disposed = true;
      const currentCallId = callIdRef.current;
      if (currentCallId) {
        void channel.publish('rtc-signal', {
          type: 'end', callId: currentCallId, mode: modeRef.current, from: myUserId, to: remoteUserId,
        }).catch(() => undefined);
      }
      channel.unsubscribe('rtc-signal', onSignal);
      if (channelRef.current === channel) channelRef.current = null;
      clearCall();
    };
  }, [chatId, clearCall, enabled, flushPendingIce, myUserId, publish, remoteUserId, updateStatus]);

  useEffect(() => () => {
    peerRef.current?.close();
    localRef.current?.getTracks().forEach((track) => track.stop());
    remoteRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  return {
    status, mode, localStream, remoteStream, incoming, muted, cameraOn, error,
    startCall, acceptCall, rejectCall, endCall, toggleMute, toggleCamera, switchCamera,
  };
}
