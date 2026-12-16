// Lets plain Node run the app's TypeScript modules unchanged, as Next.js resolves them:
//   node --import ./scripts/agent-test/register.mjs scripts/agent-test/run.ts
// Node strips the types itself; this only maps "@/..." to src/ and resolves
// extensionless relative imports ("./form-state") to .ts files.

import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = new URL("../../", import.meta.url);
const SRC = new URL("src/", ROOT);
const EXTENSIONS = [".ts", ".tsx", "/index.ts"];

function withExtension(url) {
  if (/\.[cm]?[jt]sx?$|\.json$/.test(url.pathname)) return url;
  for (const ext of EXTENSIONS) {
    const candidate = new URL(url.href + ext);
    if (existsSync(fileURLToPath(candidate))) return candidate;
  }
  return url;
}

// Only our own TypeScript files; packages in node_modules resolve as usual.
function isOwnTypeScript(url) {
  return Boolean(url) && url.startsWith(ROOT.href) && !url.includes("/node_modules/") && url.endsWith(".ts");
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (isOwnTypeScript(context.parentURL)) {
      if (specifier.startsWith("@/")) {
        return nextResolve(withExtension(new URL(specifier.slice(2), SRC)).href, context);
      }
      if (specifier.startsWith("./") || specifier.startsWith("../")) {
        return nextResolve(withExtension(new URL(specifier, context.parentURL)).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    // The project's package.json has no "type", so say these are ES modules
    // rather than letting Node guess (and warn) for every file.
    if (isOwnTypeScript(url)) return nextLoad(url, { ...context, format: "module-typescript" });
    return nextLoad(url, context);
  },
});
