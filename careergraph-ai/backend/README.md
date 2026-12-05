# CareerGraph AI backend

From the workspace root, install dependencies and start the backend:

```powershell
.\.venv\Scripts\python.exe -m pip install -r .\careergraph-ai\backend\requirements.txt
.\.venv\Scripts\python.exe -m uvicorn main:app --app-dir .\careergraph-ai\backend --reload
```

Keep that terminal running. Wait for `Application startup complete`, then open
http://localhost:8000/docs and test `POST /semantic-analyze`.

Resume uploads accept PDF and DOCX files. DOCX extraction includes paragraphs,
tables, and nested tables in document order, with merged cell text included once.
Basic skill extraction matches whole skill names, so JavaScript does not imply
Java and words such as “digital” do not imply Git.

All three resume endpoints (`/upload-resume`, `/analyze-resume`, and
`/semantic-analyze`) return HTTP 400 with a readable `detail` message for empty,
corrupt, password-protected, or textless resumes. Scanned PDFs need OCR before
uploading. Rejected resumes do not replace the analyzed profile or its GitHub
evidence. Valid uploads without recognized skills can still be analyzed.

## Gemini career advice

Create an API key at https://aistudio.google.com/apikey and set it in the local
`backend/.env` file:

```dotenv
GEMINI_API_KEY=your_api_key_here
GEMINI_MODEL=gemini-flash-latest
```

The environment file is ignored by Git. Do not put the key in Python source or
share it in chat. Configuration is read on every request, so saving a key requires
no restart. The backend uses the first nonempty, non-placeholder key in this order:
`careergraph-ai/backend/.env`, workspace-root `.env`, then `GEMINI_API_KEY` from
the shell. Local files take precedence over inherited shell settings. Files are
resolved using absolute paths, independently of the terminal's current directory.

For local troubleshooting, open http://localhost:8000/debug-env. It uses the
same configuration reader as career advice and returns only
`{"gemini_key_found": true}` or `{"gemini_key_found": false}`. This indicates
configuration presence, not whether Google accepts the key. The key is never
included in this diagnostic response. Check that Notepad saved `.env`, not `.env.txt`.

HYBRID-V5 adds `career_advice` and `career_advice_status` to the analysis response.
When advice is generated, its status is `success`. Without a key, the status is
`not_configured`; provider failures or empty responses use `unavailable`.
In either failure case, `career_advice` is null and `career_advice_error` explains
the next step. The calculated score, skill gaps, and roadmap remain available.

Only the structured role, score, skills, and roadmap are sent to Gemini. Raw
resume text, filenames, and matching evidence are excluded. Gemini explains the
analysis; scoring and roadmap ordering remain controlled by the backend.

## HYBRID-V6: RAG Career Copilot

The first RAG stage embeds the 12 documents in `data/career_knowledge.json` and
stores them in persistent local Qdrant at `backend/qdrant_data/`. It reuses the
same `all-MiniLM-L6-v2` model instance as resume matching. No Docker, database
server, or Gemini key is needed for retrieval.

After installing the updated requirements and restarting the backend, use
http://localhost:8000/docs in this order:

1. Call `GET /rag/init`. Expect `{"status":"success","documents_indexed":12}`.
2. Call `GET /rag/search` with `What should I learn before Transformers?`.
3. Inspect the three retrieved documents, each containing `topic`, `text`, and
   cosine similarity `score`. Scores and exact ordering depend on the question;
   they are similarity measures, not confidence percentages.

Example from PowerShell, while the backend is running:

```powershell
Invoke-RestMethod 'http://127.0.0.1:8000/rag/init'
$question = [uri]::EscapeDataString('What should I learn before Transformers?')
Invoke-RestMethod "http://127.0.0.1:8000/rag/search?question=$question" | ConvertTo-Json -Depth 5
```

Initialization upserts documents by ID, so repeating it updates existing entries
without duplicates. Searching before initialization returns HTTP 409 with setup
instructions. The database survives restarts, and shutdown releases its file lock.
Use one backend worker for local Qdrant; separate processes cannot share this
directory. The database directory is ignored by Git.

