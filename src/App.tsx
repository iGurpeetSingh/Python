import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Activity, ArrowRight, Award, BookMarked, BookOpen, CalendarDays, CheckCircle2,
  ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Clock3, Download, FileCheck2,
  FileQuestion, FileText, GraduationCap, LayoutDashboard, Library, ListChecks,
  LockKeyhole, Menu, MoreHorizontal, Search, ShieldCheck, Sparkles, Target,
  TrendingUp, Trophy, Upload, Zap, X,
} from 'lucide-react';

type PageId = 'dashboard' | 'courses' | 'materials' | 'practice' | 'papers' | 'results' | 'progress' | 'calendar';
type ExamPaper = { title: string; subject: string; className: string; paperType: 'objective' | 'written'; startAt: string; durationMinutes: number; instructions?: string };
const apiBase = String((import.meta as any).env?.VITE_EXAMS_API_URL || '').replace(/\/+$/, '');

const navGroups = [
  { label: 'LEARNING SPACE', items: [
    { id: 'dashboard' as PageId, label: 'Dashboard', icon: LayoutDashboard },
    { id: 'courses' as PageId, label: 'My Courses', icon: BookOpen },
    { id: 'materials' as PageId, label: 'Study Material', icon: Library },
    { id: 'practice' as PageId, label: 'Practice Tests', icon: ListChecks },
  ] },
  { label: 'ASSESSMENTS', items: [
    { id: 'papers' as PageId, label: 'My Papers', icon: FileQuestion },
    { id: 'results' as PageId, label: 'My Results', icon: Award },
    { id: 'progress' as PageId, label: 'My Progress', icon: TrendingUp },
    { id: 'calendar' as PageId, label: 'Calendar', icon: CalendarDays },
  ] },
];

const courses = [
  { id: 'math', title: 'Mathematics', subtitle: 'Algebra, equations & geometry', lessons: 24, done: 16, progress: 68, color: 'pink', icon: '∑', next: 'Linear Equations' },
  { id: 'science', title: 'Science', subtitle: 'Physics, chemistry & biology', lessons: 30, done: 12, progress: 40, color: 'peach', icon: '⚛', next: 'Life Processes' },
  { id: 'english', title: 'English', subtitle: 'Grammar, reading & writing', lessons: 18, done: 11, progress: 61, color: 'lavender', icon: 'Aa', next: 'Active and Passive Voice' },
];
const materials = [
  { title: 'Linear Equations — Class Notes', subject: 'Mathematics', type: 'PDF', size: '2.4 MB', date: 'Updated today', icon: FileText },
  { title: 'Life Processes — Chapter Summary', subject: 'Science', type: 'PDF', size: '1.8 MB', date: 'Updated yesterday', icon: BookMarked },
  { title: 'Grammar Practice Worksheet', subject: 'English', type: 'Worksheet', size: '840 KB', date: 'Added 2 days ago', icon: FileCheck2 },
];
const practiceTests = [
  { title: 'Linear Equations', subject: 'Mathematics', questions: 10, duration: '15 min', level: 'Easy' },
  { title: 'Life Processes', subject: 'Science', questions: 15, duration: '20 min', level: 'Medium' },
  { title: 'Active & Passive Voice', subject: 'English', questions: 10, duration: '12 min', level: 'Easy' },
];
const demoResults = [
  { name: 'Mathematics — Chapter Test 01', date: '26 Nov 2026', score: 42, total: 50 },
  { name: 'Science — Weekly Practice', date: '22 Nov 2026', score: 36, total: 40 },
  { name: 'English — Grammar Quiz', date: '18 Nov 2026', score: 28, total: 40 },
];

function cx(...values: Array<string | false | undefined>) { return values.filter(Boolean).join(' '); }
function SectionTitle({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: ReactNode }) {
  return <div className="section-title"><div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</div>;
}
function ProgressBar({ value, color = 'pink' }: { value: number; color?: string }) {
  return <div className="progress-track"><span className={cx('progress-fill', color)} style={{ width: String(Math.max(0, Math.min(100, value))) + '%' }}/></div>;
}
function Card({ children, className = '' }: { children: ReactNode; className?: string }) { return <section className={cx('card', className)}>{children}</section>; }
function EmptyState({ title, body }: { title: string; body: string }) {
  return <div className="empty-state"><span className="empty-icon"><FileQuestion size={23}/></span><b>{title}</b><p>{body}</p></div>;
}

