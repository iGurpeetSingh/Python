import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Activity, AlertTriangle, ArrowLeft, Bell, Bot, Camera, CheckCheck, ChevronRight, Clock3, Code2, Download, Home, ImagePlus, LogOut, MessageCircle, MessageSquare, Mic, MicOff, MoreHorizontal, Move, Pause, Phone, PhoneOff, Play, Plus, RefreshCw, Search, Send, Settings, ShieldAlert, ShieldCheck, Smile, UserCircle, UserPlus, Users, Video, VideoOff, X, Zap, ZoomIn } from 'lucide-react';
import { ChatMessageEventType } from '@ably/chat';
import AccountDetailsPage from './AccountDetails';
import { chatClient, pubsubClient } from './realtime';
import { usePeerCall, type IncomingCallInvite } from './usePeerCall';
import {
  audioFileToDataUrl,
  loadNixoraAlertPreferences,
  playNixoraNotificationSound,
  saveNixoraAlertPreferences,
  startNixoraRingtone,
  stopNixoraVibration,
  vibrateNixoraCall,
  type NixoraAlertPreferences,
} from './alert-settings';

type User = { id: string; username: string; displayName: string; avatarUrl?: string; mustChangePassword?: boolean; accountStatus?: 'active' | 'restricted' | 'suspended' | 'removed'; isOwner?: boolean };
type Chat = { id: string; kind: 'agent' | 'dm'; title: string; username: string; userId?: string; avatarUrl?: string; agentEnabled: boolean; lastMessage?: string };
type Message = { id: string; sender: string; text: string; time: string; type: 'mine' | 'other' | 'ai'; reactions: Array<{name:string;total:number;mine:boolean}>; attachment?: { id:string; mimeType:string; fileName:string; bytes:number; url:string } };
type DirectoryMember = { id:string; uid:string; username:string; displayName:string; avatarUrl:string; createdAt:number; lastLoginAt:number | null; friendStatus:'added' | 'not-added'; accountStatus:'active' | 'restricted' | 'suspended' | 'removed'; moderationReason:string; moderatedAt:number | null };
type MemberDirectoryResponse = { members:DirectoryMember[]; counts:{ totalRegistered:number; addedFriends:number; notAdded:number; newToday:number; newThisWeek:number; active:number; restricted:number; suspended:number; removed:number }; indexing:boolean; page:number; pageSize:number; hasMore:boolean };
type AgentCodeFixCheck = { id:string; label:string; status:'ok'|'warning'|'missing'; detail:string };
type AgentSourceScanFinding = { path:string; line:number; severity:'critical'|'high'|'medium'|'low'; rule:string; evidence:string; reason:string };
type AgentSourceScanReport = { status:'complete'|'partial'; scannedAt:number; filesScanned:number; totalFiles:number; bytesScanned:number; skippedFiles:number; redactedFiles:number; findings:AgentSourceScanFinding[]; aiReview:string; aiReviewStatus:'complete'|'unavailable'|'not-needed'; scope:string };
type AgentPatchProposal = { id:string; path:string; line:number; summary:string; confidence:number; diffPreview:string; status:'ready'|'not-recommended'|'submitted'|'error'; branch:string|null; pullRequestUrl:string|null; pullRequestNumber:number|null; ciStatus:'not-started'|'queued'|'running'|'success'|'failure'|'unknown'; createdAt:number };
type AgentCodeFixState = { enabled:boolean; updatedAt:number; lastScanAt:number|null; lastStatus:'idle'|'healthy'|'warning'|'error'; lastReport:string; lastAnalysis:string; lastChecks:AgentCodeFixCheck[]; lastHealthDigest:string; reportDelivered:boolean; lastSourceScan?:AgentSourceScanReport|null; lastPatchProposal?:AgentPatchProposal|null };
type AgentCodeFixIntegrations = { cloudflareAiConfigured:boolean; groqAiConfigured:boolean; personalGuriConfigured:boolean; storageConfigured:boolean; codeRepositoryConnected:boolean; codebaseSnapshotReady:boolean; codebaseFileCount:number; codebaseTotalBytes:number; githubActionsWorkflowInstalled:boolean; isolatedRunnerConnected:boolean; autoFixReady:boolean; monitoringMode:string; scanIntervalSeconds:number };
type AgentCodeFixActivity = { active:boolean; line:string; status:'idle'|'running'|'complete'|'error'; updatedAt:number; startedAt:number|null; finishedAt:number|null };
const AI_ID = 'nixora-ai-agent';

// Every consumer (selected chat and background auto-reply listener) must request
// a given Ably Chat room with exactly the same feature options.
const NIXORA_ROOM_OPTIONS = {
  presence: { enableEvents: true },
  typing: { heartbeatThrottleMs: 1500 },
};

function getNixoraRoom(roomName: string) {
  return chatClient.rooms.get(roomName, NIXORA_ROOM_OPTIONS);
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(url, { ...init, headers, credentials: 'include', cache: 'no-store' });
  const raw = await response.text();
  let data: { error?: string } = {};
  try {
    data = raw ? JSON.parse(raw) as { error?: string } : {};
  } catch {
    data = { error: `Server returned an unexpected response (HTTP ${response.status}). The API route may be missing from this deployment.` };
  }
  if (!response.ok) throw new Error(data.error || `Request failed (HTTP ${response.status}). Please try again.`);
  return data as T;
}

