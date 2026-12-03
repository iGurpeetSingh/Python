import { randomBytes, randomUUID } from 'node:crypto';
import {
  clearSchoolSession,
  currentSchoolAccount,
  currentUser,
  hashPassword,
  publicSchoolAccount,
  setSchoolSession,
  verifyPassword,
  type SchoolAccount,
} from '../server/lib/auth.js';
import { clearSession } from '../server/lib/auth.js';
import { getJson, getSet, addToSet, redis, setJson } from '../server/lib/store.js';
import { isNixoraOwner } from '../server/lib/owner.js';
import { checkBodySize, enforceRateLimit, isPlainObject, safeSecretMatch } from '../server/lib/security.js';
import doubtDeskHandler from '../server/lib/doubt-desk.js';

export const config = { maxDuration: 25 };

type Staff = { id: string; username: string; displayName: string; role: 'admin' | 'teacher' };
type Batch = { id: string; name: string; className: string; description: string; studentIds: string[]; createdAt: number };
type Resource = { id: string; title: string; type: 'PDF' | 'Video' | 'Notes' | 'Worksheet' | 'Link'; url: string; description: string };
type Chapter = { id: string; title: string; description: string; introduction?: string; learningObjectives?: string[]; importantConcepts?: string[]; resources: Resource[] };
type Course = { id: string; name: string; subject: string; className: string; batchIds: string[]; classroomIds?: string[]; teacherIds?: string[]; description?: string; academicYear?: string; status?: string; createdBy?: string; chapters: Chapter[]; createdAt: number; updatedAt: number };
type Classroom = { id: string; name: string; subject: string; batchId: string; teacherIds: string[]; courseIds: string[]; description: string; createdAt: number; updatedAt: number; createdBy: string; active: boolean };
type LearningProgress = { studentId: string; completedChapterIds: string[]; resourceProgress: Record<string, { positionSeconds: number; durationSeconds: number; updatedAt: number }>; updatedAt: number };
type LearningAssignment = {
  id: string; title: string; instructions: string; classroomId: string; batchId: string;
  courseId: string; chapterId: string; taskType: 'homework' | 'practice' | 'worksheet' | 'written';
  dueAt: number; createdBy: string; createdByName: string; createdAt: number; updatedAt: number; active: boolean;
};
type LearningSubmission = {
  id: string; assignmentId: string; studentId: string; studentName: string;
  answerText: string; resourceUrl: string; status: 'submitted' | 'reviewed';
  feedback: string; reviewedBy?: string; reviewedAt?: number; submittedAt: number; updatedAt: number;
};
type Question = { id: string; prompt: string; type: 'objective' | 'written'; options?: string[]; correctIndex?: number; answerGuide?: string; rubric?: string; marks: number; difficulty?: string };
type Paper = { id: string; title: string; subject: string; className: string; paperType: 'objective' | 'written' | 'mixed'; durationMinutes: number; totalMarks: number; instructions: string; questions: Question[]; status: 'draft' | 'scheduled'; createdAt: number; updatedAt: number };
type Assignment = { id: string; paperId: string; batchIds: string[]; studentIds: string[]; startAt: number; endAt: number; createdAt: number; createdBy: string };
type Attempt = { id: string; assignmentId: string; paperId: string; studentId: string; status: 'in_progress' | 'awaiting_review' | 'awaiting_teacher_approval' | 'graded' | 'expired'; startedAt: number; deadlineAt: number; submittedAt?: number; objectiveMarks?: number; finalMarks?: number; totalMarks: number; percentage?: number; aiReview?: Array<{ questionId: string; suggestedMarks: number; feedback: string; evidence: string; confidence: number }>; teacherApprovedAt?: number; approvedBy?: string; lastSavedAt?: number; submissionReceipt?: string };
const INDEX: Record<string, string> = {
  students: 'school:students:index',
  batches: 'school:batches:index',
  courses: 'school:courses:index',
  classrooms: 'school:classrooms:index',
  papers: 'school:papers:index',
  assignments: 'school:assignments:index',
  questions: 'school:question-bank:index',
  attempts: 'school:attempts:index',
};

const now = () => Date.now();
const clean = (value: unknown, max = 240) => String(value ?? '').trim().slice(0, max);
const recordKey = (collection: string, id: string) => 'school:' + collection + ':' + id;
function safeResourceUrl(value: unknown): string {
  const url = clean(value, 2048);
  if (/^https:\/\//i.test(url)) {
    try { return new URL(url).protocol === 'https:' ? url : ''; } catch { return ''; }
  }
  if (!/^\/(?![\/\\])/.test(url)) return '';
  try { return new URL(url, 'https://gurilearn.local').origin === 'https://gurilearn.local' ? url : ''; }
  catch { return ''; }
}

async function records<T>(collection: string): Promise<T[]> {
  const ids = await getSet(INDEX[collection]);
  if (!ids.length) return [];
  const values: Array<T | null> = await Promise.all(ids.map(async (id) => (await getJson<T>(collection === 'students' ? 'school:user:' + id : recordKey(collection, id))) as T | null));
  return values.filter((value) => value !== null) as T[];
}
async function putRecord<T extends { id: string }>(collection: string, value: T) {
  await setJson(recordKey(collection, value.id), value);
  await addToSet(INDEX[collection], value.id);
}
function parseAnswers(raw: unknown): Record<string, any> {
  const result: Record<string, any> = {};
  if (Array.isArray(raw)) {
    for (let i = 0; i + 1 < raw.length; i += 2) {
      try { result[String(raw[i])] = JSON.parse(String(raw[i + 1])); }
      catch { result[String(raw[i])] = String(raw[i + 1]); }
    }
  } else if (raw && typeof raw === 'object') {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      try { result[key] = JSON.parse(String(value)); } catch { result[key] = value; }
    }
  }
  return result;
}
async function getAnswers(attemptId: string): Promise<Record<string, any>> {
  return parseAnswers(await redis(['HGETALL', 'school:attempt:answers:' + attemptId]));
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
async function staffFor(req: any): Promise<Staff | null> {
  const legacy = await currentUser(req);
  if (legacy && isNixoraOwner(legacy.id)) {
    return { id: legacy.id, username: legacy.username, displayName: legacy.displayName, role: 'admin' };
  }
  const schoolUser = await currentSchoolAccount(req);
  if (schoolUser?.role === 'teacher' || schoolUser?.role === 'admin') {
    return { id: schoolUser.id, username: schoolUser.username, displayName: schoolUser.displayName, role: schoolUser.role };
  }
  return null;
}
async function requireStaff(req: any, res: any): Promise<Staff | null> {
  const staff = await staffFor(req);
  if (!staff) { res.status(403).json({ error: 'Admin or teacher access is required.' }); return null; }
  return staff;
}
async function requireAdmin(req: any, res: any): Promise<Staff | null> {
  const legacy = await currentUser(req);
  if (legacy && isNixoraOwner(legacy.id)) {
    return { id: legacy.id, username: legacy.username, displayName: legacy.displayName, role: 'admin' };
  }
  const schoolAccount = await currentSchoolAccount(req);
  if (schoolAccount?.role === 'admin' && !schoolAccount.disabled) {
    return { id: schoolAccount.id, username: schoolAccount.username, displayName: schoolAccount.displayName, role: 'admin' };
  }
  res.status(403).json({ error: 'Only a verified Guri Learn admin can perform this action.' });
  return null;
}
async function studentFor(req: any, res: any): Promise<SchoolAccount | null> {
  const account = await currentSchoolAccount(req);
  if (!account || account.role !== 'student' || account.disabled) {
    res.status(401).json({ error: 'Please sign in with your student account.' });
    return null;
  }
  return account;
}
function safePaper(paper: Paper, includeQuestions = false) {
  return {
    id: paper.id, title: paper.title, subject: paper.subject, className: paper.className,
    paperType: paper.paperType, durationMinutes: paper.durationMinutes,
    totalMarks: paper.totalMarks, instructions: paper.instructions, status: paper.status,
    ...(includeQuestions ? { questions: paper.questions.map((q) => ({
      id: q.id, prompt: q.prompt, type: q.type, options: q.options || [], marks: q.marks,
    })) } : {}),
  };
}
function assignedTo(assignment: Assignment, student: SchoolAccount): boolean {
  return assignment.studentIds.includes(student.id) || assignment.batchIds.includes(student.batchId);
}
async function assignmentAttempt(assignmentId: string, studentId: string): Promise<Attempt | null> {
  const id = await redis(['GET', 'school:attempt:by-student:' + studentId + ':' + assignmentId]);
  return typeof id === 'string' ? getJson<Attempt>(recordKey('attempts', id)) : null;
}
function answerValue(value: unknown): any {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') return value.slice(0, 5000);
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return JSON.parse(JSON.stringify(value).slice(0, 6000));
  }
  return '';
}
async function groqJson(system: string, prompt: string, maxTokens = 5000): Promise<any> {
  const key = process.env.GROQ_API_KEY || '';
  if (!key) throw new Error('Groq AI is not configured for this deployment.');
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
      response_format: { type: 'json_object' },
      max_completion_tokens: maxTokens,
      temperature: 0.25,
    }),
    signal: AbortSignal.timeout(18000),
  });
  const data = await response.json() as any;
  if (!response.ok) throw new Error(String(data?.error?.message || 'Groq request failed.').slice(0, 260));
  const raw = data?.choices?.[0]?.message?.content;
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('AI returned an empty response.');
  return JSON.parse(raw);
}
function validateQuestions(input: any[]): Question[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > 100) throw new Error('Paper must contain 1–100 questions.');
  return input.map((raw, index) => {
    const q = isPlainObject(raw) ? raw : {};
    const prompt = clean(q.prompt, 3000);
    const type = q.type === 'written' ? 'written' : 'objective';
    const marks = Math.max(1, Math.min(100, Math.floor(Number(q.marks) || 1)));
    if (!prompt) throw new Error('Question ' + (index + 1) + ' is empty.');
    if (type === 'objective') {
      const options = Array.isArray(q.options) ? q.options.map((x: unknown) => clean(x, 500)).slice(0, 6) : [];
      if (options.length < 2 || options.length > 6) throw new Error('Objective questions need 2–6 options.');
      const correctIndex = Number(q.correctIndex);
      if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) throw new Error('Every objective question needs a valid answer key.');
      return { id: clean(q.id, 80) || randomUUID(), prompt, type, options, correctIndex, answerGuide: clean(q.answerGuide, 2000), marks, difficulty: clean(q.difficulty, 30) };
    }
    const answerGuide = clean(q.answerGuide, 4000);
    const rubric = clean(q.rubric || q.answerGuide, 4000);
    if (!rubric) throw new Error('Written questions need a marking rubric.');
    return { id: clean(q.id, 80) || randomUUID(), prompt, type, answerGuide, rubric, marks, difficulty: clean(q.difficulty, 30) };
  });
}
function studentListItem(account: SchoolAccount) {
  return {
    id: account.id, username: account.username, displayName: account.displayName,
    role: account.role, batchId: account.batchId || '', rollNumber: account.rollNumber || '',
    createdAt: account.createdAt, lastLoginAt: account.lastLoginAt || null,
    mustChangePassword: Boolean(account.mustChangePassword), disabled: Boolean(account.disabled),
  };
}