After retrieval is working, test `POST /career-copilot` in Swagger:

```json
{
  "question": "What should I learn before studying Transformers?"
}
```

The endpoint retrieves three knowledge documents, supplies those documents and
the question to Gemini, and returns `answer`, `status`, and `sources`. Each source
includes its topic, full text, and similarity score. The prompt asks Gemini to use
only the supplied knowledge and state when it lacks enough information.

Gemini uses the same `.env` configuration as career advice, including the
optional `GEMINI_MODEL` setting (default: `gemini-flash-latest`). Saving a new key
requires no restart. Successful generation returns `status: "success"`. A missing
key returns `not_configured`; quota, network, provider, or empty-response failures
return `unavailable`. Both return a null answer, an explanatory `error`, and the
retrieved sources. These generation statuses use HTTP 200, so check the `status`
field. An uninitialized knowledge base returns HTTP 409; blank or oversized
questions return HTTP 422. Questions are trimmed and limited to 4000 characters.

The client closes after every request and uses a 30-second timeout with one
attempt. Copilot sends the question, retrieved documents and, when available,
the structured candidate profile described below. Resume advice continues to
work independently.

## HYBRID-V7: Personalized RAG

`POST /semantic-analyze` saves the latest analysis as an in-memory profile
(the current response version is `HYBRID-V8`). The Copilot profile contains the target role,
calculated match score, matched and missing skill names, and roadmap titles in
their calculated order. It excludes the raw resume, filename, contact details,
and matching evidence. The profile is saved even if Gemini resume advice is
unconfigured or unavailable; an invalid analysis leaves the previous profile
unchanged.

`POST /career-copilot` adds that profile to Gemini's context. The instructions
require preserving the score, distinguishing matched from missing skills, and
following the roadmap order. Responses include `personalized` (whether a profile
was supplied) and `profile`, along with `answer`, `status`, and `sources`. Profile
metadata is also returned when generation is unavailable; inspect `status` to
check whether an answer was generated. Without a profile, `personalized` is false,
`profile` is null, and Gemini is instructed to ask for a resume analysis before
giving personalized advice. General technical answers remain available.

Test in Swagger in this order:

1. Initialize the knowledge base with `GET /rag/init` if needed.
2. Upload your resume to `POST /semantic-analyze` with target role `AI Engineer`.
3. Call `POST /career-copilot` with `{"question":"What should I learn next?"}`.
4. Try `{"question":"Do I need to learn Python before Transformers?"}` and inspect
   the answer alongside the returned matched skills and roadmap.

This is the requested single-user development store: each analysis replaces the
previous profile, and server restarts or code reloads clear it. It is shared by
all requests in one process, with no user isolation. Persistent per-user profiles
are a future step. The store copies data on save and read so callers cannot
accidentally mutate an analysis already in use by Copilot. V8 additionally stores
an interview-only resume excerpt, as described below.

## HYBRID-V8: Personalized Adaptive Interview Engine

The text interview engine supports `technical` and `hr` interviews. Each session
keeps a snapshot of the analyzed profile and its own questions, answers,
evaluations and difficulty. Interview questions can use the first 8000 characters
of extracted resume text to refer to actual projects and experience. This excerpt
is sent to Gemini for question generation; it is excluded from Copilot prompts,
Copilot profile responses, interview start responses and reports.

Test at http://127.0.0.1:8000/docs in this order:

1. Call `POST /semantic-analyze` with a resume and target role. Do this again after
   a restart or code reload, since profile and interview memory are temporary.
2. Call `POST /interview/start`:

   ```json
   {
     "target_role": "AI Engineer",
     "interview_type": "technical",
     "question_count": 3
   }
   ```

   Use `"hr"` for a behavioral interview. The default question count is 8; allowed
   counts are 3–15. The first question has medium difficulty. Copy the returned
   `session_id` and answer the question in your own words.
