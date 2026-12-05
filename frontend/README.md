# CareerGraph Hercules frontend

The Hercules React + TypeScript export is installed directly in this folder. Its landing design, 3D scenes, components, and resume-analysis results UI are retained. The real FastAPI backend remains at `../careergraph-ai/backend/`.

## Run in VS Code

Open `C:\Users\sudan\OneDrive\Desktop\CarrergraphAI`.

From the project root, start the backend with your existing Python environment:

```powershell
python -m uvicorn main:app --app-dir careergraph-ai/backend --reload --port 8001
```

If your terminal does not have that environment activated, this workspace also has:

```powershell
.\.venv\Scripts\python.exe -m uvicorn main:app --app-dir careergraph-ai/backend --reload --port 8001
```

In another terminal, from the project root:

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Choose **Analyze My Resume**, or go to http://localhost:5173/app/resume.

The dev server uses port 5173 strictly, so it reports a conflict if another frontend is already using it. The backend's first start may take time while it loads the sentence-transformer model.

## Backend connection

`frontend/.env` contains only:

```env
VITE_API_BASE_URL=http://127.0.0.1:8001
```

Requests use `src/lib/api/client.ts` and the reused voice services in `src/lib/interview/`. Both read `VITE_API_BASE_URL`; restart Vite if that address changes. Backend Gemini keys and GitHub tokens stay in the backend environment. No Hercules account, Convex server, or separate JavaScript backend is required.

The resume screen loads supported roles from `GET /interview/profile`, submits `file` and `target_role` as multipart data to `POST /semantic-analyze`, and renders the returned score, weighted coverage, matched skills, prioritized gaps, roadmap, and career advice. It does not substitute mock results. Missing or unavailable AI advice leaves the match results visible.

FastAPI allows the two local development origins: `http://localhost:5173` and `http://127.0.0.1:5173`.

## What this export includes

| Route | Status |
| --- | --- |
| `/` | Hercules landing page and scroll-driven 3D scenes |
| `/app/resume` | Connected resume-analysis flow |
| `/app` | Exported dashboard placeholder |
| `/app/copilot` | Exported Career Copilot placeholder |
| `/app/github` | Exported GitHub evidence placeholder |
| `/app/interview` | Typed and live voice interviews |
| `/app/reports` | Load the latest interview report or enter a session ID |
| `/app/reports/:sessionId` | Saved interview feedback and answer history |
| `/app/evidence` | Exported evidence-profile placeholder |

Dashboard, Career Copilot, GitHub, and evidence-profile pages remain placeholders from the export. Their API wrappers are retained in `src/lib/api/index.ts`.

## Interview practice

Open http://localhost:5173/app/interview after analyzing a resume. Choose a role, Technical or HR / Behavioral, and 3–15 questions. Select **Type your answers** for text practice or **Speak your answers** for live voice. The backend creates the session, evaluates answers, chooses adaptive questions, and generates reports. Feedback stays hidden until the report.

Voice uses the existing Gemini Live audio/transcription service. Starting asks for microphone permission; headphones help prevent echo. End or navigation stops the microphone, audio, socket, timers, and pending requests. A temporary Live token remains in memory only. Gemini Live access is configured in the backend environment; typed practice does not need a microphone or Live token.

**End interview** stops local practice and keeps submitted answers available in a partial report. It does not mark an unfinished backend session completed. If a request times out or the connection fails, open its saved report before starting again; requests are not automatically retried. Reports require the same running backend process. Copy the displayed session ID to reopen a report after refreshing the browser.

Structured interview generation allows up to 60 seconds per AI call. The frontend allows 150 seconds for an interview request because submitting an answer can involve evaluation followed by a second call for the next question. Other career-advice calls keep their existing deadline.

Analysis results stay in memory; only the selected role is saved in local storage. A refresh clears the displayed analysis. Backend profiles and interview sessions also reset when FastAPI restarts. A new analysis clears any earlier GitHub or interview evidence from frontend state.

## Validation

```powershell
npm test
npm run build
```

Tests cover percentage-score interpretation, supported roles, profile invalidation, typed interview cancellation and duplicate submissions, and the reused voice/audio lifecycle. They use fake services and audio, consume no API quota, and never open your physical microphone. Real-device playback requires a manual microphone and speaker check.

## Local backups

- `../.local-backups/frontend-before-hercules-20261028/`: the complete previous frontend, including its package manifest and voice services/tests.
- `../.local-backups/hercules-unused-template-20261028/`: unused Hercules authentication, Convex backend scaffolding, and original pnpm metadata removed from the active npm app.

The downloaded ZIP is unchanged. Dependencies and build output from the ZIP were not imported. `npm install` creates this frontend's own `node_modules/` and `package-lock.json`.
