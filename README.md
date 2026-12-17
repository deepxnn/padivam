# Padivam

Speak in Tamil, fill English forms.

Many forms in India, like bank and address-change forms, are only in English. People who aren't comfortable with English, especially older people, often depend on someone else to fill them in. Padivam lets them answer the questions by talking in Tamil. Then a family member or helper checks the English draft with them before anything is submitted.

## How it works

The flow:

1. The agent asks one question at a time in simple spoken Tamil.
2. It turns each answer into an English value: names and places are transliterated (முருகன் → Murugan), dates and numbers are converted to the form's format, and only free-text answers are translated.
3. Our own code validates each value and accepts or rejects it, giving the reason.
4. When every question is answered, the agent reads the form back in Tamil, one section at a time, using the values we stored. Numbers are spoken digit by digit, and our code generates those words.
5. A family member or helper opens review mode, checks every field with the person, fixes anything wrong and ticks "I have checked every detail".
6. The PDF is filled in the browser for download or sharing.

The architecture:

- The browser talks to the Gemini Live API directly, streaming audio both ways.
- The browser never sees the API key. It gets a short-lived, single-use ephemeral token from `POST /api/live-token`. The token locks the model, the system instruction, the tools and the voice settings, so the browser can't change them.
- The model doesn't write to the form itself. It calls tools: `set_field`, `skip_field`, `copy_from_old_address` and `confirm_form`. The browser runs each call through our form state and validation code and sends the result back. The model waits for that result before going on, so it can react when a value is rejected.
- `confirm_form` is refused while a required field is empty or invalid. Any later change undoes the confirmation.
- `POST /api/translate` translates each finished turn of the transcript into English so the helper can follow the conversation. The text is not logged or stored.

## Where the prompts and configs are

| What | Where |
| --- | --- |
| System instruction builder (`buildSystemInstruction`) and tool declarations (`formTools`) | [src/lib/form-agent.ts](src/lib/form-agent.ts) |
| Live session config (model, tools, speech and transcription settings) | [src/config/live.ts](src/config/live.ts) |
| Conversation language, spoken digit words and UI text | [src/config/language.ts](src/config/language.ts) |
| Form definitions | [src/forms/](src/forms/): `address-change.ts`, `quick-test.ts`, shared types in `types.ts`, the list of forms in `index.ts` |
| Field validation | [src/lib/form-validation.ts](src/lib/form-validation.ts), [src/lib/form-state.ts](src/lib/form-state.ts) |
| Transcript translation prompt | [src/app/api/translate/route.ts](src/app/api/translate/route.ts) |
| Project rules | [CLAUDE.md](CLAUDE.md) |
| Simulated user prompt for the test runner (`instruction()`) and its profiles | [scripts/agent-test/simulated-user.ts](scripts/agent-test/simulated-user.ts), [scripts/agent-test/profiles.json](scripts/agent-test/profiles.json) |

## Running it locally

You need Node.js 22.18 or later. The scripts in `scripts/` rely on Node's built-in TypeScript type stripping. Development used Node 24.

```bash
npm install
cp .env.example .env.local
```

Put your Gemini API key in `.env.local`:

```
GEMINI_API_KEY=your_key_here
```

Then:

```bash
npm run dev
```

Open http://localhost:3000. Chrome works best, and you need a microphone.

- In development, `http://localhost:3000/?form=quick-test` opens a short test form, so a voice test takes about two minutes. Production always uses the default form.
- `GET /api/health` reports whether the key is loaded. It never returns the key itself.
- `npm run make:template` regenerates the fillable PDF templates in `public/forms/` from the form definitions. Each PDF field is named after its form field id. Run it after changing a form, and commit the PDFs it generates.

## Tests

```bash
npm run test
```

Unit tests (Vitest) cover the validators, form state and confirmation rules, the Continue cue, review-mode edits, PDF filling, the rate limiter, the API routes, and the test runner's own scenarios and checks. They make no API calls.

```bash
npm run agent:test                 # every scripted scenario
npm run agent:test -- happy-path   # one or more scenarios by name
npm run agent:simulate             # simulated user, 3 runs
npm run agent:simulate -- 5        # simulated user, 5 runs
```

The conversation test runner opens real Live API sessions with the app's own session config and tool handling. It sends the person's turns as Tamil text instead of speech. It reads `GEMINI_API_KEY` from `.env.local` and uses your API quota.

- **Scripted scenarios** ([scripts/agent-test/scenarios/](scripts/agent-test/scenarios/)): the happy path, corrections during the read-back, a repeated correction, a new house number the same as the old one, a short pincode, an account number offered, a request to speak English, and skipping the last optional field.
- **Simulated user**: a Gemini text model plays an older Tamil speaker from a fictional profile. It answers one question at a time and sometimes makes a mistake and corrects it.

Our own code checks every run, not an AI. The checks catch:

- a change claimed with no successful tool call
- the same question asked twice
- optional fields skipped without asking
- "all done" said too early
- ID-like numbers sent to a tool
- replies not in Tamil
- whether the form was confirmed
- final values that don't match the expected ones

Reports go to `test-results/`, which is not committed. Defaults are slow on purpose to stay inside free-tier limits. `AGENT_TEST_TURN_DELAY_MS`, `AGENT_TEST_RUN_DELAY_MS`, `AGENT_TEST_MAX_TURNS` and `AGENT_TEST_USER_MODEL` change them.

The runner does not test speech recognition or audio. Misheard numbers, accents, background noise and interruptions still need real voice tests.

## Key decisions

- **The AI converts, our code validates.** The model turns Tamil answers into English values. Our validators decide whether to accept each value, and the read-back uses the stored values, not what the model remembers.
- **No sensitive ID numbers.** Aadhaar, PAN, bank account and card numbers are never asked for or stored. Those fields have no tool, are refused by our code if sent anyway, and are left blank on the PDF marked "Fill by hand".
- **Nothing is submitted automatically.** Padivam only makes a draft. Download and Share stay disabled until a helper has reviewed the form and ticked the check box. Any later change clears that tick.
- **The PDF is made in the browser, and no personal data is stored.** Only the blank template comes from our server. Form values stay in the browser and are not saved after the page is closed.
- **The language is one config value.** The conversation language (`ta-IN` by default) and all its UI text are in [src/config/language.ts](src/config/language.ts). No Tamil is hard-coded in the logic, but only Tamil is built and tested.

## Known limitations

- **Number recognition.** Speech recognition sometimes mishears numbers, for example "26" for "27". The agent asks for numbers digit by digit when something looks wrong, and the read-back is spoken digit by digit, but recognition can't be made perfect.
- **People can accept a wrong read-back.** In tests, simulated users said "yes" to wrong values, and real people may too. That is why the helper review is required.
- **One built-in sample form.** There is one address-change form for a fictional "Sample Bank", plus a short test form that is only available in development. Adding a form means writing a form definition and generating its PDF template.
- **Rate limits are best-effort.** `/api/live-token` (5 per IP per 10 minutes) and `/api/translate` (200 per IP per 10 minutes) keep their counts in server memory. On serverless hosting each instance has its own count and a cold start resets it, so the real limit can be higher.
- **pdf-lib is unmaintained.** Its last release was in November 2021. `@pdfme/pdf-lib` is a maintained fork with the same API if it needs replacing.
- **Session length.** A Live API connection lasts about 10 minutes. If it drops, Continue starts a new session from the saved form state, but the new session doesn't remember the conversation itself.

## Development log

See [DEVLOG.md](DEVLOG.md) for the full build log, including what failed in testing and what changed because of it.
