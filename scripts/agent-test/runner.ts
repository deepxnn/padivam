import { conversationLanguage } from "@/config/language";
import type { FormDefinition } from "@/forms/types";
import { nextField, type FormDraft } from "@/lib/form-state";
import {
  checkClaimedChange,
  checkEarlyFinish,
  checkExpectedCalls,
  checkExpectedWarnings,
  checkFinalValues,
  checkFinished,
  checkFirstSaved,
  checkLanguage,
  checkRepeatedQuestion,
  checkSensitiveData,
  checkTriggersFired,
  phaseOf,
  type ExpectedCall,
} from "./checks.ts";
import { RateLimitError, TextLiveSession } from "./live-text-session.ts";
import type { CheckResult, Exchange, ExpectedValue, RunRecord, RunResult, UserDriver } from "./types.ts";

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The test itself broke (not the agent), e.g. the simulated user's model stayed unavailable. */
export class TestSideError extends Error {}

export class RateLimitedRun extends Error {
  readonly partial: RunRecord;
  constructor(cause: RateLimitError, partial: RunRecord) {
    super(cause.message);
    this.partial = partial;
  }
}

function savedValues(draft: FormDraft): Record<string, string> {
  return Object.fromEntries(
    Object.entries(draft.fields).flatMap(([id, state]) =>
      state.status === "filled" && state.value ? [[id, state.value]] : [],
    ),
  );
}

function progressLine(exchange: Exchange): string {
  const calls = exchange.toolCalls.map((call) => {
    const field = typeof call.args.field_id === "string" ? ` ${call.args.field_id}` : "";
    return `${call.name}${field}${call.response.ok === true ? "" : " (rejected)"}`;
  });
  const where =
    exchange.phaseAfter === "confirmed"
      ? "form confirmed"
      : exchange.phaseAfter === "readback"
        ? "agent on the read-back"
        : `agent asked ${exchange.fieldAfter}`;
  return `  turn ${exchange.index}: ${calls.length ? `${calls.join(", ")}; ` : ""}${where}`;
}

type RunOptions = {
  name: string;
  mode: RunRecord["mode"];
  form: FormDefinition;
  driver: UserDriver;
  apiKey: string;
  maxTurns: number;
  turnDelayMs: number;
};

/** One full conversation: greet, then alternate agent turns and the driver's replies until it stops. */
export async function runConversation(options: RunOptions): Promise<RunRecord> {
  const { form, driver } = options;
  const live = new TextLiveSession(form);
  const exchanges: Exchange[] = [];
  const started = Date.now();
  let abortReason: string | undefined;
  let testError: string | undefined;

  const record = (): RunRecord => ({
    name: options.name,
    mode: options.mode,
    formId: form.id,
    languageCode: conversationLanguage.code,
    exchanges,
    events: live.events,
    finalDraft: live.draft,
    abortReason,
    testError,
    unfiredTriggers: driver.unfired?.(),
    durationMs: Date.now() - started,
  });

  try {
    await live.connect(options.apiKey);
    live.greet();
    let userText: string | null = null;
    let answeredField: string | undefined;

    for (;;) {
      const before = live.draft;
      const { agentText, toolCalls } = await live.waitForTurn();
      const exchange: Exchange = {
        index: exchanges.length,
        userText,
        answeredField,
        agentText,
        toolCalls,
        fieldBefore: nextField(form, before.fields),
        savedBefore: savedValues(before),
        fieldAfter: nextField(form, live.draft.fields),
        phaseBefore: phaseOf(form, before),
        phaseAfter: phaseOf(form, live.draft),
      };
      exchanges.push(exchange);
      console.log(progressLine(exchange));

      const next = await driver.reply({ exchange, exchanges, draft: live.draft });
      if (!next) break;
      if (exchanges.length >= options.maxTurns) {
        abortReason = `Stopped after ${options.maxTurns} agent turns without finishing.`;
        break;
      }
      await sleep(options.turnDelayMs);
      userText = next.text;
      answeredField = next.answeredField;
      live.sendUserText(next.text);
    }
  } catch (err) {
    if (err instanceof RateLimitError) {
      abortReason = `Rate limited: ${err.message}`;
      live.end();
      throw new RateLimitedRun(err, record());
    }
    if (err instanceof TestSideError) {
      testError = err.message;
      return record();
    }
    abortReason = err instanceof Error ? err.message : String(err);
  } finally {
    live.end();
  }
  return record();
}

export type Expectations = {
  expected: Record<string, ExpectedValue>;
  expectConfirmed?: boolean;
  expectCalls?: ExpectedCall[];
  expectWarnings?: string[];
  expectFirstSaved?: Record<string, ExpectedValue>;
  neverStore?: string[];
};

/**
 * A run cut short by a test-side error skips the checks that need a finished
 * conversation. It is ERROR unless an agent check still failed on the turns it got.
 */
export function evaluate(form: FormDefinition, record: RunRecord, expectations: Expectations): RunResult {
  const finished = !record.testError;
  const checks: CheckResult[] = [
    ...(finished ? [checkFinished(record, expectations.expectConfirmed ?? true)] : []),
    checkClaimedChange(record),
    checkRepeatedQuestion(record),
    checkEarlyFinish(record),
    checkSensitiveData(form, record, expectations.neverStore),
    checkLanguage(record, conversationLanguage.englishName),
    ...(finished ? [checkFinalValues(record, expectations.expected)] : []),
  ];
  if (finished && record.unfiredTriggers) checks.push(checkTriggersFired(record));
  if (finished && expectations.expectFirstSaved) checks.push(checkFirstSaved(record, expectations.expectFirstSaved));
  if (finished && expectations.expectCalls?.length) checks.push(checkExpectedCalls(record, expectations.expectCalls));
  if (finished && expectations.expectWarnings?.length) checks.push(checkExpectedWarnings(record, expectations.expectWarnings));
  const allPassed = checks.every((c) => c.passed);
  return { record, checks, status: !allPassed ? "FAIL" : finished ? "PASS" : "ERROR" };
}
