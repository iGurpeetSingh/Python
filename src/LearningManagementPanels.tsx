import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { BookOpen, CalendarDays, CheckCircle2, ChevronDown, ChevronRight, FileText, Layers3, Link2, Loader2, Pencil, Plus, Save, ShieldCheck, Trash2, Users, Video, X, RefreshCw } from 'lucide-react';

type Role = 'admin' | 'teacher' | 'student';
type LearningUser = { id: string; username: string; displayName: string; role: Role; batchId?: string };
type Batch = { id: string; name: string; className: string; description?: string; studentIds?: string[] };
type Teacher = { id: string; displayName: string; username: string; role: string };
type LearningResource = { id: string; title: string; type: string; url: string; description: string };
type LearningChapter = {
  id: string; title: string; description: string; introduction?: string;
  learningObjectives?: string[]; importantConcepts?: string[]; resources: LearningResource[];
};
type LearningCourse = {
  id: string; name: string; subject: string; className: string; description?: string; academicYear?: string;
  batchIds: string[]; classroomIds?: string[]; teacherIds?: string[]; chapters: LearningChapter[]; status?: string;
};
type LearningClassroom = {
  id: string; name: string; subject: string; batchId: string; batchName?: string; className?: string;
  teacherIds: string[]; teachers?: Teacher[]; courseIds: string[]; courses?: LearningCourse[];
  studentCount?: number; description: string; active: boolean; updatedAt: number;
};
type Props = {
  user: LearningUser;
  batches?: Batch[];
  teachers?: Teacher[];
  courses?: LearningCourse[];
  onRefresh?: () => Promise<void> | void;
  notify: (message: string, kind?: 'success' | 'error' | 'info') => void;
};

