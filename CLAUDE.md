# Padivam

## Purpose

Help Tamil speakers who aren't comfortable with English (elderly people, and anyone who struggles with English forms) fill an English form by talking, with a family member or helper reviewing the result.

## Language

- The conversation is in Tamil: simple, spoken, patient, one question at a time. The form output is in English.
- The conversation language is a single config value (default: Tamil, `ta-IN`). Don't hard-code Tamil into logic, so other Indian languages can be added later. Only Tamil is built and tested for now.
- Names, street names and place names are transliterated, never translated (முருகன் → Murugan, காந்தி நகர் → Gandhi Nagar).
- Dates and numbers are converted to the form's format.
- Only free-text answers are translated.

## Sensitive data

- Never ask for or store sensitive ID numbers (Aadhaar, PAN, bank account numbers, card numbers). Those fields are left blank and marked "fill by hand".

## Review before submit

- The agent fills a draft. Our own code validates field values.
- A family member or helper reviews before anything is submitted.
- Nothing is ever submitted automatically.

## Secrets

- The Gemini API key stays server-side only. Never give it a `NEXT_PUBLIC_` prefix and never read it in a client component.
- The browser only ever gets short-lived ephemeral tokens created by our server.
- Never commit secrets. Never print or log the key.

## Working rules

- Keep the scope small and the code simple. Ask before adding any new dependency.
- Code comments only where they genuinely help a developer reading the code (explaining a non-obvious why, not what the code does). No tutorial-style or filler comments.
- Never mention interviews, job applications, take-home tasks, or "prototype for review" anywhere: code, comments, CLAUDE.md, DEVLOG, README or commit messages. Write everything as a normal project.
- Explain every change in plain language, and list the files changed.

## Next.js

@AGENTS.md
