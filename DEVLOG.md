# Development log

## 16 Dec 2026 – Step 1: Project setup

- Created a Next.js app (App Router, TypeScript, Tailwind, ESLint, `src/` directory, `@/*` import alias, npm).
- Set `.gitignore` to ignore all `.env` files, while still allowing `.env.example` to be committed.
- Added `.env.local` with a placeholder `GEMINI_API_KEY` (not committed) and `.env.example` as a template (committed).
- Added `GET /api/health`, which returns `{ ok, geminiKeyLoaded }`. It reports whether the key is set, never the key itself, and runs on each request rather than at build time.
- Replaced the default home page with a placeholder: "Padivam" / "Speak in Tamil, fill English forms."
- Removed the demo images from `public/`.
- Added `CLAUDE.md` with the project rules.
