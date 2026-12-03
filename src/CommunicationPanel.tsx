import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, CheckCheck, Loader2, MessageCircle, Plus, RefreshCw, Search, Send, Users, X } from 'lucide-react';

type ChatUser = { id: string; username: string; displayName: string; role: 'student' | 'teacher'; batchId?: string };
type Conversation = {
  id: string; type: 'direct' | 'classroom'; title: string; batchId: string;
  classroomId?: string; participantIds: string[]; unreadCount: number;
  lastMessage?: string; lastMessageAt?: number; lastSenderId?: string;
};
type Message = {
  id: string; conversationId: string; senderId: string; senderName: string;
  senderRole: string; text: string; readBy: string[]; createdAt: number;
};
type Props = { user: { id: string; role: 'admin' | 'teacher' | 'student'; displayName: string }; notify: (message: string, kind?: 'success' | 'error' | 'info') => void };

async function chatApi<T = any>(action: string, method: 'GET' | 'POST' = 'GET', body?: any, query?: Record<string, string>): Promise<T> {
  const params = new URLSearchParams({ action: 'dd-' + action, ...(query || {}) });
  const response = await fetch('/api/school?' + params.toString(), {
    method, credentials: 'same-origin',
    headers: method === 'POST' ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
    ...(method === 'POST' ? { body: JSON.stringify(body || {}) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || 'Message request failed (' + response.status + ').');
  return data as T;
}
function chatTime(value?: number) {
  if (!value) return '';
  return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
function chatDay(value?: number) {
  if (!value) return '';
  return new Date(value).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}

export function CommunicationPanel({ user, notify }: Props) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [contacts, setContacts] = useState<ChatUser[]>([]);
  const [activeId, setActiveId] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [contactSearch, setContactSearch] = useState('');
  const [showContacts, setShowContacts] = useState(false);
  const [loading, setLoading] = useState(true);
  const [messageLoading, setMessageLoading] = useState(false);
  const [sending, setSending] = useState(false);

  const active = conversations.find((item) => item.id === activeId) || null;
  const filteredConversations = useMemo(() => conversations.filter((item) => item.title.toLowerCase().includes(search.toLowerCase())), [conversations, search]);
  const filteredContacts = useMemo(() => contacts.filter((item) => item.displayName.toLowerCase().includes(contactSearch.toLowerCase()) || item.username.toLowerCase().includes(contactSearch.toLowerCase())), [contacts, contactSearch]);
  const loadLists = async (first = false) => {
    if (first) setLoading(true);
    try {
      const [chatList, contactList] = await Promise.all([
        chatApi<{ items: Conversation[] }>('chat-list'),
        chatApi<{ items: ChatUser[] }>('chat-contacts'),
      ]);
      setConversations(chatList.items || []);
      setContacts(contactList.items || []);
      setActiveId((current) => current && chatList.items?.some((item) => item.id === current) ? current : (chatList.items?.[0]?.id || ''));
    } catch (error) {
      if (first) notify(error instanceof Error ? error.message : 'Your conversations could not load.', 'error');
    } finally { if (first) setLoading(false); }
  };
  const loadMessages = async (conversationId: string, initial = false) => {
    if (initial) setMessageLoading(true);
    try {
      const data = await chatApi<{ messages: Message[] }>('chat-messages', 'GET', undefined, { conversationId });
      setMessages(data.messages || []);
      setConversations((old) => old.map((item) => item.id === conversationId ? { ...item, unreadCount: 0 } : item));
    } catch (error) {
      if (initial) notify(error instanceof Error ? error.message : 'Messages could not load.', 'error');
    } finally { if (initial) setMessageLoading(false); }
  };
  useEffect(() => { void loadLists(true); }, [user.id]);
  useEffect(() => {
    const timer = window.setInterval(() => { void loadLists(false); }, 7000);
    return () => window.clearInterval(timer);
  }, [user.id]);
  useEffect(() => {
    if (!activeId) { setMessages([]); return; }
    void loadMessages(activeId, true);
    const timer = window.setInterval(() => { void loadMessages(activeId, false); }, 5000);
    return () => window.clearInterval(timer);
  }, [activeId]);
  const startChat = async (contact: ChatUser) => {
    try {
      const data = await chatApi<{ conversation: Conversation }>('start-direct-chat', 'POST', { peerId: contact.id });
      setShowContacts(false); setContactSearch('');
      await loadLists(false);
      setActiveId(data.conversation.id);
      notify('Direct conversation opened.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Conversation could not be started.', 'error'); }
  };
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!active || !draft.trim() || sending) return;
    setSending(true);
    try {
      const data = await chatApi<{ message: Message; conversation: Conversation }>('send-chat-message', 'POST', { conversationId: active.id, text: draft.trim() });
      setMessages((old) => [...old.filter((message) => message.id !== data.message.id), data.message]);
      setDraft('');
      setConversations((old) => old.map((item) => item.id === active.id ? { ...item, lastMessage: data.message.text, lastMessageAt: data.message.createdAt, lastSenderId: user.id, unreadCount: 0 } : item).sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0)));
    } catch (error) { notify(error instanceof Error ? error.message : 'Your message could not be sent.', 'error'); }
    finally { setSending(false); }
  };
  const startGroupChat = async (conversation: Conversation) => {
    try {
      await chatApi('start-classroom-chat', 'POST', { classroomId: conversation.classroomId });
      setActiveId(conversation.id);
    } catch (error) { notify(error instanceof Error ? error.message : 'Classroom chat could not be opened.', 'error'); }
  };

  if (loading) return <div className="dd-loading"><Loader2 size={18}/> Loading your conversations…</div>;
  return <div className="dd-module">
    <div className="dd-heading"><div><span>STUDENT & TEACHER COMMUNICATION</span><h2>Messages & Classroom Chat</h2><p>{user.role === 'admin' ? 'View and participate in active classroom group discussions. Student-to-student direct chats stay within each batch.' : 'Start a private chat with a classmate or teacher, or use your classroom group. New messages refresh automatically while this page is open.'}</p></div><button className="dd-button light" onClick={() => void loadLists(false)}><RefreshCw size={14}/> Refresh</button></div>
    <div className="dd-chat-workspace">
      <aside className="dd-chat-sidebar">
        <div className="dd-chat-side-head"><b>Conversations</b>{user.role !== 'admin' && <button className="dd-chat-add" onClick={() => { setShowContacts((old) => !old); setContactSearch(''); }}><Plus size={14}/> New chat</button>}</div>
        <label className="dd-chat-search"><Search size={14}/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search conversations…"/></label>
        {showContacts && <div className="dd-contact-picker"><div className="dd-contact-picker-head"><b>Start a direct chat</b><button onClick={() => setShowContacts(false)}><X size={14}/></button></div><input value={contactSearch} onChange={(e) => setContactSearch(e.target.value)} placeholder="Find a classmate or teacher…"/>{filteredContacts.map((contact) => <button key={contact.id} onClick={() => void startChat(contact)}><span className="dd-chat-avatar">{contact.displayName.slice(0, 1).toUpperCase()}</span><span><b>{contact.displayName}</b><small>{contact.role} · @{contact.username}</small></span></button>)}{!filteredContacts.length && <small className="dd-chat-no-contacts">No eligible contacts in your classroom or batch.</small>}</div>}
        <div className="dd-conversation-list">{filteredConversations.map((conversation) => <button key={conversation.id} className={'dd-conversation-item' + (activeId === conversation.id ? ' active' : '')} onClick={() => conversation.type === 'classroom' ? void startGroupChat(conversation) : setActiveId(conversation.id)}><span className="dd-chat-avatar">{conversation.type === 'classroom' ? <Users size={15}/> : conversation.title.slice(0, 1).toUpperCase()}</span><span><b>{conversation.title}</b><small>{conversation.type === 'classroom' ? 'Classroom group' : 'Direct message'} · {conversation.lastMessage || 'Start the conversation'}</small></span>{conversation.unreadCount > 0 && <em>{conversation.unreadCount > 9 ? '9+' : conversation.unreadCount}</em>}</button>)}</div>
        {!conversations.length && !showContacts && <div className="dd-chat-side-empty"><MessageCircle size={21}/><b>No conversations yet</b><small>{user.role === 'admin' ? 'Active classroom group chats appear here. Create or activate a classroom to start a group.' : 'Start a direct chat or open a classroom group.'}</small></div>}
      </aside>
      <section className="dd-chat-main">
        {active ? <>
          <header className="dd-chat-main-head"><span className="dd-chat-avatar">{active.type === 'classroom' ? <Users size={16}/> : active.title.slice(0, 1).toUpperCase()}</span><span><b>{active.title}</b><small>{active.type === 'classroom' ? 'Classroom discussion group' : 'Private one-to-one conversation'}</small></span></header>
          <div className="dd-chat-messages">
            {messageLoading && !messages.length && <div className="dd-chat-wait"><Loader2 size={16}/> Loading messages…</div>}
            {messages.map((message, index) => {
              const mine = message.senderId === user.id;
              const showDay = index === 0 || chatDay(message.createdAt) !== chatDay(messages[index - 1].createdAt);
              return <div key={message.id} className="dd-chat-message-wrap">
                {showDay && <div className="dd-chat-day"><span>{chatDay(message.createdAt)}</span></div>}
                <div className={'dd-chat-bubble ' + (mine ? 'mine' : 'theirs')}>
                  {!mine && active.type === 'classroom' && <small className="dd-chat-sender">{message.senderName} · {message.senderRole}</small>}
                  <p>{message.text}</p>
                  <small className="dd-chat-meta">{chatTime(message.createdAt)} {mine && (message.readBy.length > 1 ? <CheckCheck size={12}/> : <Check size={12}/>)}</small>
                </div>
              </div>;
            })}
            {!messages.length && !messageLoading && <div className="dd-chat-wait"><MessageCircle size={22}/><b>No messages yet</b><span>Send the first message to begin this conversation.</span></div>}
          </div>
          <form className="dd-chat-compose" onSubmit={send}><input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Write a message…" maxLength={4000}/><button className="dd-button primary" disabled={sending || !draft.trim()}>{sending ? <Loader2 size={14}/> : <Send size={14}/>} Send</button></form>
        </> : <div className="dd-chat-placeholder"><MessageCircle size={28}/><b>Select a conversation</b><p>Choose a classroom group or direct message on the left.</p></div>}
      </section>
    </div>
  </div>;
}
