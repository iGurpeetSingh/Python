import { randomUUID } from 'node:crypto';
import { currentSchoolAccount, currentUser, type SchoolAccount } from './auth.js';
import { isNixoraOwner } from './owner.js';
import { addToSet, getJson, getSet, redis, setJson } from './store.js';
import { checkBodySize, enforceRateLimit, isPlainObject } from './security.js';
import { removePushSubscription, savePushSubscription, sendPushToUser, type PushSubscriptionRecord } from './push.js';

export const config = { maxDuration: 25 };

type DoubtMessage = { id: string; role: 'student' | 'assistant'; text: string; steps?: string[]; keyConcepts?: string[]; followUpQuestions?: string[]; createdAt: number };
type DoubtRecord = {
  id: string; studentId: string; subject: string; chapter: string; question: string; mode?: string; responseLanguage?: string;
  status: 'waiting' | 'answered' | 'archived'; messages: DoubtMessage[]; aiError?: string;
  createdAt: number; updatedAt: number;
};
type PracticeQuestion = { id: string; prompt: string; options: string[]; correctIndex: number; explanation: string; difficulty: string };
type PracticeTest = { id: string; studentId: string; subject: string; chapter: string; difficulty: string; title: string; questions: PracticeQuestion[]; createdAt: number };
type PracticeAttempt = {
  id: string; studentId: string; testId: string; subject: string; chapter: string;
  answers: Record<string, number>; score: number; correct: number; attempted: number;
  total: number; percentage: number; createdAt: number;
};
type PlanTask = { id: string; subject: string; topic: string; title: string; durationMinutes: number; taskType: string; priority: 'high' | 'medium' | 'low'; status: 'pending' | 'in_progress' | 'completed' };
type StudyPlan = { id: string; studentId: string; date: string; title: string; availableMinutes: number; generatedBy: 'AI' | 'Smart rules'; tasks: PlanTask[]; createdAt: number; updatedAt: number };
type HelperRequest = {
  id: string; studentId: string; studentName: string; batchId: string; subject: string;
  topic: string; question: string; status: 'open' | 'in_progress' | 'answered' | 'closed';
  assignedTeacherId?: string; assignedTeacherName?: string; createdAt: number; updatedAt: number;
};
type HelperMessage = { id: string; requestId: string; senderId: string; senderName: string; senderRole: string; text: string; helpful?: boolean; createdAt: number };
type ChatConversation = {
  id: string; type: 'direct' | 'classroom'; title: string; batchId: string;
  classroomId?: string; participantIds: string[]; createdAt: number; updatedAt: number;
  lastMessage?: string; lastMessageAt?: number; lastSenderId?: string;
};
type ChatMessage = {
  id: string; conversationId: string; senderId: string; senderName: string; senderRole: string;
  text: string; readBy: string[]; createdAt: number;
};
type InstituteAnnouncement = {
  id: string; title: string; body: string; scope: 'institute' | 'batch' | 'classroom';
  batchId: string; classroomId: string; createdBy: string; createdByName: string; createdAt: number; active: boolean;
};
type ClassSession = {
  id: string; title: string; subject: string; description: string; classroomId: string; batchId: string;
  startsAt: number; endsAt: number; meetingUrl: string; createdBy: string; createdByName: string; createdAt: number; active: boolean;
};
type NotificationRecord = { id: string; studentId: string; title: string; body: string; type: string; readAt: number | null; createdAt: number };
type Achievement = { id: string; title: string; description: string; icon: string; unlockedAt: number };
type StudentPreferences = { inAppNotifications: boolean; studyReminders: boolean; achievementAlerts: boolean };

const prefix = 'school:dd:';
const stamp = () => Date.now();
const clean = (value: unknown, max = 240) => String(value ?? '').trim().slice(0, max);
function safeWebUrl(value: string) { try { return new URL(value).protocol === 'https:'; } catch { return false; } }
const key = (kind: string, id: string) => prefix + kind + ':' + id;
const idsKey = (kind: string, studentId: string) => prefix + kind + ':student:' + studentId;