function toMessage(item: any, clientId: string, otherName: string, chatId: string): Message {
  const isAI = item.clientId === AI_ID || item.metadata?.agent === true;
  const attachmentMeta = item.metadata?.attachment;
  const attachmentId = typeof attachmentMeta?.id === 'string' ? attachmentMeta.id : '';
  const attachment = attachmentId ? {
    id: attachmentId,
    mimeType: String(attachmentMeta.mimeType || 'image/webp'),
    fileName: String(attachmentMeta.fileName || 'nixora-image.webp'),
    bytes: Number(attachmentMeta.bytes || 0),
    url: '/api/attachments?chatId=' + encodeURIComponent(chatId) + '&id=' + encodeURIComponent(attachmentId),
  } : undefined;
  return {
    id: String(item.serial || item.id || ''),
    sender: isAI ? String(item.metadata?.senderName || 'Nixora AI') : item.clientId === clientId ? 'You' : otherName,
    text: String(item.text || ''),
    time: item.timestamp ? new Date(Number(item.timestamp)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '',
    type: isAI ? 'ai' : item.clientId === clientId ? 'mine' : 'other',
    attachment,
    reactions: Object.entries(item.reactions?.distinct || {}).map(([name, summary]: [string, any]) => ({ name, total: Number(summary.total || 0), mine: Array.isArray(summary.clientIds) && summary.clientIds.includes(clientId) })),
  };
}

function Avatar({ src, name, className = '' }: { src?: string; name: string; className?: string }) {
  return src
    ? <img className={'nx-avatar-image ' + className} src={src} alt={name + ' profile'} />
    : <span className={className}>{name.trim().slice(0, 1).toUpperCase() || '?'}</span>;
}

const EMOJI_GROUPS = [
  { label: 'Smileys', items: ['😀','😃','😄','😁','😆','😅','😂','🤣','😊','🙂','😉','😍','🥰','😘','😎','🤔','🤗','🥳','😭','😡','🙏','🙌','👏','👍','👎','❤️','💚','🔥','🎉','✨','💯','🤝'] },
  { label: 'People', items: ['👋','👌','✌️','🤞','🤟','🤘','💪','🫶','👀','🧠','💃','🕺','🧑‍💻','👨‍💻','👩‍💻','🧑‍🚀'] },
  { label: 'Objects', items: ['💻','📱','⌚','📷','🎧','🎮','📌','📎','📁','📄','💡','🔔','🚀','⭐','☕','🎁'] },
];

function base64UrlToBytes(value: string): Uint8Array {
  const padding = '='.repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  return Uint8Array.from(Array.from(raw, (character) => character.charCodeAt(0)));
}

function NixoraLoader({ theme, message }: { theme: 'dark' | 'lavender'; message: string }) {
  return (
    <div className={'nx-loader-screen' + (theme === 'lavender' ? ' is-lavender' : '')} role="status" aria-live="polite" aria-label={message}>
      <div className="nx-loader-content">
        <div className="nx-triangle-loader" aria-hidden="true" />
        <div className="nx-loader-copy">
          <b>Nixora</b>
          <span>{message}</span>
          <small>PRIVATE MESSAGING SPACE</small>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  // Nixora uses one fixed rose-and-white interface theme.
  const [theme] = useState<'lavender'>('lavender');
  const [user, setUser] = useState<User | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [registrationAllowed, setRegistrationAllowed] = useState(true);
  const [boundUsername, setBoundUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordChangeBusy, setPasswordChangeBusy] = useState(false);
  const [passwordChangeError, setPasswordChangeError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [chats, setChats] = useState<Chat[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [membersPage, setMembersPage] = useState(false);
  const [accountDetailsPage, setAccountDetailsPage] = useState(false);
  const [members, setMembers] = useState<DirectoryMember[]>([]);
  const [memberCounts, setMemberCounts] = useState<MemberDirectoryResponse['counts']>({ totalRegistered:0, addedFriends:0, notAdded:0, newToday:0, newThisWeek:0, active:0, restricted:0, suspended:0, removed:0 });
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersIndexing, setMembersIndexing] = useState(false);
  const [membersSearch, setMembersSearch] = useState('');
  const [membersStatus, setMembersStatus] = useState<'all' | 'added' | 'not-added'>('all');
  const [membersModerationFilter, setMembersModerationFilter] = useState<'all' | 'active' | 'restricted' | 'suspended' | 'removed'>('all');
  const [membersPageNumber, setMembersPageNumber] = useState(1);
  const [memberActionBusy, setMemberActionBusy] = useState('');
  const [voiceListening, setVoiceListening] = useState(false);
  const voiceRecognitionRef = useRef<any>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [connection, setConnection] = useState('Connecting');
  const [onlineCount, setOnlineCount] = useState(0);
  const [typing, setTyping] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [foundUser, setFoundUser] = useState<User | null>(null);
  const [searchError, setSearchError] = useState('');
  const [searchBusy, setSearchBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const [homeSearchOpen, setHomeSearchOpen] = useState(false);
  const [homeQuery, setHomeQuery] = useState('');
  const [homeFilter, setHomeFilter] = useState<'all' | 'people' | 'ai'>('all');
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [chatMoreOpen, setChatMoreOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profileError, setProfileError] = useState('');
  const [avatarEditorOpen, setAvatarEditorOpen] = useState(false);
  const [avatarImageSize, setAvatarImageSize] = useState<{width:number;height:number} | null>(null);
  const [avatarZoom, setAvatarZoom] = useState(1);
  const [avatarPan, setAvatarPan] = useState({ x: 0, y: 0 });
  const avatarCropCanvasRef = useRef<HTMLCanvasElement>(null);
  const avatarCropImageRef = useRef<HTMLImageElement | null>(null);
  const avatarCropDragRef = useRef<{pointerId:number;lastX:number;lastY:number} | null>(null);
  const avatarObjectUrlRef = useRef<string | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [emojiTab, setEmojiTab] = useState(0);
  const [reactionTarget, setReactionTarget] = useState('');
  const [reactionToolbarTarget, setReactionToolbarTarget] = useState('');
  const [notificationStatus, setNotificationStatus] = useState<'off' | 'on' | 'denied' | 'unsupported'>('off');
  const [notificationBusy, setNotificationBusy] = useState(false);
  const [alertSettingsOpen, setAlertSettingsOpen] = useState(false);
  const [alertPreferences, setAlertPreferences] = useState<NixoraAlertPreferences>(() => loadNixoraAlertPreferences());
  const alertPreferencesRef = useRef(alertPreferences);
  alertPreferencesRef.current = alertPreferences;
  const alertNotificationFileRef = useRef<HTMLInputElement>(null);
  const alertRingtoneFileRef = useRef<HTMLInputElement>(null);
  const [canManageRules, setCanManageRules] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [agentCodeFixOpen, setAgentCodeFixOpen] = useState(false);
  const [agentCodeFixStatus, setAgentCodeFixStatus] = useState<AgentCodeFixState | null>(null);
  const [agentCodeFixActivity, setAgentCodeFixActivity] = useState<AgentCodeFixActivity>({ active:false, line:'SYSTEM STANDBY — WAITING FOR WORK', status:'idle', updatedAt:0, startedAt:null, finishedAt:null });
  const [agentCodeFixTerminalText, setAgentCodeFixTerminalText] = useState('SYSTEM STANDBY — WAITING FOR WORK');
  const [agentCodeFixIntegrations, setAgentCodeFixIntegrations] = useState<AgentCodeFixIntegrations | null>(null);
  const [agentCodeFixBusy, setAgentCodeFixBusy] = useState('');
  const [agentCodeFixError, setAgentCodeFixError] = useState('');
  const [rulesText, setRulesText] = useState('');
  const [rulesLoading, setRulesLoading] = useState(false);
  const [rulesSaving, setRulesSaving] = useState(false);
  const [rulesError, setRulesError] = useState('');
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imagePreview, setImagePreview] = useState<{url:string;fileName:string} | null>(null);
  const [callMinimized, setCallMinimized] = useState(false);
  const [callMoreOpen, setCallMoreOpen] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const callStartedAtRef = useRef<number | null>(null);
  const roomRef = useRef<any>(null);
  const chatSignature = useRef<string | null>(null);

  useEffect(() => {
    try { window.localStorage.setItem('nixora-theme', 'lavender'); } catch { /* fixed theme still works */ }
  }, []);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const handlePushMessage = (event: MessageEvent) => {
      const payload = event.data?.payload;
      if (event.data?.type !== 'nixora-push' || !payload || payload.kind === 'incoming-call') return;
      playNixoraNotificationSound(alertPreferencesRef.current);
    };
    navigator.serviceWorker.addEventListener('message', handlePushMessage);
    return () => navigator.serviceWorker.removeEventListener('message', handlePushMessage);
  }, []);

  const selectedChat = useMemo(() => chats.find((chat) => chat.id === selectedId) || null, [chats, selectedId]);
  const visibleHomeChats = useMemo(() => chats.filter((chat) => {
    const query = homeQuery.trim().toLowerCase();
    const matchesFilter = homeFilter === 'all' || (homeFilter === 'ai' ? chat.kind === 'agent' : chat.kind === 'dm');
    const matchesQuery = !query || [chat.title, chat.username, chat.lastMessage || ''].some((value) => value.toLowerCase().includes(query));
    return matchesFilter && matchesQuery;
  }), [chats, homeFilter, homeQuery]);
  const selectedChatRef = useRef<Chat | null>(selectedChat);
  selectedChatRef.current = selectedChat;
  const clientId = user ? 'user_' + user.id.replace(/-/g, '') : '';
  const peerCall = usePeerCall({
    chatTargets: chats.filter((chat) => chat.kind === 'dm' && chat.userId).map((chat) => ({ chatId: chat.id, userId: chat.userId || '' })),
    selectedChatId: selectedChat?.kind === 'dm' ? selectedChat.id : '',
    myUserId: user?.id || '',
  });
  const callChat = chats.find((chat) => chat.id === peerCall.chatId);
  const backgroundDmTargetsKey = JSON.stringify(
    chats
      .filter((chat) => chat.kind === 'dm' && chat.userId && chat.id !== selectedId)
      .map((chat) => ({ chatId: chat.id, userId: chat.userId }))
      .sort((a, b) => a.chatId.localeCompare(b.chatId)),
  );

  useEffect(() => {
    if (localVideoRef.current) localVideoRef.current.srcObject = peerCall.localStream;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = peerCall.mode === 'video' ? peerCall.remoteStream : null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = peerCall.mode === 'voice' ? peerCall.remoteStream : null;
  }, [peerCall.localStream, peerCall.mode, peerCall.remoteStream, peerCall.status, callMinimized]);
  useEffect(() => {
    if (peerCall.error) setNotice(peerCall.error);
  }, [peerCall.error]);
  useEffect(() => {
    if (peerCall.status === 'idle') {
      callStartedAtRef.current = null;
      setCallSeconds(0);
      setCallMinimized(false);
      setCallMoreOpen(false);
      return;
    }
    if (callStartedAtRef.current === null) callStartedAtRef.current = Date.now();
    const timer = window.setInterval(() => {
      const started = callStartedAtRef.current;
      if (started !== null) setCallSeconds(Math.max(0, Math.floor((Date.now() - started) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [peerCall.status]);

  useEffect(() => {
    if (peerCall.status !== 'ringing') {
      stopNixoraVibration();
      return;
    }
    const stopRingtone = startNixoraRingtone(alertPreferences);
    vibrateNixoraCall(alertPreferences.vibration);
    return () => {
      stopRingtone();
      stopNixoraVibration();
    };
  }, [peerCall.status, alertPreferences]);

  useEffect(() => {
    if (!user || user.mustChangePassword || !chats.length || peerCall.status !== 'idle') return;
    const params = new URLSearchParams(window.location.search);
    const callId = params.get('incomingCall');
    if (!callId) return;
    const shouldAnswer = params.get('callAction') === 'answer';
    let cancelled = false;
    api<{ invitation: IncomingCallInvite }>('/api/calls?callId=' + encodeURIComponent(callId))
      .then(({ invitation }) => {
        if (cancelled) return;
        if (peerCall.restoreIncomingCall(invitation)) {
          const nextUrl = new URL(window.location.href);
          nextUrl.searchParams.delete('incomingCall');
          nextUrl.searchParams.delete('callAction');
          window.history.replaceState({}, '', nextUrl.pathname + nextUrl.search + nextUrl.hash);
          if (shouldAnswer) void peerCall.acceptCall();
        } else {
          setNotice('यह incoming call अब उपलब्ध नहीं है। दोबारा call करवाएँ।');
        }
      })
      .catch((error) => {
        if (!cancelled) setNotice(error instanceof Error ? error.message : 'Incoming call restore नहीं हो पाई।');
      });
    return () => { cancelled = true; };
  }, [user?.id, chats.length, peerCall.status, peerCall.restoreIncomingCall, peerCall.acceptCall]);

  const callDurationLabel = String(Math.floor(callSeconds / 60)).padStart(2, '0') + ':' + String(callSeconds % 60).padStart(2, '0');
  const callContactName = callChat?.title || selectedChat?.title || 'Nixora Contact';
  const callInitials = callContactName.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase() || 'N';

  const performAgentCodeFixAction = async (action: 'enable' | 'disable' | 'scan' | 'source-scan' | 'propose-fix' | 'apply-fix', payload: { path?:string; line?:number } = {}) => {
    if (!user?.isOwner || agentCodeFixBusy) return;
    setAgentCodeFixBusy(action);
    setAgentCodeFixError('');
    if (action !== 'disable') {
      const startedAt = Date.now();
      setAgentCodeFixActivity({ active:true, line:action === 'source-scan' ? 'Starting read-only source scan' : action === 'propose-fix' ? 'Preparing an evidence-based patch proposal' : action === 'apply-fix' ? 'Creating an isolated draft pull request' : 'Starting diagnostic scan', status:'running', updatedAt:startedAt, startedAt, finishedAt:null });
    }
    try {
      const result = await api<{ state:AgentCodeFixState; activity?:AgentCodeFixActivity; integrations:AgentCodeFixIntegrations; skippedReport?:boolean; busy?:boolean }>('/api/agent/reply?mode=code-fix', {
        method: 'POST', body: JSON.stringify({ action, ...payload }),
      });
      setAgentCodeFixStatus(result.state);
      if (result.activity) setAgentCodeFixActivity(result.activity);
      setAgentCodeFixIntegrations(result.integrations);
      if (result.busy) setNotice('Agent अभी पिछला scan पूरा कर रहा है।');
      if (action === 'enable') {
        const firstScan = await api<{ state:AgentCodeFixState; activity?:AgentCodeFixActivity; integrations:AgentCodeFixIntegrations }>('/api/agent/reply?mode=code-fix', {
          method: 'POST', body: JSON.stringify({ action: 'scan' }),
        });
        setAgentCodeFixStatus(firstScan.state);
        if (firstScan.activity) setAgentCodeFixActivity(firstScan.activity);
        setAgentCodeFixIntegrations(firstScan.integrations);
      }
      if (action === 'disable') {
        setAgentCodeFixActivity((current) => current.active ? current : {
          active:false, line:'MONITORING DISABLED — SYSTEM IDLE', status:'complete', updatedAt:Date.now(), startedAt:null, finishedAt:Date.now(),
        });
      }
    } catch (error) {
      const finishedAt = Date.now();
      setAgentCodeFixActivity({ active:false, line:action === 'source-scan' || action === 'propose-fix' || action === 'apply-fix' ? 'CODE FIX ERROR — CHECK ERROR DETAILS' : 'DIAGNOSTIC ERROR — CHECK ERROR DETAILS', status:'error', updatedAt:finishedAt, startedAt:null, finishedAt });
      setAgentCodeFixError(error instanceof Error ? error.message : 'Agent action पूरा नहीं हो पाया।');
    } finally {
      setAgentCodeFixBusy('');
    }
  };

  useEffect(() => {
    let cancelled = false;
    api<{ authenticated: boolean; user?: User; registrationAllowed?: boolean; boundUsername?: string | null }>('/api/session')
      .then((result) => {
        if (cancelled) return;
        const canRegister = result.registrationAllowed !== false;
        setRegistrationAllowed(canRegister);
        setBoundUsername(result.boundUsername || '');
        if (!canRegister) setMode('login');
        if (result.authenticated && result.user) setUser(result.user);
      })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setCheckingSession(false); });
    return () => { cancelled = true; };
  }, []);

  // Keep the open workspace synchronized with Owner-side moderation and
  // session-version changes. A changed security version invalidates old cookies.
  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    let cancelled = false;
    let checking = false;

    const verifySession = async () => {
      if (checking || cancelled) return;
      checking = true;
      try {
        const result = await api<{
          authenticated: boolean;
          user?: User;
        }>('/api/session');
        if (cancelled) return;

        if (!result.authenticated || !result.user || result.user.id !== user.id) {
          voiceRecognitionRef.current?.stop?.();
          void peerCall.endCall().catch(() => undefined);
          setUser(null);
          setChats([]);
          setSelectedId('');
          setMessages([]);
          setDraft('');
          setMode('login');
          setUsername(user.username);
          setPassword('');
          setAuthError('आपका session Owner द्वारा बदला गया है या account access बंद किया गया है। कृपया Owner से संपर्क करें और फिर Login करें।');
          setRegistrationAllowed(false);
          setBoundUsername(user.username);
          setCanManageRules(false);
          setRulesText('');
          setMembersPage(false);
          setAccountDetailsPage(false);
          setSettingsOpen(false);
          setProfileOpen(false);
          setMobileActionsOpen(false);
          return;
        }

        if (
          result.user.accountStatus !== user.accountStatus
          || result.user.mustChangePassword !== user.mustChangePassword
        ) {
          setUser(result.user);
        }
      } catch {
        // A temporary network problem must not sign out an otherwise valid user.
      } finally {
        checking = false;
      }
    };

    const timer = window.setInterval(() => { void verifySession(); }, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [user?.id, user?.mustChangePassword, user?.accountStatus]);

  useEffect(() => {
    if (!user || user.mustChangePassword) {
      setCanManageRules(false);
      setRulesText('');
      return;
    }
    let cancelled = false;
    setRulesLoading(true);
    api<{ instructions: string }>('/api/profile?section=personal-ai-rules')
      .then((result) => {
        if (!cancelled) {
          setCanManageRules(true);
          setRulesText(result.instructions || '');
        }
      })
      .catch(() => {
        if (!cancelled) setCanManageRules(false);
      })
      .finally(() => { if (!cancelled) setRulesLoading(false); });
    return () => { cancelled = true; };
  }, [user?.id, user?.mustChangePassword]);

  useEffect(() => {
    if (!user?.isOwner || user.mustChangePassword) {
      setAgentCodeFixStatus(null);
      setAgentCodeFixIntegrations(null);
      return;
    }
    let cancelled = false;
    api<{ state:AgentCodeFixState; activity?:AgentCodeFixActivity; integrations:AgentCodeFixIntegrations }>('/api/agent/reply?mode=code-fix')
      .then((result) => {
        if (cancelled) return;
        setAgentCodeFixStatus(result.state);
        if (result.activity) setAgentCodeFixActivity(result.activity);
        setAgentCodeFixIntegrations(result.integrations);
      })
      .catch((error) => {
        if (!cancelled) setAgentCodeFixError(error instanceof Error ? error.message : 'Agent status load नहीं हुआ।');
      });
    return () => { cancelled = true; };
  }, [user?.id, user?.isOwner, user?.mustChangePassword]);

  useEffect(() => {
    if (!agentCodeFixOpen || !user?.isOwner || !agentCodeFixActivity.active) return;
    let cancelled = false;
    let loading = false;
    const refreshActivity = async () => {
      if (cancelled || loading) return;
      loading = true;
      try {
        const result = await api<{ state:AgentCodeFixState; activity?:AgentCodeFixActivity; integrations:AgentCodeFixIntegrations }>('/api/agent/reply?mode=code-fix');
        if (!cancelled) {
          setAgentCodeFixStatus(result.state);
          if (result.activity) setAgentCodeFixActivity(result.activity);
          setAgentCodeFixIntegrations(result.integrations);
        }
      } catch {
        // Keep the last real progress line during transient polling failures.
      } finally {
        loading = false;
      }
    };
    const timer = window.setInterval(() => { void refreshActivity(); }, 1200);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [agentCodeFixOpen, user?.isOwner, agentCodeFixActivity.active]);

  useEffect(() => {
    const line = agentCodeFixActivity.line || '';
    if (!line) {
      setAgentCodeFixTerminalText('');
      return;
    }
    if (agentCodeFixActivity.status === 'idle') {
      setAgentCodeFixTerminalText(line);
      return;
    }
    let position = 0;
    setAgentCodeFixTerminalText('');
    const timer = window.setInterval(() => {
      position = Math.min(line.length, position + 1);
      setAgentCodeFixTerminalText(line.slice(0, position));
      if (position >= line.length) window.clearInterval(timer);
    }, 27);
    return () => window.clearInterval(timer);
  }, [agentCodeFixActivity.line, agentCodeFixActivity.status]);

  useEffect(() => {
    if (!user?.isOwner || user.mustChangePassword || !agentCodeFixStatus?.enabled) return;
    let cancelled = false;
    let scanning = false;
    const scanSilently = async () => {
      if (cancelled || scanning || document.visibilityState !== 'visible') return;
      scanning = true;
      try {
        const startedAt = Date.now();
        setAgentCodeFixActivity({ active:true, line:'Starting scheduled diagnostic', status:'running', updatedAt:startedAt, startedAt, finishedAt:null });
        const result = await api<{ state:AgentCodeFixState; activity?:AgentCodeFixActivity; integrations:AgentCodeFixIntegrations }>('/api/agent/reply?mode=code-fix', {
          method: 'POST', body: JSON.stringify({ action: 'scan', silent: true }),
        });
        if (!cancelled) {
          setAgentCodeFixStatus(result.state);
          if (result.activity) setAgentCodeFixActivity(result.activity);
          setAgentCodeFixIntegrations(result.integrations);
        }
      } catch (error) {
        if (!cancelled) setAgentCodeFixError(error instanceof Error ? error.message : 'Automatic diagnostic नहीं चल पाया।');
      } finally {
        scanning = false;
      }
    };
    const timer = window.setInterval(() => { void scanSilently(); }, 60000);
    const onVisibility = () => { if (document.visibilityState === 'visible') void scanSilently(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user?.id, user?.isOwner, user?.mustChangePassword, agentCodeFixStatus?.enabled]);

  useEffect(() => {
    if (!membersPage || !user || user.mustChangePassword || !canManageRules) return;
    let cancelled = false;
    const loadMembers = async () => {
      try {
        setMembersLoading(true);
        const query = new URLSearchParams({
          q: membersSearch,
          status: membersStatus,
          accountStatus: membersModerationFilter,
          page: String(membersPageNumber),
          pageSize: '30',
        });
        const result = await api<MemberDirectoryResponse>('/api/chats?action=members&' + query.toString());
        if (cancelled) return;
        setMembers(result.members);
        setMemberCounts(result.counts);
        setMembersIndexing(result.indexing);
      } catch (error) {
        if (!cancelled) setNotice(error instanceof Error ? error.message : 'Members list load नहीं हो पाई।');
      } finally {
        if (!cancelled) setMembersLoading(false);
      }
    };
    void loadMembers();
    const refreshTimer = window.setInterval(() => { void loadMembers(); }, 6000);
    return () => { cancelled = true; window.clearInterval(refreshTimer); };
  }, [membersPage, user?.id, user?.mustChangePassword, canManageRules, membersSearch, membersStatus, membersModerationFilter, membersPageNumber]);

  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    let cancelled = false;
    const refresh = async () => {
      try {
        const { chats: latest } = await api<{ chats: Chat[] }>('/api/chats');
        if (cancelled) return;
        const signature = latest.map((chat) => chat.id).sort().join('|');
        if (chatSignature.current !== signature) {
          // Refresh the JWT after first load and whenever a participant gains a new DM/RTC channel.
          await (pubsubClient as any).auth.authorize();
        }
        chatSignature.current = signature;
        setChats(latest);
        const requestedChat = new URLSearchParams(window.location.search).get('chat');
        setSelectedId((current) => requestedChat && latest.some((chat) => chat.id === requestedChat)
          ? requestedChat
          : current && latest.some((chat) => chat.id === current) ? current : '');
      } catch (error) {
        if (!cancelled) setNotice(error instanceof Error ? error.message : 'Could not load conversations.');
      }
    };
    void refresh();
    const refreshTimer = window.setInterval(() => { void refresh(); }, 8000);
    return () => {
      cancelled = true;
      window.clearInterval(refreshTimer);
    };
  }, [user?.id, user?.mustChangePassword]);

  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    let cancelled = false;
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      setNotificationStatus('unsupported');
      return;
    }
    if (Notification.permission === 'denied') {
      setNotificationStatus('denied');
      return;
    }
    if (Notification.permission !== 'granted') {
      setNotificationStatus('off');
      return;
    }
    navigator.serviceWorker.ready.then(async (registration) => {
      const subscription = await registration.pushManager.getSubscription();
      if (!subscription || cancelled) return;
      await api('/api/profile', { method: 'POST', body: JSON.stringify({ pushAction: 'subscribe', subscription: subscription.toJSON() }) });
      if (!cancelled) setNotificationStatus('on');
    }).catch((error) => {
      if (!cancelled) setNotice(error instanceof Error ? error.message : 'Notification subscription could not be restored.');
    });
    return () => { cancelled = true; };
  }, [user?.id, user?.mustChangePassword]);

  useEffect(() => {
    if (!user || user.mustChangePassword || !selectedId) return;
    let cancelled = false;
    let room: any;
    let messageSub: any;
    let presenceSub: any;
    let typingSub: any;
    let reactionSub: any;
    let statusSub: any;
    setMessages([]);
    setOnlineCount(0);
    setTyping([]);
    setConnection('Connecting');

    const roomName = selectedId.startsWith('agent:')
      ? 'nixora:agent:' + user.id
      : 'nixora:dm:' + selectedId;
    const otherName = selectedChat?.title || 'Contact';

    const loadPresence = async () => {
      try {
        const list = await room.presence.get();
        if (!cancelled) setOnlineCount(list.length);
      } catch { /* a reconnect may briefly interrupt presence */ }
    };

    const connect = async () => {
      try {
        room = await getNixoraRoom(roomName);
        if (cancelled) return;
        roomRef.current = room;

        messageSub = room.messages.subscribe((event: any) => {
          if (event.type && event.type !== ChatMessageEventType.Created) return;
          if (!event.message) return;
          const item = toMessage(event.message, clientId, otherName, selectedId);
          if (!item.id) return;
          setMessages((current) => current.some((message) => message.id === item.id) ? current : [...current, item]);
          const activeChat = selectedChatRef.current;
          if (user.isOwner && user.accountStatus !== 'restricted' && activeChat?.kind === 'dm' && activeChat.id === selectedId && activeChat.agentEnabled && item.type === 'other' && item.text.trim()) {
            void api('/api/agent/reply', {
              method: 'POST',
              body: JSON.stringify({ chatId: activeChat.id, serial: item.id }),
            }).catch((replyError) => {
              setNotice(replyError instanceof Error ? 'AI auto-reply नहीं हो पाया: ' + replyError.message : 'AI auto-reply नहीं हो पाया।');
            });
          }
        });
        presenceSub = room.presence.subscribe(() => { void loadPresence(); });
        reactionSub = room.messages.reactions.subscribe((event: any) => {
          if (cancelled) return;
          setMessages((current) => current.map((message) => message.id === event.messageSerial
            ? { ...message, reactions: Object.entries(event.reactions?.distinct || {}).map(([name, summary]: [string, any]) => ({ name, total: Number(summary.total || 0), mine: Array.isArray(summary.clientIds) && summary.clientIds.includes(clientId) })) }
            : message));
        });
        typingSub = room.typing.subscribe((event: any) => {
          const current = event.currentlyTyping instanceof Set ? Array.from(event.currentlyTyping) as string[] : [];
          if (!cancelled) setTyping(current.filter((id) => id !== clientId).map((id) => id.slice(0, 18)));
        });
        statusSub = room.onStatusChange((status: any) => {
          if (!cancelled) setConnection(String(status.current));
        });

        await room.attach();
        if (cancelled) return;
        const history = await messageSub.historyBeforeSubscribe({ limit: 50 });
        if (!cancelled) {
          const previous = history.items.slice().reverse().map((item: any) => toMessage(item, clientId, otherName, selectedId));
          setMessages((current) => {
            const merged = [...previous, ...current];
            return merged.filter((message, index) => merged.findIndex((candidate) => candidate.id === message.id) === index);
          });
        }
        await room.presence.enter({ nickname: user.displayName, username: user.username, status: 'online' });
        await loadPresence();
        if (!cancelled) setConnection('Connected');
      } catch (error) {
        if (!cancelled) {
          setConnection('Disconnected');
          setNotice(error instanceof Error ? error.message : 'Could not connect to this chat.');
        }
      }
    };
    void connect();

    return () => {
      cancelled = true;
      messageSub?.unsubscribe?.();
      presenceSub?.unsubscribe?.();
      typingSub?.unsubscribe?.();
      reactionSub?.unsubscribe?.();
      statusSub?.off?.();
      if (room) {
        void room.presence.leave().catch(() => undefined);
        void room.detach().catch(() => undefined);
      }
      roomRef.current = null;
    };
  }, [user?.id, user?.mustChangePassword, selectedId]);

  useEffect(() => {
    if (!user || !user.isOwner || user.mustChangePassword || user.accountStatus === 'restricted' || !backgroundDmTargetsKey || backgroundDmTargetsKey === '[]') return;
    let cancelled = false;
    const subscriptions: Array<{ room: any; messageSub: any }> = [];

    const connectBackgroundChats = async () => {
      try {
        // Refresh the scoped Ably JWT after the chat list is known.
        await (pubsubClient as any).auth.authorize();
      } catch (authError) {
        if (!cancelled) setNotice(authError instanceof Error ? authError.message : 'Chat permissions could not be refreshed.');
        return;
      }

      const targets = JSON.parse(backgroundDmTargetsKey) as Array<{ chatId: string; userId: string }>;
      for (const target of targets) {
        if (cancelled) break;
        let room: any;
        let messageSub: any;
        try {
          room = await getNixoraRoom('nixora:dm:' + target.chatId);
          if (cancelled) {
            await room.detach().catch(() => undefined);
            break;
          }
          messageSub = room.messages.subscribe((event: any) => {
            if (event.type && event.type !== ChatMessageEventType.Created) return;
            const incoming = event.message;
            if (!incoming || !incoming.serial) return;
            if (incoming.clientId !== 'user_' + target.userId.replace(/-/g, '')) return;
            if (incoming.metadata?.agent === true || !String(incoming.text || '').trim()) return;

            void api('/api/agent/reply', {
              method: 'POST',
              body: JSON.stringify({ chatId: target.chatId, serial: String(incoming.serial) }),
            }).catch((replyError) => {
              if (!cancelled) setNotice(replyError instanceof Error ? 'AI auto-reply नहीं हो पाया: ' + replyError.message : 'AI auto-reply नहीं हो पाया।');
            });
          });
          await room.attach();
          subscriptions.push({ room, messageSub });
        } catch (connectError) {
          messageSub?.unsubscribe?.();
          if (room) await room.detach().catch(() => undefined);
          if (!cancelled) console.warn('Background DM auto-reply listener unavailable:', connectError);
        }
      }
    };

    void connectBackgroundChats();
    return () => {
      cancelled = true;
      for (const subscription of subscriptions) {
        subscription.messageSub?.unsubscribe?.();
        void subscription.room.detach().catch(() => undefined);
      }
    };
  }, [user?.id, user?.mustChangePassword, user?.accountStatus, backgroundDmTargetsKey]);

  const submitAuth = async (event: FormEvent) => {
    event.preventDefault();
    setAuthBusy(true);
    setAuthError('');
    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const result = await api<{ user: User }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ username, password, displayName }),
      });
      setUser(result.user);
      setRegistrationAllowed(false);
      setBoundUsername(result.user.username);
      setMode('login');
      setUsername(result.user.username);
      setDisplayName(result.user.displayName);
      setPassword('');
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Could not authenticate.');
    } finally {
      setAuthBusy(false);
    }
  };

  const submitRequiredPasswordChange = async (event: FormEvent) => {
    event.preventDefault();
    setPasswordChangeError('');
    if (newPassword.length < 8 || newPassword.length > 128) {
      setPasswordChangeError('नया password 8 से 128 characters के बीच होना चाहिए।');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordChangeError('दोनों passwords match नहीं कर रहे हैं।');
      return;
    }

    setPasswordChangeBusy(true);
    try {
      const result = await api<{ user: User }>('/api/auth?action=change-password', {
        method: 'POST',
        body: JSON.stringify({ password: newPassword }),
      });
      setUser(result.user);
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordChangeError('');
      setNotice('आपका permanent password सुरक्षित रूप से update हो गया है।');
    } catch (error) {
      setPasswordChangeError(error instanceof Error ? error.message : 'Password update नहीं हो पाया।');
    } finally {
      setPasswordChangeBusy(false);
    }
  };

  const searchUser = async (event: FormEvent) => {
    event.preventDefault();
    setSearchBusy(true);
    setFoundUser(null);
    setSearchError('');
    try {
      const result = await api<{ users: User[] }>('/api/users/search?q=' + encodeURIComponent(search.trim().replace(/^@/, '')));
      if (!result.users.length) setSearchError('इस exact username से कोई यूज़र नहीं मिला।');
      else setFoundUser(result.users[0]);
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : 'Search failed.');
    } finally {
      setSearchBusy(false);
    }
  };

  const createPrivateChat = async () => {
    if (!user) return;
    if (user.accountStatus === 'restricted') {
      setSearchError('इस account पर read-only restriction है। नई private chat शुरू नहीं की जा सकती।');
      return;
    }
    if (!foundUser) return;
    setSearchBusy(true);
    setSearchError('');
    try {
      const result = await api<{ chat: Chat }>('/api/chats', {
        method: 'POST',
        body: JSON.stringify({ username: foundUser.username }),
      });
      await (pubsubClient as any).auth.authorize();
      setChats((current) => current.some((chat) => chat.id === result.chat.id) ? current : [result.chat, ...current]);
      setSelectedId(result.chat.id);
      setSearch('');
      setFoundUser(null);
      setNotice('अब @' + foundUser.username + ' के साथ निजी चैट शुरू कर सकते हैं।');
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : 'Private chat could not be created.');
    } finally {
      setSearchBusy(false);
    }
  };

  const enablePushNotifications = async () => {
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      setNotificationStatus('unsupported');
      setNotice('यह browser Web Push Notifications को support नहीं करता। कृपया latest Chrome या Edge इस्तेमाल करें।');
      return;
    }
    if (Notification.permission === 'denied') {
      setNotificationStatus('denied');
      setNotice('Browser site settings में Nixora की Notifications को Allow करें, फिर दोबारा कोशिश करें।');
      return;
    }
    setNotificationBusy(true);
    try {
      const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (permission !== 'granted') {
        setNotificationStatus('denied');
        setNotice('Notifications की permission नहीं मिली। Browser में Nixora notifications Allow करें।');
        return;
      }
      const { publicKey } = await api<{ publicKey: string }>('/api/profile?pushKey=1');
      if (!publicKey) throw new Error('Push notification server अभी configure नहीं है।');
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToBytes(publicKey) as BufferSource,
        });
      }
      await api('/api/profile', {
        method: 'POST',
        body: JSON.stringify({ pushAction: 'subscribe', subscription: subscription.toJSON() }),
      });
      setNotificationStatus('on');
      setNotice('Desktop notifications चालू हो गई हैं। नया private message आने पर alert मिलेगा।');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Notifications चालू नहीं हो पाईं।');
    } finally {
      setNotificationBusy(false);
    }
  };

  const disablePushNotifications = async () => {
    setNotificationBusy(true);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await api('/api/profile', {
          method: 'POST',
          body: JSON.stringify({ pushAction: 'unsubscribe', endpoint: subscription.endpoint }),
        });
        await subscription.unsubscribe();
      }
      setNotificationStatus('off');
      setNotice('Desktop notifications बंद कर दी गई हैं।');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Notifications बंद नहीं हो पाईं।');
    } finally {
      setNotificationBusy(false);
    }
  };

  const togglePushNotifications = () => {
    if (notificationBusy) return;
    if (notificationStatus === 'on') void disablePushNotifications();
    else void enablePushNotifications();
  };

  const updateAlertPreferences = (patch: Partial<NixoraAlertPreferences>) => {
    const next = { ...alertPreferencesRef.current, ...patch };
    alertPreferencesRef.current = next;
    setAlertPreferences(next);
    saveNixoraAlertPreferences(next);
    if (typeof patch.vibration === 'boolean' && user && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.ready.then((registration) => registration.pushManager.getSubscription()).then((subscription) => {
        if (!subscription) return;
        return api('/api/profile', {
          method: 'POST',
          body: JSON.stringify({
            pushAction: 'preferences',
            endpoint: subscription.endpoint,
            preferences: { vibration: next.vibration },
          }),
        });
      }).catch((error) => setNotice(error instanceof Error ? 'Vibration preference sync नहीं हुई: ' + error.message : 'Vibration preference sync नहीं हुई।'));
    }
  };

  const uploadAlertSound = async (kind: 'notification' | 'ringtone', file?: File) => {
    if (!file) return;
    try {
      const dataUrl = await audioFileToDataUrl(file);
      if (kind === 'notification') {
        updateAlertPreferences({ notificationSound: 'custom', customNotificationSound: dataUrl });
      } else {
        updateAlertPreferences({ ringtone: 'custom', customRingtone: dataUrl });
      }
      setNotice(kind === 'notification' ? 'Custom notification sound सेव हो गया।' : 'Custom ringtone सेव हो गई।');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Audio file सेव नहीं हो पाई।');
    }
  };

  const previewRingtone = () => {
    const stop = startNixoraRingtone(alertPreferences);
    if (alertPreferences.vibration) vibrateNixoraCall(true);
    window.setTimeout(() => {
      stop();
      stopNixoraVibration();
    }, 3200);
  };

  const savePersonalRules = async (nextRules = rulesText) => {
    if (!canManageRules || rulesSaving) return;
    if (nextRules.length > 12000) {
      setRulesError('Rules 12,000 characters से कम रखें।');
      return;
    }
    setRulesSaving(true);
    setRulesError('');
    try {
      const result = await api<{ saved: boolean; instructions: string }>('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({ section: 'personal-ai-rules', instructions: nextRules }),
      });
      setRulesText(result.instructions || '');
      setNotice(nextRules.trim() ? 'आपके Personal AI Rules सेव हो गए हैं।' : 'Personal AI Rules हटा दिए गए हैं।');
    } catch (error) {
      setRulesError(error instanceof Error ? error.message : 'Rules सेव नहीं हो पाए।');
    } finally {
      setRulesSaving(false);
    }
  };

  const toggleAI = async () => {
    if (!user?.isOwner || !selectedChat || selectedChat.kind !== 'dm') return;
    const enabled = !selectedChat.agentEnabled;
    try {
      await api('/api/chats/agent', {
        method: 'PATCH',
        body: JSON.stringify({ chatId: selectedChat.id, enabled }),
      });
      setChats((current) => current.map((chat) => chat.id === selectedChat.id ? { ...chat, agentEnabled: enabled } : chat));
      setNotice(enabled ? 'इस निजी चैट में AI auto-reply चालू है।' : 'इस निजी चैट में AI auto-reply बंद है।');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'AI setting could not be changed.');
    }
  };

  const sendMessage = async (messageOverride?: string, fromVoice = false) => {
    if (!user) return;
    if (user.accountStatus === 'restricted') {
      setNotice('इस account पर read-only restriction है। आप messages पढ़ सकते हैं, लेकिन भेज नहीं सकते।');
      return;
    }
    const text = (typeof messageOverride === 'string' ? messageOverride : draft).trim();
    const room = roomRef.current;
    if (!text || !room || sending || connection !== 'Connected') return;
    setSending(true);
    setDraft('');
    setNotice('');
    try {
      await room.typing.stop();
      const sentMessage = await room.messages.send({
        text: text.slice(0, 4000),
        metadata: { senderName: user?.displayName || 'User' },
      });
      if (selectedChat?.kind === 'agent') {
        try {
          const agentResult = await api<{
            reply?: string;
            action?: { type:'refresh_chats' } | { type:'start_call'; chatId:string; mode:'voice'|'video'; username:string; displayName:string } | null;
          }>('/api/agent/reply', {
            method: 'POST',
            body: JSON.stringify({ serial: sentMessage.serial }),
          });
          if (fromVoice && agentResult.reply && 'speechSynthesis' in window) {
            const utterance = new SpeechSynthesisUtterance(agentResult.reply);
            utterance.lang = 'hi-IN';
            window.speechSynthesis.cancel();
            window.speechSynthesis.speak(utterance);
          }
          if (agentResult.action?.type === 'refresh_chats' || agentResult.action?.type === 'start_call') {
            const latest = await api<{ chats:Chat[] }>('/api/chats');
            await (pubsubClient as any).auth.authorize();
            chatSignature.current = latest.chats.map((chat) => chat.id).sort().join('|');
            setChats(latest.chats);
            if (agentResult.action.type === 'start_call') {
              await new Promise((resolve) => window.setTimeout(resolve, 500));
              await peerCall.startCall(agentResult.action.mode, agentResult.action.chatId);
            }
          }
        } catch (error) {
          setNotice('मैसेज भेज दिया गया, लेकिन Guri का action पूरा नहीं हो पाया: ' + (error instanceof Error ? error.message : 'कृपया दोबारा कोशिश करें।'));
        }
      }
    } catch (error) {
      setDraft(text);
      setNotice(error instanceof Error ? error.message : 'Message could not be sent.');
    } finally {
      setSending(false);
    }
  };

  const startAgentVoiceInput = () => {
    if (!user) return;
    if (user.accountStatus === 'restricted') {
      setNotice('इस account पर Guri AI voice commands उपलब्ध नहीं हैं।');
      return;
    }
    if (voiceListening) {
      voiceRecognitionRef.current?.stop?.();
      setVoiceListening(false);
      return;
    }
    const voiceWindow = window as Window & {
      SpeechRecognition?: new () => any;
      webkitSpeechRecognition?: new () => any;
    };
    const Recognition = voiceWindow.SpeechRecognition || voiceWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setNotice('इस browser में voice recognition उपलब्ध नहीं है। Latest Chrome या Nixora Android app आज़माएँ।');
      return;
    }
    try {
      const recognition = new Recognition();
      voiceRecognitionRef.current = recognition;
      recognition.lang = 'hi-IN';
      recognition.interimResults = false;
      recognition.continuous = false;
      recognition.maxAlternatives = 4;
      recognition.onstart = () => setVoiceListening(true);
      recognition.onerror = (event: any) => {
        setVoiceListening(false);
        voiceRecognitionRef.current = null;
        if (event?.error !== 'no-speech' && event?.error !== 'aborted') {
          setNotice('Voice command समझ नहीं आई। दोबारा बोलें।');
        }
      };
      recognition.onend = () => {
        setVoiceListening(false);
        voiceRecognitionRef.current = null;
      };
      recognition.onresult = (event: any) => {
        const transcript = String(event.results?.[0]?.[0]?.transcript || '').trim();
        if (!transcript) {
          setNotice('आवाज़ से कोई command नहीं मिली। दोबारा कोशिश करें।');
          return;
        }
        setDraft(transcript);
        void sendMessage(transcript, true);
      };
      recognition.start();
    } catch (error) {
      setVoiceListening(false);
      voiceRecognitionRef.current = null;
      setNotice(error instanceof Error ? error.message : 'Voice input शुरू नहीं हो पाया।');
    }
  };

  const changeMemberAccess = async (
    member: DirectoryMember,
    accountStatus: 'active' | 'restricted' | 'suspended' | 'removed',
    suggestedReason = '',
  ) => {
    if (!canManageRules || memberActionBusy) return;

    const labels = {
      active: 'Restore full access',
      restricted: 'Apply read-only restriction',
      suspended: 'Suspend login',
      removed: 'Remove member (reversible)',
    };
    let reason = 'Restored by Nixora Owner';
    if (accountStatus !== 'active') {
      const entered = window.prompt(
        'Reason for ' + labels[accountStatus] + ' on @' + member.username + ' (3–200 characters):',
        suggestedReason,
      );
      if (entered === null) return;
      reason = entered.trim();
      if (reason.length < 3 || reason.length > 200) {
        setNotice('Admin action के लिए 3 से 200 characters का valid reason जरूरी है।');
        return;
      }
    }

    const details = accountStatus === 'restricted'
      ? 'यह member login कर सकेगा, लेकिन chats read-only होंगी और messages/calls नहीं कर सकेगा।'
      : accountStatus === 'suspended'
        ? 'इस member का login और active sessions बंद हो जाएंगे।'
        : accountStatus === 'removed'
          ? 'यह member directory से हटेगा और login बंद होगा। Account data और chat history सुरक्षित रहेगी, और बाद में restore किया जा सकेगा।'
          : 'इस member का access फिर से active हो जाएगा।';

    if (!window.confirm(
      labels[accountStatus] + ' — @' + member.username + '?\n\n' + details + '\n\nReason: ' + reason,
    )) return;

    setMemberActionBusy(member.id);
    setNotice('');
    try {
      const result = await api<{
        ok: boolean;
        member: {
          userId: string;
          accountStatus: 'active' | 'restricted' | 'suspended' | 'removed';
          moderationReason: string;
          moderatedAt: number;
        };
      }>('/api/chats?action=members', {
        method: 'PATCH',
        body: JSON.stringify({ userId: member.id, accountStatus, reason }),
      });
      setMembers((current) => current.map((item) => item.id === member.id
        ? { ...item, accountStatus: result.member.accountStatus, moderationReason: result.member.moderationReason, moderatedAt: result.member.moderatedAt }
        : item));
      setMemberCounts((current) => ({
        ...current,
        [member.accountStatus]: Math.max(0, current[member.accountStatus] - 1),
        [result.member.accountStatus]: current[result.member.accountStatus] + 1,
      }));
      setNotice(
        '@' + member.username + ' का account status "' + result.member.accountStatus + '" कर दिया गया।' +
        (accountStatus === 'removed' ? ' Member data delete नहीं किया गया; Restore उपलब्ध है।' : ''),
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Member access update नहीं हो पाया।');
    } finally {
      setMemberActionBusy('');
    }
  };

  const addMemberFriend = async (member: DirectoryMember) => {
    if (member.friendStatus === 'added' || memberActionBusy) return;
    setMemberActionBusy(member.id);
    try {
      const result = await api<{ added:boolean; created:boolean; chat:{ id:string } }>('/api/chats?action=members', {
        method: 'POST',
        body: JSON.stringify({ username: member.username }),
      });
      setMembers((current) => current.map((item) => item.id === member.id ? { ...item, friendStatus:'added' } : item));
      setMemberCounts((current) => ({
        ...current,
        addedFriends: result.created ? current.addedFriends + 1 : current.addedFriends,
        notAdded: result.created ? Math.max(0, current.notAdded - 1) : current.notAdded,
      }));
      const latest = await api<{ chats:Chat[] }>('/api/chats');
      await (pubsubClient as any).auth.authorize();
      chatSignature.current = latest.chats.map((chat) => chat.id).sort().join('|');
      setChats(latest.chats);
      setNotice(result.created ? member.displayName + ' को friend list में add कर दिया।' : member.displayName + ' पहले से added हैं।');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Friend add नहीं हो पाया।');
    } finally {
      setMemberActionBusy('');
    }
  };

  const sendImage = async (file?: File) => {
    if (!file || !selectedChat || selectedChat.kind !== 'dm') return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setNotice('कृपया JPG, PNG या WebP image चुनें।');
      return;
    }
    if (connection !== 'Connected' || !roomRef.current || uploadingImage) return;
    setUploadingImage(true);
    setNotice('Image compress और upload हो रही है…');
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Image को compress नहीं किया जा सका।');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const encode = (quality: number) => new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Image compression failed.')), 'image/webp', quality);
      });
      let compressed = await encode(0.82);
      if (compressed.size > 2 * 1024 * 1024) compressed = await encode(0.66);
      if (compressed.size > 2 * 1024 * 1024) throw new Error('Image 2 MB से छोटी होनी चाहिए। दूसरी image चुनें।');
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Image पढ़ी नहीं जा सकी।'));
        reader.readAsDataURL(compressed);
      });
      const uploaded = await api<{ attachment: { id:string; mimeType:string; fileName:string; bytes:number } }>('/api/attachments', {
        method: 'POST',
        body: JSON.stringify({ chatId: selectedChat.id, dataUrl, fileName: file.name || 'image.webp' }),
      });
      await roomRef.current.messages.send({
        text: '📷 Photo',
        metadata: { senderName: user?.displayName || 'User', attachment: uploaded.attachment },
      });
      setNotice('Image sent successfully.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Image send नहीं हो पाई।');
    } finally {
      setUploadingImage(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  const toggleReaction = async (message: Message, name: string) => {
    const room = roomRef.current;
    if (!room || !message.id || message.type === 'mine') return;
    const current = message.reactions.find((reaction) => reaction.name === name && reaction.mine);
    try {
      if (current) await room.messages.reactions.delete(message.id, { name });
      else await room.messages.reactions.send(message.id, { name });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Reaction could not be sent.');
    }
  };

  const saveProfileName = async () => {
    const nextName = profileName.trim();
    if (!nextName || nextName.length > 32) {
      setProfileError('नाम 1 से 32 characters के बीच होना चाहिए।');
      return;
    }
    if (nextName === user?.displayName) return;
    setProfileSaving(true);
    setProfileError('');
    try {
      const result = await api<{ user: User }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ displayName: nextName }),
      });
      setUser(result.user);
      setProfileName(result.user.displayName);
      setNotice('Profile name update हो गया।');
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : 'Profile name save नहीं हुआ।');
    } finally {
      setProfileSaving(false);
    }
  };

  const openAvatarEditor = (source: string) => {
    setProfileError('');
    const image = new Image();
    image.onload = () => {
      avatarCropImageRef.current = image;
      setAvatarImageSize({ width: image.naturalWidth, height: image.naturalHeight });
      setAvatarZoom(1);
      setAvatarPan({ x: 0, y: 0 });
      setAvatarEditorOpen(true);
    };
    image.onerror = () => setProfileError('Photo खुल नहीं पाई। दूसरी JPG, PNG या WebP image चुनें।');
    image.src = source;
  };

  const closeAvatarEditor = () => {
    setAvatarEditorOpen(false);
    avatarCropDragRef.current = null;
    avatarCropImageRef.current = null;
    setAvatarImageSize(null);
    if (avatarInputRef.current) avatarInputRef.current.value = '';
    if (avatarObjectUrlRef.current) {
      URL.revokeObjectURL(avatarObjectUrlRef.current);
      avatarObjectUrlRef.current = null;
    }
  };

  const saveAvatar = async (file?: File) => {
    if (!file) return;
    setProfileError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setProfileError('कृपया JPG, PNG या WebP image चुनें।');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setProfileError('Image 8 MB से छोटी होनी चाहिए।');
      return;
    }
    if (avatarObjectUrlRef.current) URL.revokeObjectURL(avatarObjectUrlRef.current);
    const source = URL.createObjectURL(file);
    avatarObjectUrlRef.current = source;
    openAvatarEditor(source);
  };

  const saveAvatarCrop = async () => {
    const preview = avatarCropCanvasRef.current;
    if (!preview || !avatarCropImageRef.current) {
      setProfileError('Photo editor अभी तैयार नहीं है। फिर से कोशिश करें।');
      return;
    }
    setProfileSaving(true);
    setProfileError('');
    try {
      const output = document.createElement('canvas');
      output.width = 256;
      output.height = 256;
      const context = output.getContext('2d');
      if (!context) throw new Error('Image editor is unavailable in this browser.');
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(preview, 0, 0, 256, 256);
      let avatarUrl = output.toDataURL('image/jpeg', 0.82);
      if (avatarUrl.length > 170000) avatarUrl = output.toDataURL('image/jpeg', 0.68);
      if (avatarUrl.length > 180000) avatarUrl = output.toDataURL('image/jpeg', 0.52);
      if (avatarUrl.length > 180000) throw new Error('Photo compress नहीं हो पाई। छोटी image चुनें।');
      const result = await api<{ user: User }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl }),
      });
      setUser(result.user);
      setNotice('Profile photo crop करके save हो गई।');
      closeAvatarEditor();
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : 'Profile photo save नहीं हुई।');
    } finally {
      setProfileSaving(false);
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  const handleAvatarCropPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!avatarImageSize || avatarEditorOpen === false) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    avatarCropDragRef.current = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY };
  };

  const handleAvatarCropPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = avatarCropDragRef.current;
    const image = avatarCropImageRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !image) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const scaleX = 300 / Math.max(1, rect.width);
    const scaleY = 300 / Math.max(1, rect.height);
    const deltaX = (event.clientX - drag.lastX) * scaleX;
    const deltaY = (event.clientY - drag.lastY) * scaleY;
    const baseScale = Math.max(300 / image.naturalWidth, 300 / image.naturalHeight) * avatarZoom;
    const drawWidth = image.naturalWidth * baseScale;
    const drawHeight = image.naturalHeight * baseScale;
    const maxX = Math.max(0, (drawWidth - 300) / 2);
    const maxY = Math.max(0, (drawHeight - 300) / 2);
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    setAvatarPan((current) => ({
      x: Math.max(-maxX, Math.min(maxX, current.x + deltaX)),
      y: Math.max(-maxY, Math.min(maxY, current.y + deltaY)),
    }));
  };

  const handleAvatarCropPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (avatarCropDragRef.current?.pointerId !== event.pointerId) return;
    avatarCropDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  useEffect(() => {
    const canvas = avatarCropCanvasRef.current;
    const image = avatarCropImageRef.current;
    if (!avatarEditorOpen || !canvas || !image) return;
    const outputSize = 512;
    const logicalSize = 300;
    const ratio = outputSize / logicalSize;
    canvas.width = outputSize;
    canvas.height = outputSize;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.fillStyle = '#101a17';
    context.fillRect(0, 0, outputSize, outputSize);
    const baseScale = Math.max(logicalSize / image.naturalWidth, logicalSize / image.naturalHeight) * avatarZoom;
    const drawWidth = image.naturalWidth * baseScale;
    const drawHeight = image.naturalHeight * baseScale;
    const maxX = Math.max(0, (drawWidth - logicalSize) / 2);
    const maxY = Math.max(0, (drawHeight - logicalSize) / 2);
    const panX = Math.max(-maxX, Math.min(maxX, avatarPan.x));
    const panY = Math.max(-maxY, Math.min(maxY, avatarPan.y));
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(
      image,
      ((logicalSize - drawWidth) / 2 + panX) * ratio,
      ((logicalSize - drawHeight) / 2 + panY) * ratio,
      drawWidth * ratio,
      drawHeight * ratio,
    );
  }, [avatarEditorOpen, avatarImageSize, avatarZoom, avatarPan]);


  const removeAvatar = async () => {
    setProfileSaving(true);
    setProfileError('');
    try {
      const result = await api<{user:User}>('/api/profile', { method: 'PATCH', body: JSON.stringify({ avatarUrl: '' }) });
      setUser(result.user);
      setNotice('Profile picture remove हो गई।');
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : 'Profile picture remove नहीं हुई।');
    } finally { setProfileSaving(false); }
  };

  const insertEmoji = (emoji: string) => {
    setDraft((current) => current + emoji);
    setEmojiOpen(false);
  };

  const updateDraft = (value: string) => {
    setDraft(value);
    const room = roomRef.current;
    if (!room) return;
    if (value.trim()) void room.typing.keystroke().catch(() => undefined);
    else void room.typing.stop().catch(() => undefined);
  };

  const logout = async () => {
    if (logoutBusy) return;
    setLogoutBusy(true);
    setNotice('');

    // Clean up the old account's push endpoint on a best-effort basis. Do not
    // let a slow notification service prevent the user from signing out.
    try {
      if ('serviceWorker' in navigator && 'PushManager' in window) {
        const cleanup = (async () => {
          const registration = await navigator.serviceWorker.ready;
          const subscription = await registration.pushManager.getSubscription();
          if (!subscription) return;
          const controller = new AbortController();
          const timeout = window.setTimeout(() => controller.abort(), 1200);
          try {
            const response = await fetch('/api/profile', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              cache: 'no-store',
              signal: controller.signal,
              body: JSON.stringify({ pushAction: 'unsubscribe', endpoint: subscription.endpoint }),
            });
            if (response.ok) await subscription.unsubscribe();
          } finally {
            window.clearTimeout(timeout);
          }
        })();
        await Promise.race([cleanup.catch(() => undefined), new Promise<void>((resolve) => window.setTimeout(resolve, 1300))]);
      }
    } catch { /* push cleanup is optional; logout remains the priority */ }

    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        cache: 'no-store',
        body: '{}',
      });
      const raw = await response.text();
      let result: { ok?: boolean; error?: string } = {};
      try { result = raw ? JSON.parse(raw) as { ok?: boolean; error?: string } : {}; }
      catch { throw new Error('Logout server ने सही response नहीं दिया। फिर से कोशिश करें।'); }
      if (!response.ok || result.ok !== true) {
        throw new Error(result.error || 'Logout नहीं हो पाया। कृपया दोबारा कोशिश करें।');
      }

      // Switch straight to the login form after the server expires the HttpOnly cookie.
      // This avoids a stale cached page briefly restoring the previous account UI.
      chatSignature.current = null;
      setUser(null);
      setChats([]);
      setSelectedId('');
      setMessages([]);
      setDraft('');
      setSearch('');
      setFoundUser(null);
      setSearchError('');
      setNotice('');
      setMode('login');
      setUsername('');
      setPassword('');
      setDisplayName('');
      setAuthError('');
      setCanManageRules(false);
      setRulesText('');
      setMobileActionsOpen(false);
      setProfileOpen(false);
      setSettingsOpen(false);
      setNotificationStatus('off');
      window.history.replaceState({}, '', window.location.pathname);
    } catch (error) {
      setNotice(error instanceof Error ? 'Logout नहीं हो पाया: ' + error.message : 'Logout नहीं हो पाया। इंटरनेट जाँचकर दोबारा कोशिश करें।');
    } finally {
      setLogoutBusy(false);
    }
  };

  if (checkingSession) {
    return <NixoraLoader theme={theme} message="सुरक्षित कनेक्शन जाँचा जा रहा है…" />;
  }

  if (!user) {
    return (
      <>
      <div className="nx-auth-page">
        <div className="nx-auth-glow" />
        <form className="nx-auth-card" onSubmit={submitAuth}>
          <div className="nx-brand"><span className="nx-logo">N</span><span><b>Nixora</b><small>PRIVATE MESSAGING SPACE</small></span></div>
          <h1>{mode === 'register' ? 'अपना अकाउंट बनाएँ' : 'अपने अकाउंट में लॉग इन करें'}</h1>
          <p className="nx-muted">हर browser पर केवल एक Nixora account create किया जा सकता है। Logout के बाद उसी account से Login करें। निजी चैट केवल बातचीत के सदस्यों को दिखाई देगी।</p>
          {!registrationAllowed && <div className="nx-device-account-lock" role="status"><ShieldCheck size={16}/><span>इस browser पर एक account पहले से create हो चुका है{boundUsername ? ' (@' + boundUsername + ')' : ''}। नया account नहीं बनाया जा सकता। कृपया उसी account से Login करें।</span></div>}
          {mode === 'register' && registrationAllowed && <label>आपका नाम<input value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="जैसे Gurpeet" maxLength={32} required /></label>}
          <label>Username<input value={username} onChange={(event) => setUsername(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} placeholder="जैसे guri_01" minLength={3} maxLength={20} autoComplete="username" required /></label>
          <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="कम से कम 8 अक्षर" minLength={8} maxLength={128} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required /></label>
          {authError && <div className="nx-error"><X size={15}/>{authError}</div>}
          <button className="nx-primary" disabled={authBusy}>{authBusy ? 'कृपया रुकें…' : mode === 'register' ? 'Create account' : 'Login'}</button>
          {registrationAllowed && <div className="nx-auth-switch">{mode === 'register' ? 'पहले से अकाउंट है?' : 'नया अकाउंट बनाना है?'} <button type="button" onClick={() => { setMode(mode === 'register' ? 'login' : 'register'); setAuthError(''); }}>{mode === 'register' ? 'Login करें' : 'Register करें'}</button></div>}
          <div className="nx-security"><ShieldCheck size={15}/> Password सुरक्षित तरीके से hash होता है।</div>
        </form>
      </div>
      {authBusy && <NixoraLoader theme={theme} message={mode === 'login' ? 'आपका अकाउंट verify हो रहा है…' : 'आपका अकाउंट बनाया जा रहा है…'} />}
      </>
    );
  }

  if (user.mustChangePassword) {
    return (
      <>
        <div className="nx-auth-page">
          <div className="nx-auth-glow" />
          <form className="nx-auth-card" onSubmit={submitRequiredPasswordChange}>
            <div className="nx-brand"><span className="nx-logo">N</span><span><b>Nixora</b><small>ACCOUNT SECURITY</small></span></div>
            <h1>नया Password सेट करें</h1>
            <p className="nx-muted">Owner द्वारा दिया गया temporary password verify हो गया है। अपना नया permanent password सेट करें। इसके बाद ही आपका Nixora Dashboard खुलेगा।</p>
            <label>New password<input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="नया password · कम से कम 8 अक्षर" minLength={8} maxLength={128} autoComplete="new-password" required /></label>
            <label>Confirm new password<input type="password" value={confirmNewPassword} onChange={(event) => setConfirmNewPassword(event.target.value)} placeholder="नया password दोबारा लिखें" minLength={8} maxLength={128} autoComplete="new-password" required /></label>
            {passwordChangeError && <div className="nx-error"><X size={15}/>{passwordChangeError}</div>}
            <button className="nx-primary" disabled={passwordChangeBusy || !newPassword || !confirmNewPassword}>
              {passwordChangeBusy ? 'Password update हो रहा है…' : 'Save permanent password'}
            </button>
            <div className="nx-security"><ShieldCheck size={15}/> Temporary password एक बार इस्तेमाल होता है। नया password hash करके सुरक्षित रखा जाएगा।</div>
          </form>
        </div>
        {passwordChangeBusy && <NixoraLoader theme={theme} message="आपका नया password सुरक्षित रूप से सेव हो रहा है…" />}
      </>
    );
  }

  return (
    <div className={'nixora-app nx-workspace nx-theme-lavender' + (selectedChat ? ' nx-chat-open' : '')}>
      <header className="nx-appbar nx-reference-appbar">
        <div className="nx-appbar-brand">
          <span className="nx-logo">N</span>
          <span className="nx-appbar-wordmark"><b>Nixora</b><small>PRIVATE MESSAGING</small></span>
        </div>
        <div className="nx-appbar-actions">
          {!selectedChat && !membersPage && <button className={'nx-icon-button nx-search-toggle ' + (homeSearchOpen ? 'active' : '')} type="button" aria-label="Search conversations" title="Search conversations" onClick={() => { setHomeSearchOpen((open) => !open); setHomeQuery(''); }}><Search size={19}/></button>}
          {canManageRules && <button className={'nx-icon-button nx-members-top-trigger ' + (membersPage ? 'active' : '')} type="button" aria-label="Open Members" title="Members" onClick={() => { setMembersPage((open) => !open); setSelectedId(''); setMembersPageNumber(1); setNotice(''); }}><Users size={19}/></button>}
          {canManageRules && <button className="nx-icon-button nx-desktop-action" type="button" aria-label="Account Details" title="Account Details" onClick={() => { setAccountDetailsPage(true); setMembersPage(false); setSettingsOpen(false); setSelectedId(''); setNotice(''); }}><ShieldCheck size={19}/></button>}
          <button className="nx-icon-button nx-alert-settings-trigger" type="button" aria-label="Notification and call settings" title="Notification and call settings" onClick={() => setAlertSettingsOpen(true)}><Bell size={19}/></button>
          <button className="nx-profile-button" type="button" aria-label="Edit profile" title="Edit profile" onClick={() => { setProfileOpen(true); setProfileName(user.displayName); setProfileError(''); setMobileActionsOpen(false); }}>
            <Avatar src={user.avatarUrl} name={user.displayName}/>
          </button>
          <button className="nx-icon-button nx-more-actions-trigger" type="button" aria-label="More actions" aria-expanded={mobileActionsOpen} title="More actions" onClick={() => setMobileActionsOpen((open) => !open)}><MoreHorizontal size={20}/></button>
          {mobileActionsOpen && <div className="nx-mobile-actions-menu" role="menu" aria-label="More actions">
            <button type="button" role="menuitem" onClick={() => { setAlertSettingsOpen(true); setMobileActionsOpen(false); }}><Bell size={17}/> Notification & call settings</button>
            {canManageRules && <button type="button" role="menuitem" onClick={() => { setAccountDetailsPage(true); setMembersPage(false); setSettingsOpen(false); setSelectedId(''); setMobileActionsOpen(false); setNotice(''); }}><ShieldCheck size={17}/> Account Details</button>}
            {canManageRules && <button type="button" role="menuitem" onClick={() => { setSettingsOpen(true); setAgentCodeFixOpen(false); setSelectedId(''); setRulesError(''); setMobileActionsOpen(false); }}><Settings size={17}/> Personal AI settings</button>}
            {user.isOwner && <button type="button" role="menuitem" onClick={() => { setAgentCodeFixOpen(true); setAccountDetailsPage(false); setMembersPage(false); setSettingsOpen(false); setSelectedId(''); setMobileActionsOpen(false); setAgentCodeFixError(''); }}><Code2 size={17}/> Agent New Code Fix</button>}
            <button type="button" role="menuitem" onClick={() => { togglePushNotifications(); setMobileActionsOpen(false); }} disabled={notificationBusy || notificationStatus === 'unsupported'}><Bell size={17}/>{notificationStatus === 'on' ? 'Turn notifications off' : 'Enable notifications'}</button>
            <button type="button" role="menuitem" disabled={logoutBusy} onClick={() => { setMobileActionsOpen(false); void logout(); }}><LogOut size={17}/>{logoutBusy ? 'Logging out…' : 'Log out'}</button>
          </div>}
        </div>
      </header>
      {user.accountStatus === 'restricted' && <div className="nx-member-access-banner" role="status"><ShieldCheck size={16}/><span><b>Read-only account restriction.</b> आप existing conversations और messages देख सकते हैं। New messages, private chats, image uploads और calls बंद हैं। Restriction हटाने के लिए Nixora Owner से संपर्क करें।</span></div>}

      {accountDetailsPage ? (
        <AccountDetailsPage onBack={() => setAccountDetailsPage(false)} />
      ) : agentCodeFixOpen ? (
        <main className="nx-codefix-shell">
          <div className="nx-codefix-heading">
            <button className="nx-back-link" type="button" onClick={() => setAgentCodeFixOpen(false)}><ArrowLeft size={18}/> <span>Back to chats</span></button>
            <div className="nx-codefix-title-row">
              <div>
                <span className="nx-codefix-eyebrow">NIXORA DEVELOPER AGENT</span>
                <h1><Code2 size={27}/> Agent New Code Fix</h1>
                <p>Project source inspection, runtime diagnostics और evidence-based code review. यह Personal Guri से अलग Owner-only Agent है।</p>
              </div>
              <span className={'nx-codefix-state-pill ' + (agentCodeFixStatus?.enabled ? 'is-enabled' : 'is-disabled')}>
                <i/> {agentCodeFixStatus?.enabled ? 'MONITORING ON' : 'MONITORING OFF'}
              </span>
            </div>
          </div>

          <section className={'nx-codefix-monitor ' + (agentCodeFixActivity.active ? 'is-active' : '')} aria-label="Agent activity terminal">
            <div className="nx-codefix-terminal" aria-live="polite" aria-atomic="true">
              <span className="nx-codefix-terminal-prefix">NIXORA /&gt;</span>
              <span className="nx-codefix-terminal-line">{agentCodeFixTerminalText}</span>
              {agentCodeFixActivity.active && <span className="nx-codefix-terminal-cursor" aria-hidden="true"/>}
            </div>
          </section>

          <section className="nx-codefix-control-card">
            <div className="nx-codefix-control-copy">
              <span className="nx-codefix-section-label">SYSTEM CONTROL</span>
              <h2>{agentCodeFixStatus?.enabled ? 'Monitoring is active' : 'Monitoring is paused'}</h2>
              <p>Monitoring ON होने पर browser session खुला रहने तक हर 60 सेकंड में runtime checks चलते हैं। पूरे project का read-only source scan अलग से चलाया जा सकता है। Reports Personal Guri Chat में भेजी जाती हैं।</p>
            </div>
            <button
              type="button"
              className={'nx-codefix-toggle ' + (agentCodeFixStatus?.enabled ? 'is-on' : '')}
              aria-pressed={Boolean(agentCodeFixStatus?.enabled)}
              disabled={Boolean(agentCodeFixBusy)}
              onClick={() => void performAgentCodeFixAction(agentCodeFixStatus?.enabled ? 'disable' : 'enable')}
            >
              {agentCodeFixBusy === 'enable' || agentCodeFixBusy === 'disable' ? <RefreshCw size={17} className="nx-codefix-spinning"/> : agentCodeFixStatus?.enabled ? <Pause size={17}/> : <Play size={17}/>}
              {agentCodeFixStatus?.enabled ? 'Turn Monitoring OFF' : 'Turn Monitoring ON'}
            </button>
          </section>

          <section className="nx-codefix-stats">
            <article><span>Agent status</span><b>{agentCodeFixStatus?.enabled ? 'ON' : 'OFF'}</b><small>Owner control</small></article>
            <article><span>Last diagnostic</span><b>{agentCodeFixStatus?.lastScanAt ? new Date(agentCodeFixStatus.lastScanAt).toLocaleTimeString('en-IN', {hour:'2-digit',minute:'2-digit'}) : 'Not yet'}</b><small>{agentCodeFixStatus?.lastScanAt ? new Date(agentCodeFixStatus.lastScanAt).toLocaleDateString('en-IN') : 'Waiting for first scan'}</small></article>
            <article><span>Diagnostic result</span><b className={agentCodeFixStatus?.lastStatus === 'healthy' ? 'is-ok' : agentCodeFixStatus?.lastStatus === 'idle' || !agentCodeFixStatus?.lastStatus ? '' : 'is-warning'}>{agentCodeFixStatus?.lastStatus === 'healthy' ? 'Healthy' : agentCodeFixStatus?.lastStatus === 'warning' ? 'Attention' : agentCodeFixStatus?.lastStatus === 'error' ? 'Error' : 'Pending'}</b><small>Configuration + storage checks</small></article>
            <article><span>Guri report</span><b>{agentCodeFixStatus?.reportDelivered ? 'Delivered' : agentCodeFixStatus?.lastReport ? 'Not delivered' : 'No report'}</b><small>Personal AI chat</small></article>
          </section>

          <section className="nx-codefix-grid">
            <div className="nx-codefix-card">
              <div className="nx-codefix-card-head"><div><span className="nx-codefix-section-label">CONNECTED SERVICES</span><h3>Integration status</h3></div><button type="button" className="nx-codefix-refresh" onClick={() => void performAgentCodeFixAction('scan')} disabled={Boolean(agentCodeFixBusy)}><RefreshCw size={15}/> Run Scan</button></div>
              {[
                ['Cloudflare Workers AI', agentCodeFixIntegrations?.cloudflareAiConfigured],
                ['Groq diagnostic fallback', agentCodeFixIntegrations?.groqAiConfigured],
                ['Personal Guri / Ably', agentCodeFixIntegrations?.personalGuriConfigured],
                ['Redis storage', agentCodeFixIntegrations?.storageConfigured],
                ['Project source snapshot', agentCodeFixIntegrations?.codebaseSnapshotReady],
                ['GitHub Actions verification workflow', agentCodeFixIntegrations?.githubActionsWorkflowInstalled],
                ['GitHub write access', agentCodeFixIntegrations?.codeRepositoryConnected],
                ['Agent-connected sandbox runner', agentCodeFixIntegrations?.isolatedRunnerConnected],
              ].map(([label, ok]) => (
                <div className="nx-codefix-integration" key={String(label)}>
                  <span className={ok ? 'is-ok' : 'is-missing'}>{ok ? <ShieldCheck size={16}/> : <AlertTriangle size={16}/>}</span>
                  <b>{label}</b>
                  <small>{ok ? 'Connected' : 'Not connected'}</small>
                </div>
              ))}
            </div>
            <div className="nx-codefix-card">
              <span className="nx-codefix-section-label">PROJECT SOURCE ACCESS</span>
              <h3>Code Fix Engine</h3>
              <div className="nx-codefix-lock-state"><ShieldAlert size={20}/><b>{agentCodeFixIntegrations?.autoFixReady ? 'Patch + draft PR workflow ready' : agentCodeFixStatus?.lastSourceScan ? 'Read-only source scan available' : 'Source scan ready'}</b></div>
              <p>Build के समय repository की eligible source/config files का private snapshot Agent के server bundle में embed होता है। Agent पूरा indexed snapshot पढ़कर static risk patterns जाँच सकता है। Credentials, .env files, dependencies और build outputs snapshot से बाहर रहते हैं।</p>
              <button type="button" className="nx-codefix-refresh" onClick={() => void performAgentCodeFixAction('source-scan')} disabled={Boolean(agentCodeFixBusy) || !agentCodeFixIntegrations?.codebaseSnapshotReady}>
                {agentCodeFixBusy === 'source-scan' ? <RefreshCw size={15} className="nx-codefix-spinning"/> : <Code2 size={15}/>} Run Full Source Scan
              </button>
              {agentCodeFixStatus?.lastSourceScan && <p className="nx-codefix-footnote"><ShieldCheck size={15}/> {agentCodeFixStatus.lastSourceScan.filesScanned}/{agentCodeFixStatus.lastSourceScan.totalFiles} files scanned · {agentCodeFixStatus.lastSourceScan.findings.length} review candidates · {agentCodeFixStatus.lastSourceScan.status === 'complete' ? 'Complete snapshot' : 'Partial snapshot'}</p>}
              <p>GitHub Actions में branch push पर build/test verification workflow मौजूद है। लेकिन Agent अभी उसे dashboard से trigger या poll नहीं कर सकता। Source writing और verified auto-fix के लिए server-side GitHub write permission चाहिए। यह scan read-only है; कोई source file edit नहीं होती।</p>
            </div>
          </section>

          {agentCodeFixStatus?.lastSourceScan && <section className="nx-codefix-card nx-codefix-report-card">
            <div className="nx-codefix-card-head"><div><span className="nx-codefix-section-label">REPOSITORY SOURCE REVIEW</span><h3>Latest source scan</h3></div><span className="nx-codefix-delivery-label">{agentCodeFixStatus.lastSourceScan.status === 'complete' ? 'Snapshot complete' : 'Partial snapshot'}</span></div>
            <p className="nx-codefix-analysis">{agentCodeFixStatus.lastSourceScan.aiReview}</p>
            <p className="nx-codefix-footnote">{agentCodeFixStatus.lastSourceScan.filesScanned} files · {(agentCodeFixStatus.lastSourceScan.bytesScanned / 1024).toFixed(1)} KB · {agentCodeFixStatus.lastSourceScan.skippedFiles} skipped · {agentCodeFixStatus.lastSourceScan.redactedFiles} redacted</p>
            {agentCodeFixStatus.lastSourceScan.findings.length ? <div className="nx-codefix-report">{agentCodeFixStatus.lastSourceScan.findings.slice(0, 30).map((finding, index) => <div key={finding.path + ':' + finding.line + ':' + finding.rule} className="nx-codefix-integration"><span className={finding.severity === 'critical' || finding.severity === 'high' ? 'is-missing' : 'is-ok'}><AlertTriangle size={15}/></span><b>{finding.severity.toUpperCase()} · {finding.path}:{finding.line}</b><small>{finding.rule} — {finding.evidence} {!/(call|voice|video)/i.test(finding.path) && <button type="button" className="nx-codefix-refresh" disabled={Boolean(agentCodeFixBusy)} onClick={() => void performAgentCodeFixAction('propose-fix', { path:finding.path, line:finding.line })}>{agentCodeFixBusy === 'propose-fix' ? 'Preparing…' : 'Prepare patch'}</button>}</small></div>)}</div> : <div className="nx-codefix-empty"><ShieldCheck size={23}/><b>No high-signal patterns found</b><span>यह configured static rules का result है, bug-free होने की guarantee नहीं।</span></div>}
            <p className="nx-codefix-footnote">{agentCodeFixStatus.lastSourceScan.scope}</p>
          </section>}
          {agentCodeFixStatus?.lastPatchProposal && <section className="nx-codefix-card nx-codefix-report-card">
            <div className="nx-codefix-card-head"><div><span className="nx-codefix-section-label">OWNER-APPROVED PATCH WORKFLOW</span><h3>Patch proposal</h3></div><span className="nx-codefix-delivery-label">{agentCodeFixStatus.lastPatchProposal.status === 'submitted' ? 'Draft PR created' : agentCodeFixStatus.lastPatchProposal.status === 'ready' ? 'Approval required' : 'No safe patch'}</span></div>
            <p className="nx-codefix-analysis">{agentCodeFixStatus.lastPatchProposal.summary}</p>
            <p className="nx-codefix-footnote">{agentCodeFixStatus.lastPatchProposal.path}:{agentCodeFixStatus.lastPatchProposal.line} · Confidence {Math.round(agentCodeFixStatus.lastPatchProposal.confidence * 100)}%</p>
            {agentCodeFixStatus.lastPatchProposal.diffPreview && <pre className="nx-codefix-report">{agentCodeFixStatus.lastPatchProposal.diffPreview}</pre>}
            {agentCodeFixStatus.lastPatchProposal.status === 'ready' && <>
              <p>Patch अभी repository में apply नहीं हुआ है। Approval के बाद यह अलग branch और draft PR में जाएगा; Production पर direct change नहीं होगा।</p>
              <button type="button" className="nx-codefix-refresh" disabled={Boolean(agentCodeFixBusy) || !agentCodeFixIntegrations?.codeRepositoryConnected} onClick={() => void performAgentCodeFixAction('apply-fix')}>{agentCodeFixBusy === 'apply-fix' ? 'Creating PR…' : 'Approve & Create Draft PR'}</button>
              {!agentCodeFixIntegrations?.codeRepositoryConnected && <p className="nx-codefix-footnote">GitHub write access missing है। Vercel Project Environment में CODE_FIX_GITHUB_TOKEN को Production और Preview के लिए configure करें; token chat में share न करें।</p>}
            </>}
            {agentCodeFixStatus.lastPatchProposal.status === 'not-recommended' && <p className="nx-codefix-footnote">AI ने evidence के आधार पर safe code change recommend नहीं किया।</p>}
            {agentCodeFixStatus.lastPatchProposal.status === 'submitted' && <div>
              <p>CI verification: <b>{agentCodeFixStatus.lastPatchProposal.ciStatus.toUpperCase()}</b></p>
              {agentCodeFixStatus.lastPatchProposal.pullRequestUrl && <a href={agentCodeFixStatus.lastPatchProposal.pullRequestUrl} target="_blank" rel="noreferrer">Open draft pull request</a>}
            </div>}
          </section>}
          <section className="nx-codefix-card nx-codefix-report-card">
            <div className="nx-codefix-card-head"><div><span className="nx-codefix-section-label">PERSONAL GURI DELIVERY</span><h3>Latest diagnostic report</h3></div><span className="nx-codefix-delivery-label">{agentCodeFixStatus?.reportDelivered ? 'Sent to Guri' : 'Waiting for report'}</span></div>
            {agentCodeFixStatus?.lastAnalysis && <p className="nx-codefix-analysis">{agentCodeFixStatus.lastAnalysis}</p>}
            {agentCodeFixStatus?.lastReport ? <pre className="nx-codefix-report">{agentCodeFixStatus.lastReport}</pre> : <div className="nx-codefix-empty"><Activity size={23}/><b>No diagnostics yet</b><span>Monitoring ON करें या Run Scan दबाकर पहला diagnostic चलाएँ।</span></div>}
          </section>

          {agentCodeFixError && <div className="nx-codefix-error" role="alert">{agentCodeFixError}</div>}
          <div className="nx-codefix-note"><Clock3 size={16}/> Browser-session monitoring: tab/browser बंद होने पर automatic scans रुक जाते हैं। True 24/7 background monitoring के लिए अलग always-on Cloudflare Worker scheduler अभी deploy करना बाकी है।</div>
        </main>
      ) : settingsOpen ? (
        <main className="nx-settings-shell">
          <button className="nx-back-link" type="button" onClick={() => { setSettingsOpen(false); setSelectedId(''); }}><ArrowLeft size={18}/> <span>Back to chats</span></button>
          <div className="nx-settings-page">
            <div className="nx-settings-heading">
              <span className="nx-settings-icon"><Settings size={22}/></span>
              <div><span className="nx-settings-kicker">PERSONAL AI SETTINGS</span><h1>My Personal Rules</h1><p>ये निर्देश सिर्फ आपके Personal Nixora AI Agent पर लागू होंगे।</p></div>
            </div>
            <div className="nx-settings-card">
              <div className="nx-settings-card-title"><div><h2>My Personal Rules</h2><p>अपनी coding preferences, project rules और काम करने का तरीका यहाँ लिखें। Nixora AI हर नई request पर इन्हें पढ़ेगा।</p></div><span className="nx-settings-owner-label">OWNER ONLY</span></div>
              <label className="nx-rules-label" htmlFor="nx-personal-rules">Instructions</label>
              <textarea
                id="nx-personal-rules"
                className="nx-rules-textarea"
                value={rulesText}
                onChange={(event) => { setRulesText(event.target.value); setRulesError(''); }}
                maxLength={4000}
                rows={15}
                placeholder={'Example:\n1. मुझे Hinglish में जवाब देना।\n2. Coding से पहले repository को पूरा समझना।\n3. बिना अनुमति code, commit या push मत करना।\n4. React और TypeScript को प्राथमिकता देना।'}
                disabled={rulesLoading || rulesSaving}
              />
              <div className="nx-rules-meta"><span>{rulesLoading ? 'Rules load हो रहे हैं…' : 'केवल आपके अकाउंट में सुरक्षित रूप से सेव होंगे।'}</span><span>{rulesText.length.toLocaleString()} / 4,000</span></div>
              {rulesError && <div className="nx-profile-error" role="alert">{rulesError}</div>}
              <div className="nx-rules-actions">
                <button className="nx-secondary" type="button" disabled={rulesLoading || rulesSaving || !rulesText} onClick={() => { setRulesText(''); void savePersonalRules(''); }}>Clear Rules</button>
                <button className="nx-primary" type="button" disabled={rulesLoading || rulesSaving} onClick={() => void savePersonalRules()}>{rulesSaving ? 'Saving…' : 'Save My Rules'}</button>
              </div>
            </div>
            <div className="nx-settings-footnote"><ShieldCheck size={15}/> आपके Personal Rules दूसरे यूज़र्स को नहीं दिखेंगे। Security और privacy के मूल नियम हमेशा प्राथमिकता में रहेंगे।</div>
          </div>
        </main>
      ) : membersPage ? (
        <main className="nx-members-page">
          <section className="nx-members-heading">
            <div>
              <span className="nx-home-eyebrow">NIXORA DIRECTORY</span>
              <h1>Members</h1>
              <p>Registered accounts और आपकी friend list का overview। Private messages यहाँ access नहीं होते।</p>
            </div>
            <button type="button" className="nx-members-refresh" onClick={() => setMembersPageNumber((page) => page)} disabled={membersLoading}><RefreshCw size={16}/><span>Refresh</span></button>
          </section>
          <section className="nx-members-stats">
            <article><span>Total registered</span><b>{memberCounts.totalRegistered.toLocaleString('en-IN')}</b><small>All Nixora accounts</small></article>
            <article><span>Added friends</span><b>{memberCounts.addedFriends.toLocaleString('en-IN')}</b><small>Your private connections</small></article>
            <article><span>Not added</span><b>{memberCounts.notAdded.toLocaleString('en-IN')}</b><small>Registered, not connected</small></article>
            <article><span>New today</span><b>{memberCounts.newToday.toLocaleString('en-IN')}</b><small>New registrations today</small></article>
          </section>
          <section className="nx-members-access-overview" aria-label="Account moderation counts">
            <article><span>Active</span><b>{memberCounts.active.toLocaleString('en-IN')}</b></article>
            <article><span>Restricted</span><b>{memberCounts.restricted.toLocaleString('en-IN')}</b></article>
            <article><span>Suspended</span><b>{memberCounts.suspended.toLocaleString('en-IN')}</b></article>
            <article><span>Removed</span><b>{memberCounts.removed.toLocaleString('en-IN')}</b></article>
          </section>
          <section className="nx-members-directory">
            <div className="nx-members-tools">
              <label className="nx-members-search"><Search size={17}/><input value={membersSearch} onChange={(event) => { setMembersSearch(event.target.value); setMembersPageNumber(1); }} placeholder="Search name, username or UID…"/></label>
              <div className="nx-members-filters" role="tablist" aria-label="Filter friends">
                <button type="button" className={membersStatus === 'all' ? 'active' : ''} onClick={() => { setMembersStatus('all'); setMembersPageNumber(1); }}>All</button>
                <button type="button" className={membersStatus === 'added' ? 'active' : ''} onClick={() => { setMembersStatus('added'); setMembersPageNumber(1); }}>Added</button>
                <button type="button" className={membersStatus === 'not-added' ? 'active' : ''} onClick={() => { setMembersStatus('not-added'); setMembersPageNumber(1); }}>Not added</button>
              </div>
              <label className="nx-members-access-filter">Account access
                <select value={membersModerationFilter} onChange={(event) => { setMembersModerationFilter(event.target.value as typeof membersModerationFilter); setMembersPageNumber(1); }} aria-label="Filter account access">
                  <option value="all">All accounts</option>
                  <option value="active">Active</option>
                  <option value="restricted">Restricted</option>
                  <option value="suspended">Suspended</option>
                  <option value="removed">Removed</option>
                </select>
              </label>
            </div>
            {membersIndexing && <div className="nx-members-index-status"><RefreshCw size={14}/> पुराने accounts का directory index तैयार हो रहा है। यह background में आगे बढ़ेगा।</div>}
            {membersLoading && members.length === 0 ? (
              <div className="nx-members-empty"><RefreshCw size={20}/> Loading members…</div>
            ) : members.length ? (
              <div className="nx-members-list">
                {members.map((member) => (
                  <article className="nx-member-row" key={member.id}>
                    <span className="nx-member-avatar"><Avatar src={member.avatarUrl} name={member.displayName}/></span>
                    <span className="nx-member-main"><b>{member.displayName}</b><small>@{member.username} · {member.uid}</small><small>Registered {new Date(member.createdAt).toLocaleDateString('en-IN')} · {member.lastLoginAt ? 'Last login ' + new Date(member.lastLoginAt).toLocaleDateString('en-IN') : 'No login recorded'}</small></span>
                    <span className={'nx-member-status ' + (member.friendStatus === 'added' ? 'added' : 'not-added')}>{member.friendStatus === 'added' ? 'Added' : 'Not added'}</span>
                    <span className={'nx-member-access-status ' + member.accountStatus}>{member.accountStatus === 'active' ? 'Active' : member.accountStatus === 'restricted' ? 'Restricted' : member.accountStatus === 'suspended' ? 'Suspended' : 'Removed'}</span>
                    {member.accountStatus !== 'active' && member.moderationReason && <span className="nx-member-reason" title={member.moderationReason}>Reason: {member.moderationReason}</span>}
                    {member.friendStatus === 'not-added' && member.accountStatus === 'active' && <button type="button" className="nx-member-add" disabled={Boolean(memberActionBusy)} onClick={() => void addMemberFriend(member)}>{memberActionBusy === member.id ? 'Adding…' : <><UserPlus size={15}/> Add friend</>}</button>}
                    {member.friendStatus === 'added' && <span className="nx-member-check"><CheckCheck size={16}/></span>}
                    <div className="nx-member-admin-actions" aria-label={'Admin actions for @' + member.username}>
                      {member.accountStatus === 'active' ? <>
                        <button type="button" disabled={Boolean(memberActionBusy)} onClick={() => void changeMemberAccess(member, 'restricted')}>Restrict</button>
                        <button type="button" disabled={Boolean(memberActionBusy)} onClick={() => void changeMemberAccess(member, 'restricted', 'Suspected fake or duplicate account')}>Flag fake / duplicate</button>
                        <button type="button" disabled={Boolean(memberActionBusy)} onClick={() => void changeMemberAccess(member, 'suspended')}>Suspend</button>
                        <button type="button" className="remove" disabled={Boolean(memberActionBusy)} onClick={() => void changeMemberAccess(member, 'removed')}>Remove</button>
                      </> : member.accountStatus === 'removed' ? (
                        <button type="button" className="restore" disabled={Boolean(memberActionBusy)} onClick={() => void changeMemberAccess(member, 'active')}>Restore member</button>
                      ) : <>
                        <button type="button" className="restore" disabled={Boolean(memberActionBusy)} onClick={() => void changeMemberAccess(member, 'active')}>Restore access</button>
                        {member.accountStatus === 'restricted' && <button type="button" disabled={Boolean(memberActionBusy)} onClick={() => void changeMemberAccess(member, 'suspended')}>Suspend</button>}
                        <button type="button" className="remove" disabled={Boolean(memberActionBusy)} onClick={() => void changeMemberAccess(member, 'removed')}>Remove</button>
                      </>}
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="nx-members-empty"><Users size={24}/><b>No members found</b><span>Search बदलें या दूसरा filter चुनें।</span></div>
            )}
            <div className="nx-members-pagination">
              <span>Page {membersPageNumber} · Showing {members.length} members</span>
              <div>
                <button type="button" disabled={membersPageNumber <= 1 || membersLoading} onClick={() => setMembersPageNumber((page) => Math.max(1, page - 1))}>Previous</button>
                <button type="button" disabled={!members.length || members.length < 30 || membersLoading} onClick={() => setMembersPageNumber((page) => page + 1)}>Next</button>
              </div>
            </div>
          </section>
          {notice && <div className="nx-notice nx-home-notice" role="status">{notice}<button onClick={() => setNotice('')}><X size={14}/></button></div>}
          <nav className="nx-mobile-bottom-nav" aria-label="Main navigation">
            <button type="button" onClick={() => { setMembersPage(false); setSelectedId(''); }}><Home size={19}/><span>Chats</span></button>
            <button type="button" className="active" onClick={() => setMembersPage(true)}><Users size={19}/><span>Members</span></button>
            <button type="button" onClick={() => setAlertSettingsOpen(true)}><Bell size={19}/><span>Alerts</span></button>
            <button type="button" onClick={() => { setProfileOpen(true); setProfileName(user.displayName); setProfileError(''); }}><UserCircle size={19}/><span>Profile</span></button>
          </nav>
        </main>
      ) : selectedChat ? (
        <main className="nx-chat-page">
          <div className="nx-detail-header nx-reference-chat-header">
            <button className="nx-back-home" type="button" aria-label="Back to all chats" onClick={() => { setSelectedId(''); setChatMoreOpen(false); if (window.location.search.includes('chat=')) window.history.replaceState({}, '', window.location.pathname); }}>
              <ArrowLeft size={19}/>
            </button>
            <span className={'nx-large-avatar ' + (selectedChat.kind === 'agent' ? 'ai' : '')}>{selectedChat.kind === 'agent' ? <Bot size={21}/> : <Avatar src={selectedChat.avatarUrl} name={selectedChat.title}/>}</span>
            <div className="nx-conversation-name">
              <b>{selectedChat.title}</b>
              <small><span className={'nx-chat-status-dot ' + (connection === 'Connected' && onlineCount > 1 ? 'online' : '')}/>{selectedChat.kind === 'agent' ? 'Personal assistant' : connection === 'Connected' ? (onlineCount > 1 ? 'Online' : 'Offline') : 'Connecting…'}</small>
            </div>
            <div className="nx-head-actions">
              {selectedChat.kind === 'dm' && user.accountStatus !== 'restricted' && <div className="nx-call-actions">
                <button type="button" className="nx-call-action" title="Start voice call" aria-label="Start voice call" disabled={peerCall.status !== 'idle'} onClick={() => void peerCall.startCall('voice')}><Phone size={17}/></button>
                <button type="button" className="nx-call-action" title="Start video call" aria-label="Start video call" disabled={peerCall.status !== 'idle'} onClick={() => void peerCall.startCall('video')}><Video size={17}/></button>
              </div>}
              <div className="nx-chat-more-wrap">
                <button type="button" className="nx-chat-more-button" aria-label="Chat options" aria-expanded={chatMoreOpen} onClick={() => setChatMoreOpen((open) => !open)}><MoreHorizontal size={19}/></button>
                {chatMoreOpen && <div className="nx-chat-more-menu">
                  {selectedChat.kind === 'dm' && user.isOwner && user.accountStatus !== 'restricted' && <button type="button" onClick={() => { void toggleAI(); setChatMoreOpen(false); }}><Zap size={15}/>{selectedChat.agentEnabled ? 'Turn AI off' : 'Turn AI on'}</button>}
                  <span><ShieldCheck size={15}/> Private conversation</span>
                </div>}
              </div>
            </div>
          </div>
          <div className="nx-room-notice"><span className={'nx-dot ' + (connection === 'Connected' ? 'online' : '')} /> {connection === 'Connected' ? 'Connected' : connection} · {onlineCount} online {typing.length > 0 && <span className="nx-typing">{typing.join(', ')} typing…</span>}{selectedChat.kind === 'dm' && user.isOwner && selectedChat.agentEnabled && <span className="nx-ai-note">AI reply on</span>}</div>
          <div className="nx-message-scroll">
            {messages.length === 0 && <div className="nx-empty-chat"><span className="nx-empty-icon"><MessageCircle size={28}/></span><b>{selectedChat.kind === 'agent' ? 'अपने AI Assistant से बात शुरू करें' : selectedChat.title + ' को पहला मैसेज भेजें'}</b><p>{selectedChat.kind === 'agent' ? 'यह आपका व्यक्तिगत AI चैट रूम है।' : 'यह बातचीत केवल आप दोनों के लिए है। आपका मैसेज दूसरे व्यक्ति तक live पहुँचेगा।'}</p></div>}
            {messages.map((message) => (
              <div key={message.id} className={'nx-message-row ' + (message.type === 'mine' ? 'mine' : '')}>
                {message.type !== 'mine' && <span className={'nx-message-avatar ' + (message.type === 'ai' ? 'ai' : '')}>{message.type === 'ai' ? <Bot size={15}/> : <Avatar src={selectedChat.avatarUrl} name={selectedChat.title}/>}</span>}
                <div className="nx-message-body">
                  <div className="nx-message-meta">{message.sender} <span>{message.time}</span></div>
                  {message.attachment && <div className="nx-attachment-card">
                    <button type="button" className="nx-attachment-image" onClick={() => setImagePreview({ url: message.attachment!.url, fileName: message.attachment!.fileName })} aria-label="Open image preview">
                      <img src={message.attachment.url} alt={message.attachment.fileName} loading="lazy"/>
                    </button>
                    <div className="nx-attachment-meta"><span>{message.attachment.fileName}</span><a href={message.attachment.url} download={message.attachment.fileName || 'nixora-image.webp'} aria-label="Download image"><Download size={15}/> Download</a></div>
                  </div>}
                  {message.text && !message.attachment && <div className={'nx-bubble ' + (message.type === 'ai' ? 'bot' : '')}>{message.text}</div>}
                  {user.accountStatus !== 'restricted' && message.type !== 'mine' && <div className={'nx-message-actions ' + (reactionToolbarTarget === message.id ? 'is-open' : '')}>
                    <button className="nx-react-trigger" type="button" aria-label="Show reactions" aria-expanded={reactionToolbarTarget === message.id} onClick={() => setReactionToolbarTarget((current) => current === message.id ? '' : message.id)}><Smile size={15}/></button>
                    <div className="nx-quick-reactions">
                      {['👍','❤️','😂','🎉','👏'].map((emoji) => <button key={emoji} type="button" aria-label={'React '+emoji} onClick={() => { void toggleReaction(message, emoji); setReactionToolbarTarget(''); }}>{emoji}</button>)}
                      <button type="button" aria-label="More reactions" onClick={() => setReactionTarget((current)=>current===message.id?'':message.id)}>＋</button>
                    </div>
                    {reactionTarget === message.id && <div className="nx-reaction-picker">{EMOJI_GROUPS.flatMap((group)=>group.items).map((emoji)=><button key={emoji} onClick={()=>{void toggleReaction(message,emoji);setReactionTarget('');setReactionToolbarTarget('');}}>{emoji}</button>)}</div>}
                  </div>}
                  {message.reactions.length > 0 && <div className="nx-reaction-list">{message.reactions.map((reaction) => message.type === 'mine'
                    ? <span key={reaction.name} className={'nx-reaction-chip ' + (reaction.mine ? 'mine' : '')}>{reaction.name} <span>{reaction.total}</span></span>
                    : user.accountStatus === 'restricted' ? <span key={reaction.name} className={'nx-reaction-chip ' + (reaction.mine ? 'mine' : '')}>{reaction.name} <span>{reaction.total}</span></span> : <button key={reaction.name} className={reaction.mine ? 'mine' : ''} onClick={() => void toggleReaction(message, reaction.name)}>{reaction.name} <span>{reaction.total}</span></button>)}</div>}
                  {message.type === 'mine' && <span className="nx-delivery"><CheckCheck size={13}/> Sent</span>}
                </div>
              </div>
            ))}
          </div>
          {notice && <div className="nx-notice" role="status">{notice}<button onClick={() => setNotice('')}><X size={14}/></button></div>}
          <div className="nx-composer">
            {user.accountStatus === 'restricted' ? <div className="nx-restricted-composer"><ShieldCheck size={17}/> This account is read-only. Messages, reactions, images and voice commands are disabled by the Nixora Owner.</div> : <>
            {emojiOpen && <div className="nx-emoji-picker">
              <div className="nx-emoji-tabs">{EMOJI_GROUPS.map((group,index)=><button key={group.label} className={emojiTab===index?'active':''} onClick={()=>setEmojiTab(index)}>{group.label}</button>)}</div>
              <div className="nx-emoji-grid">{EMOJI_GROUPS[emojiTab].items.map((emoji)=><button key={emoji} onClick={()=>insertEmoji(emoji)}>{emoji}</button>)}</div>
            </div>}
            <div className="nx-compose-box">
              {selectedChat.kind === 'dm' && <>
                <input ref={imageInputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => void sendImage(event.target.files?.[0])}/>
                <button type="button" className="nx-attach-trigger" aria-label="Attach image" title="Attach image" disabled={uploadingImage || connection !== 'Connected'} onClick={() => imageInputRef.current?.click()}><ImagePlus size={20}/></button>
              </>}
              <button type="button" className="nx-emoji-trigger" aria-label="Open emoji picker" onClick={()=>setEmojiOpen((open)=>!open)}><Smile size={20}/></button>
              <input value={draft} onChange={(event) => updateDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }} placeholder={connection === 'Connected' ? 'अपना मैसेज लिखें…' : 'Connecting…'} disabled={connection !== 'Connected' || sending}/>
              {selectedChat.kind === 'agent' && <button type="button" className={'nx-voice-command ' + (voiceListening ? 'listening' : '')} aria-label={voiceListening ? 'Stop voice command' : 'Speak to Guri'} title={voiceListening ? 'Listening… tap to stop' : 'Speak to Guri'} onClick={startAgentVoiceInput} disabled={connection !== 'Connected' || sending}>{voiceListening ? <MicOff size={19}/> : <Mic size={19}/>}</button>}
              <button className="nx-send" aria-label="Send message" onClick={() => void sendMessage()} disabled={!draft.trim() || sending || connection !== 'Connected'}><Send size={18}/></button>
            </div>
            </>}
          </div>
        </main>
      ) : (
        <main className="nx-home-page nx-reference-home">
          <section className="nx-home-intro nx-reference-home-intro">
            <div>
              <span className="nx-home-eyebrow">YOUR PRIVATE SPACE</span>
              <h1>Messages</h1>
              <p>Stay close to the people who matter.</p>
            </div>
            <span className="nx-chat-count"><MessageCircle size={15}/>{chats.length} chats</span>
          </section>

          {homeSearchOpen && <div className="nx-local-search">
            <Search size={17}/>
            <input autoFocus value={homeQuery} onChange={(event) => setHomeQuery(event.target.value)} placeholder="Search your conversations…" aria-label="Search conversations"/>
            {homeQuery && <button type="button" aria-label="Clear search" onClick={() => setHomeQuery('')}><X size={15}/></button>}
          </div>}

          <div className="nx-home-filter-row" role="tablist" aria-label="Conversation filters">
            <button type="button" role="tab" aria-selected={homeFilter === 'all'} className={homeFilter === 'all' ? 'active' : ''} onClick={() => setHomeFilter('all')}>All <span>{chats.length}</span></button>
            <button type="button" role="tab" aria-selected={homeFilter === 'people'} className={homeFilter === 'people' ? 'active' : ''} onClick={() => setHomeFilter('people')}>People <span>{chats.filter((chat) => chat.kind === 'dm').length}</span></button>
            {canManageRules && <button type="button" role="tab" aria-selected={homeFilter === 'ai'} className={homeFilter === 'ai' ? 'active' : ''} onClick={() => setHomeFilter('ai')}>AI Agent <span>{chats.filter((chat) => chat.kind === 'agent').length}</span></button>}
          </div>

          {newChatOpen && user.accountStatus !== 'restricted' && <section className="nx-home-tools nx-new-chat-panel">
            <div className="nx-new-chat-title"><span>Start a private chat</span><button type="button" onClick={() => { setNewChatOpen(false); setSearch(''); setFoundUser(null); setSearchError(''); }} aria-label="Close new chat"><X size={16}/></button></div>
            <form className="nx-home-search" onSubmit={searchUser}>
              <div className="nx-home-search-field"><Search size={18}/><input value={search} onChange={(event) => { setSearch(event.target.value); setFoundUser(null); setSearchError(''); }} placeholder="Search by username" aria-label="Search username"/></div>
              <button type="submit" disabled={searchBusy || search.trim().length < 2}><UserPlus size={16}/><span>{searchBusy ? 'Searching…' : 'Find'}</span></button>
            </form>
            {searchError && <div className="nx-search-error nx-home-search-error">{searchError}</div>}
            {foundUser && <div className="nx-home-search-result"><span className="nx-home-avatar"><Avatar src={foundUser.avatarUrl} name={foundUser.displayName}/></span><span className="nx-home-search-user"><b>{foundUser.displayName}</b><small>@{foundUser.username}</small></span><button type="button" onClick={() => void createPrivateChat()} disabled={searchBusy}><Plus size={18}/><span>Start chat</span></button></div>}
          </section>}

          <section className="nx-home-chat-section nx-reference-chat-section">
            <div className="nx-home-section-heading">
              <div><h2>{homeFilter === 'ai' ? 'Your AI assistant' : homeFilter === 'people' ? 'People' : 'Recent conversations'}</h2><p>{visibleHomeChats.length} {visibleHomeChats.length === 1 ? 'conversation' : 'conversations'}</p></div>
            </div>
            {visibleHomeChats.length > 0 ? (
              <div className="nx-home-chat-list">
                {visibleHomeChats.map((chat) => (
                  <button key={chat.id} type="button" className="nx-home-chat-row" onClick={() => { setSettingsOpen(false); setSelectedId(chat.id); setChatMoreOpen(false); setNotice(''); }}>
                    <span className={'nx-home-row-avatar ' + (chat.kind === 'agent' ? 'ai' : '')}>
                      {chat.kind === 'agent' ? <Bot size={22}/> : <Avatar src={chat.avatarUrl} name={chat.title}/>}
                    </span>
                    <span className="nx-home-row-copy">
                      <b>{chat.title}</b>
                      <small>{chat.lastMessage?.trim() || (chat.kind === 'agent' ? 'Your personal AI assistant' : '@' + chat.username)}</small>
                    </span>
                    <span className="nx-home-row-trailing">
                      {chat.kind === 'agent' ? <span className="nx-home-row-tag">AI</span> : <ChevronRight size={16}/>}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="nx-home-empty"><span><MessageCircle size={27}/></span><b>{homeQuery ? 'No conversations found' : 'No chats yet'}</b><p>{homeQuery ? 'Try another name or username.' : 'Search for a username to start your first private conversation.'}</p></div>
            )}
          </section>
          {notice && <div className="nx-notice nx-home-notice" role="status">{notice}<button onClick={() => setNotice('')}><X size={14}/></button></div>}
          {user.accountStatus !== 'restricted' && <button className="nx-home-fab" type="button" aria-label="Start a new private chat" title="New private chat" onClick={() => { setNewChatOpen(true); setHomeSearchOpen(false); }}><Plus size={23}/></button>}
          <nav className="nx-mobile-bottom-nav" aria-label="Main navigation">
            <button type="button" className="active" onClick={() => { setMembersPage(false); setSelectedId(''); setSettingsOpen(false); }}><Home size={19}/><span>Chats</span></button>
            {canManageRules && <button type="button" onClick={() => { setMembersPage(true); setSelectedId(''); setMembersPageNumber(1); }}><Users size={19}/><span>Members</span></button>}
            <button type="button" onClick={() => setAlertSettingsOpen(true)}><Bell size={19}/><span>Alerts</span></button>
            <button type="button" onClick={() => { setProfileOpen(true); setProfileName(user.displayName); setProfileError(''); }}><UserCircle size={19}/><span>Profile</span></button>
            {canManageRules && <button type="button" onClick={() => { setSettingsOpen(true); setSelectedId(''); setRulesError(''); }}><Settings size={19}/><span>Settings</span></button>}
          </nav>
        </main>
      )}

      {alertSettingsOpen && <div className="nx-modal-backdrop nx-alert-settings-backdrop" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) setAlertSettingsOpen(false); }}>
        <section className="nx-alert-settings-modal" role="dialog" aria-modal="true" aria-labelledby="nx-alert-settings-title">
          <button className="nx-modal-close" type="button" onClick={() => setAlertSettingsOpen(false)} aria-label="Close alert settings"><X size={18}/></button>
          <span className="nx-settings-kicker">NIXORA ALERTS</span>
          <h2 id="nx-alert-settings-title">Notification & call settings</h2>
          <p className="nx-alert-settings-intro">अपनी message sound, incoming call ringtone और vibration सेट करें। ये preferences इसी device पर सेव होंगी।</p>

          <div className="nx-alert-setting-row">
            <div className="nx-alert-setting-copy"><b>Custom notification sound</b><small>नया private message आने पर बजेगी</small></div>
            <div className="nx-alert-setting-controls">
              <select aria-label="Notification sound" value={alertPreferences.notificationSound} onChange={(event) => updateAlertPreferences({ notificationSound: event.target.value as NixoraAlertPreferences['notificationSound'] })}>
                <option value="chime">Nixora chime</option><option value="bell">Classic bell</option><option value="soft">Soft tone</option>
                <option value="custom" disabled={!alertPreferences.customNotificationSound}>Uploaded sound</option>
              </select>
              <input ref={alertNotificationFileRef} type="file" accept="audio/*" hidden onChange={(event) => { void uploadAlertSound('notification', event.target.files?.[0]); event.currentTarget.value = ''; }}/>
              <button type="button" className="nx-alert-secondary" onClick={() => alertNotificationFileRef.current?.click()}>Upload</button>
              <button type="button" className="nx-alert-test" onClick={() => playNixoraNotificationSound(alertPreferences)}>Test</button>
            </div>
          </div>

          <div className="nx-alert-setting-row">
            <div className="nx-alert-setting-copy"><b>Incoming call ringtone</b><small>Voice और video call आने पर बजेगी</small></div>
            <div className="nx-alert-setting-controls">
              <select aria-label="Incoming call ringtone" value={alertPreferences.ringtone} onChange={(event) => updateAlertPreferences({ ringtone: event.target.value as NixoraAlertPreferences['ringtone'] })}>
                <option value="classic">Classic ring</option><option value="digital">Digital ring</option><option value="gentle">Gentle ring</option>
                <option value="custom" disabled={!alertPreferences.customRingtone}>Uploaded ringtone</option>
              </select>
              <input ref={alertRingtoneFileRef} type="file" accept="audio/*" hidden onChange={(event) => { void uploadAlertSound('ringtone', event.target.files?.[0]); event.currentTarget.value = ''; }}/>
              <button type="button" className="nx-alert-secondary" onClick={() => alertRingtoneFileRef.current?.click()}>Upload</button>
              <button type="button" className="nx-alert-test" onClick={previewRingtone}>Test</button>
            </div>
          </div>

          <div className="nx-alert-setting-row">
            <div className="nx-alert-setting-copy"><b>Background incoming call alert</b><small>App बंद या background में होने पर system notification</small></div>
            <div className="nx-alert-setting-controls">
              <span className={'nx-alert-status ' + (notificationStatus === 'on' ? 'active' : notificationStatus === 'denied' ? 'blocked' : '')}>
                {notificationStatus === 'on' ? 'Enabled' : notificationStatus === 'denied' ? 'Permission blocked' : notificationStatus === 'unsupported' ? 'Use Chrome PWA' : 'Not enabled'}
              </span>
              <button type="button" className="nx-alert-test" disabled={notificationBusy || notificationStatus === 'unsupported'} onClick={togglePushNotifications}>
                {notificationBusy ? 'Please wait…' : notificationStatus === 'on' ? 'Turn off' : 'Enable'}
              </button>
            </div>
          </div>

          <div className="nx-alert-setting-row">
            <div className="nx-alert-setting-copy"><b>Call vibration</b><small>Incoming call पर vibration pattern</small></div>
            <label className="nx-alert-switch">
              <input type="checkbox" checked={alertPreferences.vibration} onChange={(event) => updateAlertPreferences({ vibration: event.target.checked })}/>
              <span/>
            </label>
          </div>

          <div className="nx-alert-settings-note">
            <Bell size={15}/>
            <span>Background notification की sound और vibration Android/phone की notification settings से भी नियंत्रित होती हैं। Custom uploaded audio app खुला होने पर बजेगी; browser push notification के लिए Android में Nixora/Chrome notification sound भी Allow रखें।</span>
          </div>
          <div className="nx-alert-settings-footer">
            <button type="button" className="nx-primary" onClick={() => setAlertSettingsOpen(false)}>Done</button>
          </div>
        </section>
      </div>}

      {profileOpen && <div className="nx-modal-backdrop" role="presentation" onClick={(event)=>{if(event.target===event.currentTarget)setProfileOpen(false);}}>
        <section className="nx-profile-modal" role="dialog" aria-modal="true" aria-labelledby="nx-profile-title">
          <button className="nx-modal-close" onClick={()=>setProfileOpen(false)} aria-label="Close profile settings"><X size={18}/></button>
          <h2 id="nx-profile-title">Edit profile</h2>
          <p>आपका नाम और profile photo दूसरे users की private chats में भी दिखाई देंगे।</p>
          <div className="nx-profile-preview">
            <button type="button" className="nx-profile-photo-edit" disabled={profileSaving} onClick={() => user.avatarUrl ? openAvatarEditor(user.avatarUrl) : avatarInputRef.current?.click()} aria-label="Adjust profile photo" title="Adjust profile photo">
              <Avatar src={user.avatarUrl} name={user.displayName}/>
              <span className="nx-profile-photo-edit-label">Adjust photo</span>
            </button>
            <div><b>{user.displayName}</b><small>@{user.username}</small></div>
          </div>
          <label className="nx-profile-field">Display name<input value={profileName} maxLength={32} onChange={(event) => setProfileName(event.target.value)} placeholder="अपना नाम लिखें"/></label>
          <button className="nx-primary" disabled={profileSaving || !profileName.trim() || profileName.trim() === user.displayName} onClick={() => void saveProfileName()}>Save name</button>
          <input ref={avatarInputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event)=>void saveAvatar(event.target.files?.[0])}/>
          <button className="nx-secondary nx-profile-adjust-button" type="button" disabled={profileSaving || !user.avatarUrl} onClick={() => user.avatarUrl && openAvatarEditor(user.avatarUrl)}><Move size={15}/> Adjust current photo</button>
          <button className="nx-primary" disabled={profileSaving} onClick={()=>avatarInputRef.current?.click()}><Camera size={16}/>{profileSaving?'Saving…':'Upload photo from gallery'}</button>
          {user.avatarUrl && <button className="nx-secondary" disabled={profileSaving} onClick={()=>void removeAvatar()}>Remove profile picture</button>}
          {profileError && <div className="nx-profile-error">{profileError}</div>}
          <small className="nx-profile-hint">JPG, PNG या WebP · अधिकतम 8 MB input · फोटो सुरक्षित रूप से 256px में compress होगी।</small>
          <button className="nx-signout-action" type="button" disabled={logoutBusy} onClick={() => void logout()}>
            <LogOut size={17}/>{logoutBusy ? 'Logging out…' : 'Log out of @' + user.username}
          </button>
        </section>
      </div>}


      {avatarEditorOpen && <div className="nx-avatar-editor-backdrop" role="presentation" onClick={(event) => { if (event.target === event.currentTarget && !profileSaving) closeAvatarEditor(); }}>
        <section className="nx-avatar-editor" role="dialog" aria-modal="true" aria-labelledby="nx-avatar-editor-title">
          <button className="nx-avatar-editor-close" type="button" aria-label="Close photo editor" disabled={profileSaving} onClick={closeAvatarEditor}><X size={19}/></button>
          <span className="nx-avatar-editor-kicker">PROFILE PHOTO</span>
          <h2 id="nx-avatar-editor-title">Adjust your photo</h2>
          <p>Photo को drag करके ऊपर, नीचे, left या right set करें। Zoom भी कर सकते हैं।</p>
          <div className="nx-avatar-crop-frame">
            <canvas
              ref={avatarCropCanvasRef}
              className="nx-avatar-crop-canvas"
              aria-label="Draggable square photo crop area"
              onPointerDown={handleAvatarCropPointerDown}
              onPointerMove={handleAvatarCropPointerMove}
              onPointerUp={handleAvatarCropPointerUp}
              onPointerCancel={handleAvatarCropPointerUp}
            />
            <span className="nx-avatar-crop-guide" aria-hidden="true"/>
          </div>
          <div className="nx-avatar-zoom-control">
            <ZoomIn size={17}/>
            <label htmlFor="nx-avatar-zoom">Zoom</label>
            <input id="nx-avatar-zoom" type="range" min="1" max="3" step="0.02" value={avatarZoom} onChange={(event) => setAvatarZoom(Number(event.target.value))} disabled={profileSaving || !avatarImageSize}/>
            <span>{Math.round(avatarZoom * 100)}%</span>
          </div>
          <div className="nx-avatar-editor-hint"><Move size={14}/> Drag photo to adjust · Use slider to zoom</div>
          {profileError && <div className="nx-profile-error" role="alert">{profileError}</div>}
          <div className="nx-avatar-editor-actions">
            <button type="button" className="nx-secondary" disabled={profileSaving} onClick={() => { setAvatarZoom(1); setAvatarPan({ x: 0, y: 0 }); }}>Reset</button>
            <button type="button" className="nx-primary" disabled={profileSaving || !avatarImageSize} onClick={() => void saveAvatarCrop()}>{profileSaving ? 'Saving…' : 'Save photo'}</button>
          </div>
        </section>
      </div>}

      {imagePreview && <div className="nx-image-preview-backdrop" role="presentation" onClick={() => setImagePreview(null)}>
        <section className="nx-image-preview" role="dialog" aria-modal="true" aria-label="Image preview" onClick={(event) => event.stopPropagation()}>
          <button type="button" className="nx-image-preview-close" aria-label="Close image preview" onClick={() => setImagePreview(null)}><X size={20}/></button>
          <img src={imagePreview.url} alt={imagePreview.fileName}/>
          <a href={imagePreview.url} download={imagePreview.fileName || 'nixora-image.webp'}><Download size={16}/> Download image</a>
        </section>
      </div>}

      <audio ref={remoteAudioRef} autoPlay className="nx-call-audio-output"/>
      {peerCall.status !== 'idle' && (callMinimized ? (
        <button type="button" className="nx-call-mini-dock" onClick={() => setCallMinimized(false)} aria-label="Restore active call">
          <span className="nx-call-mini-avatar">{callInitials}</span>
          <span className="nx-call-mini-copy"><b>{callContactName}</b><small>{peerCall.status === 'active' ? 'On call' : peerCall.status === 'ringing' ? 'Incoming call' : 'Connecting…'} · {callDurationLabel}</small></span>
          <span className="nx-call-mini-restore"><ChevronRight size={18}/></span>
          <span className="nx-call-mini-end" onClick={(event) => { event.stopPropagation(); void peerCall.endCall(); }}><PhoneOff size={16}/></span>
        </button>
      ) : (
        <div className="nx-call-backdrop nx-call-redesign" role="presentation">
          <section className={'nx-call-panel nx-call-screen ' + (peerCall.mode === 'video' ? 'video-mode' : 'voice-mode')} role="dialog" aria-modal="true" aria-label={peerCall.mode === 'video' ? 'Video call' : 'Voice call'}>
            <header className="nx-call-screen-header">
              <span className="nx-call-brand-mark">N</span>
              <div><b>Nixora</b><small>PRIVATE CALL</small></div>
              <button type="button" className="nx-call-minimize" onClick={() => setCallMinimized(true)} aria-label="Minimize call"><MoreHorizontal size={21}/></button>
            </header>
            {peerCall.mode === 'video' && peerCall.remoteStream ? (
              <div className="nx-call-video-hero">
                <video ref={remoteVideoRef} className="nx-call-remote-video" autoPlay playsInline/>
                {peerCall.localStream && <video ref={localVideoRef} className="nx-call-local-video" autoPlay muted playsInline/>}
                <div className="nx-call-video-label"><span className="nx-call-live-dot"/>{peerCall.status === 'active' ? 'LIVE VIDEO' : 'CONNECTING VIDEO'}</div>
              </div>
            ) : (
              <div className="nx-call-profile-area">
                <div className={'nx-call-avatar-rings' + (peerCall.status === 'ringing' || peerCall.status === 'calling' ? ' is-ringing' : '')} aria-hidden="true">
                  <span className="ring ring-one"/>
                  <span className="ring ring-two"/>
                  <span className="ring ring-three"/>
                  <div className="nx-call-contact-avatar">{callChat?.avatarUrl ? <img src={callChat.avatarUrl} alt={callContactName}/> : <span>{callInitials}</span>}</div>
                </div>
                <div className="nx-call-heading">
                  <span className="nx-call-status-label">{peerCall.status === 'ringing' ? 'INCOMING CALL' : peerCall.status === 'calling' ? 'CALLING' : peerCall.status === 'active' ? 'CONNECTED' : 'CONNECTING'}</span>
                  <b>{callContactName}</b>
                  <small>{peerCall.status === 'ringing' ? 'आपको कॉल कर रहे हैं…' : peerCall.status === 'calling' ? 'कॉल की जा रही है…' : peerCall.status === 'active' ? 'आप कॉल पर हैं' : 'कनेक्शन बनाया जा रहा है…'}</small>
                </div>
              </div>
            )}
            <div className="nx-call-timer" aria-live="off"><span className={peerCall.status === 'active' ? 'is-live' : ''}/>{callDurationLabel}</div>
            {peerCall.error && <div className="nx-call-error" role="alert">{peerCall.error}</div>}
            {peerCall.turnConfigured === false && (peerCall.status === 'calling' || peerCall.status === 'connecting' || peerCall.status === 'active') && <div className="nx-call-warning">TURN relay configure नहीं है। कुछ mobile networks पर call connect नहीं हो सकती।</div>}
            <div className="nx-call-primary-actions">
              {peerCall.status === 'ringing' ? <>
                <div className="nx-call-primary-action"><button type="button" className="nx-call-round-button decline" aria-label="Decline call" onClick={() => void peerCall.rejectCall()}><PhoneOff size={22}/></button><span>Decline</span></div>
                <div className="nx-call-primary-action"><button type="button" className="nx-call-round-button accept" aria-label="Accept call" onClick={() => void peerCall.acceptCall()}><Phone size={22}/></button><span>Accept</span></div>
              </> : (
                <div className="nx-call-primary-action"><button type="button" className="nx-call-round-button decline" aria-label={peerCall.status === 'active' ? 'End call' : 'Cancel call'} onClick={() => void peerCall.endCall()}><PhoneOff size={22}/></button><span>{peerCall.status === 'active' ? 'End call' : 'Cancel call'}</span></div>
              )}
            </div>
            <div className="nx-call-bottom-controls" role="group" aria-label="Call controls">
              <button type="button" title="Return to chat" aria-label="Return to chat" onClick={() => setCallMinimized(true)}><MessageSquare size={18}/></button>
              <button type="button" className={peerCall.muted ? 'selected' : ''} title={peerCall.muted ? 'Unmute microphone' : 'Mute microphone'} aria-label={peerCall.muted ? 'Unmute microphone' : 'Mute microphone'} onClick={peerCall.toggleMute}>{peerCall.muted ? <MicOff size={18}/> : <Mic size={18}/>}</button>
              <button type="button" className={!peerCall.cameraOn ? 'selected' : ''} title={peerCall.cameraOn ? 'Turn camera off' : 'Turn camera on'} aria-label={peerCall.cameraOn ? 'Turn camera off' : 'Turn camera on'} disabled={peerCall.mode !== 'video'} onClick={peerCall.toggleCamera}>{peerCall.cameraOn && peerCall.mode === 'video' ? <Video size={18}/> : <VideoOff size={18}/>}</button>
              <div className="nx-call-more-wrap">
                <button type="button" title="More call options" aria-label="More call options" aria-expanded={callMoreOpen} onClick={() => setCallMoreOpen((open) => !open)}><MoreHorizontal size={19}/></button>
                {callMoreOpen && <div className="nx-call-more-menu">
                  <button type="button" disabled={peerCall.mode !== 'video'} onClick={() => { void peerCall.switchCamera(); setCallMoreOpen(false); }}><RefreshCw size={15}/> Switch camera</button>
                  <button type="button" onClick={() => { setCallMinimized(true); setCallMoreOpen(false); }}><MessageSquare size={15}/> Minimize and chat</button>
                </div>}
              </div>
            </div>
          </section>
        </div>
      ))}
      {logoutBusy && <NixoraLoader theme={theme} message="आपके अकाउंट से सुरक्षित रूप से logout हो रहा है…" />}
    </div>
  );
}