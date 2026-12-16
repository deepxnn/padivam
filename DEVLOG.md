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

## 16 Dec 2026 – Step 4: Read-back and PDF

- Added `pdf-lib` 1.17.1. It is the latest release and not deprecated, but it hasn't had a release since November 2021; it is still the most widely used library for filling PDF forms in the browser. `@pdfme/pdf-lib` is a maintained fork with the same API if this ever needs replacing.
- `scripts/make-form-template.mjs` (`npm run make:template`): builds `public/forms/sample-bank-address-change.pdf`, an A4 fillable PDF for the fictional Sample Bank, from the form definition itself. Each PDF field is named after its form field id. Joint account is a Yes/No radio group, so only one can be ticked. It imports `src/forms/address-change.ts` directly, which works because Node strips the types and that file has only type imports.
- The form definition has a new `pdfTemplate` path.
- `src/lib/form-state.ts`: a `FormDraft` (field values plus `confirmed`), `formStatus` (in progress / ready to confirm / confirmed) and `confirmForm`, which refuses if a required field is empty or a stored value fails validation, and lists the fields to fix. Once the form is complete, every tool response includes `current_values`, the stored values grouped by section (fill-by-hand fields left out, skipped ones shown as "(skipped)"), so the read-back uses what we stored, not what the model remembers.
- `src/lib/form-agent.ts`: a new `confirm_form` tool (blocking, no arguments), locked into the ephemeral token with the rest of the session config. Every response now carries `form_status`. Any real change to a field after confirmation undoes it and adds `confirmation_reset`; saving the same value again, or a rejected value, does not.
- The system instruction now covers the read-back: one section at a time, numbers said naturally (they were already checked digit by digit), one "is this right?" per section, corrections read back alone, then `confirm_form`, then telling the person a family member or helper should check the form before it's submitted.
- `src/lib/fill-pdf.ts` (browser only): loads the template, fails with a clear error if any form field has no matching PDF field, fills the values, leaves fill-by-hand and skipped fields empty, writes "Fill by hand" next to the account number box and a dated footer on every page, then flattens the form. Only the blank template is fetched from our server; the answers never leave the browser.
- `src/components/PdfActions.tsx` and `FormPanel.tsx`: the form status as a badge, and Preview PDF / Download PDF (`padivam-address-change-<date>.pdf`) once confirmed. Before that the buttons are disabled with a short reason. The PDF is rebuilt for each confirmed draft, so a stale one is never shown.
- Tests: `form-confirm.test.ts` (refusals, success, reset after a change, read-back values) and `fill-pdf.test.ts` (template ↔ form definition mapping, filled values, skipped and fill-by-hand fields left empty, flattening). Shared answers moved to `src/lib/test-fixtures.ts`.

### Test notes

- Full voice test: numbers were being confirmed twice (once when given, again in the read-back). Removed the first confirmation; the read-back is now the only check.
- Speech recognition heard "26" when "27" was said, right after 3/26A had been given for the old address. Added a warning from our code when a number matches the old address, so the agent asks for it digit by digit. Recognition can't be made perfect, so the read-back and easy correction are the real safety net.
- The agent said it had corrected a value without calling set_field, so the form didn't change. Tightened the rules (only claim a change after a successful tool response, then read back the stored value) and added a highlight when a field really changes.
- The read-back translated "joint account" wrongly. Added our own Tamil labels to the read-back data.
- Added a development-only quick test form, so each voice test takes about 2 minutes instead of filling the full form.

## 16 Dec 2026 – Conversation test runner