3. Call `POST /interview/answer`:

   ```json
   {
     "session_id": "COPY_YOUR_SESSION_ID_HERE",
     "answer": "Your answer to the current question."
   }
   ```

   The response includes scores from 0–10 for content quality, clarity, depth,
   structure and overall performance, plus strengths, improvements and feedback.
   Technical content quality measures correctness and concepts; HR content quality
   measures relevance, professionalism and specific behavioral examples.
4. Repeat answering the returned `next_question` until `status` is `completed`.
   A score of 8 or more selects hard difficulty; 5 or more selects medium;
   lower scores select easy. Previous answers and evaluations inform follow-ups.
5. Call `GET /interview/report/{session_id}`. It returns the average overall score,
   percentage, topic averages, answer history and completion status. A report
   requested before completion describes current progress; before the first
   answer it returns `"No interview answers yet."`. Reports require no Gemini call.

Question generation and evaluation request structured JSON and validate it with
Pydantic before saving progress. Empty, malformed or out-of-range model output
returns HTTP 502. A missing Gemini key or provider/network failure returns HTTP
503 with a safe error message. When an answer submission fails, the current
question and history stay unchanged; retry the same answer. Overlapping answer
submissions for one session and answers to completed interviews return HTTP 409.
Unknown sessions return HTTP 404, and invalid request bodies return HTTP 422.
Answers are trimmed and limited to 12000 characters.

Sessions are independent, but this MVP has no authentication or per-user access
control: keep it in the local development environment. All sessions disappear
when the server restarts or reloads. A new resume analysis affects new interviews;
interviews already started keep their original profile. The functions in
`services/interview_service.py` are shared engine functions for the future V9
voice transport; this version implements text interviews only.

## V9 checkpoint 1: Live API token

Call `POST /interview/live-token` in Swagger. It uses the configured backend
Gemini key to create a single-use ephemeral token constrained to
`gemini-3.8-live`, audio output and session resumption. The Live model is separate
from the text model selected by `GEMINI_MODEL`.

