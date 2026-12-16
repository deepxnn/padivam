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

## 16 Dec 2026 – Step 3: Form and voice filling

- Added `vitest` (dev only) for unit tests, with an `npm run test` script. Used 4.1.12: vitest 5 needs `@types/node` 22+, and the project is on 20.
- `src/forms/types.ts`: a generic `FormDefinition` shape (sections and fields, each with an English label, per-language screen labels and suggested questions, type, required flag, format and options). The agent and UI code only read this shape, so another form can be added without touching them.
- `src/forms/address-change.ts`: a "Bank Address Change Request" for the fictional Sample Bank. The account number is a `sensitive` field: never asked, shown as "Fill by hand". For address proof, only the document type is asked.
- `src/lib/form-validation.ts`: pure validators for names, places, address lines, dates (real, not in the future, plausible age), Indian mobile numbers, pincodes, emails, choices, yes/no and free text. Each returns `{ ok: true, value }` or `{ ok: false, reason }`. Values are normalised (capitalisation, padding, `+91` stripped) and anything still in non-English script is rejected.
- `src/lib/form-state.ts`: the form's state and the logic for `set_field` and `skip_field`: refuse unknown and sensitive fields, validate, store (a second call overwrites, for corrections), skip only optional fields, and report `missing_required` and `next_field`.
- `src/lib/form-validation.test.ts`: 29 tests covering valid and invalid input for every type, plus the set/skip/overwrite rules.
- `src/lib/form-agent.ts`: builds the two tool declarations and the system instruction from the form definition and the language config. Both tools are declared `BLOCKING`: on `gemini-4-live` tool calls are non-blocking by default, which would let the model move on before our validation result comes back.
- The tools and the new system instruction are part of `liveSessionConfig()`, so they are locked into the ephemeral token as before.
- `src/lib/live-session.ts`: handles `toolCall` messages, runs each call against the form state, and sends all responses back with `sendToolResponse`.
- `src/components/FormPanel.tsx`: the live form on screen, with every field's English label, Tamil label, value and status (Empty / Filled / Skipped / Fill by hand). While a session is running, the first unanswered field is highlighted as "Next question".
- Pressing Start clears the form, because a new session doesn't know the earlier answers.
- The agent always speaks the configured language. If asked to switch, it says (in the requested language) that only the configured language is available for now, then carries on.

### Test notes

- Filled the whole form by voice in Tamil. Transliteration, number read-back, corrections, skipping email, refusing ID numbers and staying in Tamil when asked to switch all worked.
- Found while testing: the transcript pushed the form panel out of view, so the two couldn't be checked side by side. Fixed with a scrollable transcript and a sticky form panel.
- Found while testing: saying the new address was the same as the old one still made the agent ask every part again. Added copy_from_old_address, and a warning (from our code) when the new address is identical to the old one.
- Found while testing: some questions were asked twice, and the last (optional) question was never asked, because tool responses only listed missing required fields. Fixed by returning all remaining fields and an explicit form_complete flag, tightening the one-question-per-turn rules, and adding a dev-only event log.
- Investigation: the repeats were not a UI bug. Transcript text is never appended twice, and only one session and one greeting cue can exist at a time. But the UI joined all consecutive model speech into one bubble, so a question asked again in a later turn (e.g. after a tool call) looked like one bubble saying it twice. Each model turn now gets its own bubble, and the event log shows turn boundaries and tool calls, so a real repeat by the model is visible as such.
