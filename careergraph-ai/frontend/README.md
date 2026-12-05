# CareerGraph live voice checkpoints

## Adaptive voice interview

Open http://127.0.0.1:5173. Choose the role, Technical or HR / Behavioral,
and question count (five by default). Analyze a PDF/DOCX resume if no profile
is available, then click **Start Voice Interview** and allow microphone access.
Listen to each question and speak your answer. A pause submits the transcript
to V8 and the next question follows automatically. Scores and feedback stay
hidden during practice. Completion stops the microphone, socket and audio.
**End Interview** also cancels pending requests and transcript timers.

V8 `/interview/start` creates the session. Gemini Live only reads the returned
questions and transcribes candidate speech. `/interview/answer` evaluates and
chooses the next question; the browser never generates or scores one. The Live
token uses `?mode=interview`, with backend-locked `SPEAK_QUESTION` instructions.
Test-mode tokens retain the previous connection-test instructions.

Microphone capture is paused while questions play and while V8 evaluates.
Listening waits for both `turnComplete` and the last scheduled audio buffer.
Candidate transcripts accept late fragments during a 350 ms quiet window,
then submit once. If the silent Live model does not emit `turnComplete`, two
seconds without speech or new transcript fragments closes the input stream
and starts the same final-transcript window. Spontaneous Live audio and output transcripts are discarded
during candidate turns. Requests are not retried automatically; after an
ambiguous network failure, check the existing report before starting again.
Backend profiles and interviews remain in memory and reset when it restarts.
`GET /interview/profile` exposes readiness and roles without resume text.
The existing `/interview/report/{session_id}` holds saved evaluations; a report
dashboard is a separate checkpoint.

```powershell
npm test
npm run build
node scripts/verify-interview.mjs
```

The browser regression uses a synthetic MediaStream and mocked V8/Live responses
to complete five questions, verify hidden scores, cleanup and mobile layout.
The optional `--live` variant requires an isolated backend on port 8001 with
an analyzed synthetic profile, plus `test-results/microphone-speech.wav`
from `create-test-speech.ps1`. It uses real Gemini generation and Live quota
for five questions, and checks the saved report. Neither variant opens the
physical microphone. It does not replace testing your own audio devices.

Start the isolated backend from `../backend` with
`..\..\.venv\Scripts\python.exe -m voice_qa`, then run
`node scripts/verify-interview.mjs --live` here. Stop that QA server afterward.
Its synthetic profile exists only in its separate process on port 8001.

## Microphone checkpoint

The microphone test is at http://127.0.0.1:5173/microphone-test. Click
**Start Interview**, allow microphone access, then say “Hello. Can you hear me?”
Pause to let Gemini detect the end of your turn. Your transcript and the AI's
reply appear on screen, and the reply plays through your speakers. Headphones
help avoid echo. **End Interview** stops microphone tracks, queued playback,
both audio contexts and the socket, including connections still being set up.

The browser uses a fresh ephemeral token with the constrained v1beta WebSocket.
It waits for `setupComplete` before requesting the microphone. Capture is mono,
resampled from the browser's actual rate to 16 kHz across callback boundaries,
and sent as signed 16-bit little-endian PCM. AI output plays at its provided rate,
normally 24 kHz. Automatic voice-activity detection handles turn endings;
interruption stops all queued AI audio. The MVP uses ScriptProcessor for capture
with silent output; AudioWorklet can replace it in a later checkpoint.

Token constraints enable both transcript streams and a connection-test system
instruction. The conversation stays open between turns until End Interview or
disconnection. Audio goes directly to Gemini, and visible transcripts stay in
page memory. No V8 scoring or `/interview/answer` requests happen in this
checkpoint. Microphone permission is required for the microphone and interview pages.

On Windows, an optional end-to-end microphone check uses synthetic speech,
never your physical microphone. With both servers running:

```powershell
.\scripts\create-test-speech.ps1
node scripts/verify-microphone.mjs
```

This requires installed Google Chrome and the workspace Python environment.
It creates an ignored WAV fixture using Windows' speech voice and sends that
fixture through Chrome's fake microphone into a real Gemini Live session. It
checks both transcripts, PCM formats, audio playback, denied permission,
cleanup and mobile layout. It consumes one token/session, prints safe counters
and saves screenshots only to ignored `test-results/`. It does not verify your
physical microphone or speakers; use the page to check those yourself.

## Speaker-only checkpoint

This local React page proves the path from a fresh backend token through Gemini
Live to browser speaker playback. It requests no microphone access and does not
start or evaluate an interview yet.

Keep the FastAPI backend running on `http://127.0.0.1:8000`, then from this folder:

```powershell
npm install
npm run dev
```

Open http://127.0.0.1:5173/speaker-test and click **Start Voice Test**. The browser unlocks
audio on the click, requests a fresh ephemeral token, connects using the returned
Live model and plays: “Hello. CareerGraph AI voice interview is connected
successfully.” Watch for **AI audio received** and **Voice test complete**.

The page queues signed 16-bit little-endian PCM chunks in a mono Web Audio
buffer using the response's sample rate (normally 24 kHz). The connection and
audio context close after playback. **Stop** cancels pending connections and
queued audio. Every new test fetches a new single-use token; tokens stay in memory
and are never logged or saved. The permanent Gemini key remains in FastAPI.

For a different backend address, copy `.env.example` to `.env.local`, adjust
`VITE_BACKEND_URL`, and restart Vite. Frontend environment variables are public:
use this setting only for the backend URL, never for a Gemini API key.

If token creation fails, the page shows the backend's explanation. If a socket
closes or no audio arrives, it shows a retry message and releases resources.
For sound issues, check the browser's site audio permission, tab mute, output
device and system volume. Keep the backend running while using the page.

```powershell
npm test
npm run build
```

Tests use fake audio and SDK sessions to check PCM conversion, scheduling,
cancellation, repeat starts and credential-safe errors without using API quota.
An optional real browser check uses installed Google Chrome and consumes one
Live session: run `node scripts/verify-voice.mjs` with both servers running. It
checks incoming audio, completed playback, a mobile viewport and cleanup, and
prints only safe counters. Screenshots go to ignored `test-results/`; it saves
neither token values nor network traces. Headless playback checks do not verify
your physical speakers: click the page's test button to hear the greeting.
Real browser audio additionally requires Gemini Live access and an available
audio output device. The root page connects completed spoken answers to
the existing V8 interview engine. Microphone tests also cover permission denial,
late permission results, setup acknowledgement, interruption, backpressure and
track cleanup.