async function makeReportRows(): Promise<any[]> {
  const [students, assignments, batches, papers] = await Promise.all([
    records<SchoolAccount>('students'), records<Assignment>('assignments'),
    records<Batch>('batches'), records<Paper>('papers'),
  ]);
  const batchMap = new Map(batches.map((b) => [b.id, b.name]));
  const paperMap = new Map(papers.map((p) => [p.id, p]));
  const rows: any[] = [];
  for (const assignment of assignments) {
    const eligible = students.filter((student) => assignedTo(assignment, student));
    const paper = paperMap.get(assignment.paperId);
    if (!paper) continue;
    for (const student of eligible) {
      let attempt = await assignmentAttempt(assignment.id, student.id);
      if (attempt?.status === 'in_progress' && now() > attempt.deadlineAt) {
        attempt = { ...attempt, status: 'expired', submittedAt: now() };
        await setJson(recordKey('attempts', attempt.id), attempt);
      }
      rows.push({
        assignmentId: assignment.id, studentId: student.id, studentName: student.displayName,
        username: student.username, rollNumber: student.rollNumber || '',
        batchName: batchMap.get(student.batchId) || 'Unassigned', paperId: paper.id,
        paperTitle: paper.title, startAt: assignment.startAt, endAt: assignment.endAt,
        status: attempt?.status === 'in_progress' && now() > attempt.deadlineAt ? 'expired' : attempt?.status || (now() > assignment.endAt ? 'missed' : now() < assignment.startAt ? 'scheduled' : 'not_started'),
        submittedAt: attempt?.submittedAt || null,
        marks: attempt?.status === 'graded' ? attempt?.finalMarks ?? attempt?.objectiveMarks ?? null : null,
        totalMarks: attempt?.totalMarks ?? paper.totalMarks,
        percentage: attempt?.status === 'graded' ? attempt?.percentage ?? null : null,
        attemptId: attempt?.id || null,
      });
    }
  }
  return rows.sort((a, b) => b.startAt - a.startAt || a.studentName.localeCompare(b.studentName));
}

