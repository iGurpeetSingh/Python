# Guri Learn — Student Learning & Assessment Platform

## Product direction

The root Vite/React website is being repurposed from the legacy Nixora chat/messenger workspace into a pink-themed student learning and assessment portal. This is not a messaging or social-chat product. The separate Windows/Android Guri automation runtimes under `frontend/`, `backend/`, `android/`, and `agents/` remain separate and should not be removed as part of this website redesign.

The student experience is organised around a complete learning cycle:

1. Sign in to a verified student account.
2. View the student's assigned batch, courses, subjects and chapters.
3. Study lessons and resources (video, PDF, notes and worksheets).
4. Complete chapter practice and homework.
5. See papers assigned to that student's account or batch.
6. Start a scheduled paper in the permitted time window.
7. Save answers and submit an auditable attempt.
8. Receive objective grading or written evaluation.
9. Review marks, percentage, answer-level feedback and learning recommendations.

## UI implemented in phase 1

The root `src/App.tsx` now provides a student-portal UI shell with these routes/views:

- Dashboard
- My Courses
- Study Material
- Practice Tests
- My Papers
- My Results
- My Progress
- Calendar

The visual system uses the existing product direction requested by the owner: rose/pink accents, white surfaces, soft pink cards, DM Sans / Plus Jakarta Sans typography, responsive sidebar navigation and compact mobile navigation.

Any visible learning figures, courses, resource examples, calendar entries and prior results on the current UI are preview data. They must never be presented as live student records. The UI labels itself as a preview until the student account and course data services are connected.

The My Papers page makes a read-only request to `GET {VITE_EXAMS_API_URL}/api/exams/published` when configured. It deliberately does not start an exam yet: current paper attempts accept a user-entered name and roll number, not a verified student session or a paper assignment check. Exam start remains disabled until that security and identity gap is closed.

## Roles and account model (next backend phase)

Implement server-side roles:

- Owner: platform-level configuration and audit access.
- Admin: create courses, batches, students, papers, schedules and reports.
- Teacher/Evaluator: manage assigned subjects, review written answers, approve marks.
- Student: access only their own assigned content, attempts and results.

Student accounts should be created/invited by an admin or imported from a validated spreadsheet. Student self-registration should not grant enrolment or access to unassigned papers. Use an immutable student ID and a unique roll number scoped to an institution/batch where appropriate.

Authentication must use password hashing (Argon2id or bcrypt), short-lived server-side sessions in secure HttpOnly/SameSite cookies, CSRF protection for cookie-authenticated mutations, rate limits and audit events. Never store passwords, admin tokens or answer keys in the browser bundle.

## Core data entities

A production model should support:

- users, roles, student_profiles, teacher_profiles
- batches, batch_memberships, courses, subjects, chapters
- lessons, learning_resources, resource_access
- question_bank_items, question_options, marking_rubrics
- papers, paper_sections, paper_questions
- paper_assignments (paper + student or batch + release window)
- exam_attempts, attempt_answers, submission_receipts
- evaluations, evaluation_question_marks, teacher_approvals
- notifications, audit_events

The current paper API stores the two initial paper types and attempts as private JSON files in GitHub. That is a useful no-database prototype and the first milestone should preserve it while the API contract is stabilised. However, simultaneous student attempts, frequent autosaves, unique constraints, reporting queries and transactional grading will eventually require transactional storage (for example PostgreSQL). Do not silently migrate storage or introduce a paid service without an explicit owner decision. Put storage behind a repository/service interface so JSON storage can remain an adapter during the prototype.

## Paper lifecycle

Model each paper and assignment separately:

