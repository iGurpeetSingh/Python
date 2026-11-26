import { useEffect, useRef, useState } from 'react';
import { Bot, CheckCheck, MessageCircle, Paperclip, Send, Settings, Smile, Users, X, Zap } from 'lucide-react';
import { ChatMessageEventType } from '@ably/chat';
import { chatClient } from './realtime';

type Identity = { clientId: string; displayName: string };
type UiMessage = { id: string; sender: string; text: string; time: string; kind: 'incoming' | 'outgoing' | 'bot' };
type Member = { clientId: string; name: string };
const ROOM = 'nixora:general';

function mapMessage(message: any, ownId: string): UiMessage {
  const bot = message.clientId === 'nixora-ai-agent';
  const label = typeof message.metadata?.senderName === 'string' ? message.metadata.senderName : '';
  return {
    id: String(message.serial || message.id),
    sender: bot ? 'Nixora AI' : label || String(message.clientId || 'Guest').slice(0, 22),
    text: String(message.text || ''),
    time: message.timestamp ? new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '',
    kind: bot ? 'bot' : message.clientId === ownId ? 'outgoing' : 'incoming',
  };
}

export default function App() {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [profile, setProfile] = useState(() => localStorage.getItem('nixora.displayName') || '');
  const [connection, setConnection] = useState('Connecting');
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [typing, setTyping] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [health, setHealth] = useState({ ablyConfigured: false, groqConfigured: false });
  const [sending, setSending] = useState(false);
  const [settings, setSettings] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef<any>(null);

  async function refreshPresence(room: any) {
    try {
      const active = await room.presence.get();
      const unique = new Map<string, Member>();
      active.forEach((member: any) => {
        unique.set(member.clientId, {
          clientId: member.clientId,
          name: typeof member.data?.nickname === 'string' ? member.data.nickname : member.clientId,
        });
      });
      setMembers(Array.from(unique.values()));
    } catch { /* reconnect can briefly interrupt presence reads */ }
  }

  useEffect(() => {
    let cancelled = false;
    let messageSub: any;
    let presenceSub: any;
    let typingSub: any;
    let statusSub: any;
    let room: any;

    const connect = async () => {
      try {
        const sessionResponse = await fetch('/api/session', { credentials: 'include', cache: 'no-store' });
        if (!sessionResponse.ok) throw new Error('Guest session could not start.');
        const session = await sessionResponse.json() as Identity;
        if (cancelled) return;
        setIdentity(session);
        setProfile((current) => current || session.displayName);

        const healthResponse = await fetch('/api/health', { cache: 'no-store' });
        if (healthResponse.ok && !cancelled) setHealth(await healthResponse.json());

        room = await chatClient.rooms.get(ROOM, {
          presence: { enableEvents: true, syncPresenceOnEntry: true },
          typing: { heartbeatThrottleMs: 1500 },
        });
        if (cancelled) return;
        roomRef.current = room;

        messageSub = room.messages.subscribe((event: any) => {
          if (event.type !== ChatMessageEventType.Created) return;
          const message = mapMessage(event.message, session.clientId);
          setMessages((old) => old.some((item) => item.id === message.id) ? old : [...old, message]);
        });
        presenceSub = room.presence.subscribe(() => void refreshPresence(room));
        typingSub = room.typing.subscribe((event: any) => {
          const ids = Array.from(event.currentlyTyping as Set<string>);
          setTyping(ids.filter((id) => id !== session.clientId).map((id) => id.slice(0, 18)));
        });
        statusSub = room.onStatusChange((change: any) => setConnection(String(change.current)));

        await room.attach();
        if (cancelled) return;

        const history = await messageSub.historyBeforeSubscribe({ limit: 50 });
        if (!cancelled) {
          const previous = history.items
            .slice()
            .sort((a: any, b: any) => Number(a.timestamp) - Number(b.timestamp))
            .map((message: any) => mapMessage(message, session.clientId));
          setMessages((old) => {
            const combined = [...previous, ...old];
            return combined.filter((item, index) => combined.findIndex((candidate) => candidate.id === item.id) === index);
          });
        }

        await room.presence.enter({
          nickname: localStorage.getItem('nixora.displayName') || session.displayName,
          status: 'online',
        });
        await refreshPresence(room);
        if (!cancelled) setConnection('Connected');
      } catch (cause) {
        if (!cancelled) {
          setConnection('Disconnected');
          setError(cause instanceof Error ? cause.message : 'Unable to connect.');
        }
      }
    };

    void connect();
    return () => {
      cancelled = true;
      messageSub?.unsubscribe();
      presenceSub?.unsubscribe();
      typingSub?.unsubscribe();
      statusSub?.off?.();
      if (room) {
        void room.presence.leave().catch(() => undefined);
        void room.detach().catch(() => undefined);
      }
      roomRef.current = null;
    };
  }, []);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length, typing.length]);

  const updateName = async (value: string) => {
    const name = value.trim().slice(0, 32);
    if (!name) return;
    setProfile(name);
    localStorage.setItem('nixora.displayName', name);
    try {
      await roomRef.current?.presence.update({ nickname: name, status: 'online' });
      await refreshPresence(roomRef.current);
    } catch {
      setError('Name saved; online status will refresh after reconnecting.');
    }
  };

  const send = async () => {
    const text = draft.trim();
    const room = roomRef.current;
    if (!text || !room || sending || connection !== 'Connected') return;
    setSending(true);
    setError('');
    setDraft('');
    try {
      await room.typing.stop();
      await room.messages.send({
        text,
        metadata: { senderName: profile || identity?.displayName || 'Guest' },
      });
    } catch (cause) {
      setDraft(text);
      setError(cause instanceof Error ? cause.message : 'Message could not be sent.');
    } finally {
      setSending(false);
    }
  };

  const changeDraft = (value: string) => {
    setDraft(value);
    if (!roomRef.current) return;
    if (value.trim()) void roomRef.current.typing.keystroke().catch(() => undefined);
    else void roomRef.current.typing.stop().catch(() => undefined);
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">N</span><b>Nixora</b><button className="theme-btn" onClick={() => document.body.classList.toggle('light-mode')}>◐</button></div>
        <div className="side-label">WORKSPACE</div>
        <div className="nav-item nav-active"><MessageCircle size={18}/> Live Chat <span className="nav-count">1</span></div>
        <div className="side-section">
          <div className="side-label">ROOM</div>
          <div className="app-link"><span className="bot-icon">#</span> Nixora Global</div>
          <div className="app-link"><Users size={16}/> {members.length} online now</div>
        </div>
        <div className="side-section">
          <div className="side-label">SERVICES</div>
          <div className="app-link"><span className={connection === 'Connected' ? 'online-dot' : 'connection-dot'}/>{connection}</div>
          <div className="app-link"><span className="bot-icon pink"><Bot size={15}/></span> Groq AI {health.groqConfigured ? 'configured' : 'missing key'}</div>
        </div>
        <div className="promo"><span className="promo-zap"><Zap/></span><b>Live messaging enabled</b><small>Messages sync across devices through Ably.</small></div>
        <div className="profile">
          <span className="avatar profile-avatar">{(profile || identity?.displayName || 'G').slice(0, 2).toUpperCase()}</span>
          <span><b>{profile || identity?.displayName || 'Connecting…'}</b><small>Guest · this browser</small></span>
          <button className="profile-settings" onClick={() => setSettings(!settings)}><Settings size={17}/></button>
        </div>
        {settings && <div className="profile-edit"><label htmlFor="display-name">Display name</label><input id="display-name" value={profile} onChange={(event) => setProfile(event.target.value)} onBlur={() => void updateName(profile)} maxLength={32}/><small>Shown to other members in this room.</small></div>}
      </aside>

      <main className="main-area">
        <section className="chat-list">
          <header className="list-header">
            <div><h2>Live rooms <span>1</span></h2><small>Real-time conversations</small></div>
            <div className="header-actions"><span className="connection-pill"><i className={connection === 'Connected' ? 'online-dot' : 'connection-dot'}/>{connection}</span></div>
          </header>
          <div className="chat-list-scroll">
            <div className="chat-item selected"><span className="avatar group-avatar">#</span><span className="chat-meta"><b>Nixora Global Room</b><small>Shared room · all participants</small></span><span className="chat-time">{members.length} online</span></div>
          </div>
          <div className="room-help"><b>Connect another device</b><p>Open the same Nixora website on your other laptop or phone. It joins this room automatically.</p><code>nixora:general</code></div>
        </section>

        <section className="conversation">
          <header className="conversation-header">
            <span className="avatar group-avatar">#</span>
            <div className="conversation-title"><b>Nixora Global Room</b><small><i className="online-dot"/> {members.length} online · {typing.length ? typing.join(', ') + ' typing…' : 'Live chat active'}</small></div>
            <div className="conversation-tools"><span className="agent-toggle agent-on"><span/>Ably Live</span><span className="agent-toggle"><span className="ai-dot"/>Groq {health.groqConfigured ? 'Ready' : 'Not set'}</span></div>
          </header>
          <div className="message-area" ref={listRef}>
            <div className="date-divider"><span>Nixora Global Room</span></div>
            {messages.length === 0 && <div className="empty-live"><span className="bot-icon">#</span><b>Your live room is ready</b><p>Open Nixora on another device and send a message. It will appear here instantly.</p></div>}
            {messages.map((item) => (
              <div key={item.id} className={'message-row ' + (item.kind === 'outgoing' ? 'mine' : '')}>
                <div className={'message-avatar ' + (item.kind === 'bot' ? 'bot-avatar' : '')}>{item.kind === 'bot' ? '✳' : item.sender.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</div>
                <div className="message-content">
                  <div className="message-byline">{item.sender} <span>· {item.time}</span></div>
                  <div className="bubble">{item.text}</div>
                  {item.kind === 'bot' && <small className="auto-tag"><Zap size={11}/> AI reply by Groq</small>}
                  {item.kind === 'outgoing' && <span className="read-receipt"><CheckCheck size={14}/></span>}
                </div>
              </div>
            ))}
            {typing.length > 0 && <div className="typing-line"><span className="bot-icon">✳</span><b>{typing.join(', ')} typing</b><i/><i/><i/></div>}
          </div>
          {error && <div className="status-banner" role="status">{error}<button onClick={() => setError('')}><X size={14}/></button></div>}
          <div className="composer">
            <div className="composer-inner">
              <button className="compose-icon" onClick={() => setError('File sharing will be added after live text chat is verified.')} title="Attach file"><Paperclip size={19}/></button>
              <div className="compose-input"><input placeholder={connection === 'Connected' ? 'Message everyone in Nixora Global Room…' : 'Connecting to live room…'} value={draft} onChange={(event) => changeDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(); } }} disabled={connection !== 'Connected' || sending}/></div>
              <button className="compose-icon" onClick={() => changeDraft(draft + ' 🙂')} title="Add emoji"><Smile size={19}/></button>
              <button className="send-btn" onClick={() => void send()} disabled={connection !== 'Connected' || sending || !draft.trim()}><Send size={17}/></button>
            </div>
            <div className="composer-hint">Enter to send <span>Live via Ably · AI auto-reply starts after webhook setup</span></div>
          </div>
        </section>
      </main>
    </div>
  );
}
