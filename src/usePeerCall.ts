import { useCallback, useEffect, useRef, useState } from 'react';
import { getRtcSignalChannel } from './realtime';

export type CallMode = 'voice' | 'video';
export type CallStatus = 'idle' | 'calling' | 'ringing' | 'connecting' | 'active';

type ChatTarget = { chatId: string; userId: string };
type CallSignal = {
  type: 'offer' | 'answer' | 'ice' | 'end' | 'reject' | 'busy';
  callId: string;
  from: string;
  to: string;
  mode: CallMode;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
};
type Options = { chatTargets: ChatTarget[]; selectedChatId: string; myUserId: string };
export type IncomingCallInvite = { chatId: string; callId: string; mode: CallMode; fromUserId: string; callerName: string; sdp: RTCSessionDescriptionInit };
const GOOGLE_STUN: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];

export function usePeerCall({ chatTargets, selectedChatId, myUserId }: Options) {
  const [status, setStatusState] = useState<CallStatus>('idle');
  const [mode, setMode] = useState<CallMode>('voice');
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [incoming, setIncoming] = useState<{ mode: CallMode; callId: string } | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(true);
  const [error, setError] = useState('');
  const [chatId, setChatId] = useState('');
  const [turnConfigured, setTurnConfigured] = useState<boolean | null>(null);

  const statusRef = useRef<CallStatus>('idle');
  const modeRef = useRef<CallMode>('voice');
  const channelMapRef = useRef<Map<string, any>>(new Map());
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const remoteRef = useRef<MediaStream | null>(null);
  const callIdRef = useRef('');
  const activeChatIdRef = useRef('');
  const activeRemoteUserRef = useRef('');
  const incomingRef = useRef<CallSignal | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const facingModeRef = useRef<'user' | 'environment'>('user');
  const normalizedTargets = chatTargets.filter((target) => target.chatId && target.userId);
  const targetsKey = JSON.stringify(normalizedTargets.map((target) => ({ chatId: target.chatId, userId: target.userId })).sort((a, b) => a.chatId.localeCompare(b.chatId)));
  const targetsRef = useRef<ChatTarget[]>([]);
  targetsRef.current = normalizedTargets;

  const updateStatus = useCallback((next: CallStatus) => {
    statusRef.current = next;
    setStatusState(next);
  }, []);

  const publish = useCallback(async (signal: Omit<CallSignal, 'from' | 'to'>) => {
    const activeChatId = activeChatIdRef.current;
    const remoteUserId = activeRemoteUserRef.current;
    const channel = channelMapRef.current.get(activeChatId);
    if (!channel || !activeChatId || !remoteUserId) throw new Error('Call signaling is not ready. Reopen Nixora and try again.');
    await channel.publish('rtc-signal', { ...signal, from: myUserId, to: remoteUserId });
  }, [myUserId]);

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
    activeChatIdRef.current = '';
    activeRemoteUserRef.current = '';
    incomingRef.current = null;
    pendingIceRef.current = [];
    setLocalStream(null);
    setRemoteStream(null);
    setIncoming(null);
    setMuted(false);
    setCameraOn(true);
    setChatId('');
    setTurnConfigured(null);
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
    let hasTurn = false;
    try {
      const response = await fetch('/api/rtc-config', { credentials: 'include', cache: 'no-store' });
      if (response.ok) {
        const config = await response.json() as { iceServers?: RTCIceServer[]; turnConfigured?: boolean };
        if (Array.isArray(config.iceServers) && config.iceServers.length) iceServers = config.iceServers;
        hasTurn = config.turnConfigured === true;
      }
    } catch (configError) {
      console.warn('Using STUN-only calling because TURN configuration is unavailable', configError);
    }
    setTurnConfigured(hasTurn);
    const peer = new RTCPeerConnection({ iceServers });
    peerRef.current = peer;
    stream.getTracks().forEach((track) => peer.addTrack(track, stream));
    peer.onicecandidate = (event) => {
      if (!event.candidate || callIdRef.current !== callId) return;
      void publish({ type: 'ice', callId, mode: callMode, candidate: event.candidate.toJSON() })
        .catch((publishError) => setError(publishError instanceof Error ? publishError.message : 'Call network candidate could not be sent.'));
    };
    peer.ontrack = (event) => {
      const next = event.streams?.[0] || new MediaStream([event.track]);
      remoteRef.current = next;
      setRemoteStream(next);
    };
    peer.onconnectionstatechange = () => {
      if (callIdRef.current !== callId) return;
      if (peer.connectionState === 'connected') {
        setError('');
        updateStatus('active');
      }
      if (peer.connectionState === 'failed') setError('Network connection failed. TURN relay enable करें या दोनों devices को दूसरे network पर आज़माएँ।');
      if (peer.connectionState === 'disconnected') setError('Network interrupted. Reconnecting…');
    };
    return peer;
  }, [publish, updateStatus]);

  const startCall = useCallback(async (callMode: CallMode, targetChatId?: string) => {
    if (!myUserId || statusRef.current !== 'idle') return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('इस browser में microphone/camera access उपलब्ध नहीं है। Android System WebView update करके दोबारा कोशिश करें।');
      return;
    }
    const target = targetsRef.current.find((item) => item.chatId === (targetChatId || selectedChatId));
    if (!target) {
      setError('पहले उस व्यक्ति की private chat खोलें जिसे call करना है।');
      return;
    }
    const channel = channelMapRef.current.get(target.chatId);
    if (!channel) {
      setError('Call channel अभी connect नहीं हुआ। कुछ seconds बाद दोबारा कोशिश करें।');
      return;
    }
    try {
      setError('');
      setTurnConfigured(null);
      activeChatIdRef.current = target.chatId;
      activeRemoteUserRef.current = target.userId;
      setChatId(target.chatId);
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
      const localOffer = peer.localDescription || offer;
      await publish({ type: 'offer', callId, mode: callMode, sdp: localOffer });
      void fetch('/api/calls', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ring', chatId: target.chatId, targetUserId: target.userId, callId, mode: callMode, offer: localOffer }),
      }).then(async (response) => {
        if (!response.ok) {
          const result = await response.json().catch(() => ({}));
          console.warn('Nixora background call alert was not sent:', result.error || response.status);
        }
      }).catch((notifyError) => console.warn('Nixora background call alert could not be requested:', notifyError));
    } catch (callError) {
      const message = callError instanceof Error ? callError.message : 'Could not start the call. Check microphone/camera permissions.';
      clearCall();
      setError(message);
    }
  }, [clearCall, makePeer, myUserId, publish, selectedChatId, updateStatus]);

  const clearPendingInvitation = useCallback((callId: string, chatId: string) => {
    if (!callId || !chatId) return;
    void fetch('/api/calls', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'clear', callId, chatId }),
    }).catch(() => undefined);
  }, []);

  const restoreIncomingCall = useCallback((invitation: IncomingCallInvite): boolean => {
    const target = targetsRef.current.find((item) => item.chatId === invitation.chatId && item.userId === invitation.fromUserId);
    if (!target || statusRef.current !== 'idle' || !invitation.sdp?.sdp) return false;
    const signal: CallSignal = {
      type: 'offer',
      callId: invitation.callId,
      mode: invitation.mode,
      from: target.userId,
      to: myUserId,
      sdp: invitation.sdp,
    };
    activeChatIdRef.current = target.chatId;
    activeRemoteUserRef.current = target.userId;
    callIdRef.current = invitation.callId;
    modeRef.current = invitation.mode;
    incomingRef.current = signal;
    setChatId(target.chatId);
    setTurnConfigured(null);
    setMode(invitation.mode);
    setIncoming({ callId: invitation.callId, mode: invitation.mode });
    updateStatus('ringing');
    return true;
  }, [myUserId, updateStatus]);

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
      clearPendingInvitation(offer.callId, activeChatIdRef.current);
      updateStatus('connecting');
    } catch (callError) {
      const message = callError instanceof Error ? callError.message : 'Could not accept the call. Check microphone/camera permissions.';
      try { await publish({ type: 'reject', callId: offer.callId, mode: offer.mode }); } catch { /* best effort */ }
      clearCall();
      setError(message);
    }
  }, [clearCall, clearPendingInvitation, flushPendingIce, makePeer, publish, updateStatus]);

  const rejectCall = useCallback(async () => {
    const offer = incomingRef.current;
    if (offer) {
      try { await publish({ type: 'reject', callId: offer.callId, mode: offer.mode }); } catch { /* best effort */ }
      clearPendingInvitation(offer.callId, activeChatIdRef.current);
    }
    clearCall();
  }, [clearCall, clearPendingInvitation, publish]);

  const endCall = useCallback(async () => {
    const callId = callIdRef.current;
    if (callId && statusRef.current !== 'idle') {
      try { await publish({ type: 'end', callId, mode: modeRef.current }); } catch { /* best effort */ }
      clearPendingInvitation(callId, activeChatIdRef.current);
    }
    clearCall();
  }, [clearCall, clearPendingInvitation, publish]);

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
      const cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { exact: nextFacing } }, audio: false });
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
    if (!myUserId) {
      clearCall();
      return;
    }
    const subscriptions: Array<{ channel: any; handler: (message: any) => void }> = [];
    const targets = JSON.parse(targetsKey) as ChatTarget[];
    const nextMap = new Map<string, any>();
    channelMapRef.current = nextMap;

    for (const target of targets) {
      const channel = getRtcSignalChannel(target.chatId);
      nextMap.set(target.chatId, channel);
      const onSignal = async (message: any) => {
        const signal = message?.data as CallSignal | undefined;
        if (!signal || signal.from !== target.userId || signal.to !== myUserId || !signal.callId) return;
        try {
          if (signal.type === 'offer') {
            if (!signal.sdp) return;
            if (statusRef.current !== 'idle') {
              await channel.publish('rtc-signal', { type: 'busy', callId: signal.callId, mode: signal.mode, from: myUserId, to: target.userId });
              return;
            }
            activeChatIdRef.current = target.chatId;
            activeRemoteUserRef.current = target.userId;
            callIdRef.current = signal.callId;
            modeRef.current = signal.mode;
            incomingRef.current = signal;
            setChatId(target.chatId);
            setTurnConfigured(null);
            setMode(signal.mode);
            setIncoming({ callId: signal.callId, mode: signal.mode });
            updateStatus('ringing');
          } else if (signal.callId === callIdRef.current && activeChatIdRef.current === target.chatId && signal.type === 'answer' && signal.sdp) {
            const peer = peerRef.current;
            if (!peer) return;
            await peer.setRemoteDescription(new RTCSessionDescription(signal.sdp));
            await flushPendingIce(peer);
            updateStatus('connecting');
          } else if (signal.callId === callIdRef.current && activeChatIdRef.current === target.chatId && signal.type === 'ice' && signal.candidate) {
            const peer = peerRef.current;
            if (!peer || !peer.remoteDescription) pendingIceRef.current.push(signal.candidate);
            else await peer.addIceCandidate(new RTCIceCandidate(signal.candidate));
          } else if (signal.callId === callIdRef.current && activeChatIdRef.current === target.chatId && signal.type === 'busy') {
            setError('The other person is already on a call.');
            clearCall();
          } else if (signal.callId === callIdRef.current && activeChatIdRef.current === target.chatId && (signal.type === 'end' || signal.type === 'reject')) {
            clearCall();
          }
        } catch (signalError) {
          setError(signalError instanceof Error ? signalError.message : 'Call signaling failed.');
        }
      };
      void channel.subscribe('rtc-signal', onSignal).catch((subscribeError: unknown) => {
        setError(subscribeError instanceof Error ? subscribeError.message : 'Could not subscribe to call signaling.');
      });
      subscriptions.push({ channel, handler: onSignal });
    }

    return () => {
      for (const subscription of subscriptions) void subscription.channel.unsubscribe('rtc-signal', subscription.handler);
    };
  }, [clearCall, flushPendingIce, myUserId, targetsKey, updateStatus]);

  useEffect(() => () => {
    peerRef.current?.close();
    localRef.current?.getTracks().forEach((track) => track.stop());
    remoteRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  return {
    status, mode, localStream, remoteStream, incoming, muted, cameraOn, error, chatId, turnConfigured,
    startCall, acceptCall, rejectCall, endCall, restoreIncomingCall, toggleMute, toggleCamera, switchCamera,
  };
}
