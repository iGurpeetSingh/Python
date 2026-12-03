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

## Current implementation on this feature branch

The root `src/App.tsx` now switches between verified Student, Teacher and Admin workspaces. Admin views include Overview, Students & Batches, Courses & Material, AI Paper Creator, Question Bank, Paper Schedule, and Reports & Examiner. Student views include Overview, My Courses, My Papers and My Results. The design retains the rose/pink palette, white surfaces, DM Sans / Plus Jakarta Sans typography and responsive navigation.

The former static sample course, progress and result records have been removed from the authenticated app. Student content, papers, submissions and marks now load from the school API and are scoped to the signed-in student. Admin can create student and teacher accounts, issue one-time temporary passwords, create batches, add batch-scoped courses and resources, generate editable AI drafts, schedule papers to batches/individual accounts, and review the consolidated assignment report.

Student exam attempts are individual per account. The exam room includes a server-issued deadline, countdown, per-answer autosave/resume, manual submission and objective auto-grading. Written answers can be analysed by the AI Examiner to propose question-level marks and feedback, but the result remains unpublished until a teacher/admin approves the marks.

The existing FastAPI `/api/exams/published` endpoints are not used for secure student attempts; the new Vercel `/api/school` route owns the authenticated account and assignment workflow. The separate old paper publishing API remains available for its existing Android workflow.

## Roles and account model (next backend phase)

Implement server-side roles:

- Owner: platform-level configuration and audit access.
- Admin: create courses, batches, students, papers, schedules and reports.
- Teacher/Evaluator: manage assigned subjects, review written answers, approve marks.
- Student: access only their own assigned content, attempts and results.

Student accounts should be created/invited by an admin or imported from a validated spreadsheet. Student self-registration should not grant enrolment or access to unassigned papers. Use an immutable student ID and a unique roll number scoped to an institution/batch where appropriate.

The current web prototype uses the existing server-side scrypt password hashing helper, signed seven-day HttpOnly/SameSite=Lax school-session cookies (Secure on Vercel), same-origin checks on POST mutations, IP/user rate limits and server-side role checks. Student/teacher accounts cannot self-register; only the configured platform owner can create them. Temporary passwords are returned once and must be changed on first login. Admin login reuses the existing owner account, and the Guri Learn student/teacher cookie is separate from the legacy device-bound messenger cookie. Passwords and marking keys are never placed in the client bundle.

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

The new web school API stores school account, batch, course, question, paper, assignment and attempt records in the configured Upstash Redis instance. Attempt answers are stored as per-attempt Redis hashes and each attempt has an independent student ID. This reuses the already-configured Redis service and avoids introducing another paid service. Redis is currently the persistence layer, but the prototype does not yet implement a fully transactional repository or robust concurrent uniqueness/locking across every multi-key write. Load testing, atomic submission receipts, write versioning and a relational database migration should be addressed before high-volume institutional deployment. The older FastAPI paper API continues to use its GitHub JSON storage independently.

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

## Delivery status on this branch

1. Pink responsive portal, Student/Admin/Teacher login switch and account-specific workspaces — implemented.
2. Admin-created student and teacher accounts, unique school usernames, temporary credentials and first-login password reset — implemented.
3. Batch creation and student-to-batch assignment — implemented.
4. Persistent courses, chapters and external study-resource links with optional batch scope — implemented.
5. Manual question-bank entry and AI paper draft generation/validation/edit/save — implemented; each AI paper is rate-limited and remains a draft.
6. Paper schedule with batch/individual account scope and start/end windows — implemented.
7. Student-specific exam attempt, server-side deadline, autosave/resume, submit and deterministic objective grading — implemented.
8. AI written marking proposals and teacher/admin approval before publication — implemented.
9. Per-account submission/marks report — implemented. Advanced analytics charts, export, audit log UI and automated reminders remain future work.
10. Production QA, concurrency tests and security audit — still required.

## Current limitations and deployment notes

- This is a Redis-backed prototype, not a high-volume transactional exam platform. It requires the existing Vercel Upstash Redis credentials and the existing Groq secret for AI generation/evaluation.
- The first Guri Learn admin is created once with the Vercel-only `GURILEARN_ADMIN_SETUP_KEY` bootstrap secret. After that initial admin record exists in Redis, bootstrap permanently closes and future access uses that admin username/password. Admin creates student and teacher accounts. There is no public student self-registration or password-recovery screen.
- A teacher can view consolidated reports and review/approve submitted written work. Detailed teacher-to-subject/batch scoping and multi-teacher assignment management are not yet available.
- Study resources are stored as secure HTTPS/site-relative links; direct file upload, storage quota, video streaming and signed-file permissions are not yet implemented.
- Practice tests, homework management, student notifications, export to CSV/PDF, analytics charts and detailed audit logs are not yet part of this milestone.
- AI Paper Creator and AI Examiner require the configured Groq API key and are subject to model/provider availability and rate limits. AI suggestions must be checked; only a teacher/admin approval publishes written marks.
- Automated tests with real admin/student accounts, multi-browser concurrency, data retention/backups and security review are still required before relying on the platform for high-stakes examinations.
- The legacy FastAPI paper endpoints remain separate for the Android Coaching & Exam Control workflow and are not the source of truth for web student attempts.
- The local Guri Windows/Android runtime stays intact and separate from the web school portal.