function Dashboard({ go }: { go: (page: PageId) => void }) {
  return <>
    <section className="welcome-card">
      <div className="welcome-copy"><span className="welcome-kicker"><Sparkles size={14}/> YOUR LEARNING SPACE</span><h2>Every small step<br/><span>takes you forward.</span></h2><p>Keep your learning on track. Pick up where you left off and make today count.</p><button className="button button-dark" onClick={() => go('courses')}>Continue learning <ArrowRight size={16}/></button></div>
      <div className="welcome-art" aria-hidden="true"><div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/><div className="art-card"><GraduationCap size={42}/><span>LEARN</span></div><span className="art-spark spark-one">✦</span><span className="art-spark spark-two">✧</span></div>
      <div className="welcome-foot"><span><i className="live-dot"/> Student portal preview</span><span>Stay curious. Keep growing.</span></div>
    </section>
    <div className="metric-grid">
      <div className="metric-card"><span className="metric-icon pink-icon"><BookOpen size={18}/></span><small>Enrolled courses</small><strong>03</strong><span className="metric-note">Example dashboard data</span></div>
      <div className="metric-card"><span className="metric-icon peach-icon"><Clock3 size={18}/></span><small>Hours learned</small><strong>12.5</strong><span className="metric-note">This month · preview</span></div>
      <div className="metric-card"><span className="metric-icon violet-icon"><Target size={18}/></span><small>Practice accuracy</small><strong>84%</strong><span className="metric-note">Sample learning metric</span></div>
      <div className="metric-card"><span className="metric-icon mint-icon"><Trophy size={18}/></span><small>Tests completed</small><strong>08</strong><span className="metric-note">Sample learning metric</span></div>
    </div>
    <div className="content-grid dashboard-grid">
      <Card><div className="card-heading"><div><span className="eyebrow">YOUR CLASSROOM</span><h3>Continue learning</h3></div><button className="text-button" onClick={() => go('courses')}>View all <ArrowRight size={14}/></button></div>
        <div className="course-list">{courses.slice(0, 2).map((course) => <div className="course-row" key={course.id}><span className={cx('course-symbol', course.color)}>{course.icon}</span><div className="course-info"><div className="course-line"><b>{course.title}</b><small>{course.progress}%</small></div><p>{course.next}</p><ProgressBar value={course.progress} color={course.color}/></div><button className="icon-button" aria-label={'Open ' + course.title} onClick={() => go('courses')}><ChevronRight size={17}/></button></div>)}</div>
      </Card>
      <Card><div className="card-heading"><div><span className="eyebrow">YOUR SCHEDULE</span><h3>Coming up</h3></div><button className="icon-button" onClick={() => go('calendar')} aria-label="Open calendar"><CalendarDays size={17}/></button></div>
        <div className="schedule-item"><div className="date-tile"><b>04</b><small>DEC</small></div><div><b>Mathematics practice</b><p>Linear Equations · 10 questions</p></div><span className="schedule-tag">Practice</span></div>
        <div className="schedule-item"><div className="date-tile peach-date"><b>06</b><small>DEC</small></div><div><b>Science revision</b><p>Life Processes · Study session</p></div><span className="schedule-tag peach-tag">Study</span></div>
        <p className="preview-caption">Illustrative schedule — actual assignments appear after account connection.</p>
      </Card>
    </div>
    <div className="content-grid lower-grid">
      <Card><div className="card-heading"><div><span className="eyebrow">A LITTLE PROGRESS</span><h3>Your weekly activity</h3></div><span className="subtle-pill">Preview</span></div><div className="activity-chart">{[34,56,42,78,62,90,48].map((height,index)=><div className="activity-column" key={index}><span style={{height: String(height) + '%'}}/><small>{['M','T','W','T','F','S','S'][index]}</small></div>)}</div></Card>
      <Card><div className="card-heading"><div><span className="eyebrow">QUICK ACCESS</span><h3>Jump back in</h3></div><Zap size={17} className="muted-icon"/></div><div className="quick-grid">
        <button onClick={() => go('materials')}><span className="quick-icon pink-icon"><Library size={17}/></span><b>Study material</b><small>Notes & resources</small></button>
        <button onClick={() => go('practice')}><span className="quick-icon peach-icon"><ListChecks size={17}/></span><b>Practice tests</b><small>Build confidence</small></button>
        <button onClick={() => go('papers')}><span className="quick-icon violet-icon"><FileQuestion size={17}/></span><b>My papers</b><small>Scheduled exams</small></button>
        <button onClick={() => go('progress')}><span className="quick-icon mint-icon"><Activity size={17}/></span><b>My progress</b><small>See your growth</small></button>
      </div></Card>
    </div>
  </>;
}

