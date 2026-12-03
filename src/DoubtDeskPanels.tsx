import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  Activity, ArrowRight, Award, Bell, BookOpen, CalendarDays, CalendarClock, Check, CheckCircle2,
  ChevronDown, ChevronRight, Clock3, Flame, Heart, HelpCircle, Lightbulb, Loader2, MessageCircle,
  MessageCircleQuestion, NotebookPen, Plus, RefreshCw, Send, ShieldCheck, Sparkles, Target, Timer, Save, Copy,
  Trophy, Users, X, Zap, Pause, Play, RotateCcw,
} from 'lucide-react';

type DDUser = { id: string; username: string; displayName: string; role: 'admin' | 'teacher' | 'student'; batchId?: string; rollNumber?: string };
type Props = { user: DDUser; tab: string; notify: (message: string, kind?: 'success' | 'error' | 'info') => void; onNavigate: (tab: string) => void };
type NotificationItem = { id: string; title: string; body: string; type: string; readAt: number | null; createdAt: number };
type DoubtItem = { id: string; subject: string; chapter: string; question: string; status: string; aiError?: string; messages: Array<{ id: string; role: string; text: string; steps?: string[]; keyConcepts?: string[]; followUpQuestions?: string[]; createdAt: number }>; createdAt: number; updatedAt: number };
type HelperItem = { id: string; studentId: string; studentName: string; subject: string; topic: string; question: string; status: string; isOwner: boolean; createdAt: number; updatedAt: number };
type PlanItem = { id: string; subject: string; topic: string; title: string; durationMinutes: number; taskType: string; priority: string; status: string };
type DDPlan = { id: string; title: string; date: string; availableMinutes: number; generatedBy: string; tasks: PlanItem[] };
type PracticeQ = { id: string; prompt: string; options: string[] };
type PracticeTest = { id: string; title: string; subject: string; chapter: string; difficulty: string; questions: PracticeQ[]; createdAt: number; latestAttempt?: any };
type HelperMessage = { id: string; requestId: string; senderId: string; senderName: string; senderRole: string; text: string; helpful?: boolean; createdAt: number };
type Preferences = { inAppNotifications: boolean; studyReminders: boolean; achievementAlerts: boolean };