function todayKey(at = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}
function shiftDay(day: string, amount: number): string {
  const date = new Date(day + 'T00:00:00.000Z');
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}
async function studentFor(req: any, res: any): Promise<SchoolAccount | null> {
  const account = await currentSchoolAccount(req);
  if (!account || account.disabled || account.role !== 'student') {
    res.status(401).json({ error: 'Please sign in with your student account.' });
    return null;
  }
  return account;
}
async function staffFor(req: any, res: any): Promise<SchoolAccount | null> {
  const account = await currentSchoolAccount(req);
  if (!account || account.disabled || !['teacher', 'admin'].includes(account.role)) {
    res.status(403).json({ error: 'Teacher or admin access is required.' });
    return null;
  }
  return account;
}
function sameOrigin(req: any): boolean {
  const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '').split(',')[0].trim().toLowerCase();
  const origin = String(req.headers?.origin || req.headers?.referer || '');
  if (!host || !origin) return false;
  try {
    const parsed = new URL(origin);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.host.toLowerCase() === host;
  } catch { return false; }
}
async function listIndexed<T>(index: string, recordPrefix: string): Promise<T[]> {
  const ids = await getSet(index);
  const rows = await Promise.all(ids.map((id) => getJson<T>(recordPrefix + id)));
  return rows.filter((item) => item !== null) as T[];
}
async function readStudentItems<T>(kind: string, studentId: string): Promise<T[]> {
  const storageKind: Record<string, string> = {
    doubts: 'doubt', plans: 'plan', 'practice-tests': 'practice-test',
    'practice-attempts': 'practice-attempt', notifications: 'notification', activities: 'activity',
  };
  const ids = await getSet(idsKey(kind, studentId));
  const collection = storageKind[kind] || kind;
  const rows = await Promise.all(ids.map((id) => getJson<T>(key(collection, id))));
  return rows.filter((item) => item !== null) as T[];
}
async function pushNotification(studentId: string, title: string, body: string, type: string): Promise<void> {
  const preferences = await getJson<StudentPreferences>(key('preferences', studentId));
  if (type === 'achievement' && preferences?.achievementAlerts === false) return;
  if (type === 'study' && preferences?.studyReminders === false) return;
  const notification: NotificationRecord = {
    id: randomUUID(), studentId, title: clean(title, 100), body: clean(body, 500),
    type: clean(type, 40), readAt: null, createdAt: stamp(),
  };
  if (preferences?.inAppNotifications !== false) {
    await setJson(key('notification', notification.id), notification);
    await addToSet(idsKey('notifications', studentId), notification.id);
  }
  try {
    await sendPushToUser(studentId, {
      title: notification.title,
      body: notification.body,
      url: '/?notice=' + encodeURIComponent(notification.id),
      tag: 'doubtdesk-' + notification.type,
      urgency: notification.type === 'helper' ? 'high' : 'normal',
    });
  } catch (error) {
    console.warn('DoubtDesk browser push delivery failed:', error instanceof Error ? error.message : 'Push unavailable');
  }
}
async function recordActivity(studentId: string, activityType: string, detail: Record<string, unknown> = {}): Promise<void> {
  const at = stamp();
  const day = todayKey(new Date(at));
  await addToSet(prefix + 'activity-days:' + studentId, day);
  const activity = { id: randomUUID(), studentId, type: clean(activityType, 40), detail, createdAt: at, day };
  await setJson(key('activity', activity.id), activity);
  await addToSet(idsKey('activities', studentId), activity.id);
}
async function getStreak(studentId: string): Promise<{ current: number; activeDays: string[] }> {
  const days = (await getSet(prefix + 'activity-days:' + studentId)).filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)).sort();
  const active = new Set(days);
  const today = todayKey();
  let cursor = active.has(today) ? today : shiftDay(today, -1);
  let current = 0;
  while (active.has(cursor)) { current += 1; cursor = shiftDay(cursor, -1); }
  return { current, activeDays: days.slice(-35) };
}
async function unlockAchievement(studentId: string, achievement: Omit<Achievement, 'unlockedAt'>): Promise<void> {
  const unlockKey = key('achievement-unlocked', studentId + ':' + achievement.id);
  const reserved = await redis(['SET', unlockKey, String(stamp()), 'NX']);
  if (reserved !== 'OK') return;
  const record: Achievement = { ...achievement, unlockedAt: stamp() };
  await setJson(key('achievement', studentId + ':' + achievement.id), record);
  await addToSet(idsKey('achievements', studentId), achievement.id);
  await pushNotification(studentId, 'Achievement unlocked: ' + achievement.title, achievement.description, 'achievement');
}
async function evaluateAchievements(studentId: string): Promise<void> {
  const [doubts, practiceAttempts, streak, helpfulCount] = await Promise.all([
    readStudentItems<DoubtRecord>('doubts', studentId),
    readStudentItems<PracticeAttempt>('practice-attempts', studentId),
    getStreak(studentId),
    redis(['GET', key('helpful-count', studentId)]),
  ]);
  const answeredQuestions = practiceAttempts.reduce((sum, attempt) => sum + attempt.attempted, 0);
  const solvedDoubts = doubts.filter((doubt) => doubt.status === 'answered').length;
  const totalQuestions = practiceAttempts.reduce((sum, attempt) => sum + attempt.total, 0);
  const correct = practiceAttempts.reduce((sum, attempt) => sum + attempt.correct, 0);
  const mathAttempts = practiceAttempts.filter((attempt) => /math/i.test(attempt.subject));
  const mathTotal = mathAttempts.reduce((sum, attempt) => sum + attempt.attempted, 0);
  const mathCorrect = mathAttempts.reduce((sum, attempt) => sum + attempt.correct, 0);
  const badges = [
    ...(doubts.length ? [{ id: 'first_doubt', title: 'Curious Mind', description: 'Asked your first learning doubt.', icon: 'message-circle-question' }] : []),
    ...(practiceAttempts.length >= 10 ? [{ id: 'quick_learner', title: 'Quick Learner', description: 'Completed 10 practice tests.', icon: 'zap' }] : []),
    ...(mathTotal >= 10 && mathCorrect / mathTotal >= 0.9 ? [{ id: 'math_master', title: 'Math Master', description: 'Scored at least 90% across 10 or more Mathematics questions.', icon: 'calculator' }] : []),
    ...(streak.current >= 7 ? [{ id: 'consistent_learner', title: 'Consistent Learner', description: 'Maintained a 7-day learning streak.', icon: 'flame' }] : []),
    ...(answeredQuestions >= 100 ? [{ id: 'knowledge_champion', title: 'Knowledge Champion', description: 'Attempted 100 practice questions.', icon: 'trophy' }] : []),
    ...(Number(helpfulCount || 0) >= 20 ? [{ id: 'helpful_student', title: 'Helpful Student', description: 'Had 20 peer answers marked helpful.', icon: 'heart-handshake' }] : []),
    ...(solvedDoubts >= 5 ? [{ id: 'doubt_solver', title: 'Doubt Solver', description: 'Solved five learning doubts with AI support.', icon: 'lightbulb' }] : []),
  ];
  for (const badge of badges) await unlockAchievement(studentId, badge);
}
async function groqJson(system: string, prompt: string, maxTokens = 4000): Promise<any> {
  const apiKey = process.env.GROQ_API_KEY || '';
  if (!apiKey) throw new Error('AI is not configured on this deployment. Add GROQ_API_KEY to enable AI generation.');
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
      response_format: { type: 'json_object' }, max_completion_tokens: maxTokens, temperature: 0.25,
    }),
    signal: AbortSignal.timeout(18000),
  });
  const data = await response.json() as any;
  if (!response.ok) throw new Error(String(data?.error?.message || 'AI request failed.').slice(0, 220));
  const raw = data?.choices?.[0]?.message?.content;
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('AI returned an empty response.');
  return JSON.parse(raw);
}
async function practiceMetrics(studentId: string) {
  const [attempts, doubts, streak, plans] = await Promise.all([
    readStudentItems<PracticeAttempt>('practice-attempts', studentId),
    readStudentItems<DoubtRecord>('doubts', studentId),
    getStreak(studentId),
    readStudentItems<StudyPlan>('plans', studentId),
  ]);
  const questions = attempts.reduce((sum, a) => sum + a.attempted, 0);
  const correct = attempts.reduce((sum, a) => sum + a.correct, 0);
  const bySubject = new Map<string, { subject: string; correct: number; attempted: number; tests: number }>();
  const byTopic = new Map<string, { subject: string; topic: string; correct: number; attempted: number }>();
  for (const attempt of attempts) {
    const subject = bySubject.get(attempt.subject) || { subject: attempt.subject, correct: 0, attempted: 0, tests: 0 };
    subject.correct += attempt.correct; subject.attempted += attempt.attempted; subject.tests += 1; bySubject.set(attempt.subject, subject);
    const topicKey = attempt.subject + '::' + attempt.chapter;
    const topic = byTopic.get(topicKey) || { subject: attempt.subject, topic: attempt.chapter, correct: 0, attempted: 0 };
    topic.correct += attempt.correct; topic.attempted += attempt.attempted; byTopic.set(topicKey, topic);
  }
  const subjects = [...bySubject.values()].map((x) => ({ ...x, accuracy: x.attempted ? Math.round((x.correct / x.attempted) * 100) : 0 })).sort((a, b) => a.accuracy - b.accuracy);
  const topics = [...byTopic.values()].map((x) => ({ ...x, accuracy: x.attempted ? Math.round((x.correct / x.attempted) * 100) : 0 })).sort((a, b) => a.accuracy - b.accuracy);
  const solvedDoubts = doubts.filter((d) => d.status === 'answered').length;
  const latestPlans = plans.sort((a, b) => b.createdAt - a.createdAt).slice(0, 5);
  return {
    totalTests: attempts.length, totalQuestions: questions, correctAnswers: correct,
    overallAccuracy: questions ? Math.round((correct / questions) * 100) : 0,
    solvedDoubts, totalDoubts: doubts.length, streak: streak.current,
    subjects, topics, attempts: attempts.sort((a, b) => b.createdAt - a.createdAt).slice(0, 20), latestPlans,
  };
}
async function readAchievements(studentId: string): Promise<Achievement[]> {
  const ids = await getSet(idsKey('achievements', studentId));
  const rows = await Promise.all(ids.map((id) => getJson<Achievement>(key('achievement', studentId + ':' + id))));
  return rows.filter((item): item is Achievement => Boolean(item));
}
async function notificationList(studentId: string): Promise<NotificationRecord[]> {
  const items = await readStudentItems<NotificationRecord>('notifications', studentId);
  return items.sort((a, b) => b.createdAt - a.createdAt).slice(0, 50);
}
async function planForToday(studentId: string): Promise<StudyPlan | null> {
  const plans = await readStudentItems<StudyPlan>('plans', studentId);
  return plans.filter((plan) => plan.date === todayKey()).sort((a, b) => b.createdAt - a.createdAt)[0] || null;
}
function buildFallbackPlan(subjects: string[], weakTopics: Array<{ subject: string; topic: string }>, availableMinutes: number): Omit<StudyPlan, 'id' | 'studentId' | 'createdAt' | 'updatedAt'> {
  const focus = [...new Set([...weakTopics.map((x) => x.subject), ...subjects])].filter(Boolean).slice(0, 5);
  if (!focus.length) focus.push('Mathematics', 'Science', 'English');
  const topics = weakTopics.length ? weakTopics : focus.map((subject) => ({ subject, topic: 'Core concepts' }));
  let remaining = availableMinutes;
  const tasks: PlanTask[] = [];
  for (let i = 0; i < Math.min(6, topics.length + 1) && remaining >= 10; i += 1) {
    const item = topics[i % topics.length];
    const duration = Math.min(remaining, i === 0 ? 30 : 20);
    tasks.push({ id: randomUUID(), subject: item.subject, topic: item.topic, title: (i === 0 ? 'Revise ' : 'Practise ') + item.topic, durationMinutes: duration, taskType: i === tasks.length ? 'revision' : 'practice', priority: i === 0 ? 'high' : 'medium', status: 'pending' });
    remaining -= duration;
  }
  if (remaining >= 10) tasks.push({ id: randomUUID(), subject: 'Mixed', topic: 'Recall', title: 'Quick recap and self-check', durationMinutes: remaining, taskType: 'revision', priority: 'low', status: 'pending' });
  return { date: todayKey(), title: 'Your daily study plan', availableMinutes, generatedBy: 'Smart rules', tasks };
}
async function getClassroomForChat(classroomId: string): Promise<any | null> {
  return getJson<any>('school:classrooms:' + classroomId);
}
async function canAccessChatroom(account: SchoolAccount, classroom: any): Promise<boolean> {
  if (!classroom || classroom.active === false) return false;
  if (account.role === 'admin') return true;
  if (account.role === 'teacher') return Array.isArray(classroom.teacherIds) && classroom.teacherIds.includes(account.id);
  return account.role === 'student' && Boolean(account.batchId) && account.batchId === classroom.batchId;
}
async function canDirectMessage(account: SchoolAccount, peer: SchoolAccount): Promise<boolean> {
  if (!['student', 'teacher'].includes(account.role) || !['student', 'teacher'].includes(peer.role) || account.id === peer.id) return false;
  if (account.role === 'student' && peer.role === 'student') return Boolean(account.batchId) && account.batchId === peer.batchId;
  const teacher = account.role === 'teacher' ? account : peer;
  const student = account.role === 'student' ? account : peer;
  return teacherHasBatchAccess(teacher, student.batchId);
}
async function chatConversationAllowed(account: SchoolAccount, conversation: ChatConversation): Promise<boolean> {
  if (conversation.type === 'direct') return conversation.participantIds.includes(account.id);
  const classroom = conversation.classroomId ? await getClassroomForChat(conversation.classroomId) : null;
  return canAccessChatroom(account, classroom);
}
async function ensureClassroomConversation(room: any): Promise<ChatConversation> {
  const id = 'classroom_' + room.id;
  const existing = await getJson<ChatConversation>(key('conversation', id));
  if (existing) return existing;
  const conversation: ChatConversation = {
    id, type: 'classroom', title: room.name + ' · Group chat', batchId: room.batchId,
    classroomId: room.id, participantIds: [], createdAt: stamp(), updatedAt: stamp(),
  };
  await setJson(key('conversation', id), conversation);
  return conversation;
}
async function getChatMessages(conversationId: string, accountId: string, markRead = true): Promise<ChatMessage[]> {
  const ids = await getSet(key('chat-message-ids', conversationId));
  const rows = await Promise.all(ids.map((id) => getJson<ChatMessage>(key('chat-message', id))));
  const messages = rows.filter((item): item is ChatMessage => Boolean(item)).sort((a, b) => a.createdAt - b.createdAt).slice(-120);
  for (const message of messages) {
    if (markRead && message.senderId !== accountId && !message.readBy.includes(accountId)) {
      message.readBy = [...message.readBy, accountId];
      await setJson(key('chat-message', message.id), message);
    }
  }
  return messages;
}
async function chatContacts(account: SchoolAccount): Promise<SchoolAccount[]> {
  const users = (await getSet('school:students:index'))
    .map((id) => id);
  const accounts = await Promise.all(users.map((id) => getJson<SchoolAccount>('school:user:' + id)));
  const eligible = (accounts.filter((item): item is SchoolAccount => Boolean(item) && !item?.disabled) as SchoolAccount[])
    .filter((peer) => peer.id !== account.id && canDirectRole(account, peer));
  const allowed: SchoolAccount[] = [];
  for (const peer of eligible) if (await canDirectMessage(account, peer)) allowed.push(peer);
  return allowed.sort((a, b) => a.displayName.localeCompare(b.displayName));
}
function canDirectRole(account: SchoolAccount, peer: SchoolAccount): boolean {
  return (account.role === 'student' && ['student', 'teacher'].includes(peer.role))
    || (account.role === 'teacher' && peer.role === 'student');
}

