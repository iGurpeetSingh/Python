import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  Activity, ArrowRight, Award, BookOpen, CalendarClock, CheckCircle2, ChevronDown,
  CircleHelp, ClipboardList, Clock3, Copy, FileCheck2, FileQuestion, FileText,
  GraduationCap, Layers3, Library, ListChecks, LockKeyhole, LogOut, Menu,
  Plus, RefreshCw, Save, Search, ShieldCheck, Sparkles, Users, X,
} from 'lucide-react';

type Role = 'admin' | 'teacher' | 'student';
type User = { id: string; username: string; displayName: string; role: Role; batchId?: string; rollNumber?: string; mustChangePassword?: boolean };
type Batch = { id: string; name: string; className: string; description: string; studentIds: string[] };
type Resource = { id: string; title: string; type: string; url: string; description: string };
type Chapter = { id: string; title: string; description: string; resources: Resource[] };
type Course = { id: string; name: string; subject: string; className: string; batchIds: string[]; chapters: Chapter[] };
type Question = { id: string; prompt: string; type: 'objective' | 'written'; options?: string[]; correctIndex?: number; answerGuide?: string; rubric?: string; marks: number; difficulty?: string };
type Paper = { id: string; title: string; subject: string; className: string; paperType: 'objective' | 'written' | 'mixed'; durationMinutes: number; totalMarks: number; instructions: string; questions: Question[]; status: string };
type Assignment = { id: string; paperId: string; batchIds: string[]; studentIds: string[]; startAt: number; endAt: number };
type ReportRow = { assignmentId: string; studentId: string; studentName: string; username: string; rollNumber: string; batchName: string; paperId: string; paperTitle: string; startAt: number; endAt: number; status: string; submittedAt: number | null; marks: number | null; totalMarks: number; percentage: number | null; attemptId: string | null };
type AdminData = { students: User[]; teachers: User[]; batches: Batch[]; courses: Course[]; papers: Paper[]; assignments: Assignment[]; questions: Question[]; reports: ReportRow[] };
type Attempt = { id: string; assignmentId: string; paperId: string; studentId: string; status: string; startedAt: number; deadlineAt: number; totalMarks: number; submissionReceipt?: string; submittedAt?: number; finalMarks?: number; objectiveMarks?: number; percentage?: number; aiReview?: Array<{ questionId: string; suggestedMarks: number; feedback: string; evidence: string; confidence: number }> };
type Exam = { attempt: Attempt; paper: Paper };
type ReviewDetails = { attempt: Attempt; student: { displayName: string; username: string; rollNumber: string; batchId: string }; paper: Paper; answers: Record<string, any> };

