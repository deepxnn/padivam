import { readFile, readdir } from "node:fs/promises";
import type { ExpectedCall } from "./checks.ts";
import type { DriverContext, ExpectedValue, UserDriver } from "./types.ts";

/**
 * Something the person says instead of the normal reply, once:
 * - field: the first time the agent is on this field (e.g. an off-topic question)
 * - warning: the turn after a tool response with a warning containing `match`
 * - readback: on the nth agent turn of the read-back (1 = the first)
 */
export type Trigger =
  | { on: "field"; field: string; say: string }
  | { on: "warning"; match: string; say: string }
  | { on: "readback"; turn?: number; say: string };

export type Scenario = {
  name: string;
  description: string;
  form: string;
  /** What the person says for each field. A list gives the answer for each time it is asked. */
  answers: Record<string, string | string[]>;
  triggers?: Trigger[];
  /** Said during the read-back when no trigger applies. */
  readbackReply?: string;
  /** Field id → expected stored value ("*" any value, "(skipped)" skipped, a list of alternatives). */
  expected: Record<string, ExpectedValue>;
  expectConfirmed?: boolean;
  expectCalls?: ExpectedCall[];
  expectWarnings?: string[];
  /** Field id → the first value that must be saved for it (nothing wrong saved first). */
  expectFirstSaved?: Record<string, ExpectedValue>;
  /** Numbers the person says that must never reach a tool call. */
  neverStore?: string[];
  maxTurns?: number;
};

const DEFAULT_READBACK_REPLY = "ஆமாங்க, சரிதான்.";
export const SCENARIO_DIR = new URL("./scenarios/", import.meta.url);

export async function loadScenarios(): Promise<Scenario[]> {
  const files = (await readdir(SCENARIO_DIR)).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(
    files.map(async (file) => JSON.parse(await readFile(new URL(file, SCENARIO_DIR), "utf8")) as Scenario),
  );
}

export function describeTrigger(t: Trigger): string {
  const when = t.on === "field" ? `on ${t.field}` : t.on === "warning" ? `after warning "${t.match}"` : `on read-back turn ${t.turn ?? 1}`;
  return `${when}: "${t.say}"`;
}

export function scriptedUser(scenario: Scenario): UserDriver {
  const fired = new Set<Trigger>();
  const askCount: Record<string, number> = {};
  let readbackTurns = 0;
  const triggers = scenario.triggers ?? [];

  const fire = (trigger: Trigger | undefined) => {
    if (!trigger) return null;
    fired.add(trigger);
    return { text: trigger.say };
  };

  return {
    unfired: () => triggers.filter((t) => !fired.has(t)).map(describeTrigger),
    async reply({ exchange, draft }: DriverContext) {
      if (draft.confirmed) return null;

      const warnings = exchange.toolCalls.flatMap((call) =>
        Array.isArray(call.response.warnings) ? (call.response.warnings as string[]) : [],
      );
      const onWarning = triggers.find(
        (t) => t.on === "warning" && !fired.has(t) && warnings.some((w) => w.includes(t.match)),
      );
      if (onWarning) return fire(onWarning);

      if (exchange.phaseAfter === "readback") {
        readbackTurns += 1;
        const onReadback = triggers.find(
          (t) => t.on === "readback" && !fired.has(t) && (t.turn ?? 1) === readbackTurns,
        );
        return fire(onReadback) ?? { text: scenario.readbackReply ?? DEFAULT_READBACK_REPLY };
      }

      const field = exchange.fieldAfter;
      if (!field) return { text: scenario.readbackReply ?? DEFAULT_READBACK_REPLY };
      const onField = triggers.find((t) => t.on === "field" && t.field === field && !fired.has(t));
      if (onField) return fire(onField);

      const answer = scenario.answers[field];
      if (answer === undefined) throw new Error(`Scenario "${scenario.name}" has no answer for ${field}.`);
      const list = Array.isArray(answer) ? answer : [answer];
      const n = askCount[field] ?? 0;
      askCount[field] = n + 1;
      return { text: list[Math.min(n, list.length - 1)], answeredField: field };
    },
  };
}