async function doubtApi<T = any>(action: string, method: 'GET' | 'POST' = 'GET', body?: any, query?: Record<string, string>): Promise<T> {
  const params = new URLSearchParams({ ...(query || {}), action: 'dd-' + action });
  const response = await fetch('/api/school?' + params.toString(), {
    method, credentials: 'same-origin',
    headers: method === 'POST' ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
    ...(method === 'POST' ? { body: JSON.stringify(body || {}) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || ('Request failed (' + response.status + ').'));
  return data as T;
}
function vapidKeyToBytes(value: string): Uint8Array {
  const padded = value + '='.repeat((4 - value.length % 4) % 4);
  const raw = window.atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}
function prettyTime(value?: number) {
  return value ? new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—';
}
function greeting() {
  const hour = Number(new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}
function DDCard({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={'dd-card ' + className}>{children}</section>;
}
function DDTitle({ eyebrow, title, subtitle, action }: { eyebrow: string; title: string; subtitle: string; action?: ReactNode }) {
  return <div className="dd-heading"><div><span>{eyebrow}</span><h2>{title}</h2><p>{subtitle}</p></div>{action}</div>;
}
function DDEmpty({ title, body }: { title: string; body: string }) {
  return <div className="dd-empty"><span><BookOpen size={20}/></span><b>{title}</b><p>{body}</p></div>;
}
function DDStatus({ value }: { value: string }) {
  const kind = value === 'answered' || value === 'completed' ? 'success' : value === 'in_progress' ? 'warning' : '';
  return <span className={'dd-status ' + kind}>{value.replaceAll('_', ' ')}</span>;
}

export function DoubtDeskPanel({ user, tab, notify, onNavigate }: Props) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dashboard, setDashboard] = useState<any>(null);
  const [doubts, setDoubts] = useState<DoubtItem[]>([]);
  const [selectedDoubtId, setSelectedDoubtId] = useState('');
  const [doubtSubject, setDoubtSubject] = useState('Mathematics');
  const [doubtChapter, setDoubtChapter] = useState('');
  const [tutorMode, setTutorMode] = useState('simple');
  const [tutorLanguage, setTutorLanguage] = useState('auto');
  const [doubtQuestion, setDoubtQuestion] = useState('');
  const [doubtFollowUp, setDoubtFollowUp] = useState('');
  const [doubtFilter, setDoubtFilter] = useState('all');
  const [practiceTests, setPracticeTests] = useState<PracticeTest[]>([]);
  const [practiceSubject, setPracticeSubject] = useState('Mathematics');
  const [practiceChapter, setPracticeChapter] = useState('Linear Equations');
  const [practiceDifficulty, setPracticeDifficulty] = useState('mixed');
  const [practiceCount, setPracticeCount] = useState('10');
  const [practiceTest, setPracticeTest] = useState<PracticeTest | null>(null);
  const [practiceAnswers, setPracticeAnswers] = useState<Record<string, number>>({});
  const [practiceReview, setPracticeReview] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [plans, setPlans] = useState<DDPlan[]>([]);
  const [activePlan, setActivePlan] = useState<DDPlan | null>(null);
  const [availableMinutes, setAvailableMinutes] = useState('120');
  const [pomodoroMode, setPomodoroMode] = useState<'focus' | 'break'>('focus');
  const [pomodoroSeconds, setPomodoroSeconds] = useState(25 * 60);
  const [pomodoroRunning, setPomodoroRunning] = useState(false);
  const [focusSubjects, setFocusSubjects] = useState<string[]>(['Mathematics', 'Science']);
  const [recommendations, setRecommendations] = useState<any[]>([]);
  const [achievements, setAchievements] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [preferences, setPreferences] = useState<Preferences>({ inAppNotifications: true, studyReminders: true, achievementAlerts: true });
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [helperRequests, setHelperRequests] = useState<HelperItem[]>([]);
  const [activeHelperId, setActiveHelperId] = useState('');
  const [helperMessages, setHelperMessages] = useState<HelperMessage[]>([]);
  const [helperSubject, setHelperSubject] = useState('Mathematics');
  const [helperTopic, setHelperTopic] = useState('');
  const [helperQuestion, setHelperQuestion] = useState('');
  const [helperReply, setHelperReply] = useState('');

  const activeDoubt = doubts.find((item) => item.id === selectedDoubtId) || null;
  const activeHelper = helperRequests.find((item) => item.id === activeHelperId) || null;
  const completedTasks = activePlan?.tasks.filter((task) => task.status === 'completed').length || 0;
  const pendingTasks = activePlan?.tasks.filter((task) => task.status !== 'completed').length || 0;
  const unreadNotifications = notifications.filter((item) => !item.readAt).length;
  const practiceScore = practiceReview?.attempt?.percentage ?? null;

  const loadTab = async (target: string) => {
    setLoading(true);
    try {
      if (target === 'overview') {
        const [data, recs] = await Promise.all([
          doubtApi<any>('dashboard'),
          doubtApi<any>('recommendations'),
        ]);
        setDashboard(data);
        setActivePlan(data.plan || null);
        setRecommendations(recs.items || data.recommendations || []);
      } else if (target === 'doubts') {
        const data = await doubtApi<{ items: DoubtItem[] }>('doubts');
        setDoubts(data.items || []);
        setSelectedDoubtId((current) => current && data.items?.some((item) => item.id === current) ? current : (data.items?.[0]?.id || ''));
      } else if (target === 'practice') {
        const data = await doubtApi<{ items: PracticeTest[] }>('practice-tests');
        setPracticeTests(data.items || []);
      } else if (target === 'planner') {
        const data = await doubtApi<{ items: DDPlan[]; today: DDPlan | null }>('study-plan');
        setPlans(data.items || []);
        setActivePlan(data.today || null);
      } else if (target === 'analytics') {
        setAnalytics(await doubtApi<any>('analytics'));
      } else if (target === 'recommendations') {
        const data = await doubtApi<any>('recommendations');
        setRecommendations(data.items || []);
      } else if (target === 'achievements') {
        const data = await doubtApi<any>('achievements');
        setAchievements(data.items || []);
      } else if (target === 'notifications') {
        const [items, prefs] = await Promise.all([doubtApi<any>('notifications'), doubtApi<any>('preferences')]);
        setNotifications(items.items || []);
        setPreferences(prefs.preferences || { inAppNotifications: true, studyReminders: true, achievementAlerts: true });
        if ('serviceWorker' in navigator && 'PushManager' in window) {
          try {
            const registration = await navigator.serviceWorker.ready;
            setPushEnabled(Boolean(await registration.pushManager.getSubscription()));
          } catch { setPushEnabled(false); }
        }
      } else if (target === 'helpers') {
        const data = await doubtApi<any>('helper-requests');
        setHelperRequests(data.items || []);
        setActiveHelperId((current) => current && data.items?.some((item: HelperItem) => item.id === current) ? current : (data.items?.[0]?.id || ''));
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : 'DoubtDesk data could not be loaded.', 'error');
    } finally { setLoading(false); }
  };

  useEffect(() => { void loadTab(tab); }, [tab]);
  useEffect(() => {
    if (!pomodoroRunning) return;
    const timer = window.setTimeout(() => {
      if (pomodoroSeconds <= 1) {
        const finishedMode = pomodoroMode;
        setPomodoroRunning(false);
        setPomodoroMode(finishedMode === 'focus' ? 'break' : 'focus');
        setPomodoroSeconds(finishedMode === 'focus' ? 5 * 60 : 25 * 60);
        if (finishedMode === 'focus') {
          doubtApi('record-activity', 'POST', { type: 'focus_session_completed', label: '25-minute focus session' })
            .then(() => notify('Focus session complete. Your learning streak has been recorded. Take a 5-minute break.', 'success'))
            .catch(() => notify('Focus session complete. Could not record the streak right now.', 'info'));
        } else notify('Break complete. Ready for another focus session?', 'success');
      } else setPomodoroSeconds((old) => old - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [pomodoroRunning, pomodoroSeconds, pomodoroMode]);

  useEffect(() => {
    if (tab !== 'helpers') return;
    const timer = window.setInterval(async () => {
      try {
        const data = await doubtApi<any>('helper-requests');
        setHelperRequests(data.items || []);
        if (activeHelperId) {
          const messages = await doubtApi<any>('helper-messages', 'GET', undefined, { requestId: activeHelperId });
          setHelperMessages(messages.messages || []);
        }
      } catch { /* the next poll or manual refresh can recover */ }
    }, 7000);
    return () => window.clearInterval(timer);
  }, [tab, activeHelperId]);
  useEffect(() => {
    if (tab !== 'helpers' || !activeHelperId) { setHelperMessages([]); return; }
    doubtApi<any>('helper-messages', 'GET', undefined, { requestId: activeHelperId })
      .then((data) => setHelperMessages(data.messages || []))
      .catch((error) => notify(error instanceof Error ? error.message : 'Messages could not load.', 'error'));
  }, [tab, activeHelperId]);

  const refresh = () => void loadTab(tab);
  const askDoubt = async (event: FormEvent) => {
    event.preventDefault();
    if (!doubtQuestion.trim()) return;
    setBusy(true);
    try {
      const data = await doubtApi<any>('create-doubt', 'POST', { subject: doubtSubject, chapter: doubtChapter, question: doubtQuestion, mode: tutorMode, responseLanguage: tutorLanguage });
      setDoubts((old) => [data.doubt, ...old.filter((item) => item.id !== data.doubt.id)]);
      setSelectedDoubtId(data.doubt.id);
      setDoubtQuestion('');
      notify(data.warning ? 'Your doubt is saved. AI answer is temporarily pending.' : 'Your doubt has been answered by AI.', data.warning ? 'info' : 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Doubt could not be submitted.', 'error'); }
    finally { setBusy(false); }
  };
  const sendDoubtFollowUp = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeDoubt || !doubtFollowUp.trim()) return;
    setBusy(true);
    try {
      const data = await doubtApi<any>('reply-doubt', 'POST', { doubtId: activeDoubt.id, text: doubtFollowUp });
      setDoubts((old) => old.map((item) => item.id === activeDoubt.id ? data.doubt : item));
      setDoubtFollowUp('');
      notify(data.warning ? 'Follow-up saved. AI reply is pending.' : 'AI tutor replied.', data.warning ? 'info' : 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Follow-up could not be sent.', 'error'); }
    finally { setBusy(false); }
  };
  const generatePractice = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setPracticeReview(null); setPracticeAnswers({});
    try {
      const data = await doubtApi<any>('generate-practice', 'POST', { subject: practiceSubject, chapter: practiceChapter, difficulty: practiceDifficulty, questionCount: Number(practiceCount) });
      setPracticeTest(data.test);
      notify('Practice test generated. Answer the questions and submit for server-side scoring.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Practice test could not be generated.', 'error'); }
    finally { setBusy(false); }
  };
  const submitPractice = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!practiceTest || busy) return;
    setBusy(true);
    try {
      const data = await doubtApi<any>('submit-practice', 'POST', { testId: practiceTest.id, answers: practiceAnswers });
      setPracticeReview(data);
      setPracticeTests((old) => [{ ...practiceTest, latestAttempt: data.attempt }, ...old.filter((item) => item.id !== practiceTest.id)]);
      setPracticeTest(null);
      notify('Your practice was checked using the saved answer key.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Practice could not be submitted.', 'error'); }
    finally { setBusy(false); }
  };
  const generatePlan = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true);
    try {
      const data = await doubtApi<any>('generate-study-plan', 'POST', { availableMinutes: Number(availableMinutes), subjects: focusSubjects });
      setActivePlan(data.plan);
      setPlans((old) => [data.plan, ...old.filter((item) => item.id !== data.plan.id)]);
      notify(data.plan.generatedBy === 'AI' ? 'Your personalised AI plan is ready.' : 'AI was unavailable, so a smart fallback plan was created.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Plan could not be generated.', 'error'); }
    finally { setBusy(false); }
  };
  const updateTask = async (task: PlanItem, status: string) => {
    if (!activePlan) return;
    setBusy(true);
    try {
      const data = await doubtApi<any>('complete-study-task', 'POST', { planId: activePlan.id, taskId: task.id, status });
      setActivePlan(data.plan);
      notify(status === 'completed' ? 'Study task completed. Your streak has been updated.' : 'Task moved to in progress.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Task could not be updated.', 'error'); }
    finally { setBusy(false); }
  };
  const generateRecommendations = async () => {
    setBusy(true);
    try {
      const data = await doubtApi<any>('generate-recommendations', 'POST', {});
      setRecommendations(data.items || []);
      notify('Recommendations refreshed from your learning history.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Recommendations could not be generated.', 'error'); }
    finally { setBusy(false); }
  };
  const createHelperRequest = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true);
    try {
      const data = await doubtApi<any>('create-helper-request', 'POST', { subject: helperSubject, topic: helperTopic, question: helperQuestion });
      setHelperRequests((old) => [data.request, ...old]);
      setActiveHelperId(data.request.id); setHelperQuestion(''); setHelperTopic('');
      notify('Your help request was sent to teachers and classmates in your batch.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Help request could not be created.', 'error'); }
    finally { setBusy(false); }
  };
  const sendHelperReply = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeHelper || !helperReply.trim()) return;
    setBusy(true);
    try {
      const data = await doubtApi<any>('send-helper-message', 'POST', { requestId: activeHelper.id, text: helperReply });
      setHelperMessages((old) => [...old, data.message]);
      setHelperRequests((old) => old.map((item) => item.id === activeHelper.id ? data.request : item));
      setHelperReply('');
    } catch (error) { notify(error instanceof Error ? error.message : 'Reply could not be sent.', 'error'); }
    finally { setBusy(false); }
  };
  const helpful = async (messageId: string) => {
    try {
      await doubtApi('mark-helper-helpful', 'POST', { messageId });
      setHelperMessages((old) => old.map((message) => message.id === messageId ? { ...message, helpful: true } : message));
      notify('Marked as helpful. The contributor received credit.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Could not mark answer helpful.', 'error'); }
  };
  const closeHelperRequest = async () => {
    if (!activeHelper) return;
    try {
      const data = await doubtApi<any>('close-helper-request', 'POST', { requestId: activeHelper.id });
      setHelperRequests((old) => old.map((item) => item.id === activeHelper.id ? data.request : item));
      notify('Help request closed.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Request could not be closed.', 'error'); }
  };
  const markRead = async (ids: string[]) => {
    try {
      await doubtApi('mark-notifications-read', 'POST', { ids });
      const selected = new Set(ids);
      setNotifications((old) => old.map((item) => selected.has(item.id) ? { ...item, readAt: Date.now() } : item));
    } catch (error) { notify(error instanceof Error ? error.message : 'Notification status could not be updated.', 'error'); }
  };
  const enableBrowserPush = async () => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      notify('This browser does not support push notifications.', 'error');
      return;
    }
    setPushBusy(true);
    try {
      const keyData = await doubtApi<any>('push-key');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('Browser notification permission was not granted.');
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      const subscription = existing || await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: vapidKeyToBytes(keyData.publicKey).buffer as ArrayBuffer,
      });
      await doubtApi('save-push-subscription', 'POST', { subscription: subscription.toJSON(), vibration: true });
      setPushEnabled(true);
      notify('Browser push notifications are enabled on this device.', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Browser push could not be enabled.', 'error');
    } finally { setPushBusy(false); }
  };
  const disableBrowserPush = async () => {
    setPushBusy(true);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await doubtApi('remove-push-subscription', 'POST', { endpoint: subscription.endpoint });
        await subscription.unsubscribe();
      }
      setPushEnabled(false);
      notify('Browser push notifications were disabled on this device.', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Browser push could not be disabled.', 'error');
    } finally { setPushBusy(false); }
  };
  const updatePreferences = async (patch: Partial<Preferences>) => {
    const next = { ...preferences, ...patch };
    setPreferences(next);
    try { await doubtApi('save-preferences', 'POST', next); notify('Notification preferences saved.', 'success'); }
    catch (error) { notify(error instanceof Error ? error.message : 'Preferences could not be saved.', 'error'); }
  };

  const dashboardMetrics = dashboard?.metrics || {};
  const nowGreeting = greeting();
  const greetingDate = new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' });
  const subjectRows = analytics?.subjects || [];
  const topicRows = analytics?.topics || [];
  const planProgress = activePlan?.tasks?.length ? Math.round((completedTasks / activePlan.tasks.length) * 100) : 0;

  if (loading) return <div className="dd-loading"><Loader2 size={18}/> Loading your DoubtDesk workspace…</div>;

  return <div className="dd-module">
    {tab === 'overview' && <>
      <DDTitle eyebrow="YOUR STUDY SPACE" title={nowGreeting + ', ' + user.displayName + ' ✨'} subtitle={greetingDate + ' · Welcome back. Let’s make today a productive learning day.'} action={<button className="dd-button light" onClick={refresh}><RefreshCw size={14}/> Refresh</button>}/>
      <div className="dd-welcome"><div><span>PERSONALISED LEARNING</span><h3>Learn with focus.<br/><em>Improve every day.</em></h3><p>Your questions, practice, study schedule and progress stay together in one place.</p><button className="dd-button dark" onClick={() => onNavigate('doubts')}>Ask your first doubt <ArrowRight size={14}/></button></div><div className="dd-welcome-icon"><Sparkles size={52}/></div></div>
      <div className="dd-stats">
        <div><Flame/><small>Study streak</small><b>{dashboardMetrics.streak || 0} days</b><em>Qualifying learning days</em></div>
        <div><MessageCircleQuestion/><small>Open doubts</small><b>{dashboardMetrics.openDoubts || 0}</b><em>{dashboardMetrics.solvedDoubts || 0} solved</em></div>
        <div><Target/><small>Practice tests</small><b>{dashboardMetrics.tests || 0}</b><em>{dashboardMetrics.accuracy || 0}% accuracy</em></div>
        <div><CalendarClock/><small>Daily goal</small><b>{completedTasks}/{activePlan?.tasks?.length || 0}</b><em>{pendingTasks} tasks pending</em></div>
      </div>
      <div className="dd-two-col">
        <DDCard><div className="dd-card-head"><div><span>TODAY'S PLAN</span><h3>{activePlan?.title || 'Your study schedule'}</h3></div><button className="dd-link" onClick={() => onNavigate('planner')}>Open planner <ArrowRight size={13}/></button></div>
          {activePlan?.tasks?.length ? activePlan.tasks.slice(0, 5).map((task) => <div className="dd-task" key={task.id}><button className={task.status === 'completed' ? 'checked' : ''} onClick={() => void updateTask(task, task.status === 'completed' ? 'pending' : 'completed')}>{task.status === 'completed' ? <Check size={14}/> : <span/>}</button><span><b>{task.title}</b><small>{task.subject} · {task.durationMinutes} min</small></span><DDStatus value={task.status}/></div>) : <DDEmpty title="No plan for today" body="Generate a personalised schedule based on your time and weak topics."/>}
        </DDCard>
        <DDCard><div className="dd-card-head"><div><span>RECENT DOUBTS</span><h3>Keep your questions moving</h3></div><button className="dd-link" onClick={() => onNavigate('doubts')}>View all <ArrowRight size={13}/></button></div>
          {dashboard?.recentDoubts?.length ? dashboard.recentDoubts.map((doubt: DoubtItem) => <button className="dd-recent-row" key={doubt.id} onClick={() => onNavigate('doubts')}><span><b>{doubt.subject} · {doubt.chapter || 'General'}</b><small>{doubt.question}</small></span><DDStatus value={doubt.status}/></button>) : <DDEmpty title="No doubts yet" body="Ask a question and keep the complete explanation in your doubt history."/>}
        </DDCard>
      </div>
      <DDCard><div className="dd-card-head"><div><span>AI RECOMMENDATIONS</span><h3>Your next best learning actions</h3></div><button className="dd-link" onClick={() => onNavigate('recommendations')}>See all <ArrowRight size={13}/></button></div>
        <div className="dd-recommendation-grid">{recommendations.slice(0, 3).map((item: any) => <button className="dd-recommendation" key={item.id} onClick={() => onNavigate(item.action === 'doubt' ? 'doubts' : item.action === 'revise' ? 'courses' : 'practice')}><span><Lightbulb size={15}/></span><b>{item.title}</b><p>{item.body}</p><small>{item.subject} {item.topic ? '· ' + item.topic : ''}</small></button>)}{!recommendations.length && <DDEmpty title="No recommendations yet" body="Complete practice questions to receive evidence-based next steps."/>}</div>
      </DDCard>
      <div className="dd-shortcuts"><button onClick={() => onNavigate('practice')}><Zap size={16}/> Generate quick practice</button><button onClick={() => onNavigate('helpers')}><Users size={16}/> Ask a human helper</button><button onClick={() => onNavigate('analytics')}><Activity size={16}/> View learning analytics</button><button onClick={() => onNavigate('achievements')}><Trophy size={16}/> View achievements</button></div>
    </>}
    {tab === 'doubts' && <>
      <DDTitle eyebrow="AI DOUBT SOLVER" title="Recent Doubts" subtitle="Ask a question in your own words. The AI tutor explains the concept, shows each solution step, highlights key ideas and suggests what to learn next."/>
      <div className="dd-doubt-layout">
        <DDCard className="dd-doubt-list"><div className="dd-card-head"><div><span>YOUR HISTORY</span><h3>{doubts.length} saved doubts</h3></div><select value={doubtFilter} onChange={(e) => setDoubtFilter(e.target.value)}><option value="all">All</option><option value="answered">Answered</option><option value="waiting">Waiting</option></select></div>
          {doubts.filter((item) => doubtFilter === 'all' || item.status === doubtFilter).map((item) => <button className={'dd-doubt-item' + (selectedDoubtId === item.id ? ' active' : '')} key={item.id} onClick={() => setSelectedDoubtId(item.id)}><b>{item.subject}</b><small>{item.chapter || 'General topic'}</small><p>{item.question}</p><DDStatus value={item.status}/></button>)}
          {!doubts.length && <DDEmpty title="No doubts saved" body="Use the form to ask your first question."/>}
        </DDCard>
        <div className="dd-doubt-main">
          <DDCard><div className="dd-card-head"><div><span>ASK YOUR AI TUTOR</span><h3>Understand the question, not just the answer</h3></div><MessageCircleQuestion size={18}/></div>
            <form className="dd-form" onSubmit={askDoubt}><div className="dd-form-grid"><label>Subject<select value={doubtSubject} onChange={(e) => setDoubtSubject(e.target.value)}><option>Mathematics</option><option>Science</option><option>English</option><option>Social Studies</option><option>Computer Science</option><option>General</option></select></label><label>Chapter / topic<input value={doubtChapter} onChange={(e) => setDoubtChapter(e.target.value)} placeholder="e.g. Linear Equations"/></label><label>AI tutor mode<select value={tutorMode} onChange={(e) => setTutorMode(e.target.value)}><option value="simple">Simple explanation</option><option value="detailed">Detailed explanation</option><option value="step_by_step">Step-by-step learning</option><option value="hint">Give me a hint</option><option value="find_mistake">Find my mistake</option><option value="examples">Explain with examples</option><option value="revise">Revise this chapter</option></select></label><label>Answer language<select value={tutorLanguage} onChange={(e) => setTutorLanguage(e.target.value)}><option value="auto">Auto-detect Hindi / English</option><option value="Hindi">Hindi</option><option value="English">English</option></select></label></div><label>Your doubt<textarea rows={3} value={doubtQuestion} onChange={(e) => setDoubtQuestion(e.target.value)} placeholder="Example: Explain 2x + 5 = 15 step by step. I don't understand how to move 5 to the other side…" required/></label><button className="dd-button primary" disabled={busy || doubtQuestion.trim().length < 8}><Sparkles size={14}/>{busy ? 'AI tutor is explaining…' : 'Explain this question'}</button></form>
          </DDCard>
          <DDCard><div className="dd-card-head"><div><span>CONVERSATION HISTORY</span><h3>{activeDoubt ? activeDoubt.subject + ' · ' + (activeDoubt.chapter || 'General') : 'Select a doubt'}</h3></div>{activeDoubt && <DDStatus value={activeDoubt.status}/>}</div>
            {activeDoubt ? <><div className="dd-chat-transcript">{activeDoubt.messages.map((message) => <div className={'dd-chat-message ' + message.role} key={message.id}><small>{message.role === 'assistant' ? 'DoubtDesk AI Tutor' : user.displayName} · {prettyTime(message.createdAt)}</small>{message.role === 'assistant' ? <div className="dd-tutor-response"><div className="dd-tutor-response-label"><Sparkles size={14}/> Concept explanation</div><p>{message.text}</p>{Boolean(message.steps?.length) && <div className="dd-tutor-steps"><b>Step-by-step solution</b><ol>{message.steps!.map((step, index) => <li key={index}>{step}</li>)}</ol></div>}{Boolean(message.keyConcepts?.length) && <div className="dd-tutor-concepts"><b>Key concepts</b><div>{message.keyConcepts!.map((concept, index) => <span key={index}>{concept}</span>)}</div></div>}{Boolean(message.followUpQuestions?.length) && <div className="dd-tutor-followups"><b>Continue learning</b><div>{message.followUpQuestions!.map((question, index) => <button type="button" key={index} onClick={() => setDoubtFollowUp(question)}>{question} <ArrowRight size={12}/></button>)}</div></div>}</div> : <p>{message.text}</p>}</div>)}</div>{activeDoubt.aiError && <div className="dd-ai-pending"><b>AI answer is pending</b><p>{activeDoubt.aiError}</p><small>Your question is saved. Send a follow-up question to try the tutor again.</small></div>}<form className="dd-send-row" onSubmit={sendDoubtFollowUp}><input value={doubtFollowUp} onChange={(e) => setDoubtFollowUp(e.target.value)} placeholder="Ask a follow-up question…"/><button className="dd-button primary" disabled={busy || !doubtFollowUp.trim()}><Send size={14}/> Send</button></form></> : <DDEmpty title="Choose a saved doubt" body="Select a conversation from the left, or submit a new question above."/>}
          </DDCard>
        </div>
      </div>
    </>}
    {tab === 'practice' && <>
      <DDTitle eyebrow="QUICK PRACTICE" title="Build a practice test" subtitle="Choose a subject, chapter and difficulty. Answers are scored against the server-saved answer key."/>
      <div className="dd-two-col">
        <DDCard><div className="dd-card-head"><div><span>TEST BUILDER</span><h3>Generate with AI</h3></div><Zap size={18}/></div>
          <form className="dd-form" onSubmit={generatePractice}><label>Subject<select value={practiceSubject} onChange={(e) => setPracticeSubject(e.target.value)}><option>Mathematics</option><option>Science</option><option>Physics</option><option>Chemistry</option><option>Biology</option><option>English</option><option>Social Studies</option><option>Computer Science</option></select></label><label>Chapter / topic<input value={practiceChapter} onChange={(e) => setPracticeChapter(e.target.value)} required placeholder="e.g. Linear Equations"/></label><div className="dd-form-grid"><label>Difficulty<select value={practiceDifficulty} onChange={(e) => setPracticeDifficulty(e.target.value)}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option><option value="mixed">Mixed</option></select></label><label>Questions<select value={practiceCount} onChange={(e) => setPracticeCount(e.target.value)}><option value="5">5 questions</option><option value="10">10 questions</option><option value="15">15 questions</option><option value="20">20 questions</option></select></label></div><button className="dd-button primary" disabled={busy}><Sparkles size={14}/>{busy ? 'Generating questions…' : 'Generate practice test'}</button></form><p className="dd-note"><ShieldCheck size={13}/> Correct answers are hidden until submission and checked by the backend.</p>
        </DDCard>
        <DDCard><div className="dd-card-head"><div><span>RECENT PRACTICE</span><h3>Your generated tests</h3></div><button className="dd-link" onClick={refresh}><RefreshCw size={13}/> Refresh</button></div>
          {practiceTests.slice(0, 6).map((test) => <div className="dd-history-row" key={test.id}><span><b>{test.title}</b><small>{test.subject} · {test.chapter} · {test.questions.length} questions</small></span>{test.latestAttempt ? <strong>{test.latestAttempt.percentage}%</strong> : <DDStatus value="not_attempted"/>}</div>)}
          {!practiceTests.length && <DDEmpty title="No practice tests yet" body="Your generated test history will appear here."/>}
        </DDCard>
      </div>
      {practiceTest && <DDCard className="dd-live-test"><div className="dd-card-head"><div><span>ACTIVE PRACTICE · {practiceTest.questions.length} QUESTIONS</span><h3>{practiceTest.title}</h3></div><button className="dd-button light" onClick={() => { setPracticeTest(null); setPracticeAnswers({}); }}>Close test</button></div>
        <form className="dd-test-questions" onSubmit={submitPractice}>{practiceTest.questions.map((question, index) => <div className="dd-test-question" key={question.id}><span>QUESTION {index + 1}</span><h4>{question.prompt}</h4><div>{question.options.map((option, optionIndex) => <label key={optionIndex} className={practiceAnswers[question.id] === optionIndex ? 'selected' : ''}><input type="radio" name={question.id} checked={practiceAnswers[question.id] === optionIndex} onChange={() => setPracticeAnswers((old) => ({ ...old, [question.id]: optionIndex }))}/><b>{String.fromCharCode(65 + optionIndex)}</b>{option}</label>)}</div></div>)}<div className="dd-test-submit"><span>{Object.keys(practiceAnswers).length} / {practiceTest.questions.length} answered</span><button className="dd-button primary" disabled={busy}>{busy ? 'Checking…' : 'Submit and see explanations'} <ArrowRight size={14}/></button></div></form>
      </DDCard>}
      {practiceReview && <DDCard className="dd-practice-review"><div className="dd-card-head"><div><span>RESULT & EXPLANATIONS</span><h3>{practiceScore}% · {practiceReview.attempt.correct}/{practiceReview.attempt.total} correct</h3></div><button className="dd-button light" onClick={() => setPracticeReview(null)}>Close result</button></div><div className="dd-review-summary"><b>{practiceReview.attempt.correct} correct</b><span>{practiceReview.attempt.attempted} attempted</span><span>{practiceReview.attempt.total - practiceReview.attempt.attempted} skipped</span></div>{practiceReview.review.map((item: any, index: number) => <div className={'dd-explanation ' + (item.correct ? 'correct' : 'incorrect')} key={item.questionId}><b>Q{index + 1}. {item.prompt}</b><small>{item.correct ? 'Correct' : 'Review this answer'} · Correct option: {item.options[item.correctIndex]}</small><p>{item.explanation}</p></div>)}</DDCard>}
    </>}
    {tab === 'planner' && <>
      <DDTitle eyebrow="DAILY STUDY PLANNER" title="Plan your day with purpose" subtitle="Let AI prioritise weak topics, then edit tasks by moving them between pending, in progress and complete."/>
      <div className="dd-two-col"><DDCard><div className="dd-card-head"><div><span>FOCUS TIMER</span><h3>Pomodoro session</h3></div><Timer size={18}/></div><div className="dd-pomodoro-mode"><button className={pomodoroMode === 'focus' ? 'active' : ''} onClick={() => { setPomodoroRunning(false); setPomodoroMode('focus'); setPomodoroSeconds(25 * 60); }}>Focus · 25 min</button><button className={pomodoroMode === 'break' ? 'active' : ''} onClick={() => { setPomodoroRunning(false); setPomodoroMode('break'); setPomodoroSeconds(5 * 60); }}>Break · 5 min</button></div><div className="dd-pomodoro-clock">{String(Math.floor(pomodoroSeconds / 60)).padStart(2, '0')}:{String(pomodoroSeconds % 60).padStart(2, '0')}</div><p className="dd-muted">{pomodoroMode === 'focus' ? 'Complete a focused study session to build your streak.' : 'Take a short break and recharge.'}</p><div className="dd-pomodoro-actions"><button className="dd-button primary" onClick={() => setPomodoroRunning((old) => !old)}>{pomodoroRunning ? <Pause size={14}/> : <Play size={14}/>} {pomodoroRunning ? 'Pause' : 'Start'}</button><button className="dd-button light" onClick={() => { setPomodoroRunning(false); setPomodoroSeconds(pomodoroMode === 'focus' ? 25 * 60 : 5 * 60); }}><RotateCcw size={14}/> Reset</button></div></DDCard><DDCard><div className="dd-card-head"><div><span>PLAN BUILDER</span><h3>How much time do you have?</h3></div><CalendarDays size={18}/></div><form className="dd-form" onSubmit={generatePlan}><label>Available study time<select value={availableMinutes} onChange={(e) => setAvailableMinutes(e.target.value)}><option value="30">30 minutes</option><option value="60">1 hour</option><option value="90">1.5 hours</option><option value="120">2 hours</option><option value="180">3 hours</option><option value="240">4 hours</option></select></label><div className="dd-subject-picks"><b>Focus subjects</b>{['Mathematics', 'Science', 'English', 'Social Studies', 'Computer Science'].map((subject) => <label key={subject}><input type="checkbox" checked={focusSubjects.includes(subject)} onChange={(e) => setFocusSubjects((old) => e.target.checked ? [...old, subject] : old.filter((item) => item !== subject))}/>{subject}</label>)}</div><button className="dd-button primary" disabled={busy || !focusSubjects.length}><Sparkles size={14}/>{busy ? 'Building your schedule…' : 'Generate personalised plan'}</button></form></DDCard>
        <DDCard><div className="dd-card-head"><div><span>TODAY AT A GLANCE</span><h3>{activePlan?.title || 'Your plan is not ready yet'}</h3></div><span className="dd-ai-chip">{activePlan?.generatedBy || 'AI planner'}</span></div>{activePlan ? <><div className="dd-plan-progress"><div><b>{completedTasks}/{activePlan.tasks.length}</b><span>tasks complete</span></div><strong>{planProgress}%</strong><i><span style={{ width: planProgress + '%' }}/></i></div><div className="dd-progress-caption">{activePlan.availableMinutes} planned minutes · {activePlan.date}</div></> : <DDEmpty title="No plan created today" body="Choose your available time and generate a plan. Your plan is saved to your student account."/ >}</DDCard></div>
      {activePlan && <DDCard><div className="dd-card-head"><div><span>YOUR STUDY SCHEDULE</span><h3>Today's tasks</h3></div><b>{pendingTasks} remaining</b></div>{activePlan.tasks.map((task) => <div className="dd-plan-task" key={task.id}><span className="dd-plan-task-icon"><BookOpen size={16}/></span><span><b>{task.title}</b><small>{task.subject} · {task.topic} · {task.durationMinutes} min · {task.priority} priority</small></span><DDStatus value={task.status}/><select value={task.status} disabled={busy} onChange={(e) => void updateTask(task, e.target.value)}><option value="pending">Pending</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select></div>)}</DDCard>}
      <DDCard><div className="dd-card-head"><div><span>RECENT PLANS</span><h3>Saved schedule history</h3></div></div>{plans.slice(0, 5).map((plan) => <div className="dd-history-row" key={plan.id}><span><b>{plan.title}</b><small>{plan.date} · {plan.tasks.length} tasks · {plan.generatedBy}</small></span><button className="dd-button light small" onClick={() => setActivePlan(plan)}>Open plan</button></div>)}{!plans.length && <DDEmpty title="No saved plans" body="Generated schedules remain here so you can refer back to them."/>}</DDCard>
    </>}
    {tab === 'analytics' && <>
      <DDTitle eyebrow="LEARNING ANALYTICS" title="Understand your progress" subtitle="Performance is calculated from submitted practice attempts and completed learning activities, not sample numbers." action={<button className="dd-button light" onClick={refresh}><RefreshCw size={14}/> Refresh</button>}/>
      <div className="dd-stats"><div><Target/><small>Overall accuracy</small><b>{analytics?.overallAccuracy ?? 0}%</b><em>{analytics?.correctAnswers ?? 0} correct answers</em></div><div><Zap/><small>Practice tests</small><b>{analytics?.totalTests ?? 0}</b><em>{analytics?.totalQuestions ?? 0} questions</em></div><div><MessageCircleQuestion/><small>Doubts solved</small><b>{analytics?.solvedDoubts ?? 0}</b><em>{analytics?.totalDoubts ?? 0} total doubts</em></div><div><Flame/><small>Study streak</small><b>{analytics?.streak ?? 0} days</b><em>Consistent learning</em></div></div>
      <div className="dd-two-col"><DDCard><div className="dd-card-head"><div><span>SUBJECT PERFORMANCE</span><h3>Accuracy by subject</h3></div></div>{subjectRows.map((subject: any) => <div className="dd-metric-row" key={subject.subject}><span><b>{subject.subject}</b><small>{subject.correct}/{subject.attempted} correct · {subject.tests} tests</small></span><strong>{subject.accuracy}%</strong><i><span style={{ width: subject.accuracy + '%' }}/></i></div>)}{!subjectRows.length && <DDEmpty title="Not enough data yet" body="Complete Quick Practice to see your subject-wise accuracy."/ >}</DDCard>
        <DDCard><div className="dd-card-head"><div><span>WEEKLY ACTIVITY</span><h3>Your learning consistency</h3></div></div><div className="dd-week-bars">{(analytics?.weekly || []).map((day: any) => <div key={day.day}><span style={{ height: Math.max(5, Math.min(100, day.count * 22)) + '%' }}/><small>{new Date(day.day + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short' })}</small></div>)}</div><p className="dd-muted">{(analytics?.weekly || []).reduce((sum: number, day: any) => sum + day.count, 0)} qualifying study activities in the last 7 days.</p></DDCard></div>
      <DDCard><div className="dd-card-head"><div><span>TOPIC ANALYSIS</span><h3>Which chapters need more work?</h3></div></div>{topicRows.map((topic: any) => <div className="dd-metric-row" key={topic.subject + topic.topic}><span><b>{topic.topic}</b><small>{topic.subject} · {topic.correct}/{topic.attempted} correct</small></span><strong>{topic.accuracy}%</strong><i><span style={{ width: topic.accuracy + '%' }}/></i></div>)}{!topicRows.length && <DDEmpty title="Topic insights will appear here" body="Try at least two practice sessions in a chapter to build a useful performance signal."/ >}</DDCard>
    </>}
    {tab === 'recommendations' && <>
      <DDTitle eyebrow="AI LEARNING COACH" title="Personalised recommendations" subtitle="Suggestions use recent attempts, topic accuracy and attempt counts. Limited data produces practice-baseline suggestions rather than unsupported weakness claims." action={<button className="dd-button light" onClick={() => void generateRecommendations()} disabled={busy}><RefreshCw size={14}/> Refresh with AI</button>}/>
      <div className="dd-recommendation-grid large">{recommendations.map((item: any) => <DDCard className="dd-recommendation-card" key={item.id}><span className="dd-recommendation-icon"><Lightbulb size={18}/></span><b>{item.title}</b><p>{item.body}</p><small>{item.subject} {item.topic ? '· ' + item.topic : ''}</small><button className="dd-button light small" onClick={() => onNavigate(item.action === 'doubt' ? 'doubts' : item.action === 'revise' ? 'courses' : 'practice')}>Start this step <ArrowRight size={13}/></button></DDCard>)}</div>
      {!recommendations.length && <DDCard><DDEmpty title="No suggestions yet" body="Complete a few practice questions and generate recommendations."/></DDCard>}
    </>}
    {tab === 'helpers' && <>
      <DDTitle eyebrow="HUMAN HELPERS" title="Learn with teachers and classmates" subtitle="Send a help request to your teacher or batch community. New replies refresh automatically while this page is open." action={<button className="dd-button light" onClick={refresh}><RefreshCw size={14}/> Refresh</button>}/>
      <div className="dd-two-col"><DDCard><div className="dd-card-head"><div><span>ASK FOR HUMAN HELP</span><h3>New help request</h3></div><Users size={18}/></div><form className="dd-form" onSubmit={createHelperRequest}><label>Subject<select value={helperSubject} onChange={(e) => setHelperSubject(e.target.value)}><option>Mathematics</option><option>Science</option><option>English</option><option>Social Studies</option><option>Computer Science</option></select></label><label>Topic<input value={helperTopic} onChange={(e) => setHelperTopic(e.target.value)} placeholder="e.g. Quadratic equations"/></label><label>What do you need help with?<textarea rows={4} value={helperQuestion} onChange={(e) => setHelperQuestion(e.target.value)} placeholder="Explain where you are stuck…" required/></label><button className="dd-button primary" disabled={busy || helperQuestion.trim().length < 8}><Send size={14}/> Send help request</button></form></DDCard>
        <DDCard><div className="dd-card-head"><div><span>HELP REQUESTS</span><h3>Your batch support</h3></div><span className="dd-ai-chip">Live updates · 7 sec</span></div>{helperRequests.map((item) => <button className={'dd-helper-row' + (activeHelperId === item.id ? ' active' : '')} key={item.id} onClick={() => setActiveHelperId(item.id)}><span><b>{item.isOwner ? 'Your request' : item.studentName + ' · Batch question'}</b><small>{item.subject} · {item.topic || 'General'} · {item.question}</small></span><DDStatus value={item.status}/></button>)}{!helperRequests.length && <DDEmpty title="No help requests yet" body="Your requests and open questions from your batch will appear here."/ >}</DDCard></div>
      {activeHelper && <DDCard><div className="dd-card-head"><div><span>{activeHelper.isOwner ? 'YOUR SUPPORT THREAD' : 'BATCH COMMUNITY QUESTION'}</span><h3>{activeHelper.subject} · {activeHelper.topic || 'General'}</h3><p>{activeHelper.question}</p></div><DDStatus value={activeHelper.status}/></div><div className="dd-chat-transcript">{helperMessages.map((message) => <div className={'dd-chat-message ' + (message.senderId === user.id ? 'student' : 'assistant')} key={message.id}><small>{message.senderName} · {message.senderRole} · {prettyTime(message.createdAt)}</small><p>{message.text}</p>{activeHelper.isOwner && message.senderRole === 'student' && message.senderId !== user.id && <button className="dd-helpful-button" disabled={message.helpful} onClick={() => void helpful(message.id)}><Heart size={12}/>{message.helpful ? 'Marked helpful' : 'Mark helpful'}</button>}</div>)}{!helperMessages.length && <DDEmpty title="No replies yet" body="A teacher or classmate can reply in this thread."/ >}</div><form className="dd-send-row" onSubmit={sendHelperReply}><input value={helperReply} onChange={(e) => setHelperReply(e.target.value)} placeholder="Write a helpful explanation…"/><button className="dd-button primary" disabled={busy || !helperReply.trim()}><Send size={14}/> Send</button>{activeHelper.isOwner && <button type="button" className="dd-button light" onClick={() => void closeHelperRequest()}>Close</button>}</form></DDCard>}
    </>}
    {tab === 'notifications' && <>
      <DDTitle eyebrow="YOUR UPDATES" title="Notifications" subtitle="AI answers, help replies, completed tasks and achievements appear here." action={<button className="dd-button light" onClick={() => void markRead(notifications.filter((item) => !item.readAt).map((item) => item.id))} disabled={!unreadNotifications}>Mark all read</button>}/>
            <DDCard><div className="dd-card-head"><div><span>BROWSER PUSH ALERTS</span><h3>{pushEnabled ? 'This device is subscribed' : 'Get updates outside the app'}</h3></div><Bell size={18}/></div><p className="dd-muted">Browser push sends doubt answers, teacher replies and achievement alerts to this device when notification permission and server VAPID keys are available.</p><button className="dd-button primary" disabled={pushBusy || (!pushEnabled && (!('serviceWorker' in navigator) || !('PushManager' in window)))} onClick={() => void (pushEnabled ? disableBrowserPush() : enableBrowserPush())}>{pushBusy ? 'Updating…' : pushEnabled ? 'Disable browser notifications' : 'Enable browser notifications'}</button></DDCard>
      <DDCard><div className="dd-card-head"><div><span>IN-APP NOTIFICATIONS</span><h3>{unreadNotifications} unread</h3></div><Bell size={18}/></div>{notifications.map((item) => <div className={'dd-notification' + (!item.readAt ? ' unread' : '')} key={item.id}><span className="dd-notification-icon">{item.type === 'achievement' ? <Trophy size={16}/> : item.type === 'helper' ? <Users size={16}/> : item.type === 'doubt' ? <MessageCircleQuestion size={16}/> : <Bell size={16}/>}</span><span><b>{item.title}</b><p>{item.body}</p><small>{prettyTime(item.createdAt)}</small></span>{!item.readAt && <button className="dd-button light small" onClick={() => void markRead([item.id])}>Mark read</button>}</div>)}{!notifications.length && <DDEmpty title="All caught up" body="There are no notifications yet."/ >}</DDCard>
      <DDCard><div className="dd-card-head"><div><span>PREFERENCES</span><h3>Choose what to receive</h3></div><ShieldCheck size={18}/></div>
        {[['inAppNotifications', 'In-app notifications', 'Show new updates in your DoubtDesk inbox.'], ['studyReminders', 'Study reminders', 'Allow reminders for pending study sessions.'], ['achievementAlerts', 'Achievement alerts', 'Show a notification when you unlock a badge.']].map(([field, title, detail]) => <label className="dd-preference" key={field}><span><b>{title}</b><small>{detail}</small></span><input type="checkbox" checked={Boolean(preferences[field as keyof Preferences])} onChange={(e) => void updatePreferences({ [field]: e.target.checked })}/></label>)}
      </DDCard>
    </>}
    {tab === 'achievements' && <>
      <DDTitle eyebrow="MILESTONES" title="Achievements" subtitle="Badges unlock from real saved study events and cannot be collected twice."/>
      <div className="dd-achievements-grid">{achievements.map((item) => <DDCard className={'dd-achievement' + (item.unlockedAt ? ' unlocked' : ' locked')} key={item.id}><span>{item.id === 'consistent_learner' ? <Flame size={24}/> : item.id === 'math_master' ? <Target size={24}/> : item.id === 'helpful_student' ? <Heart size={24}/> : item.id === 'knowledge_champion' ? <Trophy size={24}/> : item.id === 'quick_learner' ? <Zap size={24}/> : <Award size={24}/>}</span><b>{item.title}</b><p>{item.description}</p><small>{item.unlockedAt ? 'Unlocked ' + prettyTime(item.unlockedAt) : 'Locked · ' + item.threshold}</small></DDCard>)}</div>
    </>}
  </div>;
}

export function TeacherHelpInbox({ user, notify }: { user: DDUser; notify: (message: string, kind?: 'success' | 'error' | 'info') => void }) {
  const [requests, setRequests] = useState<HelperItem[]>([]);
  const [activeId, setActiveId] = useState('');
  const [messages, setMessages] = useState<HelperMessage[]>([]);
  const [reply, setReply] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const active = requests.find((item) => item.id === activeId) || null;
  const load = async () => {
    try {
      const data = await doubtApi<any>('helper-requests');
      setRequests(data.items || []);
      setActiveId((old) => old && data.items?.some((item: HelperItem) => item.id === old) ? old : (data.items?.[0]?.id || ''));
    } catch (error) { notify(error instanceof Error ? error.message : 'Help requests could not load.', 'error'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (!activeId) { setMessages([]); return; }
    const refreshMessages = () => doubtApi<any>('helper-messages', 'GET', undefined, { requestId: activeId }).then((data) => setMessages(data.messages || [])).catch(() => undefined);
    void refreshMessages();
    const timer = window.setInterval(refreshMessages, 7000);
    return () => window.clearInterval(timer);
  }, [activeId]);
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!active || !reply.trim()) return;
    setBusy(true);
    try {
      await doubtApi('send-helper-message', 'POST', { requestId: active.id, text: reply });
      setReply(''); await load();
      const data = await doubtApi<any>('helper-messages', 'GET', undefined, { requestId: active.id });
      setMessages(data.messages || []);
      notify('Your reply was sent to the student.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Reply could not be sent.', 'error'); }
    finally { setBusy(false); }
  };
  const resolve = async () => {
    if (!active) return;
    setBusy(true);
    try {
      await doubtApi('resolve-helper-request', 'POST', { requestId: active.id });
      await load(); notify('Help request marked as answered.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Request could not be resolved.', 'error'); }
    finally { setBusy(false); }
  };
  if (loading) return <div className="dd-loading"><Loader2 size={18}/> Loading help requests…</div>;
  return <div className="dd-module">
    <DDTitle eyebrow="TEACHER SUPPORT DESK" title="Human Helpers inbox" subtitle="Respond to student questions and keep support conversations in one thread." action={<button className="dd-button light" onClick={() => void load()}><RefreshCw size={14}/> Refresh</button>}/>
    <div className="dd-doubt-layout">
      <DDCard className="dd-doubt-list"><div className="dd-card-head"><div><span>OPEN REQUESTS</span><h3>{requests.length} requests</h3></div></div>{requests.map((item) => <button className={'dd-doubt-item' + (activeId === item.id ? ' active' : '')} key={item.id} onClick={() => setActiveId(item.id)}><b>{item.studentName}</b><small>{item.subject} · {item.topic || 'General'}</small><p>{item.question}</p><DDStatus value={item.status}/></button>)}{!requests.length && <DDEmpty title="No help requests" body="New requests from students in your institute will appear here."/ >}</DDCard>
      <DDCard><div className="dd-card-head"><div><span>STUDENT CONVERSATION</span><h3>{active ? active.subject + ' · ' + active.studentName : 'Select a request'}</h3></div>{active && <DDStatus value={active.status}/>}</div>
        {active ? <><p className="dd-helper-question">{active.question}</p><div className="dd-chat-transcript">{messages.map((message) => <div className={'dd-chat-message ' + (message.senderId === user.id ? 'student' : 'assistant')} key={message.id}><small>{message.senderName} · {message.senderRole} · {prettyTime(message.createdAt)}</small><p>{message.text}</p></div>)}</div><form className="dd-send-row" onSubmit={send}><input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Write an explanation or ask a clarifying question…"/><button className="dd-button primary" disabled={busy || !reply.trim()}><Send size={14}/> Send</button><button type="button" className="dd-button light" disabled={busy || active.status === 'answered'} onClick={() => void resolve()}>Mark answered</button></form></> : <DDEmpty title="Choose a student request" body="Select a question on the left to view the conversation and reply."/ >}
      </DDCard>
    </div>
  </div>;
}


type TeacherDraft = {
  id: string; ownerId: string; title: string; content: string; subject: string; chapter: string; topic: string;
  mode: string; keyPoints: string[]; examples: string[]; activities: string[]; reviewNotes: string[];
  generatedAt: number; updatedAt: number; status: 'draft';
};
export function TeacherAssistantPanel({ user, notify, onNavigate }: { user: DDUser; notify: (message: string, kind?: 'success' | 'error' | 'info') => void; onNavigate?: (tab: string) => void }) {
  const [subject, setSubject] = useState('Mathematics');
  const [chapter, setChapter] = useState('');
  const [topic, setTopic] = useState('');
  const [grade, setGrade] = useState('Class 10');
  const [language, setLanguage] = useState('English');
  const [mode, setMode] = useState('teaching_notes');
  const [context, setContext] = useState('');
  const [draft, setDraft] = useState<TeacherDraft | null>(null);
  const [savedDrafts, setSavedDrafts] = useState<TeacherDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadDrafts = async () => {
    try {
      const data = await doubtApi<{ items: TeacherDraft[] }>('teacher-ai-drafts');
      setSavedDrafts(data.items || []);
      if (!draft && data.items?.length) setDraft(data.items[0]);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Teaching drafts could not load.', 'error');
    } finally { setLoading(false); }
  };
  useEffect(() => { void loadDrafts(); }, [user.id]);
  const generate = async (event: FormEvent) => {
    event.preventDefault();
    if (!subject || !topic.trim()) return;
    setBusy(true);
    try {
      const data = await doubtApi<any>('teacher-assistant', 'POST', { subject, chapter, topic, grade, language, mode, context });
      setDraft(data.draft);
      setSavedDrafts((old) => [data.draft, ...old.filter((item) => item.id !== data.draft.id)]);
      notify('AI teaching draft saved. Review and edit it before sharing with students.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Teaching assistant could not generate a draft.', 'error'); }
    finally { setBusy(false); }
  };
  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const data = await doubtApi<any>('teacher-ai-save-draft', 'POST', { draftId: draft.id, title: draft.title, content: draft.content });
      setDraft(data.draft);
      setSavedDrafts((old) => old.map((item) => item.id === draft.id ? data.draft : item));
      notify('Teacher-edited draft saved.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Draft could not be saved.', 'error'); }
    finally { setBusy(false); }
  };
  const copyDraft = async () => {
    if (!draft) return;
    const text = draft.title + '\n\n' + draft.content;
    try {
      await navigator.clipboard.writeText(text);
      notify('Teaching draft copied.', 'success');
    } catch { notify('Clipboard permission is unavailable in this browser.', 'error'); }
  };
  if (loading) return <div className="dd-loading"><Loader2 size={18}/> Loading teacher drafts…</div>;
  return <div className="dd-module">
    <DDTitle eyebrow="AI TEACHING ASSISTANT" title="Prepare your next lesson" subtitle="Generate classroom-ready teaching material, edit the draft and keep final publishing under teacher control." action={<button className="dd-button light" onClick={() => void loadDrafts()}><RefreshCw size={14}/> Refresh drafts</button>}/>
    <div className="dd-two-col">
      <DDCard><div className="dd-card-head"><div><span>TEACHING REQUEST</span><h3>What do you want to prepare?</h3></div><Sparkles size={18}/></div>
        <form className="dd-form" onSubmit={generate}>
          <div className="dd-form-grid">
            <label>Subject<select value={subject} onChange={(e) => setSubject(e.target.value)}><option>Mathematics</option><option>Physics</option><option>Chemistry</option><option>Biology</option><option>Science</option><option>English</option><option>Social Studies</option><option>Computer Science</option></select></label>
            <label>Class / grade<input value={grade} onChange={(e) => setGrade(e.target.value)} placeholder="Class 10"/></label>
            <label>Chapter<input value={chapter} onChange={(e) => setChapter(e.target.value)} placeholder="e.g. Quadratic Equations"/></label>
            <label>Output language<select value={language} onChange={(e) => setLanguage(e.target.value)}><option>English</option><option>Hindi</option><option>Hindi + English</option></select></label>
          </div>
          <label>Topic / teaching goal<input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. Explain factorisation by splitting the middle term" required/></label>
          <label>Assistant mode<select value={mode} onChange={(e) => setMode(e.target.value)}><option value="teaching_notes">Detailed teaching notes</option><option value="simple_explanation">Simple concept explanation</option><option value="lesson_summary">Lesson summary</option><option value="examples">Worked examples</option><option value="practice_activity">Practice activity</option><option value="common_difficulties">Common student difficulties</option><option value="classroom_activity">Classroom activity</option><option value="simplify">Simplify a difficult topic</option><option value="chapter_outline">Chapter outline</option></select></label>
          <label>Reference context (optional)<textarea rows={4} value={context} onChange={(e) => setContext(e.target.value)} placeholder="Paste syllabus points, textbook extract or your teaching notes. AI will only use context supplied here and the topic details."/></label>
          <button className="dd-button primary" disabled={busy || !topic.trim()}><Sparkles size={14}/>{busy ? 'Preparing teaching draft…' : 'Generate teaching draft'}</button>
        </form>
        <p className="dd-note"><ShieldCheck size={13}/> AI output remains a private draft. It is not automatically added to student courses or published.</p>
      </DDCard>
      <DDCard><div className="dd-card-head"><div><span>SAVED TEACHING DRAFTS</span><h3>{savedDrafts.length} drafts</h3></div><NotebookPen size={18}/></div>
        {savedDrafts.map((item) => <button className={'dd-helper-row' + (draft?.id === item.id ? ' active' : '')} key={item.id} onClick={() => setDraft(item)}><span><b>{item.title}</b><small>{item.subject} · {item.chapter || item.topic} · {prettyTime(item.updatedAt)}</small></span><DDStatus value="draft"/></button>)}
        {!savedDrafts.length && <DDEmpty title="No teaching drafts yet" body="Generate your first lesson notes or classroom activity. The draft will stay in your teacher account."/>}
      </DDCard>
    </div>
    {draft && <DDCard className="dd-teacher-draft">
      <div className="dd-card-head"><div><span>TEACHER REVIEW REQUIRED · {draft.mode.replaceAll('_', ' ')}</span><h3>Review and edit: {draft.title}</h3><p>{draft.subject} · {draft.chapter || draft.topic} · Generated {prettyTime(draft.generatedAt)}</p></div><DDStatus value="draft"/></div>
      <div className="dd-form"><label>Draft title<input value={draft.title} onChange={(e) => setDraft((old) => old ? { ...old, title: e.target.value } : old)}/></label><label>Teaching content<textarea rows={13} value={draft.content} onChange={(e) => setDraft((old) => old ? { ...old, content: e.target.value } : old)}/></label></div>
      <div className="dd-two-col dd-teacher-draft-extras">
        {draft.keyPoints.length > 0 && <div><b>Key points</b>{draft.keyPoints.map((item, i) => <p key={i}>• {item}</p>)}</div>}
        {draft.examples.length > 0 && <div><b>Worked examples</b>{draft.examples.map((item, i) => <p key={i}>• {item}</p>)}</div>}
        {draft.activities.length > 0 && <div><b>Suggested activities</b>{draft.activities.map((item, i) => <p key={i}>• {item}</p>)}</div>}
        {draft.reviewNotes.length > 0 && <div><b>Review before teaching</b>{draft.reviewNotes.map((item, i) => <p key={i}>• {item}</p>)}</div>}
      </div>
      <div className="dd-teacher-draft-actions"><button className="dd-button primary" disabled={busy || !draft.content.trim()} onClick={() => void save()}><Save size={14}/> Save my edits</button><button className="dd-button light" onClick={() => void copyDraft()}><Copy size={14}/> Copy draft</button><button className="dd-button light" onClick={() => onNavigate?.('courses')}><BookOpen size={14}/> Open Course Builder</button></div>
      <p className="dd-note"><ShieldCheck size={13}/> Check facts, adapt to your curriculum, then add approved content through Course Builder. This draft has not been published.</p>
    </DDCard>}
  </div>;
}