async function getHelperMessages(requestId: string): Promise<HelperMessage[]> {
  const ids = await getSet(key('helper-message-ids', requestId));
  const messages = await Promise.all(ids.map((id) => getJson<HelperMessage>(key('helper-message', id))));
  return messages.filter((message): message is HelperMessage => Boolean(message)).sort((a, b) => a.createdAt - b.createdAt);
}
async function teacherHasBatchAccess(account: SchoolAccount, batchId: string): Promise<boolean> {
  if (account.role === 'admin') return true;
  if (account.role !== 'teacher' || !batchId) return false;
  const ids = await getSet('school:classrooms:index');
  const rooms = await Promise.all(ids.map((id) => getJson<any>('school:classrooms:' + id)));
  return rooms.some((room) => room && room.active !== false && room.batchId === batchId && Array.isArray(room.teacherIds) && room.teacherIds.includes(account.id));
}
async function canAccessHelperRequest(account: SchoolAccount, request: HelperRequest): Promise<boolean> {
  if (account.role === 'admin') return true;
  if (account.role === 'teacher') {
    if (request.assignedTeacherId === account.id) return true;
    return teacherHasBatchAccess(account, request.batchId);
  }
  if (request.studentId === account.id) return true;
  return account.role === 'student' && request.status !== 'closed' && Boolean(account.batchId) && account.batchId === request.batchId;
}

