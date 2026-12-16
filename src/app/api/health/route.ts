import { connection } from "next/server";

const PLACEHOLDER_KEY = "paste_your_key_here";

export async function GET() {
  // Without this, Next.js pre-renders the route at build time and the answer
  // would reflect the build machine's env, not the running server's.
  await connection();

  const key = process.env.GEMINI_API_KEY?.trim();
  const geminiKeyLoaded = Boolean(key) && key !== PLACEHOLDER_KEY;

  return Response.json({ ok: true, geminiKeyLoaded });
}
