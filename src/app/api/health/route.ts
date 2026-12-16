import { connection } from "next/server";
import { geminiApiKey } from "@/lib/server-key";

// Says only whether a key is configured, never anything about the key itself.
export async function GET() {
  // Without this, Next.js pre-renders the route at build time and the answer
  // would reflect the build machine's env, not the running server's.
  await connection();
  return Response.json({ ok: true, geminiKeyLoaded: Boolean(geminiApiKey()) });
}