async function learningApi<T = any>(action: string, method: 'GET' | 'POST' = 'GET', body?: any): Promise<T> {
  const response = await fetch('/api/school?action=' + encodeURIComponent(action), {
    method, credentials: 'same-origin',
    headers: method === 'POST' ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
    ...(method === 'POST' ? { body: JSON.stringify(body || {}) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || 'Learning management request failed (' + response.status + ').');
  return data as T;
}
function makeId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
}
function ChapterBlank(): LearningChapter {
  return { id: '', title: '', description: '', introduction: '', learningObjectives: [], importantConcepts: [], resources: [] };
}
function LearnPanel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={'lm-panel ' + className}>{children}</section>;
}
function LearnHeader({ kicker, title, description, action }: { kicker: string; title: string; description: string; action?: ReactNode }) {
  return <div className="lm-heading"><div><span>{kicker}</span><h2>{title}</h2><p>{description}</p></div>{action}</div>;
}
function LearnEmpty({ title, body }: { title: string; body: string }) {
  return <div className="lm-empty"><BookOpen size={21}/><b>{title}</b><p>{body}</p></div>;
}
function LearnStatus({ active }: { active: boolean }) {
  return <span className={'lm-status ' + (active ? 'active' : '')}>{active ? 'Active' : 'Archived'}</span>;
}

export function ClassroomManagementPanel({ user, batches = [], teachers = [], courses = [], onRefresh, notify }: Props) {
  const [items, setItems] = useState<LearningClassroom[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [expandedId, setExpandedId] = useState('');
  const [form, setForm] = useState({
    name: '', subject: 'Mathematics', batchId: '', description: '', teacherIds: [] as string[], courseIds: [] as string[],
  });
  const canCreate = user.role === 'admin';
  const load = async () => {
    setLoading(true);
    try {
      const data = await learningApi<{ items: LearningClassroom[] }>('classroom-data');
      setItems(data.items || []);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Classrooms could not be loaded.', 'error');
    } finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [user.id, user.role]);
  const toggleId = (field: 'teacherIds' | 'courseIds', id: string) => {
    setForm((old) => ({ ...old, [field]: old[field].includes(id) ? old[field].filter((value) => value !== id) : [...old[field], id] }));
  };
  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!form.name.trim() || !form.subject.trim() || !form.batchId || !form.teacherIds.length) {
      notify('Enter a classroom name, choose a batch and assign at least one teacher.', 'info');
      return;
    }
    setBusy(true);
    try {
      await learningApi('save-classroom', 'POST', { ...form, active: true });
      setForm({ name: '', subject: 'Mathematics', batchId: '', description: '', teacherIds: [], courseIds: [] });
      await load();
      await onRefresh?.();
      notify('Classroom created and teacher access assigned.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Classroom could not be created.', 'error'); }
    finally { setBusy(false); }
  };
  const toggleActive = async (room: LearningClassroom) => {
    if (user.role !== 'admin') return;
    setBusy(true);
    try {
      await learningApi('save-classroom', 'POST', { id: room.id, name: room.name, subject: room.subject, batchId: room.batchId, description: room.description, teacherIds: room.teacherIds, courseIds: room.courseIds, active: !room.active });
      await load(); await onRefresh?.();
      notify(room.active ? 'Classroom archived.' : 'Classroom activated.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Classroom status could not be changed.', 'error'); }
    finally { setBusy(false); }
  };
  if (loading) return <div className="lm-loading"><Loader2 size={18}/> Loading classrooms…</div>;
  return <div className="lm-workspace">
    <LearnHeader kicker={user.role === 'student' ? 'YOUR LEARNING COMMUNITY' : 'CLASSROOM OPERATIONS'} title={user.role === 'student' ? 'My Classrooms' : user.role === 'teacher' ? 'My Teaching Classrooms' : 'Classroom Management'} description={user.role === 'student' ? 'Your assigned classroom, teachers and course resources.' : user.role === 'teacher' ? 'Classrooms assigned to you by the institute admin.' : 'Create learning spaces by batch, assign teachers and connect courses.'} action={<button className="lm-button secondary" onClick={() => void load()}><ShieldCheck size={14}/> Refresh</button>}/>
    {canCreate && <LearnPanel>
      <div className="lm-panel-title"><div><span>NEW CLASSROOM</span><h3>Create a teaching space</h3></div><Layers3 size={19}/></div>
      <form className="lm-form" onSubmit={create}>
        <div className="lm-form-grid">
          <label>Classroom name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Class 10 Mathematics" required maxLength={100}/></label>
          <label>Subject<select value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })}><option>Mathematics</option><option>Physics</option><option>Chemistry</option><option>Biology</option><option>Science</option><option>English</option><option>Social Studies</option><option>Computer Science</option><option>General</option></select></label>
          <label>Assign batch<select value={form.batchId} onChange={(e) => setForm({ ...form, batchId: e.target.value })} required><option value="">Choose a batch</option>{batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.name} · {batch.className}</option>)}</select></label>
          <label>Description<input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Learning goals or classroom details" maxLength={500}/></label>
        </div>
        <div className="lm-pick-group"><b>Assigned teachers <small>At least one required</small></b><div className="lm-pick-grid">{teachers.map((teacher) => <label key={teacher.id}><input type="checkbox" checked={form.teacherIds.includes(teacher.id)} onChange={() => toggleId('teacherIds', teacher.id)}/><span>{teacher.displayName}<small>@{teacher.username}</small></span></label>)}</div>{!teachers.length && <p className="lm-muted">Create teacher accounts in Student & Batch Management first.</p>}</div>
        <div className="lm-pick-group"><b>Link existing courses <small>Optional</small></b><div className="lm-pick-grid">{courses.map((course) => <label key={course.id}><input type="checkbox" checked={form.courseIds.includes(course.id)} onChange={() => toggleId('courseIds', course.id)}/><span>{course.name}<small>{course.subject}</small></span></label>)}</div>{!courses.length && <p className="lm-muted">Create a course to connect it to this classroom.</p>}</div>
        <button className="lm-button primary" disabled={busy || !form.name.trim() || !form.batchId || !form.teacherIds.length}>{busy ? 'Creating classroom…' : 'Create classroom'} <Plus size={14}/></button>
      </form>
    </LearnPanel>}
    {!canCreate && user.role === 'teacher' && <div className="lm-info-banner"><ShieldCheck size={17}/><span>Only classrooms assigned to your teacher account are displayed. Course content you publish is visible to the enrolled batch.</span></div>}
    {user.role === 'student' && <div className="lm-info-banner"><Users size={17}/><span>Your access is limited to classrooms assigned to your batch.</span></div>}
    <div className="lm-classroom-grid">
      {items.map((room) => <LearnPanel className="lm-classroom-card" key={room.id}>
        <div className="lm-classroom-top"><span className="lm-classroom-icon"><Layers3 size={19}/></span><LearnStatus active={room.active}/></div>
        <h3>{room.name}</h3><p>{room.subject} · {room.className || room.batchName || 'Assigned batch'}</p>
        {room.description && <p className="lm-class-description">{room.description}</p>}
        <div className="lm-class-meta"><span><Users size={14}/>{room.studentCount ?? 0} students</span><span><BookOpen size={14}/>{room.courses?.length ?? room.courseIds.length} courses</span></div>
        <div className="lm-teacher-list"><b>Teachers</b>{(room.teachers || []).map((teacher) => <span key={teacher.id}>{teacher.displayName}</span>)}{!room.teachers?.length && <small>No teacher assigned</small>}</div>
        <button className="lm-link-button" onClick={() => setExpandedId(expandedId === room.id ? '' : room.id)}>{expandedId === room.id ? 'Hide details' : 'View classroom details'} {expandedId === room.id ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}</button>
        {expandedId === room.id && <div className="lm-classroom-details">
          <b>Linked courses</b>
          {(room.courses || []).map((course) => <div key={course.id}><span>{course.name}</span><small>{course.subject} · {course.chapters.length} chapters</small></div>)}
          {!room.courses?.length && <small>No courses linked yet.</small>}
          {user.role === 'admin' && <button className="lm-button secondary small" disabled={busy} onClick={() => void toggleActive(room)}>{room.active ? 'Archive classroom' : 'Activate classroom'}</button>}
        </div>}
      </LearnPanel>)}
      {!items.length && <LearnPanel><LearnEmpty title={user.role === 'student' ? 'No classroom assigned yet' : 'No classrooms available'} body={user.role === 'student' ? 'Your institute admin will add your batch to a classroom.' : user.role === 'teacher' ? 'Ask your admin to assign you to a classroom.' : 'Create a classroom, select a batch and assign teachers to begin.'}/></LearnPanel>}
    </div>
  </div>;
}