- `scripts/agent-test/` runs real Live sessions without speaking. It uses the app's own session config (system instruction, tools, language), the same greeting cue, and the same tool handling (`runFormTool` and the form state code), but sends the person's turns as Tamil text (`sendClientContent`) and reads the agent's output transcription. The agent still answers in audio, which is ignored.
- It runs from plain Node, like the template script: a small module hook (`register.mjs`, built into Node, no new dependency) maps `@/` and extensionless imports to the TypeScript files, and Node strips the types.
- Every run is checked by our own code, not by AI: a change claimed without a successful tool call in the same turn, the same question asked twice, optional fields skipped without being asked or "all done" said too early, ID-like numbers sent to a tool, the agent not speaking Tamil, whether the form was confirmed, and the final values against the expected ones.
- Scripted scenarios on the quick test form (`scenarios/*.json`): happy path, a correction during the read-back, the same correction given twice, a new house number identical to the old one, an account number offered, a request to speak English, and declining the optional reason. Answers are given by field: the runner looks at the field the agent is on (from our form state) and sends that answer, and special turns fire on a field, after a warning, or on a given read-back turn.
- Simulated user mode: a standard Gemini text model (`gemini-3.5-flash-lite` by default, `AGENT_TEST_USER_MODEL` to change it) plays an elderly Tamil speaker from a fictional profile (`profiles.json`), answering one question at a time, sometimes in number words, at most one mistake it corrects itself and one brief detour. The filled form is compared with the profile.
- Reports go to `test-results/` (not committed): pass/fail per check, mismatches, turn counts, and the full event log for every run, passing ones included (a pass can still hide an untested case, as repeated-correction showed). Slow defaults (2 s between turns, 30 s between runs) keep within free-tier limits, and a rate-limit error stops the batch with a clear message. The API key is never printed and is redacted from reports.
- The scenario files, profiles, scripted driver and checks have their own unit tests, which cost no API quota.
- What this doesn't test: speech recognition and audio. Misheard numbers, accents, background noise and interruptions still need real voice tests.
- First full run: 6/7 scripted scenarios passed. repeated-correction failed on a false positive: the agent correctly said a repeated correction was already saved, but the check only looked at one turn. Fixed the check to allow this case, comparing digits, while still failing real unsaved claims.
- All 3 simulated-user runs stopped early because the simulated user's text model returned 503 (high demand). Added retries and an ERROR status, so test-side outages aren't reported as agent failures.
- repeated-correction then passed without testing its case: the agent saved the first read-back correction and called confirm_form in the same turn, so the person never heard the new value and the repeated correction never happened. confirm_form is now refused if any field changed in the same model turn (the response says to read the change back and ask first), and a scripted run fails if any of its special turns never fired.
- Simulated runs found a real agent bug: when a pincode was said with only five digits, the agent padded it to six without asking, then "fixed" it by saving the same wrong value again. Added a rule never to guess digits, a warning from our code when set_field saves an unchanged value, a stricter claimed-change check, and a short-pincode scenario.
- Simulated users also accepted wrong values in the read-back. Real people may do the same, which is why the family/helper review step matters.
- Other simulated failures were the simulated user saying values different from its own profile; tightened its instructions.
- Simulated runs found the agent reading correct numbers aloud wrongly (an extra digit, or "ninety-eight forty" style), so people rejected correct values. Our code now generates the exact spoken digits for the read-back.
- The agent once claimed a name was "corrected" without saving it. Added a rule to explain the English spelling instead.
- Considered making the digit count enforceable with a separate digits_heard argument, but skipped it: the model writes both values, so it can make the same mistake in both. The read-back and helper review remain the safety net.


## 16 Dec 2026 – Step 5: Helper review

Conversation test runs showed that people can accept a wrong read-back: simulated users said "yes" to values that were wrong. Real people may do the same, especially when tired or unsure of English spellings. So before the form is downloaded or shared, a person who reads English checks it with them.