function CoursesPage() {
  return <><SectionTitle eyebrow="LEARNING SPACE" title="My Courses" description="Your subjects, chapters and lessons in one place."/>
    <div className="course-grid">{courses.map((course)=><Card className="course-card" key={course.id}><div className="course-card-top"><span className={cx('course-symbol large-symbol',course.color)}>{course.icon}</span><button className="icon-button" aria-label="More course options"><MoreHorizontal size={18}/></button></div><span className="eyebrow">{course.lessons} LESSONS</span><h3>{course.title}</h3><p>{course.subtitle}</p><div className="course-progress-line"><span>Course progress</span><b>{course.progress}%</b></div><ProgressBar value={course.progress} color={course.color}/><div className="course-card-bottom"><span>Next: {course.next}</span><button className="round-arrow" aria-label={'Continue ' + course.title}><ArrowRight size={16}/></button></div></Card>)}</div>
    <div className="info-card"><span className="info-icon"><CircleHelp size={19}/></span><div><b>Courses are not assigned yet</b><p>These sample cards show the intended layout. Real courses will be loaded from the verified student account and assigned batch.</p></div></div>
  </>;
}

function MaterialsPage() {
  return <><SectionTitle eyebrow="LEARNING RESOURCES" title="Study Material" description="Notes, worksheets and class resources organised by subject." action={<button className="button button-outline"><Search size={15}/> Find material</button>}/>
    <div className="filter-row"><button className="filter-chip active">All resources</button><button className="filter-chip">Mathematics</button><button className="filter-chip">Science</button><button className="filter-chip">English</button></div>
    <Card className="table-card"><div className="resource-table-head"><span>RESOURCE</span><span>SUBJECT</span><span>TYPE</span><span>UPDATED</span><span/></div>
      {materials.map((item)=>{const Icon=item.icon;return <div className="resource-row" key={item.title}><span className="resource-name"><i><Icon size={18}/></i><span><b>{item.title}</b><small>{item.size}</small></span></span><span>{item.subject}</span><span><em className="file-type">{item.type}</em></span><span className="resource-date">{item.date}</span><button className="icon-button" aria-label={'Download ' + item.title}><Download size={16}/></button></div>;})}
      <div className="table-footnote">Sample resources shown for interface preview. Real files will come from the assigned course library.</div>
    </Card>
  </>;
}

function PracticePage() {
  return <><SectionTitle eyebrow="BUILD YOUR CONFIDENCE" title="Practice Tests" description="Short chapter-wise tests to check what you have learned."/>
    <div className="practice-grid">{practiceTests.map((test,index)=><Card className="practice-card" key={test.title}><div className="practice-top"><span className={cx('practice-icon',index===1?'peach-icon':index===2?'violet-icon':'pink-icon')}><FileQuestion size={19}/></span><span className="subtle-pill">{test.level}</span></div><span className="eyebrow">{test.subject}</span><h3>{test.title}</h3><div className="practice-meta"><span><ListChecks size={14}/>{test.questions} questions</span><span><Clock3 size={14}/>{test.duration}</span></div><div className="practice-bottom"><span>Not attempted</span><button className="button button-pink" disabled>Practice <ArrowRight size={14}/></button></div></Card>)}</div>
    <div className="info-card"><span className="info-icon"><Sparkles size={19}/></span><div><b>Practice engine is the next connection</b><p>These cards are sample UI. Question bank, attempt saving and instant explanations will be connected as the assessment backend is extended.</p></div></div>
  </>;
}