export default async function handler(req: any, res: any) {
  const action = String(req.query?.action || new URL(req.url || '/', 'https://gurilearn.local').searchParams.get('action') || '').toLowerCase();
  res.setHeader('Cache-Control', 'no-store, private');
  if (action.startsWith('dd-')) {
    req.query = { ...(req.query || {}), action: action.slice(3) };
    return doubtDeskHandler(req, res);
  }
  try {
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    if (req.method === 'POST') {
      if (!sameOrigin(req)) return res.status(403).json({ error: 'Cross-origin request blocked.' });
      if (!checkBodySize(req, res, 400000) || !isPlainObject(req.body)) {
        if (!res.headersSent) return res.status(400).json({ error: 'Invalid request body.' });
        return;
      }
    }
    if (!await enforceRateLimit(req, res, { scope: 'school-api-ip', limit: 180, windowSeconds: 60 })) return;

    if (action === 'bootstrap-status' && req.method === 'GET') {
      const setupKey = process.env.GURILEARN_ADMIN_SETUP_KEY || '';
      const legacyOwnerConfigured = Boolean(String(process.env.NIXORA_OWNER_USER_ID || '').trim());
      const [existingAdmin, schoolAccounts] = await Promise.all([
        redis(['GET', 'school:system:admin']),
        records<SchoolAccount>('students'),
      ]);
      const existingAdminAccount = schoolAccounts.find((item) => item.role === 'admin' && !item.disabled);
      if (existingAdminAccount && typeof existingAdmin !== 'string') {
        await redis(['SET', 'school:system:admin', existingAdminAccount.id, 'NX']);
      }
      return res.status(200).json({
        setupReady: Boolean(setupKey && !legacyOwnerConfigured && typeof existingAdmin !== 'string' && !existingAdminAccount),
      });
    }

    if (action === 'bootstrap-admin' && req.method === 'POST') {
      if (!await enforceRateLimit(req, res, { scope: 'school-admin-bootstrap', limit: 5, windowSeconds: 3600 })) return;
      if (String(process.env.NIXORA_OWNER_USER_ID || '').trim()) {
        return res.status(409).json({ error: 'The existing institute owner account is already configured. Use the existing Admin Login.' });
      }
      const expectedKey = process.env.GURILEARN_ADMIN_SETUP_KEY || '';
      const suppliedKey = req.body.setupKey;
      if (!safeSecretMatch(suppliedKey, expectedKey)) return res.status(401).json({ error: 'Initial setup key is invalid.' });
      const [existingAdmin, schoolAccounts] = await Promise.all([
        redis(['GET', 'school:system:admin']),
        records<SchoolAccount>('students'),
      ]);
      const existingAdminAccount = schoolAccounts.find((item) => item.role === 'admin' && !item.disabled);
      if (typeof existingAdmin === 'string' && existingAdmin) return res.status(409).json({ error: 'Initial admin has already been created. Use Admin Login.' });
      if (existingAdminAccount) {
        await redis(['SET', 'school:system:admin', existingAdminAccount.id, 'NX']);
        return res.status(409).json({ error: 'An institute admin account already exists. Use Admin Login.' });
      }
      const username = clean(req.body.username, 20).toLowerCase();
      const displayName = clean(req.body.displayName, 60);
      const password = String(req.body.password || '');
      if (!/^[a-z0-9_]{3,20}$/.test(username) || !displayName || password.length < 12 || password.length > 128) {
        return res.status(400).json({ error: 'Enter a name, a valid username and a password of at least 12 characters.' });
      }
      const id = randomUUID();
      const reserved = await redis(['SET', 'school:username:' + username, id, 'NX']);
      if (reserved !== 'OK') return res.status(409).json({ error: 'This username is already taken.' });
      const pass = hashPassword(password);
      const account: SchoolAccount = {
        id, username, displayName, role: 'admin', batchId: '', rollNumber: '',
        passwordHash: pass.salt + ':' + pass.hash, createdAt: now(), mustChangePassword: false,
      };
      try {
        await setJson('school:user:' + id, account);
        await addToSet(INDEX.students, id);
        const bootstrapped = await redis(['SET', 'school:system:admin', id, 'NX']);
        if (bootstrapped !== 'OK') {
          await redis(['SREM', INDEX.students, id]);
          await redis(['DEL', 'school:username:' + username, 'school:user:' + id]);
          return res.status(409).json({ error: 'Initial admin setup was already completed in another request.' });
        }
      } catch (error) {
        await redis(['SREM', INDEX.students, id]).catch(() => undefined);
        await redis(['DEL', 'school:username:' + username, 'school:user:' + id]).catch(() => undefined);
        throw error;
      }
      clearSession(res);
      clearSchoolSession(res);
      setSchoolSession(res, id);
      return res.status(201).json({ user: publicSchoolAccount(account), created: true });
    }

    if (action === 'me' && req.method === 'GET') {
      const legacy = await currentUser(req);
      if (legacy && isNixoraOwner(legacy.id)) {
        return res.status(200).json({ authenticated: true, user: { id: legacy.id, username: legacy.username, displayName: legacy.displayName }, role: 'admin' });
      }
      const student = await currentSchoolAccount(req);
      if (!student) return res.status(200).json({ authenticated: false });
      return res.status(200).json({ authenticated: true, user: publicSchoolAccount(student), role: student.role });
    }

    if (action === 'student-login' && req.method === 'POST') {
      if (!await enforceRateLimit(req, res, { scope: 'school-login-ip', limit: 30, windowSeconds: 900 })) return;
      const username = clean(req.body.username, 20).toLowerCase();
      const password = String(req.body.password || '');
      if (!/^[a-z0-9_]{3,20}$/.test(username) || password.length < 1 || password.length > 128) {
        return res.status(400).json({ error: 'Enter a valid username and password.' });
      }
      if (!await enforceRateLimit(req, res, { scope: 'school-login-user', identity: username, keyMode: 'identity', limit: 5, windowSeconds: 900 })) return;
      const id = await redis(['GET', 'school:username:' + username]);
      const account = typeof id === 'string' ? await getJson<SchoolAccount>('school:user:' + id) : null;
      const split = account?.passwordHash.indexOf(':') ?? -1;
      const valid = Boolean(account && !account.disabled && split > 0
        && verifyPassword(password, account.passwordHash.slice(0, split), account.passwordHash.slice(split + 1)));
      if (!account || !valid) return res.status(401).json({ error: 'Username or password is incorrect.' });
      const updated = { ...account, lastLoginAt: now() };
      await setJson('school:user:' + account.id, updated);
      clearSession(res);
      setSchoolSession(res, account.id);
      return res.status(200).json({ user: publicSchoolAccount(updated) });
    }

    if (action === 'logout' && req.method === 'POST') {
      clearSchoolSession(res);
      clearSession(res);
      return res.status(200).json({ ok: true });
    }

    if (action === 'change-password' && req.method === 'POST') {
      const account = await currentSchoolAccount(req);
      if (!account || !['student', 'teacher'].includes(account.role) || account.disabled) {
        return res.status(401).json({ error: 'Please sign in with your verified school account.' });
      }
      const password = String(req.body.newPassword || '');
      if (password.length < 10 || password.length > 128) return res.status(400).json({ error: 'New password must be 10–128 characters.' });
      const hashed = hashPassword(password);
      const updated = { ...account, passwordHash: hashed.salt + ':' + hashed.hash, mustChangePassword: false };
      await setJson('school:user:' + account.id, updated);
      return res.status(200).json({ user: publicSchoolAccount(updated) });
    }

    if (action === 'admin-data' && req.method === 'GET') {
      const staff = await requireStaff(req, res);
      if (!staff) return;
      const [students, batches, courses, classrooms, papers, assignments, questions, rows] = await Promise.all([
        records<SchoolAccount>('students'), records<Batch>('batches'), records<Course>('courses'),
        records<Classroom>('classrooms'), records<Paper>('papers'), records<Assignment>('assignments'),
        records<Question>('questions'), makeReportRows(),
      ]);
      const isTeacher = staff.role === 'teacher';
      const teacherClassrooms = isTeacher ? classrooms.filter((item) => item.teacherIds.includes(staff.id) && item.active !== false) : classrooms;
      const teacherClassroomIds = new Set(teacherClassrooms.map((item) => item.id));
      const visibleCourses = isTeacher ? courses.filter((course: any) =>
        (course.teacherIds || []).includes(staff.id) || (course.classroomIds || []).some((id: string) => teacherClassroomIds.has(id))
      ) : courses;
      return res.status(200).json({
        students: isTeacher ? [] : students.map(studentListItem).filter((x) => x.role === 'student'),
        teachers: isTeacher ? [] : students.map(studentListItem).filter((x) => x.role === 'teacher'),
        batches: isTeacher ? [] : batches, courses: visibleCourses,
        classrooms: teacherClassrooms,
        papers: isTeacher ? papers.map((p) => safePaper(p)) : papers.map((p) => ({ ...safePaper(p), questions: p.questions })),
        assignments: isTeacher ? [] : assignments,
        questions: isTeacher ? [] : questions,
        reports: rows,
      });
    }

    if (action === 'courses' && req.method === 'GET') {
      const account = await studentFor(req, res);
      if (!account) return;
      const [courses, classrooms] = await Promise.all([records<Course>('courses'), records<Classroom>('classrooms')]);
      const visibleClassrooms = classrooms.filter((room) => room.active !== false && room.batchId === account.batchId);
      const visibleClassroomIds = new Set(visibleClassrooms.map((room) => room.id));
      const visible = courses.filter((course: any) =>
        (course.batchIds || []).length === 0 && !(course.classroomIds || []).length ||
        (course.batchIds || []).includes(account.batchId) ||
        (course.classroomIds || []).some((id: string) => visibleClassroomIds.has(id))
      );
      const userAccounts = await records<SchoolAccount>('students');
      const teacherMap = new Map(userAccounts.filter((item) => item.role === 'teacher').map((item) => [item.id, studentListItem(item)]));
      return res.status(200).json({ courses: visible.map((course: any) => ({
        id: course.id, name: course.name, subject: course.subject, className: course.className,
        description: course.description || '', academicYear: course.academicYear || '',
        batchIds: course.batchIds || [], classroomIds: course.classroomIds || [], teacherIds: course.teacherIds || [],
        status: course.status || 'published',
        teachers: (course.teacherIds || []).map((id: string) => teacherMap.get(id)).filter(Boolean),
        chapters: course.chapters.map((chapter: any) => ({
          id: chapter.id, title: chapter.title, description: chapter.description,
          introduction: chapter.introduction || '',
          learningObjectives: chapter.learningObjectives || [],
          importantConcepts: chapter.importantConcepts || [],
          resources: chapter.resources.map((r: Resource) => ({ id: r.id, title: r.title, type: r.type, url: r.url, description: r.description })),
        })),
      })) });
    }

    if (action === 'classroom-data' && req.method === 'GET') {
      const account = await currentSchoolAccount(req);
      if (!account || account.disabled) return res.status(401).json({ error: 'Please sign in with your school account.' });
      const [classrooms, batches, allUsers, courses] = await Promise.all([
        records<Classroom>('classrooms'), records<Batch>('batches'), records<SchoolAccount>('students'), records<Course>('courses'),
      ]);
      const visible = account.role === 'admin'
        ? classrooms
        : account.role === 'teacher'
          ? classrooms.filter((room) => room.teacherIds.includes(account.id))
          : classrooms.filter((room) => room.active !== false && room.batchId === account.batchId);
      const teacherMap = new Map(allUsers.filter((item) => item.role === 'teacher').map((item) => [item.id, studentListItem(item)]));
      const batchMap = new Map(batches.map((item) => [item.id, item]));
      const courseMap = new Map(courses.map((item) => [item.id, item]));
      return res.status(200).json({ items: visible.map((room) => ({
        ...room,
        batchName: batchMap.get(room.batchId)?.name || 'Batch not found',
        className: batchMap.get(room.batchId)?.className || '',
        teachers: room.teacherIds.map((id) => teacherMap.get(id)).filter(Boolean),
        courses: room.courseIds.map((id) => courseMap.get(id)).filter(Boolean),
        studentCount: batchMap.get(room.batchId)?.studentIds?.length || 0,
      })) });
    }

    if (action === 'save-classroom' && req.method === 'POST') {
      const staff = await requireStaff(req, res);
      if (!staff) return;
      const account = await currentSchoolAccount(req);
      if (!account) return res.status(401).json({ error: 'Please sign in again.' });
      const id = clean(req.body.id, 80) || randomUUID();
      const previous = await getJson<Classroom>(recordKey('classrooms', id));
      if (account.role === 'teacher' && (!previous || !previous.teacherIds.includes(account.id))) {
        return res.status(403).json({ error: 'Teachers can only update classrooms assigned to them.' });
      }
      const name = clean(req.body.name ?? previous?.name, 100);
      const subject = clean(req.body.subject ?? previous?.subject, 80);
      const batchId = account.role === 'teacher' ? previous!.batchId : clean(req.body.batchId ?? previous?.batchId, 80);
      const description = clean(req.body.description ?? previous?.description, 500);
      if (!name || !subject || !batchId) return res.status(400).json({ error: 'Classroom name, subject and batch are required.' });
      const batch = await getJson<Batch>(recordKey('batches', batchId));
      if (!batch) return res.status(404).json({ error: 'Selected batch was not found.' });
      const allAccounts = await records<SchoolAccount>('students');
      const teachers = allAccounts.filter((item) => item.role === 'teacher' && !item.disabled);
      const requestedTeachers: string[] = Array.isArray(req.body.teacherIds) ? req.body.teacherIds.map((x: unknown) => clean(x, 80)).slice(0, 20) : (previous?.teacherIds || []);
      const teacherIds: string[] = account.role === 'admin' ? [...new Set(requestedTeachers)] : previous!.teacherIds;
      const requestedCourses: string[] = Array.isArray(req.body.courseIds) ? req.body.courseIds.map((x: unknown) => clean(x, 80)).slice(0, 50) : (previous?.courseIds || []);
      const allCourses = await records<Course>('courses');
      const courseIds: string[] = account.role === 'admin' ? [...new Set(requestedCourses)] : previous!.courseIds;
      if (courseIds.some((courseId) => !allCourses.some((course: any) => course.id === courseId))) return res.status(400).json({ error: 'One or more selected courses were not found.' });
      if (teacherIds.some((teacherId) => !teachers.some((teacher) => teacher.id === teacherId))) return res.status(400).json({ error: 'One or more assigned teachers are invalid.' });
      if (account.role === 'admin' && !teacherIds.length) return res.status(400).json({ error: 'Assign at least one teacher to this classroom.' });
      const room: Classroom = {
        id, name, subject, batchId, teacherIds, courseIds, description,
        createdAt: previous?.createdAt || now(), updatedAt: now(),
        createdBy: previous?.createdBy || staff.id, active: req.body.active === false ? false : previous?.active !== false,
      };
      await putRecord('classrooms', room);
      if (account.role === 'admin') {
        const teacherSummary = teachers.filter((teacher) => teacherIds.includes(teacher.id));
        for (const teacher of teacherSummary) {
          await redis(['SADD', 'school:teacher:classrooms:' + teacher.id, room.id]);
        }
      }
      return res.status(previous ? 200 : 201).json({ classroom: room });
    }

    if (action === 'learning-progress' && req.method === 'GET') {
      const student = await studentFor(req, res);
      if (!student) return;
      const [stored, courses, classrooms] = await Promise.all([
        getJson<LearningProgress>('school:learning-progress:student:' + student.id),
        records<Course>('courses'), records<Classroom>('classrooms'),
      ]);
      const roomIds = new Set(classrooms.filter((room) => room.active !== false && room.batchId === student.batchId).map((room) => room.id));
      const visibleCourses = courses.filter((course: any) =>
        (course.batchIds || []).length === 0 && !(course.classroomIds || []).length ||
        (course.batchIds || []).includes(student.batchId) ||
        (course.classroomIds || []).some((id: string) => roomIds.has(id))
      );
      const allowedChapters = new Set(visibleCourses.flatMap((course) => course.chapters.map((chapter) => chapter.id)));
      const completedChapterIds = (stored?.completedChapterIds || []).filter((id) => allowedChapters.has(id));
      const allResourceIds = new Set(visibleCourses.flatMap((course: any) => course.chapters.flatMap((chapter: any) => (chapter.resources || []).map((resource: any) => resource.id))));
      const resourceProgress = Object.fromEntries(Object.entries(stored?.resourceProgress || {}).filter(([id]) => allResourceIds.has(id)));
      const totalChapters = visibleCourses.reduce((sum, course) => sum + course.chapters.length, 0);
      return res.status(200).json({
        completedChapterIds, resourceProgress, totalChapters,
        completedChapters: completedChapterIds.length,
        completionPercentage: totalChapters ? Math.round(completedChapterIds.length / totalChapters * 100) : 0,
        updatedAt: stored?.updatedAt || null,
      });
    }

    if (action === 'save-learning-progress' && req.method === 'POST') {
      const student = await studentFor(req, res);
      if (!student) return;
      const type = clean(req.body.type, 30);
      const [stored, courses, classrooms] = await Promise.all([
        getJson<LearningProgress>('school:learning-progress:student:' + student.id),
        records<Course>('courses'), records<Classroom>('classrooms'),
      ]);
      const roomIds = new Set(classrooms.filter((room) => room.active !== false && room.batchId === student.batchId).map((room) => room.id));
      const visibleCourses = courses.filter((course: any) =>
        (course.batchIds || []).length === 0 && !(course.classroomIds || []).length ||
        (course.batchIds || []).includes(student.batchId) ||
        (course.classroomIds || []).some((id: string) => roomIds.has(id))
      );
      const progress: LearningProgress = stored || { studentId: student.id, completedChapterIds: [], resourceProgress: {}, updatedAt: now() };
      if (type === 'chapter') {
        const chapterId = clean(req.body.chapterId, 80);
        const allowed = visibleCourses.some((course) => course.chapters.some((chapter) => chapter.id === chapterId));
        if (!chapterId || !allowed) return res.status(404).json({ error: 'Chapter is not available in your assigned courses.' });
        const completed = req.body.completed !== false;
        progress.completedChapterIds = completed
          ? [...new Set([...progress.completedChapterIds, chapterId])]
          : progress.completedChapterIds.filter((id) => id !== chapterId);
      } else if (type === 'video') {
        const resourceId = clean(req.body.resourceId, 80);
        const resource = visibleCourses.flatMap((course) => course.chapters).flatMap((chapter) => chapter.resources).find((item) => item.id === resourceId);
        if (!resource || !resource.type.toLowerCase().includes('video')) return res.status(404).json({ error: 'Video lesson is not available in your assigned courses.' });
        const positionSeconds = Math.max(0, Math.min(86400, Math.floor(Number(req.body.positionSeconds) || 0)));
        const durationSeconds = Math.max(0, Math.min(86400, Math.floor(Number(req.body.durationSeconds) || 0)));
        progress.resourceProgress[resourceId] = { positionSeconds, durationSeconds, updatedAt: now() };
      } else {
        return res.status(400).json({ error: 'Unsupported learning progress type.' });
      }
      progress.updatedAt = now();
      await setJson('school:learning-progress:student:' + student.id, progress);
      return res.status(200).json({ progress });
    }

    if (action === 'my-papers' && req.method === 'GET') {
      const student = await studentFor(req, res);
      if (!student) return;
      const [assignments, papers] = await Promise.all([records<Assignment>('assignments'), records<Paper>('papers')]);
      const paperMap = new Map(papers.map((paper) => [paper.id, paper]));
      const items = [];
      for (const assignment of assignments.filter((item) => assignedTo(item, student))) {
        const paper = paperMap.get(assignment.paperId);
        if (!paper) continue;
        const attempt = await assignmentAttempt(assignment.id, student.id);
        let status = attempt?.status || (now() < assignment.startAt ? 'scheduled' : now() > assignment.endAt ? 'missed' : 'not_started');
        if (attempt?.status === 'in_progress' && now() > attempt.deadlineAt) {
          status = 'expired';
          await setJson(recordKey('attempts', attempt.id), { ...attempt, status: 'expired', submittedAt: now() });
        }
        items.push({ assignmentId: assignment.id, paper: safePaper(paper), startAt: assignment.startAt, endAt: assignment.endAt, status, attemptId: attempt?.id || null });
      }
      return res.status(200).json({ items: items.sort((a, b) => a.startAt - b.startAt) });
    }

    if (action === 'my-results' && req.method === 'GET') {
      const student = await studentFor(req, res);
      if (!student) return;
      const ids = await getSet('school:attempts:student:' + student.id);
      const attempts = (await Promise.all(ids.map((id) => getJson<Attempt>(recordKey('attempts', id))))).filter(Boolean) as Attempt[];
      const papers = new Map((await records<Paper>('papers')).map((paper) => [paper.id, paper]));
      return res.status(200).json({ items: attempts.filter((a) => a.status !== 'in_progress').map((a) => ({
        id: a.id, title: papers.get(a.paperId)?.title || 'Assessment', status: a.status,
        submittedAt: a.submittedAt || null, marks: a.status === 'graded' ? a.finalMarks ?? null : null,
        totalMarks: a.totalMarks, percentage: a.status === 'graded' ? a.percentage ?? null : null,
      })).sort((a, b) => Number(b.submittedAt || 0) - Number(a.submittedAt || 0)) });
    }

    if (action === 'create-student' && req.method === 'POST') {
      const admin = await requireAdmin(req, res);
      if (!admin) return;
      const username = clean(req.body.username, 20).toLowerCase();
      const displayName = clean(req.body.displayName, 60);
      const rollNumber = clean(req.body.rollNumber, 40);
      const batchId = clean(req.body.batchId, 80);
      if (!/^[a-z0-9_]{3,20}$/.test(username) || !displayName) return res.status(400).json({ error: 'Valid username and student name are required.' });
      if (!batchId) return res.status(400).json({ error: 'Select a batch for this student account so the student can access classroom lessons and peer chat.' });
      const batch = await getJson<Batch>(recordKey('batches', batchId));
      if (!batch) return res.status(404).json({ error: 'Selected batch was not found.' });
      if (batch && rollNumber) {
        const existing = await records<SchoolAccount>('students');
        if (existing.some((student) => student.batchId === batchId && student.rollNumber.toLowerCase() === rollNumber.toLowerCase())) {
          return res.status(409).json({ error: 'This roll number already exists in the selected batch.' });
        }
      }
      const id = randomUUID();
      const reserved = await redis(['SET', 'school:username:' + username, id, 'NX']);
      if (reserved !== 'OK') return res.status(409).json({ error: 'This username is already taken.' });
      const tempPassword = randomBytes(9).toString('base64url');
      const pass = hashPassword(tempPassword);
      const account: SchoolAccount = {
        id, username, displayName, role: 'student', batchId, rollNumber,
        passwordHash: pass.salt + ':' + pass.hash, createdAt: now(), mustChangePassword: true,
      };
      try {
        await setJson('school:user:' + id, account);
        await addToSet(INDEX.students, id);
        if (batch) {
          batch.studentIds = Array.from(new Set([...(batch.studentIds || []), id]));
          await setJson(recordKey('batches', batch.id), batch);
        }
      } catch (error) {
        await redis(['DEL', 'school:username:' + username, 'school:user:' + id]).catch(() => undefined);
        throw error;
      }
      return res.status(201).json({ student: studentListItem(account), temporaryPassword: tempPassword, oneTimeNotice: 'Copy this password now. It will not be shown again.' });
    }

    if (action === 'create-teacher' && req.method === 'POST') {
      return res.status(403).json({ error: 'Teacher account creation is disabled here. Existing teacher accounts remain available for classroom assignments and teacher login.' });
    }

    if (action === 'create-batch' && req.method === 'POST') {
      const admin = await requireAdmin(req, res);
      if (!admin) return;
      const name = clean(req.body.name, 80);
      const className = clean(req.body.className, 40);
      if (!name) return res.status(400).json({ error: 'Batch name is required.' });
      const batch: Batch = { id: randomUUID(), name, className, description: clean(req.body.description, 300), studentIds: [], createdAt: now() };
      await putRecord('batches', batch);
      return res.status(201).json({ batch });
    }

    if (action === 'save-course' && req.method === 'POST') {
      const staff = await requireStaff(req, res);
      if (!staff) return;
      const account = await currentSchoolAccount(req);
      if (!account) return res.status(401).json({ error: 'Please sign in again.' });
      const name = clean(req.body.name, 100);
      const subject = clean(req.body.subject, 80);
      const className = clean(req.body.className, 40);
      const description = clean(req.body.description, 600);
      const academicYear = clean(req.body.academicYear, 20);
      const batchIds: string[] = Array.isArray(req.body.batchIds) ? req.body.batchIds.map((x: unknown) => clean(x, 80)).filter(Boolean).slice(0, 50) : [];
      const classroomIds: string[] = Array.isArray(req.body.classroomIds) ? req.body.classroomIds.map((x: unknown) => clean(x, 80)).filter(Boolean).slice(0, 50) : [];
      if (!name || !subject) return res.status(400).json({ error: 'Course name and subject are required.' });
      const id = clean(req.body.id, 80) || randomUUID();
      const previous: any = await getJson<Course & { classroomIds?: string[]; teacherIds?: string[]; description?: string; academicYear?: string }>(recordKey('courses', id));
      const classroomRows = await records<Classroom>('classrooms');
      const effectiveClassroomIds: string[] = account.role === 'teacher'
        ? [...new Set([...(previous?.classroomIds || []), ...classroomIds])]
        : classroomIds;
      if (account.role === 'teacher') {
        const canManageExisting = Boolean(previous && (previous.teacherIds || []).includes(account.id));
        const assignedRooms = classroomRows.filter((room) => effectiveClassroomIds.includes(room.id) && room.teacherIds.includes(account.id) && room.active !== false);
        if (!canManageExisting && !assignedRooms.length) return res.status(403).json({ error: 'Create or edit courses only inside a classroom assigned to you.' });
        if (effectiveClassroomIds.some((roomId) => !classroomRows.some((room) => room.id === roomId && room.teacherIds.includes(account.id) && room.active !== false))) {
          return res.status(403).json({ error: 'One or more selected classrooms are not assigned to you.' });
        }
      }
      const allBatches = await records<Batch>('batches');
      if (account.role === 'teacher' && batchIds.length) return res.status(403).json({ error: 'Teachers cannot publish courses to arbitrary batches; select an assigned classroom.' });
      if (batchIds.some((batchId) => !allBatches.some((batch) => batch.id === batchId))) return res.status(400).json({ error: 'One or more selected batches are invalid.' });
      if (effectiveClassroomIds.some((roomId) => !classroomRows.some((room) => room.id === roomId))) return res.status(404).json({ error: 'One or more selected classrooms were not found.' });
      const chaptersInput = Array.isArray(req.body.chapters) ? req.body.chapters.slice(0, 100) : [];
      const chapters: Chapter[] = chaptersInput.map((raw: any) => ({
        id: clean(raw?.id, 80) || randomUUID(),
        title: clean(raw?.title, 120),
        description: clean(raw?.description, 500),
        introduction: clean(raw?.introduction, 1500),
        learningObjectives: Array.isArray(raw?.learningObjectives) ? raw.learningObjectives.map((x: unknown) => clean(x, 240)).filter(Boolean).slice(0, 20) : [],
        importantConcepts: Array.isArray(raw?.importantConcepts) ? raw.importantConcepts.map((x: unknown) => clean(x, 240)).filter(Boolean).slice(0, 30) : [],
        resources: (Array.isArray(raw?.resources) ? raw.resources.slice(0, 100) : []).map((resource: any) => ({
          id: clean(resource?.id, 80) || randomUUID(),
          title: clean(resource?.title, 120),
          type: ['PDF', 'Video', 'Notes', 'Worksheet', 'Link', 'Image', 'Document'].includes(resource?.type) ? resource.type : 'Link',
          url: safeResourceUrl(resource?.url),
          description: clean(resource?.description, 400),
        })).filter((resource: Resource) => resource.title && resource.url),
      })).filter((chapter: Chapter) => chapter.title);
      const existingTeacherIds = previous ? ((previous as any).teacherIds || []) : [];
      const teacherIds = account.role === 'teacher' ? [...new Set([...existingTeacherIds, account.id])] :
        Array.isArray(req.body.teacherIds) ? [...new Set(req.body.teacherIds.map((x: unknown) => clean(x, 80)).filter(Boolean).slice(0, 20))] : existingTeacherIds;
      if (account.role === 'admin' && teacherIds.length) {
        const validTeacherIds = new Set((await records<SchoolAccount>('students')).filter((user) => user.role === 'teacher' && !user.disabled).map((user) => user.id));
        if (teacherIds.some((teacherId: string) => !validTeacherIds.has(teacherId))) return res.status(400).json({ error: 'One or more assigned teachers are invalid.' });
      }
      const allowedClassroomIds = account.role === 'teacher' ? effectiveClassroomIds : classroomIds;
      const selectedClassrooms = classroomRows.filter((room) => allowedClassroomIds.includes(room.id));
      const effectiveBatchIds = account.role === 'teacher'
        ? [...new Set(selectedClassrooms.map((room) => room.batchId))]
        : [...new Set([...batchIds, ...selectedClassrooms.map((room) => room.batchId)])];
      const course: any = {
        id, name, subject, className, description, academicYear,
        batchIds: effectiveBatchIds,
        classroomIds: allowedClassroomIds, teacherIds, chapters,
        status: req.body.status === 'draft' ? 'draft' : 'published',
        createdAt: previous?.createdAt || now(), updatedAt: now(), createdBy: previous?.createdBy || staff.id,
      };
      await putRecord('courses', course);
      for (const roomId of classroomIds) {
        const room = classroomRows.find((item) => item.id === roomId)!;
        if (!room.courseIds.includes(course.id)) {
          room.courseIds = [...room.courseIds, course.id];
          room.updatedAt = now();
          await putRecord('classrooms', room);
        }
      }
      return res.status(previous ? 200 : 201).json({ course });
    }

    if (action === 'learning-assignments' && req.method === 'GET') {
      const account = await currentSchoolAccount(req);
      if (!account || account.disabled) return res.status(401).json({ error: 'Please sign in with your school account.' });
      const [assignments, classrooms, users] = await Promise.all([
        getSet('school:lms-assignments:index').then((ids) => Promise.all(ids.map((id) => getJson<LearningAssignment>(recordKey('lms-assignments', id))))),
        records<Classroom>('classrooms'), records<SchoolAccount>('students'),
      ]);
      const validAssignments = assignments.filter((item): item is LearningAssignment => Boolean(item));
      const visible = account.role === 'admin'
        ? validAssignments
        : account.role === 'teacher'
          ? validAssignments.filter((item) => classrooms.some((room) => room.id === item.classroomId && room.teacherIds.includes(account.id)))
          : validAssignments.filter((item) => item.active && item.batchId === account.batchId);
      const submissionsByAssignment = await Promise.all(visible.map(async (item) => {
        const ids = await getSet('school:lms-submissions:assignment:' + item.id);
        const submissions = (await Promise.all(ids.map((id) => getJson<LearningSubmission>(recordKey('lms-submissions', id))))).filter((row): row is LearningSubmission => Boolean(row));
        return { item, submissions };
      }));
      const ownTeacherName = new Map(users.map((user) => [user.id, user.displayName]));
      return res.status(200).json({ items: submissionsByAssignment.map(({ item, submissions }) => ({
        ...item,
        createdByName: item.createdByName || ownTeacherName.get(item.createdBy) || 'Teacher',
        submissionCount: submissions.length,
        mySubmission: account.role === 'student' ? submissions.find((row) => row.studentId === account.id) || null : null,
        submissions: account.role === 'student' ? undefined : submissions.sort((a, b) => b.submittedAt - a.submittedAt),
      })).sort((a, b) => a.dueAt - b.dueAt) });
    }

    if (action === 'create-learning-assignment' && req.method === 'POST') {
      const staff = await requireStaff(req, res);
      if (!staff) return;
      const account = await currentSchoolAccount(req);
      if (!account) return res.status(401).json({ error: 'Please sign in again.' });
      const classroomId = clean(req.body.classroomId, 80);
      const classroom = await getJson<Classroom>(recordKey('classrooms', classroomId));
      if (!classroom || classroom.active === false) return res.status(404).json({ error: 'Active classroom not found.' });
      if (account.role === 'teacher' && !classroom.teacherIds.includes(account.id)) return res.status(403).json({ error: 'You can only assign activities to classrooms assigned to you.' });
      const courseId = clean(req.body.courseId, 80);
      const course = courseId ? await getJson<Course>(recordKey('courses', courseId)) : null;
      if (!course || !((course as any).classroomIds || []).includes(classroom.id) && !(course.batchIds || []).includes(classroom.batchId)) {
        return res.status(400).json({ error: 'Choose a course available in this classroom.' });
      }
      const chapterId = clean(req.body.chapterId, 80);
      if (chapterId && !course.chapters.some((chapter) => chapter.id === chapterId)) return res.status(400).json({ error: 'The selected chapter is not part of this course.' });
      const title = clean(req.body.title, 120), instructions = clean(req.body.instructions, 3000);
      const dueAt = Number(req.body.dueAt);
      const taskType = ['homework', 'practice', 'worksheet', 'written'].includes(req.body.taskType) ? req.body.taskType : 'homework';
      if (!title || instructions.length < 5 || !Number.isFinite(dueAt) || dueAt < now() + 60000) {
        return res.status(400).json({ error: 'Enter a title, clear instructions and a deadline at least one minute in the future.' });
      }
      const assignment: LearningAssignment = {
        id: randomUUID(), title, instructions, classroomId, batchId: classroom.batchId,
        courseId, chapterId, taskType, dueAt, createdBy: staff.id, createdByName: staff.displayName,
        createdAt: now(), updatedAt: now(), active: true,
      };
      await setJson(recordKey('lms-assignments', assignment.id), assignment);
      await addToSet('school:lms-assignments:index', assignment.id);
      const batch = await getJson<Batch>(recordKey('batches', classroom.batchId));
      for (const studentId of batch?.studentIds || []) {
        const message = assignment.title + ' is due ' + new Date(dueAt).toLocaleString('en-IN');
        const noticeId = randomUUID();
        await setJson('school:dd:notification:' + noticeId, { id: noticeId, studentId, title: 'New learning assignment', body: message, type: 'assignment', readAt: null, createdAt: now() });
        await addToSet('school:dd:notifications:student:' + studentId, noticeId);
      }
      return res.status(201).json({ assignment });
    }

    if (action === 'submit-learning-assignment' && req.method === 'POST') {
      const student = await studentFor(req, res);
      if (!student) return;
      const assignmentId = clean(req.body.assignmentId, 80);
      const assignment = await getJson<LearningAssignment>(recordKey('lms-assignments', assignmentId));
      if (!assignment || !assignment.active || assignment.batchId !== student.batchId) return res.status(404).json({ error: 'Assignment is not available in your batch.' });
      if (now() > assignment.dueAt) return res.status(409).json({ error: 'The submission deadline has passed.' });
      const answerText = clean(req.body.answerText, 10000);
      const resourceUrl = safeResourceUrl(req.body.resourceUrl);
      if (!answerText && !resourceUrl) return res.status(400).json({ error: 'Write an answer or provide a valid HTTPS resource link.' });
      const currentId = await redis(['GET', 'school:lms-submission:by-assignment-student:' + assignment.id + ':' + student.id]);
      const existing = typeof currentId === 'string' ? await getJson<LearningSubmission>(recordKey('lms-submissions', currentId)) : null;
      const submission: LearningSubmission = {
        id: existing?.id || randomUUID(), assignmentId: assignment.id, studentId: student.id,
        studentName: student.displayName, answerText, resourceUrl, status: 'submitted',
        feedback: existing?.feedback || '', submittedAt: existing?.submittedAt || now(), updatedAt: now(),
      };
      await setJson(recordKey('lms-submissions', submission.id), submission);
      await redis(['SET', 'school:lms-submission:by-assignment-student:' + assignment.id + ':' + student.id, submission.id]);
      await addToSet('school:lms-submissions:assignment:' + assignment.id, submission.id);
      await addToSet('school:lms-submissions:student:' + student.id, submission.id);
      return res.status(201).json({ submission });
    }

    if (action === 'review-learning-submission' && req.method === 'POST') {
      const staff = await requireStaff(req, res);
      if (!staff) return;
      const account = await currentSchoolAccount(req);
      if (!account) return res.status(401).json({ error: 'Please sign in again.' });
      const submissionId = clean(req.body.submissionId, 80);
      const submission = await getJson<LearningSubmission>(recordKey('lms-submissions', submissionId));
      const assignment = submission ? await getJson<LearningAssignment>(recordKey('lms-assignments', submission.assignmentId)) : null;
      if (!submission || !assignment) return res.status(404).json({ error: 'Student submission not found.' });
      const classroom = await getJson<Classroom>(recordKey('classrooms', assignment.classroomId));
      if (account.role === 'teacher' && (!classroom || !classroom.teacherIds.includes(account.id))) return res.status(403).json({ error: 'You cannot review submissions outside your assigned classrooms.' });
      const feedback = clean(req.body.feedback, 2500);
      if (!feedback) return res.status(400).json({ error: 'Enter feedback before publishing the review.' });
      const updated: LearningSubmission = { ...submission, status: 'reviewed', feedback, reviewedBy: staff.displayName, reviewedAt: now(), updatedAt: now() };
      await setJson(recordKey('lms-submissions', updated.id), updated);
      const noticeId = randomUUID();
      await setJson('school:dd:notification:' + noticeId, { id: noticeId, studentId: submission.studentId, title: 'Teacher feedback available', body: assignment.title + ': your teacher has reviewed your submission.', type: 'assignment', readAt: null, createdAt: now() });
      await addToSet('school:dd:notifications:student:' + submission.studentId, noticeId);
      return res.status(200).json({ submission: updated });
    }

    if (action === 'create-question' && req.method === 'POST') {
      const admin = await requireAdmin(req, res);
      if (!admin) return;
      const questions = validateQuestions([req.body.question || req.body]);
      const question = { ...questions[0], courseId: clean(req.body.courseId, 80), chapterId: clean(req.body.chapterId, 80), createdAt: now() };
      await putRecord('questions', question);
      return res.status(201).json({ question });
    }

    if (action === 'generate-paper' && req.method === 'POST') {
      const admin = await requireAdmin(req, res);
      if (!admin) return;
      if (!await enforceRateLimit(req, res, { scope: 'school-ai-paper', identity: admin.id, keyMode: 'identity', limit: 10, windowSeconds: 3600 })) return;
      const brief = {
        className: clean(req.body.className, 40), subject: clean(req.body.subject, 80),
        topic: clean(req.body.topic, 300), questionCount: Math.max(1, Math.min(50, Math.floor(Number(req.body.questionCount) || 10))),
        totalMarks: Math.max(1, Math.min(300, Math.floor(Number(req.body.totalMarks) || 50))),
        difficulty: clean(req.body.difficulty || 'mixed', 30), language: clean(req.body.language || 'English', 30),
        paperType: ['objective', 'written', 'mixed'].includes(req.body.paperType) ? req.body.paperType : 'objective',
        durationMinutes: Math.max(5, Math.min(300, Math.floor(Number(req.body.durationMinutes) || 60))),
      };
      if (!brief.subject || !brief.topic) return res.status(400).json({ error: 'Subject and chapter/topic are required.' });
      try {
        const generated = await groqJson(
          'You are an expert school examination setter. Return valid JSON only. Ensure questions are age-appropriate, unambiguous, curriculum-aligned, and the sum of question marks exactly equals totalMarks. For each objective question include 4 options and correctIndex as zero-based integer. For written questions include answerGuide and a criterion-based rubric. Do not include markdown fences.',
          'Create a draft question paper using this brief: ' + JSON.stringify(brief)
            + '. Return JSON with keys title, instructions, questions. Each question: prompt, type (objective or written), options (objective only), correctIndex (objective only), answerGuide, rubric, marks, difficulty.',
          7000,
        );
        const questions = validateQuestions(Array.isArray(generated.questions) ? generated.questions : []);
        if (questions.length !== brief.questionCount) {
          throw new Error('AI returned ' + questions.length + ' questions; ' + brief.questionCount + ' were requested. Generate the draft again.');
        }
        if (brief.paperType === 'objective' && questions.some((question) => question.type !== 'objective')) {
          throw new Error('The generated paper contains written questions, but Objective / MCQ was selected. Generate the draft again.');
        }
        if (brief.paperType === 'written' && questions.some((question) => question.type !== 'written')) {
          throw new Error('The generated paper contains MCQs, but Written was selected. Generate the draft again.');
        }
        if (brief.paperType === 'mixed' && (!questions.some((question) => question.type === 'objective') || !questions.some((question) => question.type === 'written'))) {
          throw new Error('A Mixed paper must contain both objective and written questions. Generate the draft again.');
        }
        const sum = questions.reduce((total, q) => total + q.marks, 0);
        if (sum !== brief.totalMarks) throw new Error('AI marks total ' + sum + ' does not match requested total ' + brief.totalMarks + '. Generate again with a corrected marks distribution.');
        const paper: Paper = {
          id: randomUUID(), title: clean(generated.title || (brief.subject + ' - ' + brief.topic), 120),
          subject: brief.subject, className: brief.className, paperType: brief.paperType,
          durationMinutes: brief.durationMinutes, totalMarks: sum, instructions: clean(generated.instructions || 'Answer all questions.', 1000),
          questions, status: 'draft', createdAt: now(), updatedAt: now(),
        };
        await putRecord('papers', paper);
        for (const question of questions) await putRecord('questions', { ...question, paperId: paper.id, courseId: '', chapterId: '', createdAt: now() });
        return res.status(201).json({ paper, draftSaved: true, requiresApproval: true });
      } catch (error) {
        console.error('AI paper generation failed', error);
        return res.status(502).json({ error: error instanceof Error ? error.message : 'AI paper generation failed.' });
      }
    }

    if (action === 'save-paper' && req.method === 'POST') {
      const admin = await requireAdmin(req, res);
      if (!admin) return;
      const questions = validateQuestions(Array.isArray(req.body.questions) ? req.body.questions : []);
      const totalMarks = questions.reduce((sum, q) => sum + q.marks, 0);
      const id = clean(req.body.id, 80) || randomUUID();
      const previous = await getJson<Paper>(recordKey('papers', id));
      if (previous?.status === 'scheduled') return res.status(409).json({ error: 'This paper is already scheduled. Duplicate it into a new draft before making changes.' });
      const paperType = ['objective', 'written', 'mixed'].includes(req.body.paperType) ? req.body.paperType : 'objective';
      const paper: Paper = {
        id, title: clean(req.body.title, 120), subject: clean(req.body.subject, 80),
        className: clean(req.body.className, 40), paperType, durationMinutes: Math.max(5, Math.min(300, Math.floor(Number(req.body.durationMinutes) || 60))),
        totalMarks, instructions: clean(req.body.instructions, 1000), questions,
        status: previous?.status || 'draft', createdAt: previous?.createdAt || now(), updatedAt: now(),
      };
      if (!paper.title || !paper.subject) return res.status(400).json({ error: 'Paper title and subject are required.' });
      await putRecord('papers', paper);
      return res.status(200).json({ paper });
    }

    if (action === 'schedule-paper' && req.method === 'POST') {
      const admin = await requireAdmin(req, res);
      if (!admin) return;
      const paperId = clean(req.body.paperId, 80);
      const paper = await getJson<Paper>(recordKey('papers', paperId));
      if (!paper) return res.status(404).json({ error: 'Paper not found.' });
      const batchIds = Array.isArray(req.body.batchIds) ? req.body.batchIds.map((x: unknown) => clean(x, 80)).filter(Boolean).slice(0, 50) : [];
      const studentIds = Array.isArray(req.body.studentIds) ? req.body.studentIds.map((x: unknown) => clean(x, 80)).filter(Boolean).slice(0, 500) : [];
      if (!batchIds.length && !studentIds.length) return res.status(400).json({ error: 'Select at least one batch or individual student.' });
      const startAt = Date.parse(String(req.body.startAt || ''));
      const endAt = Date.parse(String(req.body.endAt || ''));
      if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) return res.status(400).json({ error: 'Choose a valid start and end time.' });
      const allBatches = await records<Batch>('batches');
      const allStudents = await records<SchoolAccount>('students');
      if (batchIds.some((id: string) => !allBatches.some((b) => b.id === id))) return res.status(400).json({ error: 'One or more selected batches do not exist.' });
      if (studentIds.some((id: string) => !allStudents.some((s) => s.id === id && s.role === 'student'))) return res.status(400).json({ error: 'One or more selected student accounts do not exist.' });
      const assignment: Assignment = { id: randomUUID(), paperId, batchIds, studentIds, startAt, endAt, createdAt: now(), createdBy: admin.id };
      await putRecord('assignments', assignment);
      await setJson(recordKey('papers', paper.id), { ...paper, status: 'scheduled', updatedAt: now() });
      return res.status(201).json({ assignment });
    }

    if (action === 'reports' && req.method === 'GET') {
      const staff = await requireStaff(req, res);
      if (!staff) return;
      const rows = await makeReportRows();
      const evaluated = rows.filter((row) => row.status === 'graded');
      const scores = evaluated.map((row) => Number(row.percentage || 0));
      return res.status(200).json({
        rows,
        summary: {
          assigned: rows.length, submitted: rows.filter((row) => ['awaiting_review', 'awaiting_teacher_approval', 'graded'].includes(row.status)).length,
          inProgress: rows.filter((row) => row.status === 'in_progress').length,
          pending: rows.filter((row) => ['scheduled', 'not_started', 'missed'].includes(row.status)).length,
          awaitingReview: rows.filter((row) => ['awaiting_review', 'awaiting_teacher_approval'].includes(row.status)).length,
          evaluated: evaluated.length,
          averagePercentage: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0,
        },
      });
    }

    if (action === 'exam-start' && req.method === 'POST') {
      const student = await studentFor(req, res);
      if (!student) return;
      const assignmentId = clean(req.body.assignmentId, 80);
      const assignment = await getJson<Assignment>(recordKey('assignments', assignmentId));
      if (!assignment || !assignedTo(assignment, student)) return res.status(404).json({ error: 'This paper is not assigned to your account.' });
      if (now() < assignment.startAt) return res.status(403).json({ error: 'This paper is not available yet.' });
      if (now() > assignment.endAt) return res.status(403).json({ error: 'The exam window has closed.' });
      const existing = await assignmentAttempt(assignment.id, student.id);
      if (existing && existing.status !== 'in_progress') return res.status(409).json({ error: 'This exam has already been submitted.' });
      const paper = await getJson<Paper>(recordKey('papers', assignment.paperId));
      if (!paper) return res.status(404).json({ error: 'Paper not found.' });
      let attempt = existing;
      if (!attempt) {
        const startedAt = now();
        const candidate: Attempt = {
          id: randomUUID(), assignmentId: assignment.id, paperId: paper.id, studentId: student.id,
          status: 'in_progress', startedAt, deadlineAt: Math.min(startedAt + paper.durationMinutes * 60 * 1000, assignment.endAt),
          totalMarks: paper.totalMarks, lastSavedAt: startedAt,
        };
        await putRecord('attempts', candidate);
        await addToSet('school:attempts:student:' + student.id, candidate.id);
        const pointerKey = 'school:attempt:by-student:' + student.id + ':' + assignment.id;
        const reserved = await redis(['SET', pointerKey, candidate.id, 'NX']);
        if (reserved === 'OK') {
          attempt = candidate;
        } else {
          await redis(['SREM', INDEX.attempts, candidate.id]);
          await redis(['SREM', 'school:attempts:student:' + student.id, candidate.id]);
          await redis(['DEL', recordKey('attempts', candidate.id)]);
          attempt = await assignmentAttempt(assignment.id, student.id);
          if (!attempt) return res.status(409).json({ error: 'Another exam start is being processed. Please retry.' });
        }
      }
      if (now() > attempt.deadlineAt) {
        const expired = { ...attempt, status: 'expired' as const, submittedAt: now() };
        await setJson(recordKey('attempts', attempt.id), expired);
        return res.status(403).json({ error: 'Exam time is over. This attempt has expired.' });
      }
      return res.status(200).json({ attempt, paper: safePaper(paper, true) });
    }

    if (action === 'exam-save' && req.method === 'POST') {
      const student = await studentFor(req, res);
      if (!student) return;
      const attemptId = clean(req.body.attemptId, 80);
      const attempt = await getJson<Attempt>(recordKey('attempts', attemptId));
      if (!attempt || attempt.studentId !== student.id) return res.status(404).json({ error: 'Attempt not found.' });
      if (attempt.status !== 'in_progress' || now() > attempt.deadlineAt) return res.status(409).json({ error: 'This attempt is no longer editable.' });
      const paper = await getJson<Paper>(recordKey('papers', attempt.paperId));
      if (!paper) return res.status(404).json({ error: 'Paper not found.' });
      const questionId = clean(req.body.questionId, 80);
      const answerEntries = isPlainObject(req.body.answers)
        ? Object.entries(req.body.answers)
        : [[questionId, req.body.answer] as [string, unknown]];
      if (!isPlainObject(req.body.answers) && !paper.questions.some((q) => q.id === questionId)) {
        return res.status(400).json({ error: 'Question does not belong to this paper.' });
      }
      if (!answerEntries.length || answerEntries.length > 100) return res.status(400).json({ error: 'Send between 1 and 100 answer updates.' });
      const hset: Array<string | number> = ['HSET', 'school:attempt:answers:' + attempt.id];
      for (const [rawId, rawAnswer] of answerEntries) {
        const id = clean(rawId, 80);
        if (!paper.questions.some((q) => q.id === id)) return res.status(400).json({ error: 'An answer question does not belong to this paper.' });
        hset.push(id, JSON.stringify(answerValue(rawAnswer)));
      }
      await redis(hset);
      const updated = { ...attempt, lastSavedAt: now() };
      await setJson(recordKey('attempts', attempt.id), updated);
      return res.status(200).json({ saved: true, savedCount: answerEntries.length, savedAt: updated.lastSavedAt });
    }

    if (action === 'exam-resume' && req.method === 'GET') {
      const student = await studentFor(req, res);
      if (!student) return;
      const attemptId = clean(req.query.attemptId, 80);
      const attempt = await getJson<Attempt>(recordKey('attempts', attemptId));
      if (!attempt || attempt.studentId !== student.id) return res.status(404).json({ error: 'Attempt not found.' });
      if (attempt.status !== 'in_progress') return res.status(409).json({ error: 'Attempt is no longer active.' });
      if (now() > attempt.deadlineAt) {
        await setJson(recordKey('attempts', attempt.id), { ...attempt, status: 'expired', submittedAt: now() });
        return res.status(409).json({ error: 'Exam time is over. This attempt has expired.' });
      }
      const paper = await getJson<Paper>(recordKey('papers', attempt.paperId));
      if (!paper) return res.status(404).json({ error: 'Paper not found.' });
      return res.status(200).json({ attempt, paper: safePaper(paper, true), answers: await getAnswers(attempt.id) });
    }

    if (action === 'exam-submit' && req.method === 'POST') {
      const student = await studentFor(req, res);
      if (!student) return;
      const attemptId = clean(req.body.attemptId, 80);
      const attempt = await getJson<Attempt>(recordKey('attempts', attemptId));
      if (!attempt || attempt.studentId !== student.id) return res.status(404).json({ error: 'Attempt not found.' });
      if (attempt.status !== 'in_progress') return res.status(200).json({ attempt, receipt: attempt.submissionReceipt || null });
      if (now() > attempt.deadlineAt + 10000) {
        const expired = { ...attempt, status: 'expired' as const, submittedAt: now() };
        await setJson(recordKey('attempts', attempt.id), expired);
        return res.status(409).json({ error: 'The submission deadline has passed. Saved answers were not graded.' });
      }
      const paper = await getJson<Paper>(recordKey('papers', attempt.paperId));
      if (!paper) return res.status(404).json({ error: 'Paper not found.' });
      const finalAnswers = isPlainObject(req.body.answers) ? req.body.answers : {};
      const answerHset: Array<string | number> = ['HSET', 'school:attempt:answers:' + attempt.id];
      for (const [questionId, rawAnswer] of Object.entries(finalAnswers)) {
        if (!paper.questions.some((question) => question.id === questionId)) continue;
        answerHset.push(questionId, JSON.stringify(answerValue(rawAnswer)));
      }
      if (answerHset.length > 2) await redis(answerHset);
      const answers = await getAnswers(attempt.id);
      const objectiveQuestions = paper.questions.filter((q) => q.type === 'objective');
      const writtenQuestions = paper.questions.filter((q) => q.type === 'written');
      const objectiveMarks = objectiveQuestions.reduce((sum, q) => {
        const rawAnswer = answers[q.id];
        const selectedIndex = typeof rawAnswer === 'number'
          ? rawAnswer
          : typeof rawAnswer === 'string' && rawAnswer.trim() !== '' ? Number(rawAnswer) : Number.NaN;
        const validSelection = Number.isInteger(selectedIndex) && selectedIndex >= 0 && selectedIndex < (q.options || []).length;
        return sum + (validSelection && selectedIndex === Number(q.correctIndex) ? q.marks : 0);
      }, 0);
      const updated: Attempt = {
        ...attempt, status: writtenQuestions.length ? 'awaiting_review' : 'graded',
        submittedAt: now(), submissionReceipt: randomUUID(), objectiveMarks,
        ...(writtenQuestions.length ? {} : { finalMarks: objectiveMarks, percentage: Math.round((objectiveMarks / paper.totalMarks) * 10000) / 100 }),
      };
      await setJson(recordKey('attempts', attempt.id), updated);
      return res.status(200).json({ attempt: updated, receipt: updated.submissionReceipt, message: writtenQuestions.length ? 'Submitted. Written responses are awaiting evaluation.' : 'Submitted and auto-graded.' });
    }


    if (action === 'attempt-detail' && req.method === 'GET') {
      const staff = await requireStaff(req, res);
      if (!staff) return;
      const attemptId = clean(req.query.attemptId, 80);
      const attempt = await getJson<Attempt>(recordKey('attempts', attemptId));
      if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });
      const [paper, student, answers] = await Promise.all([
        getJson<Paper>(recordKey('papers', attempt.paperId)),
        getJson<SchoolAccount>('school:user:' + attempt.studentId),
        getAnswers(attempt.id),
      ]);
      if (!paper || !student) return res.status(404).json({ error: 'Attempt details are unavailable.' });
      return res.status(200).json({
        attempt,
        student: { id: student.id, username: student.username, displayName: student.displayName, rollNumber: student.rollNumber, batchId: student.batchId },
        paper,
        answers,
      });
    }

    if (action === 'ai-examine' && req.method === 'POST') {
      const staff = await requireStaff(req, res);
      if (!staff) return;
      if (!await enforceRateLimit(req, res, { scope: 'school-ai-examiner', identity: staff.id, keyMode: 'identity', limit: 60, windowSeconds: 3600 })) return;
      const attemptId = clean(req.body.attemptId, 80);
      const attempt = await getJson<Attempt>(recordKey('attempts', attemptId));
      if (!attempt || !['awaiting_review', 'awaiting_teacher_approval'].includes(attempt.status)) return res.status(404).json({ error: 'Submitted written attempt not found.' });
      const paper = await getJson<Paper>(recordKey('papers', attempt.paperId));
      if (!paper) return res.status(404).json({ error: 'Paper not found.' });
      const answers = await getAnswers(attempt.id);
      const written = paper.questions.filter((q) => q.type === 'written').map((q) => ({
        questionId: q.id, question: q.prompt, maxMarks: q.marks, rubric: q.rubric || q.answerGuide || '',
        answer: String(answers[q.id] || ''),
      }));
      const evaluation = await groqJson(
        'You are a careful school exam examiner. Assess only the provided written answers against each teacher rubric. Be fair and conservative. Never award more than maxMarks. Give criterion-linked feedback and evidence from the student answer. Confidence is 0 to 1. Return JSON only with an evaluations array containing questionId, suggestedMarks, feedback, evidence, confidence.',
        'Evaluate these anonymous responses: ' + JSON.stringify(written),
        5000,
      );
      const proposals = written.map((item) => {
        const proposed = Array.isArray(evaluation.evaluations) ? evaluation.evaluations.find((x: any) => x.questionId === item.questionId) : null;
        const confidence = Math.max(0, Math.min(1, Number(proposed?.confidence) || 0));
        return {
          questionId: item.questionId,
          suggestedMarks: Math.max(0, Math.min(item.maxMarks, Number(proposed?.suggestedMarks) || 0)),
          feedback: clean(proposed?.feedback, 1200), evidence: clean(proposed?.evidence, 1000), confidence,
        };
      });
      const updated = { ...attempt, status: 'awaiting_teacher_approval' as const, aiReview: proposals };
      await setJson(recordKey('attempts', attempt.id), updated);
      return res.status(200).json({ attempt: updated, review: proposals, requiresTeacherApproval: true });
    }

    if (action === 'approve-review' && req.method === 'POST') {
      const staff = await requireStaff(req, res);
      if (!staff) return;
      const attemptId = clean(req.body.attemptId, 80);
      const attempt = await getJson<Attempt>(recordKey('attempts', attemptId));
      if (!attempt || !['awaiting_review', 'awaiting_teacher_approval'].includes(attempt.status)) return res.status(404).json({ error: 'Attempt is not awaiting approval.' });
      const paper = await getJson<Paper>(recordKey('papers', attempt.paperId));
      if (!paper) return res.status(404).json({ error: 'Paper not found.' });
      const overrides = isPlainObject(req.body.marks) ? req.body.marks : {};
      const written = paper.questions.filter((q) => q.type === 'written');
      let writtenMarks = 0;
      const finalReview = written.map((q) => {
        const ai = attempt.aiReview?.find((x) => x.questionId === q.id);
        const supplied = Object.prototype.hasOwnProperty.call(overrides, q.id) ? Number(overrides[q.id]) : Number(ai?.suggestedMarks || 0);
        const mark = Math.max(0, Math.min(q.marks, Number.isFinite(supplied) ? supplied : 0));
        writtenMarks += mark;
        return { questionId: q.id, finalMarks: mark, aiSuggestedMarks: ai?.suggestedMarks ?? null, feedback: ai?.feedback || '' };
      });
      const finalMarks = Math.min(paper.totalMarks, Number(attempt.objectiveMarks || 0) + writtenMarks);
      const updated: Attempt = {
        ...attempt, status: 'graded', finalMarks,
        percentage: Math.round((finalMarks / paper.totalMarks) * 10000) / 100,
        teacherApprovedAt: now(), approvedBy: staff.displayName,
      };
      await setJson(recordKey('attempts', attempt.id), updated);
      return res.status(200).json({ attempt: updated, review: finalReview });
    }

    return res.status(404).json({ error: 'Unknown school API action: ' + action });
  } catch (error) {
    console.error('Guri Learn API error (' + action + ')', error);
    return res.status(503).json({ error: error instanceof Error ? error.message.slice(0, 260) : 'School service is temporarily unavailable.' });
  }
}