- Once the form is confirmed, a "Review and share" button opens review mode. Opening it stops the voice session, so the agent and the helper never change the form at the same time. "Back to the form" leaves review mode and keeps every value.
- `src/components/ReviewPanel.tsx`: every field with its English and Tamil labels, its value in an editable input (a dropdown for choices and yes/no) and its status. The top line reads: "For the family member or helper: check every field carefully, fix anything wrong, then download or share." The account number stays read-only: "Fill by hand on the printed form".
- `src/lib/review.ts`: the copy-rule warnings that still hold for the current values (new address identical to the old one, a number identical to the old address's) are shown as plain text under the field or section. `standingWarnings` in `form-state.ts` works these out from the current values, not from the last tool call. Every field otherwise looks the same: status badges ("Filled", "Skipped", "Edited in review", "Fill by hand") share one neutral style.
- Edits go through the same `setField` / `skipField` as the agent's tools, so the same validation and normalisation apply. An invalid value shows its reason under the input and isn't saved. Clearing an optional field skips it; a required field can't be cleared. Changed fields are marked "Edited in review".
- "I have checked every detail with the person" must be ticked before Download or Share is enabled. Typing or saving a change unticks it, and it can't be ticked while a change is unsaved. Ticking it shows "Reviewed" as the form status.
- Share PDF uses the Web Share API with the PDF file (WhatsApp and similar on phones). It only appears when the browser can share files; closing the share sheet is not an error. Download works as before. Preview stays available before the tick.
- When reviewed, the PDF footer reads "Draft prepared with Padivam on <date>. Checked by a family member or helper. Check again before submitting." The PDF is still made in the browser; nothing about the person is sent to or stored on our server.
- Pressing Start in review mode, or after review has begun, asks "Start a new form? Current answers will be cleared." first.
- Tried highlighting fields that needed a spelling check, but removed it: on a bank form every field matters, and highlighting some could make the reviewer skim the rest.
- Tests: `review.test.ts` (edits reuse validation, invalid values rejected, valid ones saved and marked edited, the tick reset by a change, the warnings), `PdfActions.test.tsx` (Download and Share disabled until ticked, Share hidden without file sharing) and the reviewed footer in `fill-pdf.test.ts`.

## 16 Dec 2026 – Step 6: Ready for real users

The people this is for are mostly older, often on a phone, and may lose the connection halfway through. This step makes the voice page easy for them to use and stops a dropped session from losing their answers.

### Voice page for older speakers
- Base text is 18px (the root font size is 112.5%, so every Tailwind size scales with it; breakpoints don't, since media queries use the browser default). Grey helper text is a shade darker for contrast.
- One big button: Start, Stop, or Continue. Every status and error the speaker sees (connecting, listening, speaking, stopped, connection lost, mic blocked, no mic, can't connect, too many attempts) and every button label comes from the language config (`ui` in `src/config/language.ts`), with the English line underneath for the helper (`UI_TEXT_ENGLISH`). Adding a language means adding its `ui` texts; no Tamil is in the logic.
- `LiveSession` now reports an error code (`SessionErrorCode`) instead of an English sentence, and the page turns it into text. The status line and the error are one element, so there's one place to look.
- The Tamil texts are simple spoken Tamil, but they should be checked by a native speaker with older relatives in mind.

### Phones
- Below the desktop breakpoint: button and status first, then the transcript, then the form, with smaller page padding and a smaller title. The controls are no longer stuck to the top on phones: with bigger bilingual buttons and status, a sticky block would cover about half a small screen. Desktop is unchanged.
- The mic was already requested with echo cancellation, noise suppression and auto gain on; added a comment saying why (a phone's speaker heard as the person talking interrupts the agent).

### Carrying on after a dropped session
- Gemini Live connections end on their own (about 10 minutes per connection, 15 minutes per audio session without context compression), and networks drop. The form state and transcript now stay when that happens, and the page shows "தொடரவும் / Continue" and "புதிய படிவம் / New form". The same buttons appear after Stop whenever the form has an answer, so a mistaken Stop loses nothing. New form asks before clearing, in Tamil and English.
- Continue gets a new token, connects, and sends a hidden first message built by `buildContinueCue` from our own form state: the saved values, the skipped fields, remaining_fields and next_field, telling the agent to say briefly that it is carrying on and ask only the next question. If every question is answered it goes to the read-back (with current_values); if the form was confirmed it only asks whether anything should change. Fill-by-hand fields are never mentioned. The system instruction has one new line: on a "reconnected" first message, don't greet as if new.
- Considered Live API session resumption instead. Its handles last 2 hours, but our tokens lock the whole session config and allow one session (`uses: 1`, 15 minutes), so a handle would have to go through our server into each new token; handles also aren't available while the model is speaking or running a tool, which is when drops tend to happen; and it still needs a new connection. The cue works for every way a session ends (network, time limits, Stop, an expired token), uses state we already trust, and needs no server changes. The cost: the new session doesn't remember the conversation itself, only the form.
- A change made by the agent after the helper ticked "checked every detail" now unticks it, as edits in review already did.

### Messages for the helper
- Every validation failure now has two wordings: `reason` for the agent (unchanged, still sent in tool responses) and `helper` for review mode, e.g. "Mobile number must be 10 digits starting with 6, 7, 8 or 9." and "Use English letters only." `setField` copies only `reason` into the tool response. Copy-rule warnings got helper wordings too (`identicalHelperWarning`, `sameNumberHelperWarning`).

### Date of birth
- Age must be 18 to 120 (`minAgeYears` beside `maxAgeYears`). The agent's reason says the computed age and the range; the instruction lists the range for the field; the helper sees "The person must be 18 to 120 years old. This date makes them 17. Check the year."

### Protecting /api/live-token
- Only requests from our own origin: the Origin header must match the Host (or X-Forwarded-Host behind a proxy). This stops other sites from spending our quota through visitors' browsers; a script can send any Origin, which is what the rate limit is for.
- At most 5 tokens per IP per 10 minutes (sliding window, `src/lib/rate-limit.ts`), keyed on the first X-Forwarded-For address. Over the limit: 429 with Retry-After, and the page shows "too many attempts" in Tamil and English. A normal form takes one or two sessions, so this leaves room for a few reconnects.
- The limit lives in the server process's memory, so it's best-effort: on serverless each instance has its own memory and a cold start resets it, so the real limit can be several times higher. At scale we'd keep the counts in a shared store with expiry (Redis, e.g. Upstash, or the host's KV) or use the platform's own rate limiting / WAF in front of the route, and add a per-user limit once there are accounts.

### Tests
- Age limits (both ends, birthday exactly), helper messages for every validator and that they never reach tool responses, review mode showing helper wording, the rate limiter (limit, per key, sliding window, refused requests not counted), the route's origin check and 429, and the Continue cue (built from form state, filled and skipped fields, next_field, read-back and confirmed cases, no fill-by-hand fields).

### UI text fixes and transcript translation
- The Tamil text had become too big. Back to normal sizes on the 18px base: buttons at body size, the status line one step larger. Tamil and English are now the same size everywhere, with the English directly under the Tamil (`src/components/Bilingual.tsx`): buttons, status and error messages, the New form confirmation, and the section and field labels in the form panel and review mode (Tamil first, English and "(optional)" under it).
- Transcript translation exists so non-Tamil reviewers and helpers can follow the conversation; it uses an extra text-model call per turn. Each finished turn ("You" and "Padivam") gets an English line underneath. `/api/translate` sends one turn to `gemini-3.5-flash-lite` at temperature 0 and returns only the translation. It has the same origin check as `/api/live-token` (now shared in `src/lib/request-guard.ts`) and its own in-memory limit of 200 per IP per 10 minutes, and never logs the text (errors log only a status code).
- Only finished turns are translated, in the background after the turn ends, so the voice conversation never waits. "Translating…" shows until the English arrives; if it fails, nothing is shown. "Show English translation" (on by default) hides them, and no requests are made while it's off.