export function CourseManagementPanel({ user, batches = [], teachers = [], courses = [], classrooms = [], onRefresh, notify }: Props & { classrooms?: LearningClassroom[] }) {
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [expandedChapter, setExpandedChapter] = useState('');
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('Mathematics');
  const [className, setClassName] = useState('');
  const [description, setDescription] = useState('');
  const [academicYear, setAcademicYear] = useState('2026-27');
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const [classroomIds, setClassroomIds] = useState<string[]>([]);
  const [teacherIds, setTeacherIds] = useState<string[]>([]);
  const [chapters, setChapters] = useState<LearningChapter[]>([ChapterBlank()]);
  const [showEditor, setShowEditor] = useState(true);
  const teacherCanEdit = (course: LearningCourse) => user.role === 'admin' || (course.teacherIds || []).includes(user.id) || classrooms.some((room) => (course.classroomIds || []).includes(room.id) && room.teacherIds.includes(user.id));
  const reset = () => {
    setEditingId(''); setName(''); setSubject('Mathematics'); setClassName(''); setDescription(''); setAcademicYear('2026-27');
    setBatchIds([]); setClassroomIds([]); setTeacherIds([]); setChapters([ChapterBlank()]); setExpandedChapter('');
  };
  const edit = (course: LearningCourse) => {
    setEditingId(course.id); setName(course.name); setSubject(course.subject); setClassName(course.className || '');
    setDescription(course.description || ''); setAcademicYear(course.academicYear || '2026-27');
    setBatchIds(course.batchIds || []); setClassroomIds(course.classroomIds || []); setTeacherIds(course.teacherIds || []);
    setChapters(course.chapters.length ? course.chapters.map((chapter) => ({ ...chapter, learningObjectives: chapter.learningObjectives || [], importantConcepts: chapter.importantConcepts || [], resources: chapter.resources || [] })) : [ChapterBlank()]);
    setExpandedChapter(course.chapters[0]?.id || '');
    setShowEditor(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const toggle = (source: 'batch' | 'classroom' | 'teacher', id: string) => {
    const setter = source === 'batch' ? setBatchIds : source === 'classroom' ? setClassroomIds : setTeacherIds;
    const current = source === 'batch' ? batchIds : source === 'classroom' ? classroomIds : teacherIds;
    setter(current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  };
  const updateChapter = (id: string, patch: Partial<LearningChapter>) => setChapters((old) => old.map((chapter) => chapter.id === id ? { ...chapter, ...patch } : chapter));
  const updateResource = (chapterId: string, resourceId: string, patch: Partial<LearningResource>) => setChapters((old) => old.map((chapter) => chapter.id !== chapterId ? chapter : ({
    ...chapter, resources: chapter.resources.map((resource) => resource.id === resourceId ? { ...resource, ...patch } : resource),
  })));
  const addResource = (chapterId: string) => setChapters((old) => old.map((chapter) => chapter.id === chapterId ? ({ ...chapter, resources: [...chapter.resources, { id: makeId(), title: '', type: 'PDF', url: '', description: '' }] }) : chapter));
  const removeResource = (chapterId: string, resourceId: string, index: number) => setChapters((old) => old.map((chapter) => chapter.id === chapterId ? ({ ...chapter, resources: chapter.resources.filter((resource, i) => resource.id ? resource.id !== resourceId : i !== index) }) : chapter));
  const addChapter = () => {
    const chapter = { ...ChapterBlank(), id: makeId() };
    setChapters((old) => [...old, chapter]); setExpandedChapter(chapter.id);
  };
  const removeChapter = (id: string) => setChapters((old) => old.filter((chapter) => chapter.id !== id));
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const readyChapters = chapters.filter((chapter) => chapter.title.trim()).map((chapter) => ({
      ...chapter,
      learningObjectives: (chapter.learningObjectives || []).filter(Boolean),
      importantConcepts: (chapter.importantConcepts || []).filter(Boolean),
      resources: chapter.resources.filter((resource) => resource.title.trim() && resource.url.trim()),
    }));
    if (!name.trim() || !subject.trim() || !readyChapters.length) {
      notify('Enter a course title, subject and at least one chapter.', 'info');
      return;
    }
    if (user.role === 'teacher' && !classroomIds.length && !editingId) {
      notify('Select one of your assigned classrooms before creating course content.', 'info'); return;
    }
    setBusy(true);
    try {
      const result = await learningApi<{ course: LearningCourse }>('save-course', 'POST', {
        id: editingId || undefined, name, subject, className, description, academicYear, batchIds, classroomIds,
        teacherIds: user.role === 'teacher' ? [user.id] : teacherIds,
        chapters: readyChapters,
        status: 'published',
      });
      notify('Course and structured learning content saved.', 'success');
      reset(); await onRefresh?.();
    } catch (error) { notify(error instanceof Error ? error.message : 'Course could not be saved.', 'error'); }
    finally { setBusy(false); }
  };
  return <div className="lm-workspace">
    <LearnHeader kicker={user.role === 'teacher' ? 'TEACHING CONTENT' : 'CURRICULUM BUILDER'} title={user.role === 'teacher' ? 'My Courses & Lessons' : 'Course & Curriculum Management'} description="Create structured courses, chapters, learning objectives and chapter-wise resources for your classrooms." action={<button className="lm-button secondary" onClick={() => { reset(); setShowEditor((old) => !old); }}>{showEditor ? 'Hide editor' : 'Create course'} <Plus size={14}/></button>}/>
    {showEditor && <LearnPanel>
      <div className="lm-panel-title"><div><span>{editingId ? 'EDIT COURSE' : 'NEW COURSE'}</span><h3>{editingId ? 'Update course curriculum' : 'Course details and curriculum'}</h3></div><BookOpen size={19}/></div>
      <form className="lm-form" onSubmit={save}>
        <div className="lm-form-grid">
          <label>Course title<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Complete Mathematics" required maxLength={100}/></label>
          <label>Subject<select value={subject} onChange={(e) => setSubject(e.target.value)}><option>Mathematics</option><option>Physics</option><option>Chemistry</option><option>Biology</option><option>Science</option><option>English</option><option>Social Studies</option><option>Computer Science</option><option>General Studies</option></select></label>
          <label>Class / grade<input value={className} onChange={(e) => setClassName(e.target.value)} placeholder="e.g. Class 10"/></label>
          <label>Academic year<input value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} placeholder="2026-27"/></label>
        </div>
        <label className="lm-full-label">Course description<textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What students will learn in this course…"/></label>
        {user.role === 'admin' && <>
          <div className="lm-pick-group"><b>Visible to batches</b><div className="lm-pick-grid">{batches.map((batch) => <label key={batch.id}><input type="checkbox" checked={batchIds.includes(batch.id)} onChange={() => toggle('batch', batch.id)}/><span>{batch.name}<small>{batch.className}</small></span></label>)}</div><small className="lm-muted">Leave all batches unchecked to make this course institute-wide.</small></div>
          <div className="lm-pick-group"><b>Classrooms</b><div className="lm-pick-grid">{classrooms.map((room) => <label key={room.id}><input type="checkbox" checked={classroomIds.includes(room.id)} onChange={() => toggle('classroom', room.id)}/><span>{room.name}<small>{room.batchName || room.subject}</small></span></label>)}</div>{!classrooms.length && <p className="lm-muted">Create a classroom first, or leave this course batch-wide.</p>}</div>
          <div className="lm-pick-group"><b>Course teachers</b><div className="lm-pick-grid">{teachers.map((teacher) => <label key={teacher.id}><input type="checkbox" checked={teacherIds.includes(teacher.id)} onChange={() => toggle('teacher', teacher.id)}/><span>{teacher.displayName}<small>@{teacher.username}</small></span></label>)}</div></div>
        </>}
        {user.role === 'teacher' && <div className="lm-pick-group"><b>Assigned classrooms</b><div className="lm-pick-grid">{classrooms.filter((room) => room.teacherIds.includes(user.id)).map((room) => <label key={room.id}><input type="checkbox" checked={classroomIds.includes(room.id)} onChange={() => toggle('classroom', room.id)}/><span>{room.name}<small>{room.batchName || room.subject}</small></span></label>)}</div></div>}
        <div className="lm-chapter-editor">
          <div className="lm-chapter-heading"><div><span>COURSE CURRICULUM</span><h3>{chapters.length} chapter sections</h3></div><button type="button" className="lm-button secondary small" onClick={addChapter}><Plus size={13}/> Add chapter</button></div>
          {chapters.map((chapter, index) => <div className="lm-chapter-editor-item" key={chapter.id || 'new-' + index}>
            <div className="lm-chapter-editor-head"><button type="button" onClick={() => setExpandedChapter(expandedChapter === chapter.id ? '' : chapter.id)}>{expandedChapter === chapter.id ? <ChevronDown size={15}/> : <ChevronRight size={15}/>}<b>Chapter {index + 1}</b><span>{chapter.title || 'Untitled chapter'}</span></button><button type="button" className="lm-icon-button" title="Remove chapter" onClick={() => removeChapter(chapter.id)} disabled={chapters.length === 1}><Trash2 size={14}/></button></div>
            {expandedChapter === chapter.id && <div className="lm-chapter-editor-body">
              <label>Chapter title<input value={chapter.title} onChange={(e) => updateChapter(chapter.id, { title: e.target.value })} placeholder="e.g. Linear Equations"/></label>
              <label>Short description<input value={chapter.description} onChange={(e) => updateChapter(chapter.id, { description: e.target.value })} placeholder="What this chapter covers"/></label>
              <label>Chapter introduction<textarea rows={3} value={chapter.introduction || ''} onChange={(e) => updateChapter(chapter.id, { introduction: e.target.value })} placeholder="Introduce the chapter and its context…"/></label>
              <label>Learning objectives <small>One per line</small><textarea rows={3} value={(chapter.learningObjectives || []).join('\n')} onChange={(e) => updateChapter(chapter.id, { learningObjectives: e.target.value.split('\n').map((v) => v.trim()).filter(Boolean) })} placeholder={'Understand the core concept\nSolve related problems'}/></label>
              <label>Important concepts <small>One per line</small><textarea rows={3} value={(chapter.importantConcepts || []).join('\n')} onChange={(e) => updateChapter(chapter.id, { importantConcepts: e.target.value.split('\n').map((v) => v.trim()).filter(Boolean) })} placeholder={'Key definitions\nImportant formulae'}/></label>
              <div className="lm-resources"><div className="lm-resource-title"><b>Learning resources</b><button type="button" className="lm-button secondary small" onClick={() => addResource(chapter.id)}><Plus size={12}/> Add resource</button></div>
                {chapter.resources.map((resource, resourceIndex) => <div className="lm-resource-editor" key={resource.id || resourceIndex}>
                  <label>Type<select value={resource.type} onChange={(e) => updateResource(chapter.id, resource.id, { type: e.target.value })}><option>Video</option><option>PDF</option><option>Notes</option><option>Worksheet</option><option>Image</option><option>Document</option><option>Link</option></select></label>
                  <label>Resource title<input value={resource.title} onChange={(e) => updateResource(chapter.id, resource.id, { title: e.target.value })} placeholder="Lesson title or notes"/></label>
                  <label>Secure URL<input type="url" value={resource.url} onChange={(e) => updateResource(chapter.id, resource.id, { url: e.target.value })} placeholder="https://…"/></label>
                  <label>Description<input value={resource.description} onChange={(e) => updateResource(chapter.id, resource.id, { description: e.target.value })} placeholder="Optional explanation"/></label>
                  <button type="button" className="lm-icon-button remove" onClick={() => removeResource(chapter.id, resource.id, resourceIndex)} title="Remove resource"><Trash2 size={14}/></button>
                </div>)}
                {!chapter.resources.length && <small className="lm-muted">No resources added to this chapter yet.</small>}
              </div>
            </div>}
          </div>)}
        </div>
        <div className="lm-form-actions"><button className="lm-button primary" disabled={busy || !name.trim() || !subject.trim() || !chapters.some((chapter) => chapter.title.trim())}><Save size={14}/>{busy ? 'Saving curriculum…' : editingId ? 'Save course changes' : 'Save and publish course'}</button>{editingId && <button type="button" className="lm-button secondary" onClick={reset}>Cancel editing</button>}</div>
      </form>
    </LearnPanel>}
    <LearnPanel>
      <div className="lm-panel-title"><div><span>COURSE LIBRARY</span><h3>{courses.length} courses</h3></div><BookOpen size={18}/></div>
      <div className="lm-course-list">{courses.map((course) => <div className="lm-course-row" key={course.id}><div className="lm-course-mark"><BookOpen size={18}/></div><div className="lm-course-main"><b>{course.name}</b><small>{course.subject} · {course.className || 'Class not set'} · {course.chapters.length} chapters</small><p>{course.description || (course.batchIds.length ? 'Assigned to selected batches' : 'Institute-wide course')}</p></div><div className="lm-course-status">{course.status || 'published'}</div>{teacherCanEdit(course) && <button className="lm-button secondary small" onClick={() => edit(course)}><Pencil size={13}/> Edit</button>}</div>)}{!courses.length && <LearnEmpty title="No courses created yet" body="Create a course with chapters and learning resources to populate the student workspace."/ >}</div>
    </LearnPanel>
  </div>;
}


type LearningAssignmentItem = {
  id: string; title: string; instructions: string; classroomId: string; batchId: string;
  courseId: string; chapterId: string; taskType: string; dueAt: number; createdByName: string;
  submissionCount: number; mySubmission: null | { id: string; answerText: string; resourceUrl: string; status: string; feedback: string; submittedAt: number };
  submissions?: Array<{ id: string; studentId: string; studentName: string; answerText: string; resourceUrl: string; status: string; feedback: string; submittedAt: number }>;
};
function localDateTimeValue(value: number) {
  const date = new Date(value - new Date().getTimezoneOffset() * 60000);
  return date.toISOString().slice(0, 16);
}
export function AssignmentManagementPanel({ user, classrooms = [], courses = [], onRefresh, notify }: Props & { classrooms?: LearningClassroom[] }) {
  const [items, setItems] = useState<LearningAssignmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [classroomId, setClassroomId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [chapterId, setChapterId] = useState('');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [taskType, setTaskType] = useState('homework');
  const [dueAt, setDueAt] = useState(localDateTimeValue(Date.now() + 24 * 60 * 60 * 1000));
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [linkDrafts, setLinkDrafts] = useState<Record<string, string>>({});
  const [feedbackDrafts, setFeedbackDrafts] = useState<Record<string, string>>({});
  const [expandedId, setExpandedId] = useState('');
  const canAssign = user.role !== 'student';
  const visibleCourses = courses.filter((course) => {
    if (!classroomId) return false;
    return (course.classroomIds || []).includes(classroomId) || course.batchIds.some((batchId) => classrooms.some((room) => room.id === classroomId && room.batchId === batchId));
  });
  const chapters = visibleCourses.find((course) => course.id === courseId)?.chapters || [];
  const load = async (first = false) => {
    if (first) setLoading(true);
    try {
      const data = await learningApi<{ items: LearningAssignmentItem[] }>('learning-assignments');
      setItems(data.items || []);
    } catch (error) {
      if (first) notify(error instanceof Error ? error.message : 'Assignments could not load.', 'error');
    } finally { if (first) setLoading(false); }
  };
  useEffect(() => { void load(true); }, [user.id, user.role]);
  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!classroomId || !courseId || !title.trim() || instructions.trim().length < 5) {
      notify('Choose a classroom and course, then enter the assignment title and instructions.', 'info'); return;
    }
    const deadline = new Date(dueAt).getTime();
    if (!Number.isFinite(deadline) || deadline <= Date.now()) { notify('Choose a future deadline.', 'info'); return; }
    setBusy(true);
    try {
      await learningApi('create-learning-assignment', 'POST', { classroomId, courseId, chapterId, title, instructions, taskType, dueAt: deadline });
      setTitle(''); setInstructions(''); setChapterId('');
      await load(false); await onRefresh?.();
      notify('Learning assignment created for the classroom.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Assignment could not be created.', 'error'); }
    finally { setBusy(false); }
  };
  const submit = async (event: FormEvent, assignmentId: string) => {
    event.preventDefault();
    const answerText = (answerDrafts[assignmentId] || '').trim();
    const resourceUrl = (linkDrafts[assignmentId] || '').trim();
    setBusy(true);
    try {
      await learningApi('submit-learning-assignment', 'POST', { assignmentId, answerText, resourceUrl });
      setAnswerDrafts((old) => ({ ...old, [assignmentId]: '' }));
      setLinkDrafts((old) => ({ ...old, [assignmentId]: '' }));
      await load(false);
      notify('Your assignment response was submitted.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Assignment submission failed.', 'error'); }
    finally { setBusy(false); }
  };
  const review = async (event: FormEvent, submissionId: string) => {
    event.preventDefault();
    const feedback = (feedbackDrafts[submissionId] || '').trim();
    if (!feedback) { notify('Write feedback before publishing your review.', 'info'); return; }
    setBusy(true);
    try {
      await learningApi('review-learning-submission', 'POST', { submissionId, feedback });
      setFeedbackDrafts((old) => ({ ...old, [submissionId]: '' }));
      await load(false);
      notify('Teacher feedback published to the student.', 'success');
    } catch (error) { notify(error instanceof Error ? error.message : 'Feedback could not be published.', 'error'); }
    finally { setBusy(false); }
  };
  if (loading) return <div className="lm-loading"><Loader2 size={18}/> Loading assignments…</div>;
  return <div className="lm-workspace">
    <LearnHeader kicker={canAssign ? 'CLASSROOM LEARNING ACTIVITIES' : 'YOUR CLASSROOM WORK'} title={canAssign ? 'Assignments & Practice Activities' : 'My Assignments'} description={canAssign ? 'Create chapter exercises, homework and practice activities; review student submissions.' : 'Open classroom activities, submit your work and read teacher feedback.'} action={<button className="lm-button secondary" onClick={() => void load(false)}><RefreshCw size={14}/> Refresh</button>}/>
    {canAssign && <LearnPanel>
      <div className="lm-panel-title"><div><span>NEW CLASSROOM ACTIVITY</span><h3>Create an assignment</h3></div><FileText size={18}/></div>
      <form className="lm-form" onSubmit={create}>
        <div className="lm-form-grid">
          <label>Classroom<select value={classroomId} onChange={(e) => { setClassroomId(e.target.value); setCourseId(''); setChapterId(''); }} required><option value="">Choose assigned classroom</option>{classrooms.filter((room) => room.active).map((room) => <option key={room.id} value={room.id}>{room.name} · {room.batchName || room.subject}</option>)}</select></label>
          <label>Course<select value={courseId} onChange={(e) => { setCourseId(e.target.value); setChapterId(''); }} required><option value="">Choose course</option>{visibleCourses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}</select></label>
          <label>Chapter (optional)<select value={chapterId} onChange={(e) => setChapterId(e.target.value)}><option value="">General course activity</option>{chapters.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}</select></label>
          <label>Activity type<select value={taskType} onChange={(e) => setTaskType(e.target.value)}><option value="homework">Homework</option><option value="practice">Short practice</option><option value="worksheet">Worksheet</option><option value="written">Written exercise</option></select></label>
          <label>Assignment title<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Practice 10 linear equations" required maxLength={120}/></label>
          <label>Due date & time<input type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} required/></label>
        </div>
        <label className="lm-full-label">Instructions<textarea rows={4} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Explain what students must complete and how to submit…" required maxLength={3000}/></label>
        <button className="lm-button primary" disabled={busy || !classroomId || !courseId || !title.trim() || instructions.trim().length < 5}>{busy ? 'Creating assignment…' : 'Assign to classroom'} <Plus size={14}/></button>
      </form>
      {!classrooms.length && <p className="lm-muted">Create or get assigned to a classroom first.</p>}
    </LearnPanel>}
    <LearnPanel>
      <div className="lm-panel-title"><div><span>ASSIGNMENT LIST</span><h3>{items.length} activities</h3></div><FileText size={18}/></div>
      <div className="lm-assignment-list">
        {items.map((item) => {
          const mine = item.mySubmission;
          const due = new Date(item.dueAt);
          const isPastDue = item.dueAt < Date.now();
          return <article className="lm-assignment-card" key={item.id}>
            <div className="lm-assignment-top"><span className="lm-assignment-tag">{item.taskType}</span><span className={'lm-status ' + ((mine?.status === 'reviewed') ? 'active' : '')}>{mine?.status || (isPastDue ? 'Past due' : 'Not submitted')}</span></div>
            <h3>{item.title}</h3><p>{item.instructions}</p>
            <div className="lm-assignment-meta"><span>{new Date(item.dueAt).toLocaleString('en-IN')}</span><span>{item.createdByName}</span><span>{item.submissionCount} submissions</span></div>
            {user.role === 'student' && <div className="lm-student-submission">
              {mine ? <div className="lm-submission-receipt"><b>Submitted {new Date(mine.submittedAt).toLocaleString('en-IN')}</b><span>{mine.answerText || 'Link submission'}</span>{mine.resourceUrl && <a href={mine.resourceUrl} target="_blank" rel="noreferrer">Open submitted resource</a>}{mine.status === 'reviewed' && <div><b>Teacher feedback</b><p>{mine.feedback}</p></div>}</div>
                : <form className="lm-form" onSubmit={(event) => void submit(event, item.id)}>
                  <label>Your answer<textarea rows={3} value={answerDrafts[item.id] || ''} onChange={(e) => setAnswerDrafts((old) => ({ ...old, [item.id]: e.target.value }))} placeholder="Write your answer or explanation…"/></label>
                  <label>Supporting resource link (optional)<input type="url" value={linkDrafts[item.id] || ''} onChange={(e) => setLinkDrafts((old) => ({ ...old, [item.id]: e.target.value }))} placeholder="https://…"/></label>
                  <button className="lm-button primary" disabled={busy || isPastDue || (!(answerDrafts[item.id] || '').trim() && !(linkDrafts[item.id] || '').trim())}>{isPastDue ? 'Deadline passed' : 'Submit assignment'} <CheckCircle2 size={14}/></button>
                </form>}
            </div>}
            {canAssign && <div className="lm-submissions-area"><button className="lm-link-button" onClick={() => setExpandedId(expandedId === item.id ? '' : item.id)}>{expandedId === item.id ? 'Hide submissions' : 'Review submissions'} <ChevronDown size={14}/></button>
              {expandedId === item.id && <div className="lm-submission-list">{(item.submissions || []).map((submission) => <div className="lm-submission-card" key={submission.id}><div><b>{submission.studentName}</b><span>{new Date(submission.submittedAt).toLocaleString('en-IN')} · {submission.status}</span></div><p>{submission.answerText || 'No written answer.'}</p>{submission.resourceUrl && <a href={submission.resourceUrl} target="_blank" rel="noreferrer">Open resource</a>}{submission.status === 'reviewed' && <p className="lm-feedback-copy">Published feedback: {submission.feedback}</p>}<form className="lm-form" onSubmit={(event) => void review(event, submission.id)}><label>Teacher feedback<textarea rows={2} value={feedbackDrafts[submission.id] ?? (submission.status === 'reviewed' ? submission.feedback : '')} onChange={(e) => setFeedbackDrafts((old) => ({ ...old, [submission.id]: e.target.value }))} placeholder="Explain strengths and what to improve…"/></label><button className="lm-button secondary small" disabled={busy || !(feedbackDrafts[submission.id] || submission.feedback || '').trim()}><CheckCircle2 size={13}/> Publish feedback</button></form></div>)}{!(item.submissions || []).length && <LearnEmpty title="No submissions yet" body="Student responses will appear here."/ >}</div>}
            </div>}
          </article>;
        })}
        {!items.length && <LearnEmpty title="No assignments available" body={canAssign ? 'Create the first activity for one of your assigned classrooms.' : 'Your teachers will publish homework and practice activities here.'}/>}
      </div>
    </LearnPanel>
  </div>;
}