- Draft → Validated → Approved → Scheduled → Published → Closed → Archived.
- Assignment scope can be one student, selected students, or a batch.
- At the release time, the paper appears only to eligible enrolled student accounts.
- A student cannot start before `startAt`, after `endAt`, or when the assignment is revoked.
- Server calculates the deadline; browser countdown is display-only.
- Attempt states: not_started, in_progress, submitted, auto_graded, awaiting_review, graded, result_published, expired, invalidated.
- Each student gets an independent attempt. Repeated submission must be idempotent and cannot overwrite another account's attempt.
- Save answers incrementally with versioning / idempotency keys, then issue a submission receipt.
- Never send objective answer keys or private written marking rubrics to the student client.
- Record actor, time, action and version for important state changes.

## AI Paper Creator

Provide a controlled AI workspace (a task composer/form, not a general messenger) for an authorised admin:

- Ask for class, course, subject, chapter/topic, paper type, question count, marks distribution, difficulty, language, duration, schedule, batch/student assignment and instructions.
- Generate a draft using the configured AI provider.
- Validate question count, total marks, options, answer-key coverage, duplicates, language and allowed difficulty.
- Show full preview and edit capability.
- Require an admin/teacher approval before publication.
- Store the correct answers and marking rubrics only in private server-side storage.

AI-generated content is a draft. Do not auto-publish without explicit approval.

## AI Examiner

Keep examiner responsibilities separate from paper generation:

- Objective answers: deterministic server-side grading against the private answer key; AI must not decide MCQ marks.
- Written answers: compare response against the teacher-approved rubric/model answer and propose per-question marks, evidence, feedback and confidence.
- Low-confidence or unusual responses must be flagged for manual review.
- Teacher can amend marks and approve the final result.
- Preserve the original student answer, AI proposal, teacher override and final marks as separate audit records.
- Generate per-student and per-batch metrics only from submitted/evaluated attempts.

## Admin result dashboard

The admin dashboard should support filters by exam, batch, course, subject, date and status, with:

- Assigned, not-started, in-progress, submitted, awaiting-review and evaluated counts.
- Student/roll number, submission timestamp, marks, percentage, result status and a detail link.
- Score distribution, batch average, pass rate and top/lowest results.
- Question-wise difficulty and common incorrect answers.
- CSV/PDF export with role-based access checks.

Student result views must be scoped to the authenticated student ID. Batch reports and personal data are not public.

## Scheduling and notifications

A scheduled paper should be visible based on server time and assignment eligibility, not solely on a frontend timer. Use an authoritative UTC timestamp and display in the student's timezone. A background scheduler/cron may deliver reminders, but the exam availability check must also run on the server at start time. Notifications should be generated from persisted assignment events and should be retry-safe.

## Security and reliability acceptance criteria

- Student A cannot read or submit against Student B's attempt, result, or private feedback.
- A student cannot change the paper ID or batch in a request to gain access.
- Answer keys and marking schemes are never present in student payloads or public static assets.
- Start, autosave and submit operations validate server-side eligibility and the attempt receipt.
- Duplicate requests do not create duplicate submissions or double-grade a paper.
- Concurrent attempts do not overwrite one another.
- Exam deadlines are enforced on the server, even if the browser is refreshed or its clock is changed.
- All admin/teacher mutations are authorised and auditable.
- Written AI marks remain provisional until teacher approval.

## Delivery phases

1. Student portal shell and rose/pink responsive design (implemented in this branch).
2. Student authentication, role-based access, account and batch management.
3. Courses, subjects, chapters, lessons and resource library.
4. Question bank and AI Paper Creator draft/approval workflow.
5. Paper scheduling, batch/individual assignment and notifications.
6. Secure exam room, server deadline, autosave, submission receipt.
7. Objective grading, AI-assisted written evaluation and teacher approval.
8. Consolidated results, analytics, exports and QA.
9. Production security review and deployment configuration.

## Current limitations

This branch is phase 1 UI work. It does not yet contain verified student authentication, real account enrolments, course/resource persistence, paper-to-student assignment, attempt start integration, answer autosave, AI evaluation or live analytics. The sample data shown on most pages is explicitly illustrative. The existing FastAPI paper endpoints are retained as a prototype foundation and are not treated as a complete multi-account production system.
