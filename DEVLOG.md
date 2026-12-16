# Development log

## 16 Dec 2026 – Step 1: Project setup

- Created a Next.js app (App Router, TypeScript, Tailwind, ESLint, `src/` directory, `@/*` import alias, npm).
- Set `.gitignore` to ignore all `.env` files, while still allowing `.env.example` to be committed.
- Added `.env.local` with a placeholder `GEMINI_API_KEY` (not committed) and `.env.example` as a template (committed).
- Added `GET /api/health`, which returns `{ ok, geminiKeyLoaded }`. It reports whether the key is set, never the key itself, and runs on each request rather than at build time.
- Replaced the default home page with a placeholder: "Padivam" / "Speak in Tamil, fill English forms."
- Removed the demo images from `public/`.
- Added `CLAUDE.md` with the project rules.

## 16 Dec 2026 – Step 2: Tamil voice test

- Added `@google/genai` (Google's current official SDK; the older `@google/generative-ai` package is no longer the maintained one).
- Model: `gemini-4-live`, set once in `src/config/live.ts`. Why: it is Google's current Live API model, it has native audio output, it is free of charge on the free tier, and the docs call out its improved multilingual performance. Unlike the older 2.5 native-audio models, it also accepts a `languageCode`, so the spoken language can be set in config and not only in the prompt.
- `src/config/language.ts`: one config for the conversation language (code `ta-IN`, English and native names, optional voice). Nothing else hard-codes Tamil.
- `src/config/live.ts`: the model name and the session config (audio replies, placeholder system instruction, language code, input and output transcription). Both the server and the browser use it.
- `POST /api/live-token`: creates a single-use ephemeral token on the server. A session must start with it within 1 minute, and it expires after 15 minutes. The token locks the model and the whole session config. Only the token is returned; the API key never leaves the server and is never logged.
- `src/lib/audio.ts`: mic capture through an AudioWorklet, downsampled to 16 kHz 16-bit PCM and sent in 100 ms chunks. Playback queues 24 kHz PCM chunks back to back, and stops everything at once when the model is interrupted.
- `src/lib/live-session.ts`: asks for the mic, fetches the token, connects, waits for the server's setup to finish, then streams the mic and nudges the model to greet first. Stop closes the session, releases the mic and closes both audio contexts.
- Home page: Start/Stop button, status line (connecting / listening / speaking / stopped / error), transcript labelled "You" and "Padivam", and clear messages for a blocked mic, token or connection failure, and the server ending the session.
- Not yet handled: session resumption. The Live API drops a connection after about 10 minutes, which shows as "session ended".

### Test notes

- Tested in Chrome. Greeting, Tamil replies and voice quality worked as expected.
- Transcripts were correct for a name and street name, a spoken date and phone number, and mixed Tamil-English.
- Interruption worked with both speakers and headphones. Stop and Start again worked cleanly.
- After 2+ minutes of silence the session stayed open on "Listening". The mic keeps streaming, so the server's no-input timeout isn't triggered. Fine for slow speakers, but the ~10 minute connection limit still applies.