The success response includes `status: "success"`, `token`, `model`,
`session_start_window_seconds: 60` and `session_duration_minutes: 30`. Start the
Live connection within 60 seconds; the token expires after 30 minutes. This is a
credential lifetime, not a guarantee of uninterrupted audio for 30 minutes.
Token creation uses the SDK's `auth_tokens.create` API with `v1beta`, following
the current [Google ephemeral token documentation](https://ai.google.dev/gemini-api/docs/live-api/ephemeral-tokens).

The permanent API key stays in the backend. The response disables caching;
neither token values nor provider exception text are logged. Treat the temporary
token as a secret too: do not paste it into chat, commit it, or include it in
screenshots. Provider/quota failures return HTTP 503 with a safe explanation;
an empty or malformed token returns HTTP 502.

This checkpoint needs no microphone, browser SDK installation or resume profile.
It only provisions a credential; it does not yet connect audio or score a voice
interview. The next checkpoint will connect Hercules to Gemini Live and reuse
the V8 interview engine. As with the current interview endpoints, this token
endpoint belongs to the local development backend; authentication is needed
before exposing it publicly.

## V9 checkpoint 2: Browser speaker playback

The React voice-test page is in `../frontend`. Keep this backend running, then
open another terminal at the workspace root:

```powershell
cd .\careergraph-ai\frontend
npm install
npm run dev
```

Open http://127.0.0.1:5173/speaker-test and click **Start Voice Test** to hear CareerGraph's
connection greeting. The page unlocks speaker playback on that click, requests
a fresh ephemeral token from this backend and connects directly to Gemini Live.
Audio chunks play in sequence; the connection and audio context close when the
greeting finishes. **Stop** cancels pending work and queued speech. Each retry
requests a new token. Microphone streaming is a later checkpoint.

See [the frontend README](../frontend/README.md) for setup, tests and audio
troubleshooting. The voice test runs on port 5173; Swagger on port 8000 remains
the backend API tester.

## V9 checkpoint 3: Microphone conversation

The microphone test at http://127.0.0.1:5173/microphone-test uses a direct constrained Live
WebSocket for microphone input. Token constraints enable input and output audio
transcription and a short connection-test instruction. The permanent key stays
in FastAPI; microphone audio is sent directly from the browser to Gemini.

Click **Start Interview**, allow microphone access, then say “Hello. Can you hear
me?” Pause for a reply. Both transcripts appear on screen, and Gemini's response
plays through the speakers. **End Interview** releases microphone tracks, both
audio contexts, pending playback and the WebSocket. The browser waits for
`setupComplete` before capturing and sends 16 kHz signed PCM using the actual
input sample rate for resampling. Gemini's automatic activity detection handles
turn endings. Interrupted speech stops all queued playback.

This checkpoint does not call `/interview/answer`, calculate scores, start a V8
session, or transmit a resume profile. The speaker-only checkpoint
remains available at `/speaker-test` on the frontend.

## V9 checkpoint 4 — V8 adaptive voice interviews

The frontend root now runs personalized Technical and HR voice interviews.
Analyze a resume on the page, choose a role and question count, then click
**Start Voice Interview**. `/interview/start` and `/interview/answer` remain
authoritative for questions, evaluation, difficulty and completion. Gemini Live
only speaks backend-provided questions and transcribes speech. Scores are
hidden during the interview and remain in the existing report endpoint.

`POST /interview/live-token?mode=interview` locks instructions into the ephemeral
token: read only `SPEAK_QUESTION` commands, never evaluate or invent questions.
The default `mode=test` preserves the speaker and microphone checkpoints.
`GET /interview/profile` returns profile availability, target role and supported
roles, without resume text or scores. Profiles and interviews are still a local,
single-user in-memory MVP and reset on restart.

The browser waits for setup acknowledgement, pauses audio input during question
playback/evaluation, and resumes after the last playback buffer ends. It ignores
spontaneous Live replies and collects late transcription before submitting once.
A two-second pause also ends an answer when a silent Live response provides no
model `turnComplete`; the same 350 ms final-transcript window still applies.
There are no automatic answer retries following network errors. End Interview
releases all capture/playback resources and cancels pending frontend work;
already-running backend evaluation may still finish and appear in the report.

## V10 — Interview Intelligence Report

Use `GET /interview/report/{session_id}` with the `session_id` returned by
`POST /interview/start`. In [local Swagger](http://127.0.0.1:8000/docs), expand
the report endpoint, select **Try it out**, enter the session ID and execute.
The report uses saved V8 evaluations and the profile snapshot captured when
that interview started. It makes no Gemini calls and requires no additional
API quota, microphone access or resume upload.

For interviews with saved answers, the response includes:

- `overall_score`: average of each answer's overall score, rounded to two decimals.
- `percentage`: the unrounded answer average multiplied by ten, rounded to one decimal.
- `readiness_level`: Interview Ready (85%+), Good - Minor Improvement Needed
  (70%+), Moderate - More Practice Needed (50%+), or Needs Significant Preparation.
- `dimension_scores`: average content quality, clarity, depth and structure,
  each rounded to two decimals.
- `topic_scores`, `strong_topics` (8+), `moderate_topics` (5 to below 8) and
  `weak_topics` (below 5), based on the rounded average for each topic.
- `strengths` and `areas_for_improvement`: unique saved feedback in first-seen
  order, limited to eight entries each.
- `recommendations`: weak-topic reviews, followed by the first three missing
  skills for Technical interviews; HR interviews instead add STAR practice when
  structure is below seven and clearer-answer practice when clarity is below
  seven. Duplicates are removed, and the result is limited to eight entries.
- `resume_match_score`: the original resume-analysis score, or `null` when absent.
- `history`: all saved questions, answers, topics, difficulty and evaluations.

Readiness summarizes this practice interview. The resume match score belongs
to the profile's original analysis role and is separate from interview readiness.
No raw resume text is added to the report.

The existing session metadata, including `question_count`, `questions_answered`
and `status`, remains available. Partial interviews report only saved answers
and retain `status: active`; they are not marked completed by reporting. Empty
interviews return metadata and `No interview answers yet.` without fabricated
scores. Unknown sessions return HTTP 404. Profiles and interviews remain in
memory, so a backend restart clears them.

The report dashboard is a later checkpoint.

## V11.1 — Deep GitHub Evidence Analysis

After analyzing a resume with `/semantic-analyze`, open
[Swagger](http://127.0.0.1:8000/docs) and execute `POST /github/verify`:

```json
{
  "github_username": "octocat"
}
```

Enter only the account name. Full profile URLs are rejected. The response checks
the current profile's deduplicated matched and missing skill lists. Each skill
includes `skill_origin: resume_matched` or `role_gap` so unclaimed role skills
are not confused with resume claims. Verification does not change your resume
analysis, interview scores, or the saved profile.

The response separates the two questions:

- `resume_claimed_skills`, `resume_skills_with_evidence`, and
  `resume_evidence_score` summarize only `resume_matched` skills.
- `role_gap_skills_checked` and `role_gap_evidence_score` summarize only
  `role_gap` skills. Evidence here never lowers the resume evidence score.

Empty groups score zero. `average_evidence_score` remains as a compatibility
alias for `resume_evidence_score`; it no longer mixes role gaps into the average.
`resume_skills_checked` now counts claimed skills only; `skills_checked` counts
both groups. `skills_with_github_evidence` continues to count both groups.
The response identifies this contract as `version: V11.1`.
Git returns `evidence_score: 0`, `confidence: not_evaluated`, and a note that
commit/activity analysis is required. It contributes to claimed/gap counts but
is excluded from averages. `resume_skills_evaluated` and
`role_gap_skills_evaluated` show the denominators used for those averages.

The verifier requests the 15 most recently pushed public repositories, removes
forks, private entries and duplicate repository names, then analyzes at most ten
owned repositories. It reads languages, topics, name/description and the first
12,000 README characters. An account with many forks may have fewer than ten
repositories checked: this MVP samples one page, not the entire account history.
Four workers fetch independent repositories with bounded per-request timeouts.

For each repository, the verifier also requests its default-branch tree. It
inspects dependency manifests (`requirements.txt`, requirements variants,
`pyproject.toml`, `Pipfile`, `environment.yml`/`.yaml`, `setup.py`, `package.json`),
Dockerfiles, Compose files, up to eight Python files, two SQL files, and two
Jupyter notebooks. At most 20 files are downloaded per repository. Configuration
files have priority, followed by shallow paths; a repository with many config
files can fill the sample before source files. Files over 64 KiB are skipped,
except notebooks, which must be smaller than 400,000 bytes. It excludes dependency/build
directories such as `node_modules`, `.venv`, `vendor`, and `dist`. Symlinks and
submodules are excluded. Tree processing stops after 10,000 entries. Blob SHAs
from the tree pin the inspected file contents even if the branch changes.

Manifest parsing reads dependency sections rather than descriptions or scripts.
It supports standard project/optional and Poetry dependency groups in TOML.
Python AST parsing identifies actual `import` and `from` statements; comments,
strings, and relative imports do not count as framework imports. Exact package
names map to skills: for example, `torch` supports PyTorch, `sklearn` supports
machine learning, `boto3` supports AWS, and `react-dom` supports React. JavaScript
and Python package mappings are separate. Pipfile/Conda parsing reads dependency
sections, and setup.py parsing reads literal dependency arguments/assignments.
Dynamic setup.py expressions are skipped with a parse warning. Files are never
executed or installed. YAML uses a safe loader.

Notebook analysis inspects Python code cells, excluding Markdown and saved
outputs. Python import evidence in a notebook counts at the notebook weight.
Line magics/shell commands are omitted; non-Python cell magics and unparseable
cells are skipped with a coverage warning. Non-Python notebook kernels do not
supply Python evidence. SQL files are sampled for SQL statements. Tree filenames
also support language/configuration presence, even when their contents are skipped.

Each skill receives at most one contribution per source per repository:

| Source | Evidence points |
| --- | ---: |
| Repository language | 45 |
| Repository topics | 25 |
| Name or description | 15 |
| README mention (except Git) | 15 |
| Declared dependency | 45 |
| Python import | 40 |
| Python notebook code/import | 35 |
| Dockerfile present | 45 |
| Compose configuration present | 40 |
| Python or SQL source filename | 30 |
| SQL statement in a SQL file | 25 |
| Other source file extension | 15 |

Scores add across repositories and cap at 100. Confidence is `strong` at 70+,
`moderate` at 35+, `limited` above zero, otherwise `no_evidence_found`. Each skill
returns up to five supporting repositories with links, scores and reasons.
Only the strongest deep match contributes points for a skill within one
repository. Dependencies, imports, notebook cells and filenames do not stack.
That strongest contribution adds to language/topic/metadata/README points, then
the repository score caps at 100. For example, a dependency and Python import
without other signals score 45, not 85; adding a matching topic (+25) and README
(+15) yields 85. Repeated files retain supporting links without raising points.
A file named `torch.py` alone does not support PyTorch. Deep matches include a
`sources` entry with `source: deep`, the applied points, and up to five file paths,
links, observations and individual weights. Reasons name up to three matching
files. The internal repository analysis also groups `deep_evidence` by skill.
Git is not evaluated until commit/activity evidence is implemented.
Token/phrase matching prevents substring matches such as ML inside HTML or
Java inside JavaScript. It supports aliases such as `torch`, `sklearn` and
`natural-language-processing`; unknown skills fall back to their exact names.

These are **evidence confidence scores, not proficiency scores**. Public metadata
and README mentions do not prove authorship, implementation quality or mastery.
No GitHub evidence does not mean a candidate lacks a skill. Private, forked and
unsampled projects do not contribute. The response labels this limitation and
does not include raw README bodies, resume text or credentials. Stars are not
used in skill scores. Dependencies and imports show presence, not implementation
quality or mastery. Scores are not hiring-readiness percentages.

Each repository returns `analysis_coverage` with the number of tree files seen,
files inspected/skipped, tree truncation, parse warnings and a `partial` flag.
Large files, sampling limits, invalid Python/manifests, and non-UTF-8 files are
disclosed as incomplete coverage. Source code bodies are not returned. These
limits can miss real evidence, so zero scores are scoped to the sampled files.

`requests` is pinned in `requirements.txt`. No GitHub token is required for public
resources. Optionally set `GITHUB_TOKEN` in the backend `.env` for more API capacity;
leave it blank to use unauthenticated access. Never commit or share the value.
Configuration is read for each verification from backend `.env`, workspace
`.env`, then the shell. HTTP requests use API version `2026-03-10` and fixed
GitHub endpoints. Redirects are not followed with credentials.

Missing profiles return HTTP 400, invalid usernames 422, unknown users 404,
malformed upstream data 502, and provider/network/authentication failures 503.
Rate limits return `status: rate_limited`, with `Retry-After` when GitHub provides
a delay or primary-limit reset time. Failed source requests do not become false
zero-evidence results. A missing README (404) is a normal absence of that source.
There are no automatic retries. A full ten-repository check makes up to 241 API
requests (one listing, four metadata/tree requests and up to 20 file requests
per repository), so a large unauthenticated check can reach GitHub's rate limit.
Respect the returned rate-limit headers before retrying.

See the official [repository API](https://docs.github.com/en/rest/repos/repos?apiVersion=2026-03-10),
[README API](https://docs.github.com/en/rest/repos/contents?apiVersion=2026-03-10),
[tree API](https://docs.github.com/en/rest/git/trees?apiVersion=2026-03-10),
[blob API](https://docs.github.com/en/rest/git/blobs?apiVersion=2026-03-10)
and [rate-limit documentation](https://docs.github.com/en/rest/rate-limit/rate-limit).
V11.1 returns GitHub evidence only; the V12 endpoint below combines saved sources.

## V12 — Evidence Fusion Engine

`GET /candidate/evidence-profile` combines the current resume analysis with its
latest successful GitHub verification and, optionally, one interview session.
Fusion is deterministic and makes no Gemini or GitHub API calls.

Use [Swagger](http://127.0.0.1:8000/docs) in this order after starting the backend:

1. Analyze a resume with `POST /semantic-analyze`.
2. Call `POST /github/verify` with `{"github_username":"sudanshu0029"}`.
3. Start a technical interview with `POST /interview/start`, using
   `{"target_role":"AI Engineer","interview_type":"technical","question_count":3}`,
   and submit answers through `POST /interview/answer`.
4. Call `GET /candidate/evidence-profile?session_id=YOUR_SESSION_ID`.

Omit `session_id` to use resume and available GitHub evidence only. Active/partial
interviews contribute saved answers; unanswered questions never contribute.
Fusion does not advance or complete interviews. HR interviews may be supplied
but do not contribute technical evidence. The response's `sources` flags indicate
which source records were supplied; per-skill `available` flags show actual
coverage. A technical interview with no relevant answers contributes no score.

The source weights are product-design choices, not a scientifically calibrated
proficiency standard:

| Source | Weight | Skill score |
| --- | ---: | --- |
| Resume | 20 | 100 for a matched claim, 0 for a missing role skill |
| GitHub | 35 | Saved evidence score from 0 to 100 |
| Technical interview | 45 | Mean relevant overall answer score, multiplied by 10 |

For each skill, the engine calculates:

```text
confidence_score = sum(available source score × source weight)
                   / sum(all configured source weights)
evidence_coverage = sum(available source weights) / 100 × 100
```

Resume evidence always participates, including an explicit zero for a role gap.
Missing GitHub verification, an absent skill in that result, and Git's
`not_evaluated` status are unavailable, with `score: null`. A successful GitHub
check that found no evidence is available with `score: 0`. Missing, unasked, and
HR interview evidence is unavailable rather than zero. A relevant technical
answer evaluated at 0/10 remains available and contributes zero. Invalid,
nonfinite or out-of-range saved scores are excluded.

Confidence always divides by the full 100-point weight budget. Unavailable
sources retain `score: null`; their unused weight cannot increase confidence
from other sources. Coverage separately records which sources were assessed.

For example, resume 100 and GitHub 80 without a relevant interview give
`(100×20 + 80×35)/100 = 48`, with coverage 55. Resume 100, GitHub 0 and interview
80 give `(100×20 + 0×35 + 80×45)/100 = 56`, with coverage 100. This corrects the
inconsistent illustrative 72.73 in the original V12 specification.

Technical interview relevance uses token/phrase matches in the question, topic
and stored `expected_concepts`, with aliases such as `torch` and `sklearn`.
Candidate answers and evaluator feedback do not establish which skills were
tested. This is a transparent heuristic: a question about multiple named skills
uses its overall evaluation for each matching skill, rather than inventing
separate skill-level grades. Up to five relevant questions and their original
0–10 scores are returned. Older histories without expected concepts still use
their questions and topics.

Each skill returns `resume`, `github`, `interview`, `confidence_score`,
`confidence_level` and `evidence_coverage`. Confidence levels are `strong` at
75+, `moderate` at 50+, `limited` at 25+, otherwise `low`. The profile also returns
the unchanged `semantic_role_match_score`, role-weighted
`evidence_backed_readiness`, mean `average_evidence_coverage`, and the configured
`source_weights`. It lists strong skills at 75+ and low-evidence skills below 40.
Role weights come from the existing `required_skills` mapping; list-based roles
use equal weights. Unknown skill weights default to 1, and empty totals score 0.

Interpret confidence alongside coverage. A resume claim alone scores 20 with
20 coverage. A resume claim plus a checked GitHub score of zero also scores 20,
with 55 coverage. Git marked `not_evaluated` contributes no points and no GitHub
coverage. Thus a resume-only Git claim scores 20, rather than an inflated 100.
Scores and the readiness summary are neither certified proficiency
nor hiring probabilities. Missing public evidence does not establish lack of skill.

GitHub results are copied into an in-memory store only after successful
verification. A failed verification preserves the last success for the same
analysis. Each new resume analysis invalidates the previous result for fusion,
even if the uploaded resume is identical. Verification returns HTTP 409 if the
resume changes while it is running. Interviews capture their profile revision;
fusion rejects sessions from a different analysis. Thus, finish the sequence
against one analysis, or rerun verification/start a new interview after reanalysis.

Missing profiles and unknown/mismatched sessions return HTTP 400. A blank,
whitespace-padded or oversized session ID returns HTTP 422. Fusion reads copies
and does not mutate stored profiles, verification results or interviews. It
excludes raw resume text, answer text and credentials from its response.
Profiles, GitHub evidence and interview sessions remain single-process memory;
restarts clear them. Production user isolation and durable storage remain future
work. This checkpoint adds no voice, frontend or deployment features.

For the V12 acceptance check, use a completed three-question technical interview.
Inspect `GET /interview/report/{session_id}` with the exact same ID used for
fusion: expect `status: completed`, `questions_answered: 3` and three history
entries. An active session with zero answered questions correctly has no
per-skill interview evidence, even though `sources.technical_interview` is true.
That flag indicates that a technical session was supplied, not that it contains
evaluated answers. Completed-session integration tests verify mapping through
question text, topics and expected concepts, including a legitimate zero score.

The V12 scoring and mapping checkpoint completes the major backend feature set.
Further major backend features are frozen; the next phase is voice interview
completion, frontend integration, deployment and demo preparation.

## Tests

From the backend directory:

```powershell
..\..\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

Advisor tests mock Gemini and require no API key or paid API calls.
RAG tests use temporary on-disk Qdrant databases and deterministic embeddings;
they mock Gemini and require neither model downloads nor paid API calls. They
cover generation with retrieved sources and profiles, analysis-to-Copilot reuse,
profile replacement, validation, missing configuration, provider errors, and
empty responses. Use `/rag/search` with the real MiniLM
model to check semantic relevance separately.
Interview tests mock Gemini structured responses and cover technical and HR
rubrics, full interview completion, adaptive thresholds, report calculations,
profile snapshots, validation, concurrent submissions and failure recovery.
V10 report tests also verify all readiness/topic thresholds, dimension averages,
Technical versus HR recommendations, feedback deduplication and limits, empty
and partial reports, profile snapshots, HTTP responses and no Gemini calls.
GitHub verifier tests mock the GitHub transport and cover signal weights,
confidence caps, alias boundaries, token loading, public/fork filtering,
README decoding, sampling limits, origin labels, API validation, rate limits,
provider errors, malformed data and unchanged profile snapshots. V11.1 tests
also cover separate claimed/gap metrics, dependency and Python AST parsing,
Dockerfiles/Compose files, Pipfile/Conda/setup.py dependencies, notebook code cells,
SQL files, strongest-match scoring, Git exclusion from averages, file links,
bounded tree/file sampling, symlinks, empty repositories, partial coverage and
tree/blob failures.
V12 tests cover the full weight budget and separate coverage, unavailable versus tested-zero
evidence, Git exclusion, aliases and relevance, expected-concept preservation,
source snapshots, stale-profile protection, real role weights, API validation,
and a synthetic three-question workflow from analysis through fusion. Provider
calls are mocked in that workflow; test answers/scores are not candidate results.
Live-token tests mock Gemini and check the one-use limit, UTC expiry times,
audio/model constraints, safe errors and response cache headers without creating
real credentials.
