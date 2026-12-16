// Conversation tests against the real Live API, with text instead of speech.
//   npm run agent:test                 every scripted scenario
//   npm run agent:test -- happy-path   one scenario (or several names)
//   npm run agent:simulate             simulated user, 3 runs
//   npm run agent:simulate -- 5        simulated user, 5 runs
// Reads GEMINI_API_KEY from .env.local. Reports go to test-results/.

import { findForm } from "@/forms";
import type { FormDefinition } from "@/forms/types";
import { renderReport, summaryLine, totals, writeReport } from "./report.ts";
import { RateLimitedRun, evaluate, runConversation, sleep } from "./runner.ts";
import { loadScenarios, scriptedUser } from "./scripted-user.ts";
import { DEFAULT_USER_MODEL, loadProfiles, simulatedUser } from "./simulated-user.ts";
import type { RunResult } from "./types.ts";

const PLACEHOLDER_KEY = "paste_your_key_here";
const SIMULATED_FORM = "quick-test";

// Connection errors can quote the WebSocket URL, which carries the key.
function redact(text: string, apiKey: string | undefined): string {
  return apiKey ? text.split(apiKey).join("[redacted]") : text;
}

function numberFromEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

// Defaults are slow on purpose, to stay inside free-tier limits.
const TURN_DELAY_MS = numberFromEnv("AGENT_TEST_TURN_DELAY_MS", 2_000);
const RUN_DELAY_MS = numberFromEnv("AGENT_TEST_RUN_DELAY_MS", 30_000);
const MAX_TURNS = numberFromEnv("AGENT_TEST_MAX_TURNS", 45);

function formFor(id: string): FormDefinition {
  const form = findForm(id, true);
  if (!form) throw new Error(`Unknown form "${id}".`);
  return form;
}

type Job = { name: string; run: () => Promise<RunResult> };

async function scriptedJobs(apiKey: string, names: string[]): Promise<Job[]> {
  const all = await loadScenarios();
  const unknown = names.filter((n) => !all.some((s) => s.name === n));
  if (unknown.length) {
    throw new Error(`Unknown scenario: ${unknown.join(", ")}. Available: ${all.map((s) => s.name).join(", ")}`);
  }
  const chosen = names.length ? all.filter((s) => names.includes(s.name)) : all;
  return chosen.map((scenario) => ({
    name: scenario.name,
    run: async () => {
      const form = formFor(scenario.form);
      const record = await runConversation({
        name: scenario.name,
        mode: "scripted",
        form,
        driver: scriptedUser(scenario),
        apiKey,
        maxTurns: scenario.maxTurns ?? MAX_TURNS,
        turnDelayMs: TURN_DELAY_MS,
      });
      return evaluate(form, record, scenario);
    },
  }));
}

async function simulatedJobs(apiKey: string, runs: number): Promise<Job[]> {
  const profiles = await loadProfiles();
  const model = process.env.AGENT_TEST_USER_MODEL || DEFAULT_USER_MODEL;
  const form = formFor(SIMULATED_FORM);
  return Array.from({ length: runs }, (_, i) => {
    const profile = profiles[i % profiles.length];
    const name = `simulated-${i + 1}-${profile.id}`;
    return {
      name,
      run: async () => {
        const record = await runConversation({
          name,
          mode: "simulated",
          form,
          driver: simulatedUser(apiKey, profile, model),
          apiKey,
          maxTurns: MAX_TURNS,
          turnDelayMs: TURN_DELAY_MS,
        });
        return evaluate(form, record, { expected: profile.expected });
      },
    };
  });
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const simulate = args.includes("--simulate");
  const rest = args.filter((a) => a !== "--simulate");

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === PLACEHOLDER_KEY) {
    console.error("GEMINI_API_KEY is not set. Put it in .env.local (see .env.example).");
    return 2;
  }

  let jobs: Job[];
  if (simulate) {
    const runs = rest.length ? Number(rest[0]) : 3;
    if (!Number.isInteger(runs) || runs < 1) {
      console.error(`The number of simulated runs must be a positive whole number, not "${rest[0]}".`);
      return 2;
    }
    jobs = await simulatedJobs(apiKey, runs);
  } else {
    jobs = await scriptedJobs(apiKey, rest);
  }

  const title = simulate ? "Simulated user conversations" : "Scripted conversation scenarios";
  console.log(`${title}: ${jobs.length} run(s), ${TURN_DELAY_MS} ms between turns, ${RUN_DELAY_MS} ms between runs.\n`);

  const results: RunResult[] = [];
  let stopReason: string | undefined;
  for (const [i, job] of jobs.entries()) {
    if (i > 0) await sleep(RUN_DELAY_MS);
    console.log(`… ${job.name}`);
    try {
      const result = await job.run();
      results.push(result);
      console.log(redact(summaryLine(result), apiKey));
    } catch (err) {
      if (err instanceof RateLimitedRun) {
        stopReason = redact(
          `Rate limit reached during ${job.name}: ${err.message}. Wait a few minutes, or raise AGENT_TEST_TURN_DELAY_MS / AGENT_TEST_RUN_DELAY_MS.`,
          apiKey,
        );
        results.push(evaluate(formFor(err.partial.formId), err.partial, { expected: {} }));
        console.error(`\n${stopReason}`);
        break;
      }
      throw err;
    }
  }

  const reportPath = await writeReport(
    simulate ? "agent-simulate" : "agent-test",
    redact(renderReport(title, results, stopReason), apiKey),
  );
  console.log(`\n${totals(results)}. Report: ${reportPath}`);
  for (const r of results.filter((r) => r.status === "ERROR")) {
    console.log(redact(`ERROR  ${r.record.name}: ${r.record.testError}`, apiKey));
  }
  if (stopReason) return 2;
  if (results.some((r) => r.status === "FAIL")) return 1;
  return results.some((r) => r.status === "ERROR") ? 2 : 0;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(redact(err instanceof Error ? err.message : String(err), process.env.GEMINI_API_KEY?.trim()));
    process.exit(2);
  },
);