function PapersPage() {
  const [items,setItems]=useState<ExamPaper[]>([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [loaded,setLoaded]=useState(false);
  const loadPapers=async()=>{
    if(!apiBase){setError('Exam API is not configured. Set VITE_EXAMS_API_URL to the deployed Guri API base URL.');setLoaded(true);return;}
    setLoading(true);setError('');
    try{
      const response=await fetch(apiBase+'/api/exams/published',{headers:{Accept:'application/json'},cache:'no-store'});
      const data=await response.json();
      if(!response.ok)throw new Error(data?.detail||('Could not load papers (HTTP '+response.status+').'));
      setItems(Array.isArray(data?.items)?data.items:[]);setLoaded(true);
    }catch(err){setError(err instanceof Error?err.message:'Could not load published papers.');}
    finally{setLoading(false);}
  };
  useEffect(()=>{void loadPapers();},[]);
  return <><SectionTitle eyebrow="ASSESSMENTS" title="My Papers" description="See papers assigned to your account and their exam schedule." action={<button className="button button-outline" onClick={()=>void loadPapers()} disabled={loading}><Activity size={15}/>{loading?'Refreshing…':'Refresh'}</button>}/>
    {!apiBase&&<div className="connection-notice"><LockKeyhole size={17}/><span><b>Paper service not connected</b><small>{error}</small></span></div>}
    {apiBase&&error&&<div className="connection-notice error-notice"><CircleHelp size={17}/><span><b>Could not load papers</b><small>{error}</small></span><button className="text-button" onClick={()=>void loadPapers()}>Retry</button></div>}
    {loading&&<div className="loading-line"><span/> Loading published papers…</div>}
    {!loading&&loaded&&items.length===0&&!error&&<Card><EmptyState title="No published papers yet" body="When a paper is published, it will appear here."/></Card>}
    <div className="paper-list">{items.map((paper,index)=><Card className="paper-card" key={paper.paperType+'-'+paper.title+'-'+index}><div className="paper-type-icon"><FileQuestion size={20}/></div><div className="paper-main"><div className="paper-tags"><span className="tag tag-pink">{paper.paperType==='objective'?'Objective':'Written'}</span><span className="tag">{paper.className}</span></div><h3>{paper.title}</h3><p>{paper.subject} · {paper.durationMinutes} minutes · 100 marks</p><small>Scheduled: {new Date(paper.startAt).toLocaleString()}</small></div><div className="paper-action"><span className="status-pill upcoming"><Clock3 size={13}/> Published</span><button className="button button-muted" disabled title="Student account verification is not connected yet">Exam access pending <LockKeyhole size={14}/></button></div></Card>)}</div>
    <div className="info-card"><span className="info-icon"><ShieldCheck size={19}/></span><div><b>Secure exam access is not enabled yet</b><p>Published papers can be read from the existing paper service. Starting an attempt stays locked until verified student login and account-to-paper assignment are implemented.</p></div></div>
  </>;
}

function ResultsPage() {
  return <><SectionTitle eyebrow="YOUR ASSESSMENT HISTORY" title="My Results" description="Review completed assessments and understand your score."/>
    <div className="metric-grid result-metrics"><div className="metric-card"><span className="metric-icon pink-icon"><Award size={18}/></span><small>Average score</small><strong>82%</strong><span className="metric-note">Sample data</span></div><div className="metric-card"><span className="metric-icon peach-icon"><CheckCircle2 size={18}/></span><small>Completed tests</small><strong>08</strong><span className="metric-note">Sample data</span></div><div className="metric-card"><span className="metric-icon violet-icon"><TrendingUp size={18}/></span><small>Best subject</small><strong>Maths</strong><span className="metric-note">Sample data</span></div><div className="metric-card"><span className="metric-icon mint-icon"><Target size={18}/></span><small>Accuracy</small><strong>84%</strong><span className="metric-note">Sample data</span></div></div>
    <Card className="table-card"><div className="card-heading"><div><span className="eyebrow">RECENT ASSESSMENTS</span><h3>Result history</h3></div><span className="subtle-pill">Preview data</span></div><div className="result-table-head"><span>ASSESSMENT</span><span>DATE</span><span>SCORE</span><span>STATUS</span></div>{demoResults.map((result)=><div className="result-row" key={result.name}><b>{result.name}</b><span>{result.date}</span><strong>{result.score}<small> / {result.total}</small></strong><span className="status-pill complete"><CheckCircle2 size={13}/>Evaluated</span></div>)}</Card>
    <div className="info-card"><span className="info-icon"><CircleHelp size={19}/></span><div><b>Real results will be account-specific</b><p>These illustrative rows will be replaced with verified student results and question-level evaluation.</p></div></div>
  </>;
}

function ProgressPage() {
  return <><SectionTitle eyebrow="YOUR LEARNING JOURNEY" title="My Progress" description="Understand your learning consistency and the topics that need attention."/>
    <div className="progress-overview"><Card><span className="eyebrow">OVERALL COMPLETION</span><div className="progress-big">64<span>%</span></div><ProgressBar value={64}/><p className="muted-copy">Illustrative progress across sample courses.</p></Card><Card><span className="eyebrow">STUDY CONSISTENCY</span><div className="streak-value">5 <small>days</small></div><p className="muted-copy">Sample weekly learning streak.</p><div className="streak-dots">{['M','T','W','T','F','S','S'].map((day,i)=><span className={i<5?'done':''} key={i}>{day}</span>)}</div></Card></div>
    <Card><div className="card-heading"><div><span className="eyebrow">SUBJECT BREAKDOWN</span><h3>Progress by subject</h3></div><span className="subtle-pill">Preview</span></div>{courses.map((course)=><div className="subject-progress" key={course.id}><span className={cx('course-symbol',course.color)}>{course.icon}</span><div><b>{course.title}</b><ProgressBar value={course.progress} color={course.color}/></div><strong>{course.progress}%</strong></div>)}</Card>
    <div className="info-card"><span className="info-icon"><Target size={19}/></span><div><b>Personalised improvement plan</b><p>Once practice and exam history are connected, the system can identify weak chapters and recommend revision activities.</p></div></div>
  </>;
}

function CalendarPage() {
  return <><SectionTitle eyebrow="PLAN YOUR WEEK" title="Calendar" description="Keep track of lessons, practice sessions and scheduled exams."/>
    <Card className="calendar-card"><div className="calendar-head"><div><span className="eyebrow">UPCOMING ACTIVITY</span><h3>December 2026</h3></div><div className="calendar-actions"><button className="icon-button" aria-label="Previous month"><ChevronLeft size={17}/></button><button className="icon-button" aria-label="Next month"><ChevronRight size={17}/></button></div></div><div className="calendar-grid">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((day)=><b className="calendar-day" key={day}>{day}</b>)}{Array.from({length:35},(_,i)=>{const date=i-1;const active=[4,6,10,14,18,21].includes(date);return <span className={cx('calendar-date',date<1||date>31?'outside':'',active?'has-event':'',date===2?'today':'')} key={i}>{date<1?30+date:date>31?date-31:date}{active&&<i/>}</span>;})}</div><p className="preview-caption">Calendar dates are examples until your account schedule is connected.</p></Card>
  </>;
}

const pageMeta: Record<PageId,{title:string;subtitle:string}> = {
  dashboard:{title:'Dashboard',subtitle:'Here is what is happening in your learning space.'},
  courses:{title:'My Courses',subtitle:'Your learning, organised by subject.'},
  materials:{title:'Study Material',subtitle:'Everything you need to prepare and revise.'},
  practice:{title:'Practice Tests',subtitle:'Learn by doing, one question at a time.'},
  papers:{title:'My Papers',subtitle:'Your scheduled and completed examinations.'},
  results:{title:'My Results',subtitle:'Your assessment history and feedback.'},
  progress:{title:'My Progress',subtitle:'See how far you have come.'},
  calendar:{title:'Calendar',subtitle:'Your learning schedule at a glance.'},
};

export default function App() {
  const [activePage,setActivePage]=useState<PageId>('dashboard');
  const [mobileNavOpen,setMobileNavOpen]=useState(false);
  const [searchText,setSearchText]=useState('');
  const [showNotifications,setShowNotifications]=useState(false);
  const [showProfile,setShowProfile]=useState(false);
  const greeting=useMemo(()=>{const hour=new Date().getHours();return hour<12?'Good morning':hour<17?'Good afternoon':'Good evening';},[]);
  const navigate=(page:PageId)=>{setActivePage(page);setMobileNavOpen(false);setSearchText('');};
  const meta=pageMeta[activePage];
  return <div className="learning-app">
    {mobileNavOpen&&<button className="mobile-backdrop" aria-label="Close navigation" onClick={()=>setMobileNavOpen(false)}/>}
    <aside className={cx('sidebar',mobileNavOpen&&'sidebar-open')}>
      <div className="brand-row"><span className="brand-logo"><GraduationCap size={22}/></span><span className="brand-name">Guri<span>Learn</span></span><button className="mobile-close" onClick={()=>setMobileNavOpen(false)} aria-label="Close menu"><X size={18}/></button></div>
      <div className="portal-chip"><i/> STUDENT PORTAL</div>
      <nav className="side-navigation">{navGroups.map((group)=><div className="nav-group" key={group.label}><span className="nav-label">{group.label}</span>{group.items.map((item)=>{const Icon=item.icon;return <button className={cx('nav-link',activePage===item.id&&'nav-link-active')} onClick={()=>navigate(item.id)} key={item.id}><Icon size={17}/><span>{item.label}</span>{item.id==='papers'&&<i className="nav-indicator"/>}</button>;})}</div>)}</nav>
      <div className="sidebar-help"><span className="help-icon"><CircleHelp size={17}/></span><b>Need a hand?</b><p>Learning support and help guides will be available here.</p><button onClick={()=>navigate('materials')}>Explore resources <ArrowRight size={13}/></button></div>
      <div className="sidebar-profile"><span className="profile-avatar">S</span><span><b>Student preview</b><small>Account connection pending</small></span><button className="icon-button" aria-label="Profile options" onClick={()=>setShowProfile(!showProfile)}><MoreHorizontal size={18}/></button>{showProfile&&<div className="profile-popover"><b>Student account</b><p>Secure login will be connected in the account phase.</p><span><LockKeyhole size={13}/> Not signed in</span></div>}</div>
    </aside>
    <main className="main-shell">
      <header className="topbar"><div className="topbar-left"><button className="mobile-menu" aria-label="Open navigation" onClick={()=>setMobileNavOpen(true)}><Menu size={20}/></button><div className="breadcrumb"><span>Learning space</span><ChevronRight size={14}/><b>{meta.title}</b></div></div>
        <div className="topbar-actions"><label className="global-search"><Search size={16}/><input value={searchText} onChange={(e)=>setSearchText(e.target.value)} placeholder="Search courses, lessons..."/><kbd>⌘ K</kbd></label><div className="popover-anchor"><button className="notification-button" aria-label="Notifications" onClick={()=>setShowNotifications(!showNotifications)}><i className="notification-dot"/><Activity size={18}/></button>{showNotifications&&<div className="notification-popover"><b>Notifications</b><p>No account notifications are connected yet.</p><small>Paper reminders will appear here.</small></div>}</div><div className="popover-anchor"><button className="top-profile" onClick={()=>setShowProfile(!showProfile)}><span className="profile-avatar small-avatar">S</span><span><b>Student</b><small>Preview account</small></span><ChevronDown size={14}/></button>{showProfile&&<div className="notification-popover profile-menu"><b>Student account</b><p>Secure login and profile settings are not connected yet.</p><small><LockKeyhole size={12}/> Not signed in</small></div>}</div></div>
      </header>
      <div className="page-scroll"><div className="page-heading"><div><div className="heading-overline">{greeting} <span>✦</span></div><h1>{meta.title}</h1><p>{meta.subtitle}</p></div><span className="preview-badge"><i/> UI PREVIEW</span></div>
        {activePage==='dashboard'&&<Dashboard go={navigate}/>}
        {activePage==='courses'&&<CoursesPage/>}
        {activePage==='materials'&&<MaterialsPage/>}
        {activePage==='practice'&&<PracticePage/>}
        {activePage==='papers'&&<PapersPage/>}
        {activePage==='results'&&<ResultsPage/>}
        {activePage==='progress'&&<ProgressPage/>}
        {activePage==='calendar'&&<CalendarPage/>}
        <footer className="page-footer"><span>© 2026 Guri Learn · Student Learning Platform</span><span><ShieldCheck size={13}/> Student workspace preview · No live student data</span></footer>
      </div>
    </main>
  </div>;
}
