# NTS Pharmacist Prep

A React + TypeScript study portal for the NTS Pharmacist / Pharm-D 100-MCQ blueprint.

## Exam blueprint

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

Full mocks use a 120-minute timer. Daily drills use a balanced 50-question split. The exam UI supports A–D selection, a question palette, review flags, previous/next navigation, autosaving and submission-time answer review.

## Setup

1. Copy `.env.example` to `.env`.
2. Set `VITE_SUPABASE_URL` and the Supabase **publishable key** (or legacy anon key) as `VITE_SUPABASE_ANON_KEY`.
3. Apply the migrations in `supabase/migrations/` in filename order in the connected Supabase project (or use the Supabase CLI).
4. Run `npm install`, then `npm run dev`.

Never expose a Supabase `service_role` or secret key in a browser app.

## Database security

- Correct answers and explanations live in `private.question_solutions`, not in the question-bank query.
- Students can save answer selections but cannot directly update correctness, test scores, or completion status.
- Public RPCs are invoker-security wrappers; their privileged implementations live in the non-exposed `private` schema and validate `auth.uid()`.
- `grade_test_session` verifies the caller owns an in-progress test, checks response completeness and approved answer keys, and reveals explanations only after submission.
- `admin_import_questions` requires `auth.jwt() -> app_metadata ->> role = admin`. Assign this claim only through a trusted Supabase admin workflow, never from user-editable metadata.

## CSV import format

Required headers: `id,pillar,subtopic,source_tag,difficulty,stem,option_a,option_b,option_c,option_d,correct_index,explanation,option_explanations`.

Allowed pillars: `pharmaceutics,pharm_chemistry,pharmacology,pharmacognosy,pharmacy_practice,english,quantitative,analytical`.

Allowed source tags: `past_paper_pattern,nts_style_original,custom`. Generated questions should use `nts_style_original`. `correct_index` is zero-based (A=0 through D=3). `option_explanations` may be a JSON object keyed by option letter.

## Current implementation status

The initial app scaffold and two secure exam-engine migrations are included. The question and revision-note tables are empty; populate them before expecting tests or notes to appear. Configure the frontend key and apply the migrations before using test submission. A production build has not yet been run from this repository.