async function schoolApi<T = any>(action: string, method: 'GET' | 'POST' = 'GET', body?: any, query?: Record<string, string>): Promise<T> {
  const params = new URLSearchParams({ action, ...(query || {}) });
  const response = await fetch('/api/school?' + params.toString(), {
    method, credentials: 'same-origin',
    headers: method === 'POST' ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
    ...(method === 'POST' ? { body: JSON.stringify(body || {}) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || data?.detail || ('Request failed (' + response.status + ').'));
  return data as T;
}
async function legacyLogin(username: string, password: string) {
  const response = await fetch('/api/auth?action=login', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || 'Admin login failed.');
  return data;
}
function dateInput(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}
function prettyDate(value?: number | null) {
  if (!value) return '—';
  return new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}
function timeLeft(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return String(Math.floor(seconds / 3600)).padStart(2, '0') + ':' + String(Math.floor((seconds % 3600) / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
}
function PyramidLoader({ label = 'Loading…', compact = false }: { label?: string; compact?: boolean }) {
  return <div className={'gl-pyramid-status' + (compact ? ' compact' : '')} role="status" aria-live="polite">
    <div className="gl-pyramid-loader" aria-hidden="true"><div className="gl-pyramid-wrapper">
      <span className="gl-pyramid-side side1"/><span className="gl-pyramid-side side2"/>
      <span className="gl-pyramid-side side3"/><span className="gl-pyramid-side side4"/>
      <span className="gl-pyramid-shadow"/>
    </div></div>
    <span>{label}</span>
  </div>;
}
function Stat({ icon: Icon, label, value, note }: { icon: any; label: string; value: string | number; note?: string }) {
  return <div className="gl-stat"><span className="gl-stat-icon"><Icon size={18}/></span><small>{label}</small><strong>{value}</strong>{note && <em>{note}</em>}</div>;
}
function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={'gl-panel ' + className}>{children}</section>;
}
function Heading({ kicker, title, subtitle, action }: { kicker: string; title: string; subtitle?: string; action?: ReactNode }) {
  return <div className="gl-heading"><div><span>{kicker}</span><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</div>;
}
function Empty({ title, body }: { title: string; body: string }) {
  return <div className="gl-empty"><span><Library size={20}/></span><b>{title}</b><p>{body}</p></div>;
}
function Notice({ children, kind = 'info' }: { children: ReactNode; kind?: 'info' | 'error' | 'success' }) {
  return <div className={'gl-notice ' + kind}>{children}</div>;
}

function LoginScreen({ onLogin }: { onLogin: (role: 'student' | 'teacher' | 'admin', username: string, password: string) => Promise<void> }) {
  const [mode, setMode] = useState<'student' | 'teacher' | 'admin'>('student');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [setupReady, setSetupReady] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupKey, setSetupKey] = useState('');
  const [setupName, setSetupName] = useState('');
  const [setupUsername, setSetupUsername] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  useEffect(() => {
    schoolApi<{ setupReady: boolean }>('bootstrap-status').then((result) => setSetupReady(Boolean(result.setupReady))).catch(() => setSetupReady(false));
  }, []);
  const setupAdmin = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      await schoolApi('bootstrap-admin', 'POST', {
        setupKey, displayName: setupName, username: setupUsername, password: setupPassword,
      });
      await onLogin('admin', setupUsername, setupPassword);
    } catch (err) { setError(err instanceof Error ? err.message : 'Initial admin setup failed.'); }
    finally { setBusy(false); }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try { await onLogin(mode, username, password); }
    catch (err) { setError(err instanceof Error ? err.message : 'Sign in failed.'); }
    finally { setBusy(false); }
  };
  return <div className="gl-auth-screen">
    <div className="gl-auth-card">
      <div className="gl-auth-brand"><span><GraduationCap size={25}/></span><div><b>Guri<span>Learn</span></b><small>Student Learning Platform</small></div></div>
      <div className="gl-auth-intro"><span>WELCOME BACK</span><h1>Learning starts<br/>with one sign in.</h1><p>Access your courses, study material and scheduled assessments in one secure space.</p></div>
      <div className="gl-role-switch">
        <button className={mode === 'student' ? 'active' : ''} onClick={() => { setMode('student'); setError(''); }}>Student</button>
        <button className={mode === 'teacher' ? 'active' : ''} onClick={() => { setMode('teacher'); setError(''); }}>Teacher</button>
        <button className={mode === 'admin' ? 'active' : ''} onClick={() => { setMode('admin'); setError(''); }}>Admin</button>
      </div>
      <form className="gl-form" onSubmit={submit}>
        <label>Username<input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder={mode === 'student' ? 'Your student username' : mode === 'teacher' ? 'Your teacher username' : 'Admin username'} required/></label>
        <label>Password<input autoComplete={mode === 'student' ? 'current-password' : 'current-password'} type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter password" required/></label>
        {error && <Notice kind="error">{error}</Notice>}
        <button className="gl-button primary full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in securely'} <ArrowRight size={16}/></button>
      </form>
      {setupReady && <div className="gl-admin-setup">
        <button type="button" className="gl-text-button" onClick={() => { setSetupOpen(!setupOpen); setMode('admin'); setError(''); }}>{setupOpen ? 'Close initial setup' : 'First time here? Set up the institute admin'}</button>
        {setupOpen && <form className="gl-form gl-setup-form" onSubmit={setupAdmin}>
          <Notice kind="info">One-time setup is available only until the first admin account is created. Keep the setup key private.</Notice>
          <label>One-time setup key<input type="password" autoComplete="off" value={setupKey} onChange={(e) => setSetupKey(e.target.value)} required/></label>
          <label>Admin full name<input value={setupName} onChange={(e) => setSetupName(e.target.value)} required/></label>
          <label>Admin username<input value={setupUsername} onChange={(e) => setSetupUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} pattern="[a-z0-9_]{3,20}" required/></label>
          <label>Admin password<input type="password" autoComplete="new-password" minLength={12} maxLength={128} value={setupPassword} onChange={(e) => setSetupPassword(e.target.value)} required/><small>Use at least 12 characters. You choose this password.</small></label>
          <button className="gl-button primary" disabled={busy}>{busy ? 'Creating admin…' : 'Create initial admin account'} <ArrowRight size={15}/></button>
        </form>}
      </div>}
      <div className="gl-auth-foot"><ShieldCheck size={14}/> Student and teacher accounts are created by the institute admin.</div>
    </div>
    <div className="gl-auth-side"><div className="gl-auth-orbit one"/><div className="gl-auth-orbit two"/><div className="gl-auth-feature"><span><BookOpen size={34}/></span><b>Learn with clarity.</b><p>Study at your pace, practise with purpose and track your progress.</p></div><span className="gl-auth-float f1"><FileCheck2 size={18}/> Smart assessments</span><span className="gl-auth-float f2"><Sparkles size={18}/> AI-assisted learning</span></div>
    {busy && <div className="gl-loader-overlay"><PyramidLoader label={setupOpen ? 'Creating institute admin…' : 'Signing in securely…'}/></div>}
  </div>;
}

function AdminView({ user, data, refresh, logout, loading, loadError, notify }: { user: User; data: AdminData | null; refresh: () => Promise<void>; logout: () => Promise<void>; loading: boolean; loadError: string; notify: (message: string, kind?: 'success' | 'error' | 'info') => void }) {
  const [tab, setTab] = useState('overview');
  const [busy, setBusy] = useState(false);
  const [oneTimePassword, setOneTimePassword] = useState<{ username: string; password: string } | null>(null);
  const [batchForm, setBatchForm] = useState({ name: '', className: '', description: '' });
  const [studentForm, setStudentForm] = useState({ displayName: '', username: '', rollNumber: '', batchId: '' });
  const [teacherForm, setTeacherForm] = useState({ displayName: '', username: '' });
  const [courseForm, setCourseForm] = useState({ name: '', subject: '', className: '', batchId: '', chapters: '', resources: '' });
  const [paperForm, setPaperForm] = useState({ className: 'Class 10', subject: 'Mathematics', topic: '', questionCount: '10', totalMarks: '20', durationMinutes: '30', difficulty: 'mixed', language: 'English', paperType: 'objective' });
  const [draftPaper, setDraftPaper] = useState<Paper | null>(null);
  const [questionForm, setQuestionForm] = useState({ prompt: '', type: 'objective', marks: '1', options: '', correctIndex: '1', rubric: '' });
  const [scheduleForm, setScheduleForm] = useState({ paperId: '', startAt: dateInput(new Date(Date.now() + 10 * 60000)), endAt: dateInput(new Date(Date.now() + 70 * 60000)) });
  const [selectedBatches, setSelectedBatches] = useState<string[]>([]);
  const [selectedStudents, setSelectedStudents] = useState<string[]>([]);
  const [review, setReview] = useState<ReviewDetails | null>(null);
  const [reviewMarks, setReviewMarks] = useState<Record<string, string>>({});
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reportSearch, setReportSearch] = useState('');
  const [reportStatus, setReportStatus] = useState('all');
  const [search, setSearch] = useState('');
  const adminData = data || { students: [], teachers: [], batches: [], courses: [], papers: [], assignments: [], questions: [], reports: [] };
  const pendingReview = adminData.reports.filter((row) => row.attemptId && ['awaiting_review', 'awaiting_teacher_approval'].includes(row.status)).length;
  const adminNav = [
    { id: 'overview', label: 'Overview', icon: Activity },
    { id: 'students', label: 'Students & Batches', icon: Users },
    { id: 'courses', label: 'Courses & Material', icon: BookOpen },
    { id: 'paper', label: 'AI Paper Creator', icon: Sparkles },
    { id: 'questionbank', label: 'Question Bank', icon: Library },
    { id: 'schedule', label: 'Paper Schedule', icon: CalendarClock },
    { id: 'reports', label: 'Reports & Examiner', icon: ClipboardList },
  ];
  const nav = user.role === 'teacher' ? adminNav.filter((item) => ['overview', 'reports'].includes(item.id)) : adminNav;
  const run = async (action: string, body: any, success: string): Promise<boolean> => {
    setBusy(true);
    try { await schoolApi(action, 'POST', body); await refresh(); notify(success, 'success'); return true; }
    catch (error) { notify(error instanceof Error ? error.message : 'Operation failed.', 'error'); return false; }
    finally { setBusy(false); }
  };
  const createBatch = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await schoolApi('create-batch', 'POST', batchForm);
      setBatchForm({ name: '', className: '', description: '' });
      await refresh(); notify('Batch created successfully.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Batch could not be created.', 'error'); }
    finally { setBusy(false); }
  };
  const createStudent = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setOneTimePassword(null);
    try {
      const result = await schoolApi<{ student: User; temporaryPassword: string }>('create-student', 'POST', studentForm);
      setOneTimePassword({ username: result.student.username, password: result.temporaryPassword });
      setStudentForm({ displayName: '', username: '', rollNumber: '', batchId: studentForm.batchId });
      await refresh(); notify('Verified student account created. Save the temporary password now.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Student account could not be created.', 'error'); }
    finally { setBusy(false); }
  };
  const createTeacher = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setOneTimePassword(null);
    try {
      const result = await schoolApi<{ teacher: User; temporaryPassword: string }>('create-teacher', 'POST', teacherForm);
      setOneTimePassword({ username: result.teacher.username, password: result.temporaryPassword });
      setTeacherForm({ displayName: '', username: '' });
      await refresh(); notify('Teacher account created. Save the temporary password now.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Teacher account could not be created.', 'error'); }
    finally { setBusy(false); }
  };
  const createCourse = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true);
    try {
      const names = courseForm.chapters.split('\n').map((x) => x.trim()).filter(Boolean);
      const grouped: Record<string, Resource[]> = {};
      courseForm.resources.split('\n').map((line) => line.split('|').map((x) => x.trim())).filter((p) => p.length >= 4).forEach((parts) => {
        const chapterName = parts[0];
        if (!grouped[chapterName]) grouped[chapterName] = [];
        grouped[chapterName].push({ id: '', type: parts[1], title: parts[2], url: parts[3], description: parts[4] || '' });
        if (!names.includes(chapterName)) names.push(chapterName);
      });
      const chapters = names.map((title) => ({ id: '', title, description: '', resources: grouped[title] || [] }));
      await schoolApi('save-course', 'POST', {
        name: courseForm.name, subject: courseForm.subject, className: courseForm.className,
        batchIds: courseForm.batchId && courseForm.batchId !== 'all' ? [courseForm.batchId] : [], chapters,
      });
      setCourseForm({ name: '', subject: '', className: '', batchId: '', chapters: '', resources: '' });
      await refresh(); notify('Course, chapters and study material saved.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Course could not be saved.', 'error'); }
    finally { setBusy(false); }
  };
  const generatePaper = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setDraftPaper(null);
    try {
      const result = await schoolApi<{ paper: Paper }>('generate-paper', 'POST', {
        ...paperForm, questionCount: Number(paperForm.questionCount), totalMarks: Number(paperForm.totalMarks),
        durationMinutes: Number(paperForm.durationMinutes),
      });
      setDraftPaper(result.paper); await refresh(); notify('AI draft created. Check every question and answer key before approval.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'AI paper generation failed.', 'error'); }
    finally { setBusy(false); }
  };
  const updateQuestion = (questionId: string, patch: Partial<Question>) => {
    setDraftPaper((current) => current ? {
      ...current, questions: current.questions.map((q) => q.id === questionId ? { ...q, ...patch } : q),
    } : current);
  };
  const savePaper = async () => {
    if (!draftPaper) return;
    setBusy(true);
    try {
      const result = await schoolApi<{ paper: Paper }>('save-paper', 'POST', draftPaper);
      setDraftPaper(result.paper); await refresh(); notify('Paper draft saved. It is not published until scheduled.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Paper could not be saved.', 'error'); }
    finally { setBusy(false); }
  };
  const createQuestion = async (event: FormEvent) => {
    event.preventDefault();
    const question: any = { prompt: questionForm.prompt, type: questionForm.type, marks: Number(questionForm.marks) };
    if (questionForm.type === 'objective') {
      question.options = questionForm.options.split('\n').map((x) => x.trim()).filter(Boolean);
      question.correctIndex = Number(questionForm.correctIndex) - 1;
    } else {
      question.rubric = questionForm.rubric; question.answerGuide = questionForm.rubric;
    }
    const saved = await run('create-question', { question }, 'Question added to the bank.');
    if (saved) setQuestionForm({ prompt: '', type: 'objective', marks: '1', options: '', correctIndex: '1', rubric: '' });
  };
  const schedulePaper = async (event: FormEvent) => {
    event.preventDefault();
    const scheduled = await run('schedule-paper', {
      paperId: scheduleForm.paperId, startAt: new Date(scheduleForm.startAt).toISOString(),
      endAt: new Date(scheduleForm.endAt).toISOString(), batchIds: selectedBatches, studentIds: selectedStudents,
    }, 'Paper scheduled and assigned to the selected accounts.');
    if (scheduled) { setSelectedBatches([]); setSelectedStudents([]); }
  };
  const openReview = async (attemptId: string) => {
    setReviewBusy(true);
    try {
      const detail = await schoolApi<ReviewDetails>('attempt-detail', 'GET', undefined, { attemptId });
      setReview(detail);
      const initial: Record<string, string> = {};
      (detail.attempt.aiReview || []).forEach((item: any) => { initial[item.questionId] = String(item.suggestedMarks); });
      setReviewMarks(initial); setTab('reports');
    } catch (error) { notify(error instanceof Error ? error.message : 'Could not open submission.', 'error'); }
    finally { setReviewBusy(false); }
  };
  const runAiExaminer = async () => {
    if (!review) return; setReviewBusy(true);
    try {
      await schoolApi('ai-examine', 'POST', { attemptId: review.attempt.id });
      const detail = await schoolApi<ReviewDetails>('attempt-detail', 'GET', undefined, { attemptId: review.attempt.id });
      setReview(detail);
      const initial: Record<string, string> = {};
      (detail.attempt.aiReview || []).forEach((item: any) => { initial[item.questionId] = String(item.suggestedMarks); });
      setReviewMarks(initial);
      notify('AI examiner proposed marks. Teacher approval is still required.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'AI Examiner failed.', 'error'); }
    finally { setReviewBusy(false); }
  };
  const approveReview = async () => {
    if (!review) return; setReviewBusy(true);
    try {
      await schoolApi('approve-review', 'POST', { attemptId: review.attempt.id, marks: Object.fromEntries(Object.entries(reviewMarks).map(([key, value]) => [key, Number(value)])) });
      setReview(null); await refresh(); notify('Marks approved and result published to the student.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Approval failed.', 'error'); }
    finally { setReviewBusy(false); }
  };
  const filteredReports = adminData.reports.filter((row) => {
    const term = reportSearch.trim().toLowerCase();
    const matches = !term || [row.studentName, row.username, row.rollNumber, row.paperTitle, row.batchName].some((v) => String(v || '').toLowerCase().includes(term));
    return matches && (reportStatus === 'all' || row.status === reportStatus);
  });
  const filteredStudents = adminData.students.filter((student) => !search || [student.displayName, student.username, student.rollNumber].some((v) => String(v || '').toLowerCase().includes(search.toLowerCase())));
  const copyPassword = async () => {
    if (!oneTimePassword) return;
    try { await navigator.clipboard.writeText('Username: ' + oneTimePassword.username + '\nTemporary password: ' + oneTimePassword.password); notify('Student credentials copied.', 'success'); }
    catch { notify('Clipboard access was blocked. Copy the password manually.', 'error'); }
  };

  return <div className="gl-shell">
    <aside className="gl-side">
      <div className="gl-brand"><span><GraduationCap size={22}/></span><b>Guri<span>Learn</span></b></div>
      <div className="gl-side-tag"><ShieldCheck size={13}/> {user.role === 'admin' ? 'ADMIN WORKSPACE' : 'TEACHER WORKSPACE'}</div>
      <nav>{nav.map((item) => { const Icon = item.icon; return <button key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => { setTab(item.id); setReview(null); }}><Icon size={17}/>{item.label}</button>; })}</nav>
      <div className="gl-side-bottom"><div className="gl-support"><Sparkles size={18}/><b>Learning operations</b><p>Manage your institute's courses, papers and student progress.</p></div><div className="gl-account"><span className="gl-avatar">{user.displayName.slice(0, 1).toUpperCase()}</span><span><b>{user.displayName}</b><small>{user.role === 'admin' ? 'Platform admin' : 'Teacher account'}</small></span><button type="button" className="gl-icon-button" onClick={() => void logout()} title="Sign out" aria-label="Sign out"><LogOut size={15}/></button></div></div>
    </aside>
    <main className="gl-main">
      <header className="gl-top"><div><span>GURI LEARN</span><b>{nav.find((item) => item.id === tab)?.label || 'Admin workspace'}</b></div><div className="gl-top-right"><span className="gl-role-chip">{user.role.toUpperCase()}</span><button className="gl-icon-button" onClick={() => void refresh()} title="Refresh data" aria-label="Refresh data"><RefreshCw size={16}/></button><button type="button" className="gl-icon-button gl-mobile-logout" onClick={() => void logout()} title="Sign out" aria-label="Sign out"><LogOut size={16}/></button></div></header>
      <div className="gl-content">
        {loading && <div className="gl-loading" role="status"><RefreshCw size={15}/> Loading institute records…</div>}
        {loadError && <Notice kind="error"><span>{loadError}</span> <button type="button" className="gl-text-button" onClick={() => void refresh()}>Retry</button></Notice>}
        {tab === 'overview' && <>
          <Heading kicker="INSTITUTE OVERVIEW" title={'Welcome, ' + user.displayName} subtitle="A consolidated view of students, scheduled papers and evaluation." action={<button className="gl-button outline" onClick={() => void refresh()}><RefreshCw size={15}/> Refresh data</button>}/>
          <div className="gl-stats">
            <Stat icon={Users} label="Student accounts" value={adminData.students.length} note="Admin-created accounts"/>
            <Stat icon={Layers3} label="Active batches" value={adminData.batches.length} note="Batch enrolments"/>
            <Stat icon={BookOpen} label="Courses" value={adminData.courses.length} note="Stored course records"/>
            <Stat icon={FileQuestion} label="Paper drafts & exams" value={adminData.papers.length} note="Question papers"/>
          </div>
          <div className="gl-two-col"><Panel><div className="gl-panel-title"><div><span>ASSESSMENT TRACKER</span><h3>Submission snapshot</h3></div><button className="gl-text-button" onClick={() => setTab('reports')}>Open reports <ArrowRight size={14}/></button></div><div className="gl-progress-row"><span>Assigned</span><b>{adminData.reports.length}</b></div><div className="gl-progress-row"><span>Submitted</span><b>{adminData.reports.filter((r) => ['awaiting_review', 'awaiting_teacher_approval', 'graded'].includes(r.status)).length}</b></div><div className="gl-progress-row"><span>In progress</span><b>{adminData.reports.filter((r) => r.status === 'in_progress').length}</b></div><div className="gl-progress-row"><span>Awaiting teacher review</span><b>{pendingReview}</b></div></Panel>
          {user.role === 'admin' && <Panel><div className="gl-panel-title"><div><span>QUICK ACTIONS</span><h3>Manage learning</h3></div><Sparkles size={18}/></div><div className="gl-shortcuts"><button onClick={() => setTab('students')}><Users size={17}/> Create student</button><button onClick={() => setTab('courses')}><BookOpen size={17}/> Add course</button><button onClick={() => setTab('paper')}><Sparkles size={17}/> Generate paper</button><button onClick={() => setTab('schedule')}><CalendarClock size={17}/> Schedule exam</button></div></Panel>}</div>
          {user.role === 'admin' && <Panel><div className="gl-panel-title"><div><span>RECENT SUBMISSIONS</span><h3>Latest student activity</h3></div><button className="gl-text-button" onClick={() => setTab('reports')}>View all <ArrowRight size={14}/></button></div><ReportTable rows={adminData.reports.slice(0, 6)} onReview={openReview}/></Panel>}
        </>}
        {tab === 'students' && <>
          <Heading kicker="ACCOUNT MANAGEMENT" title="Students & Batches" subtitle="Create individual verified student accounts and organise them into classes."/>
          <div className="gl-two-col">
            <Panel><div className="gl-panel-title"><div><span>NEW BATCH</span><h3>Create a batch</h3></div><Layers3 size={18}/></div><form className="gl-form gl-grid-form" onSubmit={createBatch}><label>Batch name<input value={batchForm.name} onChange={(e) => setBatchForm({ ...batchForm, name: e.target.value })} placeholder="e.g. Class 10 - Morning" required/></label><label>Class / grade<input value={batchForm.className} onChange={(e) => setBatchForm({ ...batchForm, className: e.target.value })} placeholder="e.g. Class 10"/></label><label className="span-two">Description<input value={batchForm.description} onChange={(e) => setBatchForm({ ...batchForm, description: e.target.value })} placeholder="Optional batch details"/></label><button className="gl-button primary" disabled={busy}><Plus size={15}/> Create batch</button></form>
              <div className="gl-batch-list">{adminData.batches.map((batch) => <div key={batch.id}><span><b>{batch.name}</b><small>{batch.className || 'Class not set'}</small></span><em>{batch.studentIds?.length || adminData.students.filter((s) => s.batchId === batch.id).length} students</em></div>)}{!adminData.batches.length && <Empty title="No batches yet" body="Create a batch before enrolling students."/>}</div>
            </Panel>
            <Panel><div className="gl-panel-title"><div><span>VERIFIED ACCOUNT</span><h3>Create student login</h3></div><LockKeyhole size={18}/></div><form className="gl-form gl-grid-form" onSubmit={createStudent}><label>Student full name<input value={studentForm.displayName} onChange={(e) => setStudentForm({ ...studentForm, displayName: e.target.value })} placeholder="Student name" required/></label><label>Username<input value={studentForm.username} onChange={(e) => setStudentForm({ ...studentForm, username: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })} placeholder="student_01" pattern="[a-z0-9_]{3,20}" required/></label><label>Roll number<input value={studentForm.rollNumber} onChange={(e) => setStudentForm({ ...studentForm, rollNumber: e.target.value })} placeholder="Optional roll number"/></label><label>Assign batch<select value={studentForm.batchId} onChange={(e) => setStudentForm({ ...studentForm, batchId: e.target.value })}><option value="">Not assigned</option>{adminData.batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label><button className="gl-button primary" disabled={busy}><Plus size={15}/> Create student account</button></form>
              {oneTimePassword && <div className="gl-credentials"><div><CheckCircle2 size={17}/><b>Account created — save these credentials</b></div><p>Username: <strong>{oneTimePassword.username}</strong></p><p>Temporary password: <code>{oneTimePassword.password}</code></p><small>The student must set a new password after first login. This password is shown only once.</small><button className="gl-button outline" onClick={() => void copyPassword()}><Copy size={14}/> Copy credentials</button></div>}
            </Panel>
            <Panel><div className="gl-panel-title"><div><span>TEACHER ACCESS</span><h3>Create teacher login</h3></div><ShieldCheck size={18}/></div><form className="gl-form" onSubmit={createTeacher}><label>Teacher full name<input value={teacherForm.displayName} onChange={(e) => setTeacherForm({ ...teacherForm, displayName: e.target.value })} placeholder="Teacher name" required/></label><label>Username<input value={teacherForm.username} onChange={(e) => setTeacherForm({ ...teacherForm, username: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })} placeholder="teacher_01" pattern="[a-z0-9_]{3,20}" required/></label><button className="gl-button primary" disabled={busy}><Plus size={15}/> Create teacher account</button></form><div className="gl-batch-list">{adminData.teachers.map((teacher) => <div key={teacher.id}><span><b>{teacher.displayName}</b><small>@{teacher.username}</small></span><em>Teacher</em></div>)}{!adminData.teachers.length && <small className="gl-muted-copy">No teacher accounts created yet.</small>}</div></Panel>
          </div>
          <Panel><div className="gl-panel-title"><div><span>STUDENT DIRECTORY</span><h3>All student accounts ({adminData.students.length})</h3></div><label className="gl-search"><Search size={14}/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, username or roll no."/></label></div><div className="gl-table-wrap"><table className="gl-table"><thead><tr><th>STUDENT</th><th>USERNAME</th><th>ROLL NO.</th><th>BATCH</th><th>ACCOUNT</th></tr></thead><tbody>{filteredStudents.map((student) => <tr key={student.id}><td><b>{student.displayName}</b></td><td>@{student.username}</td><td>{student.rollNumber || '—'}</td><td>{adminData.batches.find((b) => b.id === student.batchId)?.name || 'Unassigned'}</td><td><span className="gl-status success">Verified</span></td></tr>)}</tbody></table>{!filteredStudents.length && <Empty title="No student accounts" body="Create student accounts to populate this list."/>}</div></Panel>
        </>}
        {tab === 'courses' && <>
          <Heading kicker="CURRICULUM BUILDER" title="Courses & Study Material" subtitle="Save real course, chapter and learning-resource records for assigned batches."/>
          <Panel><div className="gl-panel-title"><div><span>CREATE COURSE</span><h3>Course content</h3></div><BookOpen size={18}/></div><form className="gl-form gl-grid-form" onSubmit={createCourse}><label>Course name<input value={courseForm.name} onChange={(e) => setCourseForm({ ...courseForm, name: e.target.value })} placeholder="Mathematics" required/></label><label>Subject<input value={courseForm.subject} onChange={(e) => setCourseForm({ ...courseForm, subject: e.target.value })} placeholder="Mathematics" required/></label><label>Class / grade<input value={courseForm.className} onChange={(e) => setCourseForm({ ...courseForm, className: e.target.value })} placeholder="Class 10"/></label><label>Visible to batch<select value={courseForm.batchId} onChange={(e) => setCourseForm({ ...courseForm, batchId: e.target.value })}><option value="all">All batches</option>{adminData.batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label className="span-two">Chapter titles (one per line)<textarea rows={3} value={courseForm.chapters} onChange={(e) => setCourseForm({ ...courseForm, chapters: e.target.value })} placeholder={'Linear Equations\nPolynomials\nQuadratic Equations'}/></label><label className="span-two">Study resources (one per line: Chapter | Type | Title | URL | Description)<textarea rows={5} value={courseForm.resources} onChange={(e) => setCourseForm({ ...courseForm, resources: e.target.value })} placeholder={'Linear Equations | PDF | Chapter Notes | https://example.com/notes.pdf | Class notes\nLinear Equations | Video | Lesson 1 | https://example.com/video | Video explanation'}/><small>Types: PDF, Video, Notes, Worksheet or Link. Use https:// links or a site-relative path.</small></label><button className="gl-button primary" disabled={busy}><Save size={15}/> Save course and materials</button></form></Panel>
          <div className="gl-course-admin-grid">{adminData.courses.map((course) => <Panel key={course.id}><div className="gl-course-card-head"><span className="gl-course-symbol"><BookOpen size={18}/></span><span className="gl-status">{course.className || 'All classes'}</span></div><h3>{course.name}</h3><p>{course.subject} · {course.chapters.length} chapters</p>{course.chapters.map((chapter) => <div className="gl-chapter-line" key={chapter.id}><b>{chapter.title}</b><small>{chapter.resources.length} resources</small></div>)}</Panel>)}{!adminData.courses.length && <Panel><Empty title="No courses created" body="Use the course form to add subjects, chapters and study resources."/></Panel>}</div>
        </>}
        {tab === 'paper' && <>
          <Heading kicker="AI ASSESSMENT STUDIO" title="AI Paper Creator" subtitle="Describe the paper requirements. AI generates a draft for admin review — never auto-published."/>
          <div className="gl-two-col paper-studio-grid"><Panel><div className="gl-panel-title"><div><span>GENERATE A DRAFT</span><h3>Paper requirements</h3></div><Sparkles size={18}/></div><form className="gl-form gl-grid-form" onSubmit={generatePaper}><label>Class / grade<input value={paperForm.className} onChange={(e) => setPaperForm({ ...paperForm, className: e.target.value })}/></label><label>Subject<input value={paperForm.subject} onChange={(e) => setPaperForm({ ...paperForm, subject: e.target.value })} required/></label><label className="span-two">Chapter / topic<input value={paperForm.topic} onChange={(e) => setPaperForm({ ...paperForm, topic: e.target.value })} placeholder="e.g. Linear Equations in Two Variables" required/></label><label>Question count<input type="number" min="1" max="50" value={paperForm.questionCount} onChange={(e) => setPaperForm({ ...paperForm, questionCount: e.target.value })}/></label><label>Total marks<input type="number" min="1" max="300" value={paperForm.totalMarks} onChange={(e) => setPaperForm({ ...paperForm, totalMarks: e.target.value })}/></label><label>Duration (minutes)<input type="number" min="5" max="300" value={paperForm.durationMinutes} onChange={(e) => setPaperForm({ ...paperForm, durationMinutes: e.target.value })}/></label><label>Difficulty<select value={paperForm.difficulty} onChange={(e) => setPaperForm({ ...paperForm, difficulty: e.target.value })}><option value="easy">Easy</option><option value="mixed">Mixed</option><option value="moderate">Moderate</option><option value="hard">Hard</option></select></label><label>Paper type<select value={paperForm.paperType} onChange={(e) => setPaperForm({ ...paperForm, paperType: e.target.value })}><option value="objective">Objective / MCQ</option><option value="written">Written</option><option value="mixed">Mixed</option></select></label><label>Language<select value={paperForm.language} onChange={(e) => setPaperForm({ ...paperForm, language: e.target.value })}><option>English</option><option>Hindi</option><option>Hindi + English</option></select></label><button className="gl-button primary" disabled={busy}><Sparkles size={15}/> {busy ? 'Generating…' : 'Generate AI paper draft'}</button></form></Panel>
            <Panel><div className="gl-panel-title"><div><span>CONTENT PIPELINE</span><h3>Review before release</h3></div><ShieldCheck size={18}/></div><ol className="gl-steps"><li><b>Generate</b><p>AI drafts questions, answer keys and written marking rubrics.</p></li><li><b>Verify</b><p>Check syllabus, question wording, answers and total marks.</p></li><li><b>Save</b><p>Keep the paper in draft status. Nothing is visible to students yet.</p></li><li><b>Schedule</b><p>Choose a release window and assign batches or selected student accounts.</p></li></ol><Notice kind="info">AI-generated questions are suggestions. A teacher/admin must validate the answers before the paper is assigned.</Notice></Panel></div>
          {draftPaper && <Panel className="gl-paper-editor"><div className="gl-panel-title"><div><span>EDITABLE DRAFT · {draftPaper.questions.length} QUESTIONS</span><h3>{draftPaper.title}</h3><p>{draftPaper.subject} · {draftPaper.className} · {draftPaper.durationMinutes} min · {draftPaper.totalMarks} marks</p></div><span className="gl-status warning">Draft — not published</span></div><label className="gl-single-field">Paper title<input value={draftPaper.title} onChange={(e) => setDraftPaper({ ...draftPaper, title: e.target.value })}/></label>{draftPaper.questions.map((q, index) => <div className="gl-question-editor" key={q.id}><div className="gl-question-index">Q{index + 1}</div><div className="gl-question-fields"><label>Question<textarea rows={2} value={q.prompt} onChange={(e) => updateQuestion(q.id, { prompt: e.target.value })}/></label><div className="gl-question-subfields"><label>Marks<input type="number" min="1" max="100" value={q.marks} onChange={(e) => updateQuestion(q.id, { marks: Number(e.target.value) })}/></label><span className="gl-status">{q.type}</span></div>{q.type === 'objective' ? <><label>Options (one per line)<textarea rows={4} value={(q.options || []).join('\n')} onChange={(e) => updateQuestion(q.id, { options: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean) })}/></label><label>Correct option number (1-based)<input type="number" min="1" max={(q.options || []).length} value={Number(q.correctIndex || 0) + 1} onChange={(e) => updateQuestion(q.id, { correctIndex: Number(e.target.value) - 1 })}/></label></> : <label>Marking rubric / answer guide<textarea rows={3} value={q.rubric || q.answerGuide || ''} onChange={(e) => updateQuestion(q.id, { rubric: e.target.value, answerGuide: e.target.value })}/></label>}</div></div>)}<div className="gl-editor-foot"><span>Current marks total: <b>{draftPaper.questions.reduce((sum, q) => sum + Number(q.marks || 0), 0)}</b></span><button className="gl-button primary" disabled={busy} onClick={() => void savePaper()}><Save size={15}/> Save verified draft</button></div></Panel>}
          <Panel><div className="gl-panel-title"><div><span>SAVED PAPERS</span><h3>Draft and scheduled papers</h3></div></div><div className="gl-paper-list">{adminData.papers.map((paper) => <div key={paper.id}><span><b>{paper.title}</b><small>{paper.subject} · {paper.questions.length} questions · {paper.totalMarks} marks</small></span><span className={'gl-status ' + (paper.status === 'scheduled' ? 'success' : 'warning')}>{paper.status}</span><button className="gl-button outline small" disabled={paper.status === 'scheduled'} onClick={() => setDraftPaper(paper)}>{paper.status === 'scheduled' ? 'Locked' : 'Edit draft'}</button></div>)}{!adminData.papers.length && <Empty title="No question papers" body="Generate a paper to start building your question library."/>}</div></Panel>
        </>}
        {tab === 'questionbank' && <>
          <Heading kicker="QUESTION LIBRARY" title="Question Bank" subtitle="Build a reusable question pool with answer keys and written marking rubrics."/>
          <div className="gl-two-col"><Panel><div className="gl-panel-title"><div><span>ADD QUESTION</span><h3>New bank question</h3></div><Plus size={18}/></div><form className="gl-form" onSubmit={createQuestion}><label>Question<textarea rows={4} value={questionForm.prompt} onChange={(e) => setQuestionForm({ ...questionForm, prompt: e.target.value })} required/></label><div className="gl-form-two"><label>Question type<select value={questionForm.type} onChange={(e) => setQuestionForm({ ...questionForm, type: e.target.value })}><option value="objective">Objective / MCQ</option><option value="written">Written answer</option></select></label><label>Marks<input type="number" min="1" max="100" value={questionForm.marks} onChange={(e) => setQuestionForm({ ...questionForm, marks: e.target.value })}/></label></div>{questionForm.type === 'objective' ? <><label>Options (one per line)<textarea rows={4} value={questionForm.options} onChange={(e) => setQuestionForm({ ...questionForm, options: e.target.value })} placeholder={'Option A\nOption B\nOption C\nOption D'}/></label><label>Correct option number (1-based)<input type="number" min="1" max={questionForm.options.split('\n').filter((x) => x.trim()).length || 1} required value={questionForm.correctIndex} onChange={(e) => setQuestionForm({ ...questionForm, correctIndex: e.target.value })}/></label></> : <label>Marking rubric<textarea rows={4} value={questionForm.rubric} onChange={(e) => setQuestionForm({ ...questionForm, rubric: e.target.value })} required/></label>}<button className="gl-button primary" disabled={busy}><Plus size={15}/> Add to question bank</button></form></Panel>
            <Panel><div className="gl-panel-title"><div><span>QUESTION BANK SUMMARY</span><h3>{adminData.questions.length} saved questions</h3></div><Library size={18}/></div><div className="gl-stats compact"><Stat icon={ListChecks} label="Objective" value={adminData.questions.filter((q) => q.type === 'objective').length}/><Stat icon={FileText} label="Written" value={adminData.questions.filter((q) => q.type === 'written').length}/></div><p className="gl-muted-copy">AI-generated paper questions are added to this reusable bank when the draft is created. Verify each answer before using it in an exam.</p></Panel></div>
          <Panel><div className="gl-panel-title"><div><span>ALL QUESTIONS</span><h3>Reusable question library</h3></div></div><div className="gl-question-bank-list">{adminData.questions.map((q, index) => <div key={q.id}><span className="gl-question-number">{index + 1}</span><span><b>{q.prompt}</b><small>{q.type} · {q.marks} marks {q.options?.length ? '· ' + q.options.length + ' options' : ''}</small></span></div>)}{!adminData.questions.length && <Empty title="Question bank is empty" body="Add a question manually or generate an AI paper draft."/>}</div></Panel>
        </>}
        {tab === 'schedule' && <>
          <Heading kicker="ASSESSMENT DELIVERY" title="Paper Scheduling" subtitle="Publish papers to selected batches or specific verified student accounts."/>
          <Panel><div className="gl-panel-title"><div><span>NEW ASSIGNMENT</span><h3>Schedule an examination</h3></div><CalendarClock size={18}/></div><form className="gl-form gl-grid-form" onSubmit={schedulePaper}><label className="span-two">Select saved paper<select value={scheduleForm.paperId} onChange={(e) => setScheduleForm({ ...scheduleForm, paperId: e.target.value })} required><option value="">Choose a draft paper</option>{adminData.papers.map((p) => <option key={p.id} value={p.id}>{p.title} · {p.totalMarks} marks</option>)}</select></label><label>Start date & time<input type="datetime-local" value={scheduleForm.startAt} onChange={(e) => setScheduleForm({ ...scheduleForm, startAt: e.target.value })} required/></label><label>Deadline / close time<input type="datetime-local" value={scheduleForm.endAt} onChange={(e) => setScheduleForm({ ...scheduleForm, endAt: e.target.value })} required/></label><div className="gl-check-group span-two"><b>Assign to batches</b>{adminData.batches.length ? adminData.batches.map((b) => <label key={b.id}><input type="checkbox" checked={selectedBatches.includes(b.id)} onChange={(e) => setSelectedBatches((old) => e.target.checked ? [...old, b.id] : old.filter((x) => x !== b.id))}/>{b.name}</label>) : <small>Create a batch first.</small>}</div><div className="gl-check-group span-two"><b>Or assign individual students</b>{adminData.students.length ? <div className="gl-student-check-list">{adminData.students.map((s) => <label key={s.id}><input type="checkbox" checked={selectedStudents.includes(s.id)} onChange={(e) => setSelectedStudents((old) => e.target.checked ? [...old, s.id] : old.filter((x) => x !== s.id))}/>{s.displayName} <small>@{s.username}</small></label>)}</div> : <small>Create student accounts first.</small>}</div><button className="gl-button primary" disabled={busy || !adminData.papers.length}><CalendarClock size={15}/> Schedule and assign paper</button></form></Panel>
          <Panel><div className="gl-panel-title"><div><span>EXAM CALENDAR</span><h3>Existing assignments</h3></div></div><div className="gl-assignment-list">{adminData.assignments.map((assignment) => { const paper = adminData.papers.find((p) => p.id === assignment.paperId); return <div key={assignment.id}><span><b>{paper?.title || 'Paper'}</b><small>{assignment.batchIds.length} batches · {assignment.studentIds.length} individual accounts</small></span><span><b>{prettyDate(assignment.startAt)}</b><small>Closes {prettyDate(assignment.endAt)}</small></span></div>; })}{!adminData.assignments.length && <Empty title="No scheduled papers" body="Save a paper draft and assign it to a batch or students."/>}</div></Panel>
        </>}
        {tab === 'reports' && <>
          <Heading kicker="INSTITUTE PERFORMANCE" title="Reports & AI Examiner" subtitle="See every assigned account on one page, including not started, in progress, submitted and evaluated."/>
          <div className="gl-report-filters"><label className="gl-search"><Search size={14}/><input value={reportSearch} onChange={(e) => setReportSearch(e.target.value)} placeholder="Search student, paper or batch"/></label><select value={reportStatus} onChange={(e) => setReportStatus(e.target.value)}><option value="all">All statuses</option>{['scheduled', 'not_started', 'in_progress', 'awaiting_review', 'awaiting_teacher_approval', 'graded', 'expired', 'missed'].map((status) => <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}</select></div>
          {review && <Panel className="gl-review-panel"><div className="gl-panel-title"><div><span>TEACHER REVIEW · {review.student.displayName} · ROLL {review.student.rollNumber || '—'}</span><h3>{review.paper.title}</h3><p>{review.student.username} · Submitted {prettyDate(review.attempt.submittedAt)}</p></div><button className="gl-button outline small" onClick={() => setReview(null)}>Close review</button></div><div className="gl-review-tools"><span className="gl-status warning">{review.attempt.status.replaceAll('_', ' ')}</span><button className="gl-button outline" onClick={() => void runAiExaminer()} disabled={reviewBusy}><Sparkles size={14}/> {reviewBusy ? 'Analysing…' : 'Run AI Examiner'}</button></div>{review.paper.questions.map((q, index) => <div className="gl-review-question" key={q.id}><div><b>Q{index + 1}. {q.prompt}</b><small>Maximum {q.marks} marks · {q.type}</small><div className="gl-answer"><b>Student answer</b><p>{q.type === 'objective' ? (q.options?.[Number(review.answers[q.id])] ?? 'Not answered') : (String(review.answers[q.id] ?? '').trim() || 'Not answered')}</p></div>{q.type === 'written' && <div className="gl-answer rubric"><b>Marking rubric</b><p>{q.rubric || q.answerGuide || 'No rubric provided.'}</p></div>}</div>{q.type === 'written' ? <label>Teacher marks<input type="number" min="0" max={q.marks} value={reviewMarks[q.id] ?? String(review.attempt.aiReview?.find((x: any) => x.questionId === q.id)?.suggestedMarks ?? 0)} onChange={(e) => setReviewMarks({ ...reviewMarks, [q.id]: e.target.value })}/><small>{review.attempt.aiReview?.find((x: any) => x.questionId === q.id)?.feedback || 'Enter marks after reviewing the response.'}</small></label> : <span className="gl-status success">Auto-marked: {Number(review.answers[q.id]) === Number(q.correctIndex) ? q.marks : 0}/{q.marks}</span>}</div>)}<div className="gl-editor-foot"><span>Objective marks: <b>{review.attempt.objectiveMarks || 0}</b> / {review.attempt.totalMarks}</span><button className="gl-button primary" onClick={() => void approveReview()} disabled={reviewBusy}><CheckCircle2 size={15}/> Approve and publish result</button></div></Panel>}
          <Panel><div className="gl-panel-title"><div><span>ALL ASSIGNED STUDENT ACCOUNTS</span><h3>{filteredReports.length} report rows</h3></div></div><ReportTable rows={filteredReports} onReview={openReview}/></Panel>
        </>}
        <footer className="gl-footer"><span>© 2026 Guri Learn</span><span><ShieldCheck size={13}/> Role-protected institute workspace</span></footer>
      </div>
    </main>
    {(loading || busy || reviewBusy) && <div className="gl-loader-overlay"><PyramidLoader label={loading ? 'Loading institute records…' : reviewBusy ? 'Reviewing written answers…' : 'Saving your changes…'}/></div>}
  </div>;
}

function ReportTable({ rows, onReview }: { rows: ReportRow[]; onReview: (id: string) => void }) {
  return <div className="gl-table-wrap"><table className="gl-table report-table"><thead><tr><th>STUDENT</th><th>EXAM / BATCH</th><th>SUBMISSION</th><th>MARKS</th><th>PERCENT</th><th>STATUS</th><th/></tr></thead><tbody>{rows.map((row) => <tr key={row.assignmentId + row.studentId}><td><b>{row.studentName}</b><small>@{row.username} · Roll {row.rollNumber || '—'}</small></td><td><b>{row.paperTitle}</b><small>{row.batchName}</small></td><td>{prettyDate(row.submittedAt)}</td><td>{row.marks === null ? '—' : row.marks + ' / ' + row.totalMarks}</td><td>{row.percentage === null ? '—' : row.percentage + '%'}</td><td><span className={'gl-status ' + (row.status === 'graded' ? 'success' : ['awaiting_review', 'awaiting_teacher_approval'].includes(row.status) ? 'warning' : '')}>{row.status.replaceAll('_', ' ')}</span></td><td>{row.attemptId && ['awaiting_review', 'awaiting_teacher_approval'].includes(row.status) && <button className="gl-button outline tiny" onClick={() => onReview(row.attemptId!)}>Review</button>}</td></tr>)}</tbody></table>{!rows.length && <Empty title="No report records yet" body="Once papers are assigned, each batch and individual student appears here."/>}</div>;
}

function StudentView({ user, logout, notify }: { user: User; logout: () => Promise<void>; notify: (message: string, kind?: 'success' | 'error' | 'info') => void }) {
  const [tab, setTab] = useState('overview');
  const [courses, setCourses] = useState<Course[]>([]);
  const [papers, setPapers] = useState<any[]>([]);
  const [results, setResults] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [exam, setExam] = useState<Exam | null>(null);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [clockNow, setClockNow] = useState(Date.now());
  const [saveState, setSaveState] = useState('All answers saved');
  const [examBusy, setExamBusy] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const submitOnce = useRef('');
  const savedAnswersRef = useRef<Record<string, any>>({});
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const autosaveTimerRef = useRef<number | null>(null);
  const reload = async () => {
    setLoading(true);
    try {
      const [courseData, paperData, resultData] = await Promise.all([
        schoolApi<{ courses: Course[] }>('courses'), schoolApi<{ items: any[] }>('my-papers'), schoolApi<{ items: any[] }>('my-results'),
      ]);
      setCourses(courseData.courses || []); setPapers(paperData.items || []); setResults(resultData.items || []);
    } catch (error) { notify(error instanceof Error ? error.message : 'Student workspace could not load.', 'error'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void reload(); }, []);
  useEffect(() => {
    if (!exam) return;
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [exam?.attempt.id]);
  const queueAnswerSave = (attemptId: string, updates: Record<string, any>) => {
    const task = saveQueueRef.current.catch(() => undefined).then(async () => {
      await schoolApi('exam-save', 'POST', { attemptId, answers: updates });
      Object.assign(savedAnswersRef.current, updates);
    });
    saveQueueRef.current = task.then(() => undefined, () => undefined);
    return task;
  };
  useEffect(() => {
    if (!exam || !Object.keys(answers).length) return;
    const changed = Object.entries(answers).filter(([questionId, answer]) =>
      JSON.stringify(savedAnswersRef.current[questionId]) !== JSON.stringify(answer)
    );
    if (!changed.length) return;
    const timeout = window.setTimeout(async () => {
      if (autosaveTimerRef.current === timeout) autosaveTimerRef.current = null;
      try {
        setSaveState('Saving answers…');
        await queueAnswerSave(exam.attempt.id, Object.fromEntries(changed));
        setSaveState('Saved just now');
      } catch (error) {
        setSaveState('Save failed');
        notify(error instanceof Error ? error.message : 'Autosave failed. Check your connection.', 'error');
      }
    }, 450);
    autosaveTimerRef.current = timeout;
    return () => {
      window.clearTimeout(timeout);
      if (autosaveTimerRef.current === timeout) autosaveTimerRef.current = null;
    };
  }, [answers, exam?.attempt.id]);
  useEffect(() => {
    if (!exam || clockNow < exam.attempt.deadlineAt || submitOnce.current === exam.attempt.id) return;
    submitOnce.current = exam.attempt.id;
    void submitExam(true);
  }, [clockNow, exam?.attempt.id]);
  const activePapers = papers.filter((item) => ['scheduled', 'not_started', 'in_progress'].includes(item.status));
  const completed = results.filter((result) => result.status === 'graded');
  const startOrResume = async (paperItem: any) => {
    setExamBusy(true);
    try {
      let data: any;
      if (paperItem.status === 'in_progress' && paperItem.attemptId) {
        data = await schoolApi('exam-resume', 'GET', undefined, { attemptId: paperItem.attemptId });
      } else {
        data = await schoolApi('exam-start', 'POST', { assignmentId: paperItem.assignmentId });
        data.answers = {};
      }
      saveQueueRef.current = Promise.resolve();
      if (autosaveTimerRef.current !== null) window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
      setExam({ attempt: data.attempt, paper: data.paper });
      setAnswers(data.answers || {});
      savedAnswersRef.current = data.answers || {};
      setClockNow(Date.now()); setSaveState('All answers saved'); submitOnce.current = '';
    } catch (error) { notify(error instanceof Error ? error.message : 'Exam could not be started.', 'error'); await reload(); }
    finally { setExamBusy(false); }
  };
  async function submitExam(automatic = false) {
    if (!exam) return;
    setExamBusy(true);
    try {
      const attemptId = exam.attempt.id;
      const finalAnswers = { ...answers };
      if (autosaveTimerRef.current !== null) window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
      await saveQueueRef.current;
      const response = await schoolApi<{ attempt: Attempt; message: string; receipt?: string }>('exam-submit', 'POST', { attemptId, answers: finalAnswers });
      setExam(null); setAnswers({});
      notify(automatic ? 'Time ended. Your saved answers have been submitted.' : (response.message || 'Exam submitted successfully.'), 'success');
      await reload(); setTab('results');
    } catch (error) { notify(error instanceof Error ? error.message : 'Submission failed.', 'error'); }
    finally { setExamBusy(false); }
  }
  const setAnswer = (questionId: string, value: any) => setAnswers((old) => ({ ...old, [questionId]: value }));
  const changePassword = async (event: FormEvent) => {
    event.preventDefault(); setChangingPassword(true);
    try {
      await schoolApi('change-password', 'POST', { newPassword });
      notify('Password changed successfully.', 'success'); window.location.reload();
    } catch (error) { notify(error instanceof Error ? error.message : 'Password could not be changed.', 'error'); }
    finally { setChangingPassword(false); }
  };
  const remaining = exam ? Math.max(0, exam.attempt.deadlineAt - clockNow) : 0;

  if (user.mustChangePassword) return <div className="gl-auth-screen"><div className="gl-auth-card"><div className="gl-auth-brand"><span><GraduationCap size={25}/></span><div><b>Guri<span>Learn</span></b><small>Secure student account</small></div></div><div className="gl-auth-intro"><span>FIRST SIGN IN</span><h1>Set your own<br/>password.</h1><p>Your admin-created temporary password must be replaced before you enter the student workspace.</p></div><form className="gl-form" onSubmit={changePassword}><label>New password<input type="password" minLength={10} maxLength={128} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="At least 10 characters" required/></label><button className="gl-button primary full" disabled={changingPassword}>Update password <ArrowRight size={16}/></button><button type="button" className="gl-text-button" onClick={() => void logout()}>Sign out</button></form></div>{changingPassword && <div className="gl-loader-overlay"><PyramidLoader label="Updating your password…"/></div>}</div>;

  if (exam) return <div className="gl-exam-shell"><header className="gl-exam-top"><div className="gl-brand"><span><GraduationCap size={20}/></span><b>Guri<span>Learn</span></b></div><div className="gl-exam-title"><b>{exam.paper.title}</b><small>{exam.paper.subject} · {exam.paper.totalMarks} marks</small></div><div className={'gl-exam-timer ' + (remaining < 5 * 60000 ? 'urgent' : '')}><Clock3 size={17}/><span>{timeLeft(remaining)}</span></div></header><div className="gl-exam-body"><div className="gl-exam-instructions"><span>{exam.paper.instructions || 'Answer all questions.'}</span>{saveState === 'Saving answers…' ? <PyramidLoader compact label={saveState}/> : <small>{saveState}</small>}</div>{exam.paper.questions.map((q, index) => <Panel className="gl-exam-question" key={q.id}><div className="gl-exam-qhead"><span>QUESTION {index + 1}</span><b>{q.marks} marks</b></div><h3>{q.prompt}</h3>{q.type === 'objective' ? <div className="gl-options">{(q.options || []).map((option, i) => <label key={i} className={String(answers[q.id]) === String(i) ? 'selected' : ''}><input type="radio" name={q.id} checked={String(answers[q.id] ?? '') === String(i)} onChange={() => setAnswer(q.id, i)} disabled={examBusy}/><span>{String.fromCharCode(65 + i)}</span>{option}</label>)}</div> : <label className="gl-answer-input"><span>Your answer</span><textarea rows={6} maxLength={5000} disabled={examBusy} value={answers[q.id] || ''} onChange={(e) => setAnswer(q.id, e.target.value)} placeholder="Write your answer here…"/></label>}</Panel>)}<div className="gl-exam-submit"><span>{Object.keys(answers).length} question(s) answered · {saveState}</span><button className="gl-button primary" disabled={examBusy} onClick={() => { if (window.confirm('Submit your paper now? You cannot change answers after submission.')) void submitExam(false); }}>{examBusy ? 'Submitting…' : 'Submit paper'} <ArrowRight size={15}/></button></div></div>{examBusy && <div className="gl-loader-overlay"><PyramidLoader label="Submitting your examination…"/></div>}</div>;

  const studentNav = [{ id: 'overview', label: 'Overview', icon: Activity }, { id: 'courses', label: 'My Courses', icon: BookOpen }, { id: 'papers', label: 'My Papers', icon: FileQuestion }, { id: 'results', label: 'My Results', icon: Award }];
  return <div className="gl-shell student-shell"><aside className="gl-side"><div className="gl-brand"><span><GraduationCap size={22}/></span><b>Guri<span>Learn</span></b></div><div className="gl-side-tag"><BookOpen size={13}/> STUDENT WORKSPACE</div><nav>{studentNav.map((item) => { const Icon = item.icon; return <button key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)}><Icon size={17}/>{item.label}</button>; })}</nav><div className="gl-side-bottom"><div className="gl-support"><Sparkles size={18}/><b>Keep learning</b><p>Complete your lessons and check your scheduled papers regularly.</p></div><div className="gl-account"><span className="gl-avatar">{user.displayName.slice(0, 1).toUpperCase()}</span><span><b>{user.displayName}</b><small>{user.rollNumber ? 'Roll ' + user.rollNumber : 'Student account'}</small></span><button className="gl-icon-button" onClick={() => void logout()} title="Sign out"><LogOut size={15}/></button></div></div></aside>
    <main className="gl-main"><header className="gl-top"><div><span>MY LEARNING</span><b>{studentNav.find((item) => item.id === tab)?.label || 'Student workspace'}</b></div><div className="gl-top-right"><span className="gl-role-chip">{user.username}</span><button className="gl-icon-button" onClick={() => void reload()} title="Refresh"><RefreshCw size={16}/></button><button className="gl-icon-button" onClick={() => void logout()} title="Sign out"><LogOut size={16}/></button></div></header><div className="gl-content">
      {tab === 'overview' && <><Heading kicker="YOUR LEARNING SPACE" title={'Welcome, ' + user.displayName} subtitle="Your assigned courses, upcoming papers and latest results."/><div className="gl-welcome-banner"><div><span>YOUR PERSONAL CLASSROOM</span><h2>Small steps.<br/><em>Big progress.</em></h2><p>Pick a course to continue learning or check the next scheduled paper.</p><button className="gl-button dark" onClick={() => setTab('courses')}>Continue learning <ArrowRight size={15}/></button></div><div className="gl-welcome-art"><GraduationCap size={58}/></div></div><div className="gl-stats"><Stat icon={BookOpen} label="Assigned courses" value={courses.length}/><Stat icon={FileQuestion} label="Available papers" value={activePapers.length}/><Stat icon={CheckCircle2} label="Graded results" value={completed.length}/><Stat icon={Award} label="Average score" value={completed.length ? Math.round(completed.reduce((sum, r) => sum + Number(r.percentage || 0), 0) / completed.length) + '%' : '—'}/></div><div className="gl-two-col"><Panel><div className="gl-panel-title"><div><span>MY COURSES</span><h3>Continue learning</h3></div><button className="gl-text-button" onClick={() => setTab('courses')}>View courses <ArrowRight size={14}/></button></div>{courses.slice(0, 3).map((course) => <div className="gl-student-course-line" key={course.id}><span className="gl-course-symbol"><BookOpen size={18}/></span><span><b>{course.name}</b><small>{course.subject} · {course.chapters.length} chapters</small></span></div>)}{!courses.length && <Empty title="No courses assigned" body="Your admin will add courses to your batch."/>}</Panel><Panel><div className="gl-panel-title"><div><span>UPCOMING ASSESSMENTS</span><h3>My papers</h3></div><button className="gl-text-button" onClick={() => setTab('papers')}>View all <ArrowRight size={14}/></button></div>{activePapers.slice(0, 3).map((item) => <div className="gl-student-course-line" key={item.assignmentId}><span className="gl-course-symbol"><FileQuestion size={18}/></span><span><b>{item.paper.title}</b><small>{prettyDate(item.startAt)} · {item.paper.durationMinutes} minutes</small></span><span className="gl-status">{item.status.replaceAll('_', ' ')}</span></div>)}{!activePapers.length && <Empty title="No upcoming papers" body="Assigned papers will appear here at the scheduled time."/>}</Panel></div></>}
      {tab === 'courses' && <><Heading kicker="YOUR CLASSROOM" title="My Courses" subtitle="Subjects, chapters, notes and learning links assigned to your batch."/><div className="gl-student-courses">{courses.map((course) => <Panel key={course.id}><div className="gl-student-course-head"><span className="gl-course-symbol"><BookOpen size={20}/></span><span><h3>{course.name}</h3><small>{course.subject} · {course.className}</small></span></div>{course.chapters.map((chapter, index) => <div className="gl-student-chapter" key={chapter.id}><b><span>{index + 1}</span>{chapter.title}</b>{chapter.description && <p>{chapter.description}</p>}{chapter.resources.map((resource) => <a href={resource.url} target="_blank" rel="noreferrer" key={resource.id}><span className="gl-resource-icon">{resource.type === 'Video' ? '▶' : resource.type === 'PDF' ? 'PDF' : '↗'}</span><span><b>{resource.title}</b><small>{resource.type} {resource.description ? '· ' + resource.description : ''}</small></span><ArrowRight size={14}/></a>)}{!chapter.resources.length && <small className="gl-muted-copy">No resource linked yet.</small>}</div>)}</Panel>)}{!courses.length && <Panel><Empty title="Your classroom is waiting" body="Courses and study material will appear after the admin assigns them to your batch."/></Panel>}</div></>}
      {tab === 'papers' && <><Heading kicker="ASSESSMENTS" title="My Papers" subtitle="Every paper assigned to your student account, with its scheduled exam window." action={<button className="gl-button outline" onClick={() => void reload()}><RefreshCw size={14}/> Refresh</button>}/><div className="gl-paper-list student-paper-list">{papers.map((item) => <div key={item.assignmentId}><span className="gl-paper-icon"><FileQuestion size={19}/></span><span><b>{item.paper.title}</b><small>{item.paper.subject} · {item.paper.totalMarks} marks · {item.paper.durationMinutes} minutes</small><small>{prettyDate(item.startAt)} — {prettyDate(item.endAt)}</small></span><span className={'gl-status ' + (item.status === 'graded' ? 'success' : item.status === 'in_progress' ? 'warning' : '')}>{item.status.replaceAll('_', ' ')}</span>{['scheduled', 'not_started', 'in_progress'].includes(item.status) && <button className="gl-button primary small" disabled={examBusy || item.status === 'scheduled' && Date.now() < item.startAt} onClick={() => void startOrResume(item)}>{item.status === 'in_progress' ? 'Resume exam' : 'Start exam'} <ArrowRight size={14}/></button>}</div>)}{!papers.length && <Panel><Empty title="No papers assigned" body="Your admin will schedule an exam for your batch or account."/></Panel>}</div></>}
      {tab === 'results' && <><Heading kicker="ASSESSMENT HISTORY" title="My Results" subtitle="Results become visible after objective grading or teacher approval."/><div className="gl-stats compact"><Stat icon={CheckCircle2} label="Graded assessments" value={completed.length}/><Stat icon={Award} label="Average percentage" value={completed.length ? Math.round(completed.reduce((sum, r) => sum + Number(r.percentage || 0), 0) / completed.length) + '%' : '—'}/></div><Panel><div className="gl-panel-title"><div><span>RESULT HISTORY</span><h3>Published marks</h3></div></div><div className="gl-paper-list">{results.map((result) => <div key={result.id}><span className="gl-paper-icon"><Award size={19}/></span><span><b>{result.title}</b><small>Submitted: {prettyDate(result.submittedAt)}</small></span><span className={'gl-status ' + (result.status === 'graded' ? 'success' : 'warning')}>{result.status.replaceAll('_', ' ')}</span><strong className="gl-student-score">{result.marks === null ? 'Pending' : result.marks + ' / ' + result.totalMarks}<small>{result.percentage === null ? '' : result.percentage + '%'}</small></strong></div>)}{!results.length && <Empty title="No results yet" body="After you submit a paper, its evaluation status and final marks will show here."/>}</div></Panel></>}
      {loading && <PyramidLoader compact label="Syncing your account data…"/>}
      <footer className="gl-footer"><span>© 2026 Guri Learn</span><span><ShieldCheck size={13}/> Your data is limited to this student account</span></footer>
    </div></main>
    {(loading || examBusy) && <div className="gl-loader-overlay"><PyramidLoader label={loading ? 'Loading your learning space…' : 'Preparing your examination…'}/></div>}
  </div>;
}

function FirstLoginPassword({ user, logout, notify }: { user: User; logout: () => Promise<void>; notify: (message: string, kind?: 'success' | 'error' | 'info') => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const update = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true);
    try {
      await schoolApi('change-password', 'POST', { newPassword: password });
      notify('Your new password has been saved.', 'success');
      window.location.reload();
    } catch (error) { notify(error instanceof Error ? error.message : 'Password could not be changed.', 'error'); }
    finally { setBusy(false); }
  };
  return <div className="gl-auth-screen"><div className="gl-auth-card"><div className="gl-auth-brand"><span><GraduationCap size={25}/></span><div><b>Guri<span>Learn</span></b><small>Secure account setup</small></div></div><div className="gl-auth-intro"><span>FIRST SIGN IN · {user.role.toUpperCase()}</span><h1>Set your own<br/>password.</h1><p>Your institute-created temporary password must be replaced before you continue.</p></div><form className="gl-form" onSubmit={update}><label>New password<input type="password" minLength={10} maxLength={128} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 10 characters" required/></label><button className="gl-button primary full" disabled={busy}>{busy ? 'Updating…' : 'Update password'} <ArrowRight size={16}/></button><button type="button" className="gl-text-button" onClick={() => void logout()}>Sign out</button></form></div>{busy && <div className="gl-loader-overlay"><PyramidLoader label="Updating your password…"/></div>}</div>;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [adminData, setAdminData] = useState<AdminData | null>(null);
  const [adminDataLoading, setAdminDataLoading] = useState(false);
  const [adminDataError, setAdminDataError] = useState('');
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' | 'info' } | null>(null);
  const toastTimer = useRef<number | null>(null);
  const notify = (message: string, kind: 'success' | 'error' | 'info' = 'info') => {
    setToast({ message, kind });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 5200);
  };
  useEffect(() => {
    let active = true;
    schoolApi<{ authenticated: boolean; user?: User; role?: Role }>('me')
      .then((data) => { if (active && data.authenticated && data.user) setUser({ ...data.user, role: data.role || 'student' }); })
      .catch(() => { if (active) setUser(null); })
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; if (toastTimer.current) window.clearTimeout(toastTimer.current); };
  }, []);
  const refreshAdmin = async () => {
    setAdminDataLoading(true);
    setAdminDataError('');
    try {
      const data = await schoolApi<AdminData>('admin-data');
      setAdminData(data);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Institute data could not be loaded.';
      setAdminDataError(message);
      throw error;
    } finally {
      setAdminDataLoading(false);
    }
  };
  useEffect(() => {
    if (!user) { setAdminData(null); return; }
    if (user.role === 'admin' || user.role === 'teacher') {
      refreshAdmin().catch((error) => notify(error instanceof Error ? error.message : 'Admin data could not be loaded.', 'error'));
    }
  }, [user?.id, user?.role]);
  const login = async (role: 'student' | 'teacher' | 'admin', username: string, password: string) => {
    if (role === 'student' || role === 'teacher') {
      await schoolApi('student-login', 'POST', { username, password });
      const session = await schoolApi<{ authenticated: boolean; user?: User; role?: Role }>('me');
      if (!session.authenticated || !session.user || session.role !== role) {
        await schoolApi('logout', 'POST', {});
        throw new Error(role === 'teacher' ? 'This account is not a verified teacher account.' : 'This account is not a verified student account.');
      }
      setUser({ ...session.user, role });
      notify(role === 'teacher' ? 'Teacher account verified.' : 'Student account verified. Welcome to Guri Learn.', 'success');
      return;
    }
    await schoolApi('student-login', 'POST', { username, password });
    const session = await schoolApi<{ authenticated: boolean; user?: User; role?: Role }>('me');
    if (!session.authenticated || session.role !== 'admin' || !session.user) {
      await schoolApi('logout', 'POST', {});
      throw new Error('This account is not the verified Guri Learn admin account.');
    }
    setUser({ ...session.user, role: 'admin' });
    notify('Admin access verified.', 'success');
  };
  const logout = async () => {
    try { await schoolApi('logout', 'POST', {}); }
    finally { setUser(null); setAdminData(null); setAdminDataError(''); notify('Signed out.', 'success'); }
  };
  if (checking) return <div className="gl-loader-screen"><div className="gl-auth-brand"><span><GraduationCap size={25}/></span><div><b>Guri<span>Learn</span></b><small>Student Learning Platform</small></div></div><PyramidLoader label="Checking your secure session…"/></div>;
  return <>
    {!user ? <LoginScreen onLogin={login}/> : user.role !== 'admin' && user.mustChangePassword ? <FirstLoginPassword user={user} logout={logout} notify={notify}/> : user.role === 'student' ? <StudentView user={user} logout={logout} notify={notify}/> : <AdminView user={user} data={adminData} refresh={refreshAdmin} logout={logout} loading={adminDataLoading || (!adminData && !adminDataError)} loadError={adminDataError} notify={notify}/>}
    {toast && <div className={'gl-toast ' + toast.kind}><span>{toast.kind === 'success' ? <CheckCircle2 size={17}/> : toast.kind === 'error' ? <CircleHelp size={17}/> : <Activity size={17}/>}</span>{toast.message}<button onClick={() => setToast(null)} aria-label="Dismiss"><X size={15}/></button></div>}
  </>;
}
