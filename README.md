# NTS Pharmacist Prep

A React + TypeScript preparation portal for the NTS Pharmacist / Pharm-D test. It is seeded with an original 100-question starter bank and eight subject revision sheets.

## Exact 100-MCQ blueprint

| Section | Questions |
|---|---:|
| Pharmaceutics | 14 |
| Pharmaceutical Chemistry | 14 |
| Pharmacology & Therapeutics | 14 |
| Pharmacognosy | 14 |
| Pharmacy Practice | 14 |
| English / Verbal Reasoning | 10 |
| Quantitative Reasoning | 10 |
| Analytical Reasoning | 10 |
| **Total** | **100** |

Full mocks use a 120-minute timer. Daily drills use 50 questions (7 from each 14-question subject and 5 from each 10-question reasoning section).

## Implemented study features

- Supabase email/password authentication and user-specific progress.
- Full-paper exam interface: A–D answers, question palette, previous/next, review flags, keyboard navigation and autosaving.
- Keyboard shortcuts: **←/→** navigate, **1–4** choose an answer, **R** mark for review, **B** bookmark, **Ctrl+Enter** submit.
- Full mock, daily drill, subject practice, wrong-answer vault, bookmarks and due spaced-repetition practice.
- Answers and explanations are revealed only after submission.
- Section results, average time per question, recent mock readiness estimate (shown after at least three full mocks), 28-day activity heatmap and Pakistan-time study streak.
- Spaced repetition: 3-day, 7-day, 14-day and 30-day review intervals. Due mastered questions re-enter the review queue at the 30-day interval.
- CSV, XLSX and PDF exports for test history/scorecards and wrong-answer records.
- Searchable revision notes for all eight sections.
- Admin-only CSV import with stable question IDs and source-reference support.

## Seed content and provenance

- `supabase/seed.sql` contains the 100 original NTS-style MCQs and eight revision sheets.
- Every question has a permanent ID, subject, subtopic, difficulty, source tag and source reference.
- All starter MCQs are tagged `nts_style_original`; they are not represented as verbatim recalled NTS past-paper questions.
- Correct indices, explanations and option notes are stored in `private.question_solutions`, not returned by the normal question-bank query.
- The seed uses public references including WHO, DRAP, NLM DailyMed, NCBI Bookshelf, OpenStax, Purdue OWL and Khan Academy. Content is paraphrased and newly authored.

## Setup

The current Supabase project URL and **publishable** key are configured in `.env.development` and `.env.production`. These are browser-safe public credentials. `.env.example` is provided for local overrides.

1. Install dependencies: `npm ci` (or `npm install` if no lockfile is present yet).
2. Start locally: `npm run dev`.
3. Build: `npm run build`.
4. For a fresh Supabase project, apply `supabase/migrations/` in timestamp order, then run `supabase/seed.sql` in the SQL editor.

**Never put a Supabase service-role or secret key in frontend environment variables.** Supabase publishable keys are designed for browser use; row-level security and least-privilege grants are the security boundary.

## Database security

- Correct answers and explanations live in the non-exposed `private.question_solutions` schema.
- Student clients can update their own answer selections, timing, review flags and bookmarks; they cannot write correctness, scores, completion status, mastery counters or streak values.
- Public RPCs use invoker security and call narrowly scoped implementations in the private schema.
- `grade_test_session` checks authentication, session ownership, in-progress status, response completeness and answer-key availability before grading.
- `admin_import_questions` requires trusted `app_metadata.role = admin`. Assign this claim only through a trusted Supabase admin process, never user-editable metadata.
- User ledger, profiles, sessions and responses have row-level security and ownership checks.

## CSV import format

Required headers:

`id,pillar,subtopic,source_tag,difficulty,stem,option_a,option_b,option_c,option_d,correct_index,explanation,option_explanations,source_reference`

Allowed pillars: `pharmaceutics,pharm_chemistry,pharmacology,pharmacognosy,pharmacy_practice,english,quantitative,analytical`.

Allowed source tags: `past_paper_pattern,nts_style_original,custom`. Generated items should use `nts_style_original`. `correct_index` is zero-based (A=0 through D=3). `option_explanations` is an optional JSON object keyed by option letter. `source_reference` is an optional source URL or citation string.

## Dependency and build checks

Vite has been upgraded from 6.3.5 to 6.4.6 to address the high-severity audit finding. GitHub Actions now runs `npm audit --audit-level=high` and the TypeScript/Vite production build. The workflow generates and commits the npm lockfile on feature-branch pushes.

## Source references for the starter content

- [WHO Model List of Essential Medicines 2025](https://www.who.int/publications/i/item/B09474)
- [DRAP Pharmacovigilance](https://www.dra.gov.pk/pharmacovigilance/)
- [NLM DailyMed](https://dailymed.nlm.nih.gov/dailymed/)
- [NCBI Bookshelf — Drug Bioavailability](https://www.ncbi.nlm.nih.gov/books/NBK557852/)
- [OpenStax Organic Chemistry — Organic Acids and Bases](https://openstax.org/books/organic-chemistry/pages/2-10-organic-acids-and-organic-bases)
- [Purdue OWL Grammar](https://owl.purdue.edu/owl/general_writing/grammar/index.html)
- [OpenStax College Algebra](https://openstax.org/details/books/college-algebra-2e)
- [Khan Academy Statistics and Probability](https://www.khanacademy.org/math/statistics-probability)