export default async function handler(req: any, res: any) {
  const action = String(req.query?.action || new URL(req.url || '/', 'https://gurilearn.local').searchParams.get('action') || '').toLowerCase();
  res.setHeader('Cache-Control', 'no-store, private');
  try {
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    if (req.method === 'POST') {
      if (!sameOrigin(req)) return res.status(403).json({ error: 'Cross-origin request blocked.' });
      if (!checkBodySize(req, res, 250000) || !isPlainObject(req.body)) {
        if (!res.headersSent) return res.status(400).json({ error: 'Invalid request body.' });
        return;
      }
    }
    if (!await enforceRateLimit(req, res, { scope: 'doubt-desk-ip', limit: 180, windowSeconds: 60 })) return;

    const schoolAccount = await currentSchoolAccount(req);
    const legacyUser = schoolAccount ? null : await currentUser(req);
    const account: SchoolAccount | null = schoolAccount || (
      legacyUser && isNixoraOwner(legacyUser.id)
        ? {
            id: legacyUser.id,
            username: legacyUser.username,
            displayName: legacyUser.displayName,
            role: 'admin',
            batchId: '',
            rollNumber: '',
            passwordHash: '',
            createdAt: legacyUser.createdAt,
            mustChangePassword: false,
            disabled: false,
          }
        : null
    );
    if (!account || account.disabled) return res.status(401).json({ error: 'Please sign in with your verified school account.' });

    if (action === 'teacher-ai-drafts' && req.method === 'GET') {
      const staff = await staffFor(req, res); if (!staff) return;
      const ids = await getSet(idsKey('teacher-ai-drafts', staff.id));
      const rows = await Promise.all(ids.map((id) => getJson<any>(key('teacher-ai-draft', id))));
      return res.status(200).json({ items: rows.filter((item): item is any => Boolean(item)).sort((a, b) => b.updatedAt - a.updatedAt) });
    }

    if (action === 'teacher-ai-save-draft' && req.method === 'POST') {
      const staff = await staffFor(req, res); if (!staff) return;
      const draftId = clean(req.body.draftId, 80);
      const current = draftId ? await getJson<any>(key('teacher-ai-draft', draftId)) : null;
      if (!current || current.ownerId !== staff.id) return res.status(404).json({ error: 'Teaching draft not found.' });
      const title = clean(req.body.title, 140), content = clean(req.body.content, 9000);
      if (!title || !content) return res.status(400).json({ error: 'Draft title and content are required.' });
      const updated = { ...current, title, content, updatedAt: stamp(), status: 'draft' };
      await setJson(key('teacher-ai-draft', draftId), updated);
      return res.status(200).json({ draft: updated });
    }

    if (action === 'teacher-assistant' && req.method === 'POST') {
      const staff = await staffFor(req, res); if (!staff) return;
      if (!await enforceRateLimit(req, res, { scope: 'dd-teacher-ai', identity: staff.id, keyMode: 'identity', limit: 15, windowSeconds: 3600 })) return;
      const mode = ['simple_explanation', 'lesson_summary', 'teaching_notes', 'examples', 'practice_activity', 'common_difficulties', 'classroom_activity', 'simplify', 'chapter_outline'].includes(req.body.mode) ? req.body.mode : 'teaching_notes';
      const subject = clean(req.body.subject, 100), chapter = clean(req.body.chapter, 140), topic = clean(req.body.topic, 180), context = clean(req.body.context, 5000);
      if (!subject || !topic) return res.status(400).json({ error: 'Subject and teaching topic are required.' });
      const modes: Record<string, string> = {
        simple_explanation: 'Explain the concept simply for the specified grade, with a classroom-friendly analogy.',
        lesson_summary: 'Write a structured lesson summary with learning goals, prerequisites and key takeaways.',
        teaching_notes: 'Prepare detailed teacher notes with definitions, concept progression, board explanation sequence and recap.',
        examples: 'Provide worked examples at increasing difficulty and explain the reasoning.',
        practice_activity: 'Create a short classroom practice activity with questions and expected learning outcomes.',
        common_difficulties: 'Identify likely student misconceptions and suggest diagnostic questions and remedies. Do not claim these are actual class analytics.',
        classroom_activity: 'Design an interactive classroom activity with materials, steps, duration and assessment criteria.',
        simplify: 'Rewrite the concept for a student who is struggling, using short sentences and familiar examples.',
        chapter_outline: 'Organise the topic into teachable sub-sections, sequence and recap points.',
      };
      try {
        const output = await groqJson(
          'You are an expert AI teaching assistant for coaching teachers. ' + modes[mode] + ' Be age-appropriate, accurate, classroom-ready and aligned only to the supplied context. Do not invent textbook references. This is a draft for teacher review, never a published lesson. Return JSON only: title (string), draft (string), keyPoints (array of strings), examples (array of strings), activities (array of strings), reviewNotes (array of strings).',
          JSON.stringify({ teacher: staff.displayName, subject, chapter, topic, grade: clean(req.body.grade, 60), language: ['Hindi', 'English', 'Hindi + English'].includes(req.body.language) ? req.body.language : 'English', suppliedContext: context }),
          4200,
        );
        const draft = {
          id: randomUUID(),
          title: clean(output.title || (topic + ' · Teaching draft'), 140),
          content: clean(output.draft, 9000),
          keyPoints: Array.isArray(output.keyPoints) ? output.keyPoints.slice(0, 12).map((x: unknown) => clean(x, 400)) : [],
          examples: Array.isArray(output.examples) ? output.examples.slice(0, 8).map((x: unknown) => clean(x, 600)) : [],
          activities: Array.isArray(output.activities) ? output.activities.slice(0, 8).map((x: unknown) => clean(x, 600)) : [],
          reviewNotes: Array.isArray(output.reviewNotes) ? output.reviewNotes.slice(0, 8).map((x: unknown) => clean(x, 500)) : [],
          mode, subject, chapter, topic, generatedAt: stamp(), updatedAt: stamp(), status: 'draft' as const,
        };
        await setJson(key('teacher-ai-draft', draft.id), { ...draft, ownerId: staff.id });
        await addToSet(idsKey('teacher-ai-drafts', staff.id), draft.id);
        return res.status(200).json({ draft, requiresTeacherReview: true });
      } catch (error) {
        return res.status(503).json({ error: error instanceof Error ? error.message.slice(0, 220) : 'Teacher AI assistant is unavailable.' });
      }
    }

    if (action === 'dashboard' && req.method === 'GET') {
      if (account.role !== 'student') return res.status(403).json({ error: 'Student dashboard only.' });
      const [metrics, plan, doubts, recommendations, notifications, achievements, activities] = await Promise.all([
        practiceMetrics(account.id), planForToday(account.id), readStudentItems<DoubtRecord>('doubts', account.id),
        getJson<any>(key('recommendations', account.id)), notificationList(account.id),
        readAchievements(account.id), readStudentItems<any>('activities', account.id),
      ]);
      const activePlan = plan || null;
      const activeTasks = activePlan?.tasks || [];
      const unread = notifications.filter((item) => !item.readAt).length;
      const recentDoubts = doubts.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5);
      const todayActivity = activities.filter((item) => item.day === todayKey()).length;
      return res.status(200).json({
        student: { id: account.id, name: account.displayName, batchId: account.batchId, className: '' },
        greeting: new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false }),
        metrics: { streak: metrics.streak, openDoubts: doubts.filter((x) => x.status === 'waiting').length, solvedDoubts: metrics.solvedDoubts, tests: metrics.totalTests, accuracy: metrics.overallAccuracy, questions: metrics.totalQuestions, todayTasks: activeTasks.length, completedTasks: activeTasks.filter((t) => t.status === 'completed').length, unreadNotifications: unread, achievements: achievements.length, todayActivity },
        plan: activePlan, recentDoubts, recommendations: Array.isArray(recommendations?.items) ? recommendations.items : [],
        achievements: achievements.sort((a, b) => b.unlockedAt - a.unlockedAt).slice(0, 6),
        weeklyActivity: (await getSet(prefix + 'activity-days:' + account.id)).filter((d) => d >= shiftDay(todayKey(), -6)).sort(),
      });
    }

    if (action === 'doubts' && req.method === 'GET') {
      const student = await studentFor(req, res); if (!student) return;
      const items = await readStudentItems<DoubtRecord>('doubts', student.id);
      return res.status(200).json({ items: items.sort((a, b) => b.updatedAt - a.updatedAt) });
    }

    if (action === 'create-doubt' && req.method === 'POST') {
      const student = await studentFor(req, res); if (!student) return;
      if (!await enforceRateLimit(req, res, { scope: 'dd-ai-doubt', identity: student.id, keyMode: 'identity', limit: 12, windowSeconds: 3600 })) return;
      const subject = clean(req.body.subject, 80), chapter = clean(req.body.chapter, 120), question = clean(req.body.question, 4000);
      const mode = ['simple', 'detailed', 'step_by_step', 'hint', 'find_mistake', 'examples', 'revise'].includes(req.body.mode) ? req.body.mode : 'simple';
      const responseLanguage = ['auto', 'Hindi', 'English'].includes(req.body.responseLanguage) ? req.body.responseLanguage : 'auto';
      if (!subject || question.length < 8) return res.status(400).json({ error: 'Choose a subject and enter a doubt of at least 8 characters.' });
      const at = stamp();
      const doubt: DoubtRecord = { id: randomUUID(), studentId: student.id, subject, chapter, question, mode, responseLanguage, status: 'waiting', messages: [{ id: randomUUID(), role: 'student', text: question, createdAt: at }], createdAt: at, updatedAt: at };
      await setJson(key('doubt', doubt.id), doubt);
      await addToSet(idsKey('doubts', student.id), doubt.id);
      await recordActivity(student.id, 'doubt_asked', { subject, chapter });
      try {
        const modeInstructions: Record<string, string> = {
          simple: 'Use a very simple explanation with familiar words and one small example.',
          detailed: 'Give a detailed explanation with definitions, reasoning and relevant sub-concepts.',
          step_by_step: 'Teach the solution in ordered, numbered steps. Do not skip reasoning.',
          hint: 'Do not reveal the complete answer first. Give one useful hint, then a short nudge toward the next step.',
          find_mistake: 'Treat the student text as an attempted solution. Identify the first incorrect step if one exists, explain why, and show how to correct it.',
          examples: 'Teach the concept through at least two worked examples with different values or contexts.',
          revise: 'Create a short chapter revision guide: key ideas, formulae/definitions, common mistakes and a quick self-check.',
        };
        const batch = student.batchId ? await getJson<any>('school:batches:' + student.batchId) : null;
        const languageInstruction = responseLanguage === 'Hindi' ? 'Respond in Hindi.' : responseLanguage === 'English' ? 'Respond in English.' : 'Use the same language as the student question; support Hindi and English naturally.';
        const answer = await groqJson(
          'You are DoubtDesk, a patient school personal tutor. ' + modeInstructions[mode] + ' ' + languageInstruction + ' Use the student grade as context only when available. Explain accurate concepts, define symbols, do not invent syllabus content, and guide understanding rather than copying answers. Return JSON only: answer (string), steps (array of strings), keyConcepts (array of strings), followUpQuestions (array of strings).',
          'Student class: ' + (batch?.className || 'not specified') + '. Subject: ' + subject + '. Chapter: ' + chapter + '. Learning mode: ' + mode + '. Student doubt: ' + question,
          3000,
        );
        const aiMessage: DoubtMessage = {
          id: randomUUID(),
          role: 'assistant',
          text: clean(answer.answer, 3500) || 'Let us work through this concept one step at a time.',
          steps: Array.isArray(answer.steps) ? answer.steps.slice(0, 8).map((x: unknown) => clean(x, 500)).filter(Boolean) : [],
          keyConcepts: Array.isArray(answer.keyConcepts) ? answer.keyConcepts.slice(0, 8).map((x: unknown) => clean(x, 100)).filter(Boolean) : [],
          followUpQuestions: Array.isArray(answer.followUpQuestions) ? answer.followUpQuestions.slice(0, 5).map((x: unknown) => clean(x, 180)).filter(Boolean) : [],
          createdAt: stamp(),
        };
        doubt.messages.push(aiMessage); doubt.status = 'answered'; delete doubt.aiError; doubt.updatedAt = stamp();
        await setJson(key('doubt', doubt.id), doubt);
        await pushNotification(student.id, 'Your doubt has been answered', subject + ': ' + question.slice(0, 100), 'doubt');
        await evaluateAchievements(student.id);
        return res.status(201).json({ doubt, ai: { keyConcepts: aiMessage.keyConcepts, followUpQuestions: aiMessage.followUpQuestions } });
      } catch (error) {
        console.error('DoubtDesk doubt solver failed', error);
        doubt.status = 'waiting'; doubt.aiError = error instanceof Error ? error.message.slice(0, 180) : 'AI could not answer this doubt yet.'; doubt.updatedAt = stamp();
        await setJson(key('doubt', doubt.id), doubt);
        return res.status(202).json({ doubt, warning: doubt.aiError });
      }
    }

    if (action === 'reply-doubt' && req.method === 'POST') {
      const student = await studentFor(req, res); if (!student) return;
      if (!await enforceRateLimit(req, res, { scope: 'dd-ai-follow-up', identity: student.id, keyMode: 'identity', limit: 30, windowSeconds: 3600 })) return;
      const doubtId = clean(req.body.doubtId, 80), text = clean(req.body.text, 2500);
      const doubt = await getJson<DoubtRecord>(key('doubt', doubtId));
      if (!doubt || doubt.studentId !== student.id) return res.status(404).json({ error: 'Doubt not found.' });
      if (!text) return res.status(400).json({ error: 'Enter a follow-up message.' });
      doubt.messages.push({ id: randomUUID(), role: 'student', text, createdAt: stamp() });
      doubt.updatedAt = stamp(); doubt.status = 'waiting';
      await setJson(key('doubt', doubt.id), doubt);
      try {
        const answer = await groqJson(
          'You are DoubtDesk, a patient school tutor continuing an existing lesson. Answer the latest student message in context. Teach understanding, do not just paste a final answer. Return JSON only with answer (string), steps (array of strings), keyConcepts (array of strings), and followUpQuestions (array of strings).',
          JSON.stringify({ subject: doubt.subject, chapter: doubt.chapter, conversation: doubt.messages.slice(-12).map((m) => ({ role: m.role, text: m.text })) }),
          2600,
        );
        doubt.messages.push({
          id: randomUUID(),
          role: 'assistant',
          text: clean(answer.answer, 3000) || 'Let us break it down into smaller steps.',
          steps: Array.isArray(answer.steps) ? answer.steps.slice(0, 8).map((x: unknown) => clean(x, 450)).filter(Boolean) : [],
          keyConcepts: Array.isArray(answer.keyConcepts) ? answer.keyConcepts.slice(0, 8).map((x: unknown) => clean(x, 100)).filter(Boolean) : [],
          followUpQuestions: Array.isArray(answer.followUpQuestions) ? answer.followUpQuestions.slice(0, 5).map((x: unknown) => clean(x, 180)).filter(Boolean) : [],
          createdAt: stamp(),
        });
        delete doubt.aiError;
        doubt.status = 'answered'; doubt.updatedAt = stamp();
        await setJson(key('doubt', doubt.id), doubt);
        await pushNotification(student.id, 'Doubt follow-up answered', doubt.subject + ': your tutor replied.', 'doubt');
        await evaluateAchievements(student.id);
        return res.status(200).json({ doubt });
      } catch (error) {
        doubt.aiError = error instanceof Error ? error.message.slice(0, 180) : 'AI reply is temporarily unavailable.';
        await setJson(key('doubt', doubt.id), doubt);
        return res.status(202).json({ doubt, warning: doubt.aiError });
      }
    }

    if (action === 'study-plan' && req.method === 'GET') {
      const student = await studentFor(req, res); if (!student) return;
      const plans = await readStudentItems<StudyPlan>('plans', student.id);
      return res.status(200).json({ items: plans.sort((a, b) => b.createdAt - a.createdAt).slice(0, 14), today: plans.filter((p) => p.date === todayKey()).sort((a, b) => b.createdAt - a.createdAt)[0] || null });
    }

    if (action === 'generate-study-plan' && req.method === 'POST') {
      const student = await studentFor(req, res); if (!student) return;
      if (!await enforceRateLimit(req, res, { scope: 'dd-ai-plan', identity: student.id, keyMode: 'identity', limit: 10, windowSeconds: 3600 })) return;
      const availableMinutes = Math.max(20, Math.min(480, Math.floor(Number(req.body.availableMinutes) || 120)));
      const requestedSubjects = Array.isArray(req.body.subjects) ? req.body.subjects.map((x: unknown) => clean(x, 80)).filter(Boolean).slice(0, 6) : [];
      const metrics = await practiceMetrics(student.id);
      const weakTopics = metrics.topics.filter((topic) => topic.attempted >= 3 && topic.accuracy < 70).slice(0, 5);
      let generatedBy: 'AI' | 'Smart rules' = 'AI';
      let tasks: PlanTask[] = [];
      let title = 'Your personalised study plan';
      try {
        const ai = await groqJson(
          'You are an evidence-based learning planner. Create a balanced daily plan for a school student. Prioritise weak topics supported by performance data; include revision, practice and breaks. Task minutes must be integers 10-60. Return JSON only: title and tasks array with subject, topic, title, durationMinutes, taskType, priority. Do not exceed the available minutes.',
          JSON.stringify({ studentName: student.displayName, availableMinutes, requestedSubjects, weakTopics, recentSubjectPerformance: metrics.subjects }),
          2600,
        );
        title = clean(ai.title || title, 100);
        const maxTasks = Array.isArray(ai.tasks) ? ai.tasks.slice(0, 10) : [];
        tasks = maxTasks.map((task: any) => ({
          id: randomUUID(), subject: clean(task.subject || 'General', 80), topic: clean(task.topic || '', 120),
          title: clean(task.title || 'Study session', 140),
          durationMinutes: Math.max(10, Math.min(60, Math.floor(Number(task.durationMinutes) || 20))),
          taskType: clean(task.taskType || 'study', 30),
          priority: ['high', 'medium', 'low'].includes(task.priority) ? task.priority : 'medium', status: 'pending',
        }));
        let remaining = availableMinutes;
        tasks = tasks.map((task) => { const durationMinutes = Math.min(task.durationMinutes, Math.max(0, remaining)); remaining -= durationMinutes; return { ...task, durationMinutes }; }).filter((task) => task.durationMinutes >= 10);
        if (!tasks.length) throw new Error('AI did not return a usable daily plan.');
      } catch (error) {
        generatedBy = 'Smart rules';
        const fallback = buildFallbackPlan(requestedSubjects, weakTopics, availableMinutes);
        title = fallback.title; tasks = fallback.tasks;
        console.warn('DoubtDesk planner used fallback:', error instanceof Error ? error.message : 'AI unavailable');
      }
      const plan: StudyPlan = { id: randomUUID(), studentId: student.id, date: todayKey(), title, availableMinutes, generatedBy, tasks, createdAt: stamp(), updatedAt: stamp() };
      await setJson(key('plan', plan.id), plan); await addToSet(idsKey('plans', student.id), plan.id);
      return res.status(201).json({ plan });
    }

    if (action === 'complete-study-task' && req.method === 'POST') {
      const student = await studentFor(req, res); if (!student) return;
      const planId = clean(req.body.planId, 80), taskId = clean(req.body.taskId, 80);
      const plan = await getJson<StudyPlan>(key('plan', planId));
      if (!plan || plan.studentId !== student.id) return res.status(404).json({ error: 'Study plan not found.' });
      const task = plan.tasks.find((item) => item.id === taskId);
      if (!task) return res.status(404).json({ error: 'Study task not found.' });
      task.status = ['pending', 'in_progress', 'completed'].includes(req.body.status) ? req.body.status : 'completed';
      plan.updatedAt = stamp();
      await setJson(key('plan', plan.id), plan);
      if (task.status === 'completed') {
        await recordActivity(student.id, 'study_task_completed', { subject: task.subject, topic: task.topic, durationMinutes: task.durationMinutes });
        await pushNotification(student.id, 'Study task completed', task.title + ' has been marked complete.', 'study');
        await evaluateAchievements(student.id);
      }
      return res.status(200).json({ plan });
    }

    if (action === 'generate-practice' && req.method === 'POST') {
      const student = await studentFor(req, res); if (!student) return;
      if (!await enforceRateLimit(req, res, { scope: 'dd-ai-practice', identity: student.id, keyMode: 'identity', limit: 12, windowSeconds: 3600 })) return;
      const subject = clean(req.body.subject, 80), chapter = clean(req.body.chapter, 120);
      const difficulty = ['easy', 'medium', 'hard', 'mixed'].includes(req.body.difficulty) ? req.body.difficulty : 'mixed';
      const questionCount = Math.max(5, Math.min(20, Math.floor(Number(req.body.questionCount) || 10)));
      if (!subject || !chapter) return res.status(400).json({ error: 'Choose a subject and chapter.' });
      const ai = await groqJson(
        'You are an expert school question setter. Generate accurate, age-appropriate MCQs. Each question must have exactly four distinct options and a verified zero-based correctIndex. Include a clear short explanation. Avoid ambiguous wording. Return JSON only with title and questions array of prompt, options, correctIndex, explanation, difficulty.',
        JSON.stringify({ subject, chapter, difficulty, questionCount }),
        6500,
      );
      if (!Array.isArray(ai.questions) || ai.questions.length !== questionCount) return res.status(502).json({ error: 'AI returned an incorrect question count. Please try again.' });
      const questions: PracticeQuestion[] = ai.questions.map((raw: any) => {
        const options = Array.isArray(raw.options) ? raw.options.slice(0, 4).map((x: unknown) => clean(x, 300)) : [];
        const correctIndex = Number(raw.correctIndex);
        if (!clean(raw.prompt, 2000) || options.length !== 4 || options.some((x: string) => !x) || new Set(options).size !== 4 || !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
          throw new Error('AI generated an invalid MCQ or answer key. Please generate the test again.');
        }
        return { id: randomUUID(), prompt: clean(raw.prompt, 2000), options, correctIndex, explanation: clean(raw.explanation, 1200), difficulty: clean(raw.difficulty || difficulty, 20) };
      });
      const test: PracticeTest = { id: randomUUID(), studentId: student.id, subject, chapter, difficulty, title: clean(ai.title || (subject + ' · ' + chapter), 120), questions, createdAt: stamp() };
      await setJson(key('practice-test', test.id), test); await addToSet(idsKey('practice-tests', student.id), test.id);
      return res.status(201).json({ test: { ...test, questions: test.questions.map(({ correctIndex, explanation, ...q }) => q) } });
    }

    if (action === 'practice-tests' && req.method === 'GET') {
      const student = await studentFor(req, res); if (!student) return;
      const [tests, attempts] = await Promise.all([
        readStudentItems<PracticeTest>('practice-tests', student.id), readStudentItems<PracticeAttempt>('practice-attempts', student.id),
      ]);
      const latest = new Map<string, PracticeAttempt>();
      for (const attempt of attempts.sort((a, b) => b.createdAt - a.createdAt)) if (!latest.has(attempt.testId)) latest.set(attempt.testId, attempt);
      return res.status(200).json({ items: tests.sort((a, b) => b.createdAt - a.createdAt).slice(0, 30).map((test) => ({
        ...test, questions: test.questions.map(({ correctIndex, explanation, ...q }) => q), latestAttempt: latest.get(test.id) || null,
      })) });
    }

    if (action === 'submit-practice' && req.method === 'POST') {
      const student = await studentFor(req, res); if (!student) return;
      const testId = clean(req.body.testId, 80), rawAnswers = isPlainObject(req.body.answers) ? req.body.answers : {};
      const test = await getJson<PracticeTest>(key('practice-test', testId));
      if (!test || test.studentId !== student.id) return res.status(404).json({ error: 'Practice test not found.' });
      const answers: Record<string, number> = {};
      let correct = 0, attempted = 0;
      const review = test.questions.map((question) => {
        const selection = Number(rawAnswers[question.id]);
        const valid = Object.prototype.hasOwnProperty.call(rawAnswers, question.id) && Number.isInteger(selection) && selection >= 0 && selection < question.options.length;
        if (valid) { attempted += 1; answers[question.id] = selection; }
        const isCorrect = valid && selection === question.correctIndex;
        if (isCorrect) correct += 1;
        return { questionId: question.id, prompt: question.prompt, selectedIndex: valid ? selection : null, correctIndex: question.correctIndex, correct: isCorrect, explanation: question.explanation, options: question.options };
      });
      const total = test.questions.length;
      const attempt: PracticeAttempt = { id: randomUUID(), studentId: student.id, testId: test.id, subject: test.subject, chapter: test.chapter, answers, score: correct, correct, attempted, total, percentage: Math.round((correct / total) * 100), createdAt: stamp() };
      await setJson(key('practice-attempt', attempt.id), attempt); await addToSet(idsKey('practice-attempts', student.id), attempt.id);
      await recordActivity(student.id, 'practice_test_submitted', { subject: test.subject, chapter: test.chapter, correct, total });
      await pushNotification(student.id, 'Practice test graded', test.title + ': ' + correct + '/' + total + ' correct.', 'practice');
      await evaluateAchievements(student.id);
      return res.status(201).json({ attempt, review });
    }

    if (action === 'analytics' && req.method === 'GET') {
      const student = await studentFor(req, res); if (!student) return;
      const metrics = await practiceMetrics(student.id);
      const activities = await readStudentItems<any>('activities', student.id);
      const activityByDay = new Map<string, number>();
      for (const item of activities) activityByDay.set(item.day, (activityByDay.get(item.day) || 0) + 1);
      const weekly = Array.from({ length: 7 }, (_, i) => {
        const day = shiftDay(todayKey(), i - 6);
        return { day, count: activityByDay.get(day) || 0 };
      });
      return res.status(200).json({ ...metrics, weekly });
    }

    if (action === 'recommendations' && req.method === 'GET') {
      const student = await studentFor(req, res); if (!student) return;
      const value = await getJson<any>(key('recommendations', student.id));
      if (value?.items?.length) return res.status(200).json(value);
      const metrics = await practiceMetrics(student.id);
      const items = metrics.topics.filter((x) => x.attempted >= 3 && x.accuracy < 75).slice(0, 4).map((x) => ({
        id: randomUUID(), title: 'Practise ' + x.topic, body: x.subject + ' accuracy is ' + x.accuracy + '%. Try a short focused revision set.', subject: x.subject, topic: x.topic, action: 'practice', createdAt: stamp(),
      }));
      if (!items.length) items.push({ id: randomUUID(), title: 'Build your learning baseline', body: 'Complete a short practice set so DoubtDesk can identify your strong and weak topics.', subject: 'Mathematics', topic: 'Core concepts', action: 'practice', createdAt: stamp() });
      const output = { items };
      await setJson(key('recommendations', student.id), output);
      return res.status(200).json(output);
    }

    if (action === 'generate-recommendations' && req.method === 'POST') {
      const student = await studentFor(req, res); if (!student) return;
      if (!await enforceRateLimit(req, res, { scope: 'dd-ai-recommendations', identity: student.id, keyMode: 'identity', limit: 8, windowSeconds: 3600 })) return;
      const metrics = await practiceMetrics(student.id);
      let items: any[] = [];
      try {
        const ai = await groqJson(
          'You are a careful learning coach. Recommend specific next learning actions based on verified performance evidence. Do not diagnose from fewer than 3 attempts. Return JSON only with recommendations array containing title, body, subject, topic, action.',
          JSON.stringify({ subjects: metrics.subjects, topics: metrics.topics, totalTests: metrics.totalTests, solvedDoubts: metrics.solvedDoubts }),
          2300,
        );
        items = (Array.isArray(ai.recommendations) ? ai.recommendations : []).slice(0, 5).map((item: any) => ({
          id: randomUUID(), title: clean(item.title, 100), body: clean(item.body, 300), subject: clean(item.subject, 80), topic: clean(item.topic, 120),
          action: ['practice', 'revise', 'doubt'].includes(item.action) ? item.action : 'practice', createdAt: stamp(),
        })).filter((item: any) => item.title && item.body);
      } catch (error) {
        console.warn('DoubtDesk recommendations fallback:', error instanceof Error ? error.message : 'AI unavailable');
      }
      if (!items.length) {
        items = metrics.topics.filter((x) => x.attempted >= 2 && x.accuracy < 75).slice(0, 4).map((x) => ({
          id: randomUUID(), title: 'Improve ' + x.topic, body: x.subject + ' accuracy is ' + x.accuracy + '%. Revise this topic and try a fresh practice set.', subject: x.subject, topic: x.topic, action: 'practice', createdAt: stamp(),
        }));
      }
      if (!items.length) items = [{ id: randomUUID(), title: 'Start with a baseline test', body: 'Take a short practice test to unlock evidence-based recommendations.', subject: 'Mathematics', topic: 'Core concepts', action: 'practice', createdAt: stamp() }];
      await setJson(key('recommendations', student.id), { items, updatedAt: stamp() });
      return res.status(200).json({ items, generatedBy: 'AI or smart rules' });
    }

    if (action === 'record-activity' && req.method === 'POST') {
      const student = await studentFor(req, res); if (!student) return;
      const type = clean(req.body.type, 40);
      if (!['chapter_completed', 'lesson_completed', 'focus_session_completed'].includes(type)) return res.status(400).json({ error: 'This activity type is not eligible for a learning streak.' });
      await recordActivity(student.id, type, { label: clean(req.body.label, 120) });
      await evaluateAchievements(student.id);
      return res.status(200).json({ ok: true, streak: (await getStreak(student.id)).current });
    }

    if (action === 'achievements' && req.method === 'GET') {
      const student = await studentFor(req, res); if (!student) return;
      const unlocked = await readAchievements(student.id);
      const definitions = [
        { id: 'first_doubt', title: 'Curious Mind', description: 'Ask your first learning doubt.', icon: 'message-circle-question', threshold: '1 doubt' },
        { id: 'quick_learner', title: 'Quick Learner', description: 'Complete 10 practice tests.', icon: 'zap', threshold: '10 tests' },
        { id: 'math_master', title: 'Math Master', description: 'Reach at least 90% across 10 Mathematics questions.', icon: 'calculator', threshold: '90% accuracy' },
        { id: 'consistent_learner', title: 'Consistent Learner', description: 'Maintain a 7-day learning streak.', icon: 'flame', threshold: '7 days' },
        { id: 'knowledge_champion', title: 'Knowledge Champion', description: 'Attempt 100 practice questions.', icon: 'trophy', threshold: '100 questions' },
        { id: 'helpful_student', title: 'Helpful Student', description: 'Receive 20 helpful votes on your peer answers.', icon: 'heart-handshake', threshold: '20 helpful votes' },
        { id: 'doubt_solver', title: 'Doubt Solver', description: 'Get five doubts solved.', icon: 'lightbulb', threshold: '5 solved doubts' },
      ];
      const byId = new Map(unlocked.map((item) => [item.id, item]));
      return res.status(200).json({ items: definitions.map((item) => ({ ...item, unlockedAt: byId.get(item.id)?.unlockedAt || null })) });
    }

    if (action === 'notifications' && req.method === 'GET') {
      const student = await studentFor(req, res); if (!student) return;
      return res.status(200).json({ items: await notificationList(student.id) });
    }

    if (action === 'mark-notifications-read' && req.method === 'POST') {
      const student = await studentFor(req, res); if (!student) return;
      const ids = Array.isArray(req.body.ids) ? req.body.ids.map((x: unknown) => clean(x, 80)).slice(0, 50) : [];
      const owned = new Set(await getSet(idsKey('notifications', student.id)));
      for (const id of ids) if (owned.has(id)) {
        const item = await getJson<NotificationRecord>(key('notification', id));
        if (item && item.studentId === student.id && !item.readAt) await setJson(key('notification', id), { ...item, readAt: stamp() });
      }
      return res.status(200).json({ ok: true });
    }

    if (action === 'push-key' && req.method === 'GET') {
      const student = await studentFor(req, res); if (!student) return;
      const publicKey = process.env.VAPID_PUBLIC_KEY || '';
      if (!publicKey) return res.status(503).json({ error: 'Browser push notifications are not configured on this deployment.' });
      return res.status(200).json({ publicKey });
    }

    if (action === 'save-push-subscription' && req.method === 'POST') {
      const student = await studentFor(req, res); if (!student) return;
      const raw = req.body.subscription || {};
      const endpoint = clean(raw.endpoint, 2048);
      const p256dh = clean(raw.keys?.p256dh, 256);
      const auth = clean(raw.keys?.auth, 128);
      let parsedEndpoint: URL;
      try { parsedEndpoint = new URL(endpoint); } catch { return res.status(400).json({ error: 'Invalid browser push endpoint.' }); }
      if (parsedEndpoint.protocol !== 'https:' || !p256dh || !auth) return res.status(400).json({ error: 'Invalid browser push subscription.' });
      const subscription: PushSubscriptionRecord = {
        endpoint,
        expirationTime: typeof raw.expirationTime === 'number' ? raw.expirationTime : null,
        keys: { p256dh, auth },
        preferences: { vibration: req.body.vibration !== false },
      };
      await savePushSubscription(student.id, subscription);
      return res.status(200).json({ subscribed: true });
    }

    if (action === 'remove-push-subscription' && req.method === 'POST') {
      const student = await studentFor(req, res); if (!student) return;
      const endpoint = clean(req.body.endpoint, 2048);
      if (!endpoint) return res.status(400).json({ error: 'Push endpoint is required.' });
      await removePushSubscription(student.id, endpoint);
      return res.status(200).json({ unsubscribed: true });
    }

    if (action === 'preferences' && req.method === 'GET') {
      const student = await studentFor(req, res); if (!student) return;
      const preferences = await getJson<StudentPreferences>(key('preferences', student.id));
      return res.status(200).json({ preferences: preferences || { inAppNotifications: true, studyReminders: true, achievementAlerts: true } });
    }

    if (action === 'save-preferences' && req.method === 'POST') {
      const student = await studentFor(req, res); if (!student) return;
      const preferences: StudentPreferences = {
        inAppNotifications: req.body.inAppNotifications !== false,
        studyReminders: req.body.studyReminders !== false,
        achievementAlerts: req.body.achievementAlerts !== false,
      };
      await setJson(key('preferences', student.id), preferences);
      return res.status(200).json({ preferences });
    }

    if (action === 'institute-feed' && req.method === 'GET') {
      const account = await currentSchoolAccount(req);
      if (!account || account.disabled) return res.status(401).json({ error: 'Please sign in with your school account.' });
      const [announcementIds, sessionIds, classroomIds] = await Promise.all([
        getSet(prefix + 'announcements:index'), getSet(prefix + 'sessions:index'),
        getSet('school:classrooms:index'),
      ]);
      const [announcementsRaw, sessionsRaw, classroomsRaw] = await Promise.all([
        Promise.all(announcementIds.map((id) => getJson<InstituteAnnouncement>(key('announcement', id)))),
        Promise.all(sessionIds.map((id) => getJson<ClassSession>(key('session', id)))),
        Promise.all(classroomIds.map((id) => getJson<any>('school:classrooms:' + id))),
      ]);
      const classrooms = classroomsRaw.filter((room): room is any => Boolean(room));
      const allowedClassroomIds = new Set(classrooms.filter((room) => {
        if (account.role === 'admin') return true;
        if (account.role === 'teacher') return room.active !== false && room.teacherIds?.includes(account.id);
        return room.active !== false && room.batchId === account.batchId;
      }).map((room) => room.id));
      const announcements = announcementsRaw.filter((item): item is InstituteAnnouncement => item !== null).filter((item) => item.active).filter((item) =>
        account.role === 'admin' ||
        (item.scope === 'institute') ||
        (item.scope === 'batch' && Boolean(account.batchId) && item.batchId === account.batchId) ||
        (item.scope === 'classroom' && allowedClassroomIds.has(item.classroomId))
      ).sort((a, b) => b.createdAt - a.createdAt).slice(0, 100);
      const sessions = sessionsRaw.filter((item): item is ClassSession => item !== null).filter((item) => item.active).filter((item) =>
        account.role === 'admin' || allowedClassroomIds.has(item.classroomId)
      ).sort((a, b) => a.startsAt - b.startsAt).slice(0, 100);
      const roomMap = new Map(classrooms.map((room) => [room.id, room]));
      return res.status(200).json({
        announcements,
        sessions: sessions.map((session) => ({ ...session, classroomName: roomMap.get(session.classroomId)?.name || 'Classroom' })),
        classrooms: classrooms.filter((room) => allowedClassroomIds.has(room.id)).map((room) => ({ id: room.id, name: room.name, subject: room.subject, batchId: room.batchId })),
      });
    }

    if (action === 'create-announcement' && req.method === 'POST') {
      const staff = await staffFor(req, res); if (!staff) return;
      const scope = ['institute', 'batch', 'classroom'].includes(req.body.scope) ? req.body.scope : 'classroom';
      const classroomId = clean(req.body.classroomId, 80), batchId = clean(req.body.batchId, 80);
      const title = clean(req.body.title, 140), body = clean(req.body.body, 3000);
      if (!title || body.length < 5) return res.status(400).json({ error: 'Announcement title and message are required.' });
      if (scope === 'institute' && staff.role !== 'admin') return res.status(403).json({ error: 'Only the institute admin can post institute-wide announcements.' });
      let resolvedBatchId = batchId;
      if (scope === 'classroom') {
        const classroom = classroomId ? await getClassroomForChat(classroomId) : null;
        if (!classroom || !await canAccessChatroom(account, classroom)) return res.status(404).json({ error: 'Classroom not found or access denied.' });
        resolvedBatchId = classroom.batchId;
      } else if (scope === 'batch') {
        if (staff.role === 'teacher' && !await teacherHasBatchAccess(account, batchId)) return res.status(403).json({ error: 'You can only announce to batches in your assigned classrooms.' });
        if (!batchId) return res.status(400).json({ error: 'Choose a target batch.' });
      }
      const announcement: InstituteAnnouncement = {
        id: randomUUID(), title, body, scope, batchId: resolvedBatchId, classroomId,
        createdBy: staff.id, createdByName: staff.displayName, createdAt: stamp(), active: true,
      };
      await setJson(key('announcement', announcement.id), announcement);
      await addToSet(prefix + 'announcements:index', announcement.id);
      let recipients: string[] = [];
      if (scope === 'institute') recipients = await getSet('school:students:index');
      else {
        const batch = await getJson<any>('school:batches:' + resolvedBatchId);
        recipients = batch?.studentIds || [];
      }
      for (const id of recipients) await pushNotification(id, 'New institute announcement', title, 'announcement');
      return res.status(201).json({ announcement });
    }

    if (action === 'create-class-session' && req.method === 'POST') {
      const staff = await staffFor(req, res); if (!staff) return;
      const classroomId = clean(req.body.classroomId, 80);
      const classroom = classroomId ? await getClassroomForChat(classroomId) : null;
      if (!classroom || !await canAccessChatroom(account, classroom)) return res.status(404).json({ error: 'Classroom not found or access denied.' });
      if (account.role === 'teacher' && !classroom.teacherIds.includes(account.id)) return res.status(403).json({ error: 'You can schedule only your assigned classroom.' });
      const title = clean(req.body.title, 120), description = clean(req.body.description, 800);
      const startsAt = Number(req.body.startsAt), endsAt = Number(req.body.endsAt);
      const meetingUrl = req.body.meetingUrl ? clean(req.body.meetingUrl, 2048) : '';
      if (!title || !Number.isFinite(startsAt) || !Number.isFinite(endsAt) || startsAt < stamp() - 60000 || endsAt <= startsAt || endsAt - startsAt > 8 * 60 * 60 * 1000) {
        return res.status(400).json({ error: 'Enter a session title and valid start/end times.' });
      }
      if (meetingUrl && !safeWebUrl(meetingUrl)) return res.status(400).json({ error: 'Meeting link must use HTTPS.' });
      const session: ClassSession = {
        id: randomUUID(), title, subject: classroom.subject, description, classroomId,
        batchId: classroom.batchId, startsAt, endsAt, meetingUrl, createdBy: staff.id,
        createdByName: staff.displayName, createdAt: stamp(), active: true,
      };
      await setJson(key('session', session.id), session);
      await addToSet(prefix + 'sessions:index', session.id);
      const batch = await getJson<any>('school:batches:' + classroom.batchId);
      for (const id of batch?.studentIds || []) await pushNotification(id, 'Upcoming class scheduled', title + ' · ' + new Date(startsAt).toLocaleString('en-IN'), 'class');
      return res.status(201).json({ session });
    }

    if (action === 'chat-contacts' && req.method === 'GET') {
      if (!['student', 'teacher', 'admin'].includes(account.role)) return res.status(403).json({ error: 'Messaging is not available for this account.' });
      const contacts = await chatContacts(account);
      return res.status(200).json({ items: contacts.map((item) => ({ id: item.id, displayName: item.displayName, username: item.username, role: item.role, batchId: item.batchId })) });
    }

    if (action === 'chat-list' && req.method === 'GET') {
      if (!['student', 'teacher', 'admin'].includes(account.role)) return res.status(403).json({ error: 'Messaging is not available for this account.' });
      const directIds = await getSet(idsKey('conversations', account.id));
      const directRows = await Promise.all(directIds.map((id) => getJson<ChatConversation>(key('conversation', id))));
      const direct = directRows.filter((item): item is ChatConversation => Boolean(item) && item!.type === 'direct' && item!.participantIds.includes(account.id));
      const classroomIds = await getSet('school:classrooms:index');
      const classroomRows = await Promise.all(classroomIds.map((id) => getClassroomForChat(id)));
      const groupRooms = classroomRows.filter((room): room is NonNullable<typeof room> => Boolean(room));
      const groups: ChatConversation[] = [];
      for (const room of groupRooms) {
        if (await canAccessChatroom(account, room)) groups.push(await ensureClassroomConversation(room));
      }
      const all = [...direct, ...groups];
      const items = await Promise.all(all.map(async (conversation) => {
        const messages = await getChatMessages(conversation.id, account.id, false);
        const unreadCount = messages.filter((message) => message.senderId !== account.id && !message.readBy.includes(account.id)).length;
        let title = conversation.title;
        if (conversation.type === 'direct') {
          const peerId = conversation.participantIds.find((id) => id !== account.id);
          const peer = peerId ? await getJson<SchoolAccount>('school:user:' + peerId) : null;
          title = peer?.displayName || 'Former member';
        }
        return { ...conversation, title, unreadCount, lastMessage: messages[messages.length - 1]?.text || conversation.lastMessage || '', lastMessageAt: messages[messages.length - 1]?.createdAt || conversation.lastMessageAt || conversation.updatedAt };
      }));
      return res.status(200).json({ items: items.sort((a, b) => b.lastMessageAt - a.lastMessageAt) });
    }

    if (action === 'start-direct-chat' && req.method === 'POST') {
      if (!['student', 'teacher'].includes(account.role)) return res.status(403).json({ error: 'Messaging is not available for this account.' });
      if (!await enforceRateLimit(req, res, { scope: 'dd-chat-start', identity: account.id, keyMode: 'identity', limit: 40, windowSeconds: 3600 })) return;
      const peerId = clean(req.body.peerId, 80);
      const peer = peerId ? await getJson<SchoolAccount>('school:user:' + peerId) : null;
      if (!peer || peer.disabled || !await canDirectMessage(account, peer)) return res.status(404).json({ error: 'This student or teacher is not available for a direct conversation.' });
      const participants = [account.id, peer.id].sort();
      const existingIds = await getSet(idsKey('conversations', account.id));
      for (const id of existingIds) {
        const existing = await getJson<ChatConversation>(key('conversation', id));
        if (existing?.type === 'direct' && existing.participantIds.slice().sort().join(':') === participants.join(':')) return res.status(200).json({ conversation: existing });
      }
      const conversation: ChatConversation = {
        id: randomUUID(), type: 'direct', title: peer.displayName,
        batchId: account.role === 'student' ? account.batchId : peer.batchId,
        participantIds: participants, createdAt: stamp(), updatedAt: stamp(),
      };
      await setJson(key('conversation', conversation.id), conversation);
      for (const participantId of participants) await addToSet(idsKey('conversations', participantId), conversation.id);
      return res.status(201).json({ conversation });
    }

    if (action === 'start-classroom-chat' && req.method === 'POST') {
      if (!['student', 'teacher', 'admin'].includes(account.role)) return res.status(403).json({ error: 'Classroom chat is not available for this account.' });
      const classroomId = clean(req.body.classroomId, 80);
      const classroom = classroomId ? await getClassroomForChat(classroomId) : null;
      if (!classroom || !await canAccessChatroom(account, classroom)) return res.status(404).json({ error: 'Classroom not found or access denied.' });
      const conversation = await ensureClassroomConversation(classroom);
      return res.status(200).json({ conversation });
    }

    if (action === 'chat-messages' && req.method === 'GET') {
      const conversationId = clean(req.query.conversationId, 100);
      const conversation = conversationId ? await getJson<ChatConversation>(key('conversation', conversationId)) : null;
      if (!conversation || !await chatConversationAllowed(account, conversation)) return res.status(404).json({ error: 'Conversation not found or access denied.' });
      return res.status(200).json({ conversation, messages: await getChatMessages(conversation.id, account.id) });
    }

    if (action === 'send-chat-message' && req.method === 'POST') {
      if (!['student', 'teacher', 'admin'].includes(account.role)) return res.status(403).json({ error: 'Messaging is not available for this account.' });
      if (!await enforceRateLimit(req, res, { scope: 'dd-chat-send', identity: account.id, keyMode: 'identity', limit: 90, windowSeconds: 60 })) return;
      const conversationId = clean(req.body.conversationId, 100);
      const text = clean(req.body.text, 4000);
      const conversation = conversationId ? await getJson<ChatConversation>(key('conversation', conversationId)) : null;
      if (!conversation || !await chatConversationAllowed(account, conversation)) return res.status(404).json({ error: 'Conversation not found or access denied.' });
      if (!text) return res.status(400).json({ error: 'Enter a message before sending.' });
      const message: ChatMessage = { id: randomUUID(), conversationId, senderId: account.id, senderName: account.displayName, senderRole: account.role, text, readBy: [account.id], createdAt: stamp() };
      await setJson(key('chat-message', message.id), message);
      await addToSet(key('chat-message-ids', conversation.id), message.id);
      conversation.lastMessage = text.slice(0, 160);
      conversation.lastMessageAt = message.createdAt;
      conversation.lastSenderId = account.id;
      conversation.updatedAt = message.createdAt;
      await setJson(key('conversation', conversation.id), conversation);
      const recipients = new Set<string>();
      if (conversation.type === 'direct') {
        conversation.participantIds.filter((id) => id !== account.id).forEach((id) => recipients.add(id));
      } else {
        const classroom = conversation.classroomId ? await getClassroomForChat(conversation.classroomId) : null;
        if (classroom) {
          const accountIds = await getSet('school:students:index');
          for (const id of accountIds) {
            if (id === account.id) continue;
            const peer = await getJson<SchoolAccount>('school:user:' + id);
            if (peer && !peer.disabled && await canAccessChatroom(peer, classroom)) recipients.add(peer.id);
          }
        }
      }
      for (const recipientId of recipients) {
        await pushNotification(recipientId, 'New message from ' + account.displayName, text.slice(0, 180), 'message');
      }
      return res.status(201).json({ message, conversation });
    }

    if (action === 'helper-requests' && req.method === 'GET') {
      if (!['student', 'teacher', 'admin'].includes(account.role)) return res.status(403).json({ error: 'Access denied.' });
      const ids = await getSet(prefix + 'helper-requests:index');
      const all = (await Promise.all(ids.map((id) => getJson<HelperRequest>(key('helper-request', id))))).filter((x): x is HelperRequest => Boolean(x));
      const access = await Promise.all(all.map(async (item) => ({ item, allowed: await canAccessHelperRequest(account, item) })));
      const items = access.filter((row) => row.allowed).map((row) => row.item);
      return res.status(200).json({ items: items.sort((a, b) => b.updatedAt - a.updatedAt).map((item) => ({ ...item, isOwner: item.studentId === account.id })) });
    }

    if (action === 'create-helper-request' && req.method === 'POST') {
      const student = await studentFor(req, res); if (!student) return;
      const subject = clean(req.body.subject, 80), topic = clean(req.body.topic, 120), question = clean(req.body.question, 2000);
      if (!subject || question.length < 8) return res.status(400).json({ error: 'Choose a subject and explain your question.' });
      const request: HelperRequest = { id: randomUUID(), studentId: student.id, studentName: student.displayName, batchId: student.batchId, subject, topic, question, status: 'open', createdAt: stamp(), updatedAt: stamp() };
      await setJson(key('helper-request', request.id), request); await addToSet(prefix + 'helper-requests:index', request.id);
      await pushNotification(student.id, 'Help request created', 'Your request is visible to your teachers and classmates in this batch.', 'helper');
      const accountIds = await getSet('school:students:index');
      for (const id of accountIds) {
        if (id === student.id) continue;
        const recipient = await getJson<SchoolAccount>('school:user:' + id);
        if (recipient?.role === 'teacher' && !recipient.disabled && await teacherHasBatchAccess(recipient, student.batchId)) {
          await pushNotification(id, 'New student help request', student.displayName + ' needs help with ' + subject + '.', 'helper');
        }
      }
      return res.status(201).json({ request });
    }

    if (action === 'helper-messages' && req.method === 'GET') {
      const requestId = clean(req.query.requestId, 80);
      const request = await getJson<HelperRequest>(key('helper-request', requestId));
      if (!request || !(await canAccessHelperRequest(account, request))) return res.status(404).json({ error: 'Help request not found.' });
      return res.status(200).json({ request, messages: await getHelperMessages(requestId) });
    }

    if (action === 'send-helper-message' && req.method === 'POST') {
      const requestId = clean(req.body.requestId, 80), text = clean(req.body.text, 1800);
      const request = await getJson<HelperRequest>(key('helper-request', requestId));
      if (!request || !(await canAccessHelperRequest(account, request))) return res.status(404).json({ error: 'Help request not found.' });
      if (!text) return res.status(400).json({ error: 'Enter a message before sending.' });
      if (request.status === 'closed') return res.status(409).json({ error: 'This help request is closed.' });
      const message: HelperMessage = { id: randomUUID(), requestId, senderId: account.id, senderName: account.displayName, senderRole: account.role, text, createdAt: stamp() };
      await setJson(key('helper-message', message.id), message); await addToSet(key('helper-message-ids', requestId), message.id);
      if (account.id !== request.studentId) {
        request.status = 'in_progress';
        if (account.role === 'teacher' || account.role === 'admin') { request.assignedTeacherId = account.id; request.assignedTeacherName = account.displayName; }
        await pushNotification(request.studentId, 'New reply from ' + account.displayName, request.subject + ': a helper replied to your question.', 'helper');
      }
      request.updatedAt = stamp(); await setJson(key('helper-request', request.id), request);
      if (account.role === 'student' && account.id === request.studentId) {
        await recordActivity(account.id, 'helper_followup', { requestId });
      }
      return res.status(201).json({ message, request });
    }

    if (action === 'mark-helper-helpful' && req.method === 'POST') {
      const student = await studentFor(req, res); if (!student) return;
      const messageId = clean(req.body.messageId, 80);
      const message = await getJson<HelperMessage>(key('helper-message', messageId));
      const request = message ? await getJson<HelperRequest>(key('helper-request', message.requestId)) : null;
      if (!message || !request || request.studentId !== student.id || message.senderRole !== 'student' || message.senderId === student.id) {
        return res.status(404).json({ error: 'Peer answer not found.' });
      }
      const vote = await redis(['SET', key('helpful-vote', student.id + ':' + message.id), '1', 'NX']);
      if (vote !== 'OK') return res.status(409).json({ error: 'You have already marked this answer helpful.' });
      await redis(['INCR', key('helpful-count', message.senderId)]);
      await setJson(key('helper-message', message.id), { ...message, helpful: true });
      await pushNotification(message.senderId, 'Your answer was marked helpful', 'Another student found your explanation useful.', 'helper');
      await evaluateAchievements(message.senderId);
      return res.status(200).json({ ok: true });
    }

    if (action === 'resolve-helper-request' && req.method === 'POST') {
      const staff = await staffFor(req, res); if (!staff) return;
      const requestId = clean(req.body.requestId, 80);
      const request = await getJson<HelperRequest>(key('helper-request', requestId));
      if (!request) return res.status(404).json({ error: 'Help request not found.' });
      if (request.assignedTeacherId && staff.role === 'teacher' && request.assignedTeacherId !== staff.id) return res.status(403).json({ error: 'This request has been assigned to another teacher.' });
      request.status = 'answered'; request.assignedTeacherId = request.assignedTeacherId || staff.id;
      request.assignedTeacherName = request.assignedTeacherName || staff.displayName; request.updatedAt = stamp();
      await setJson(key('helper-request', request.id), request);
      await pushNotification(request.studentId, 'Teacher marked your request answered', 'Your ' + request.subject + ' help request has been marked answered.', 'helper');
      return res.status(200).json({ request });
    }

    if (action === 'close-helper-request' && req.method === 'POST') {
      const student = await studentFor(req, res); if (!student) return;
      const requestId = clean(req.body.requestId, 80);
      const request = await getJson<HelperRequest>(key('helper-request', requestId));
      if (!request || request.studentId !== student.id) return res.status(404).json({ error: 'Help request not found.' });
      request.status = 'closed'; request.updatedAt = stamp(); await setJson(key('helper-request', request.id), request);
      return res.status(200).json({ request });
    }

    return res.status(404).json({ error: 'Unknown DoubtDesk API action: ' + action });
  } catch (error) {
    console.error('DoubtDesk API error (' + action + ')', error);
    return res.status(503).json({ error: error instanceof Error ? error.message.slice(0, 260) : 'DoubtDesk service is temporarily unavailable.' });
  }
}
