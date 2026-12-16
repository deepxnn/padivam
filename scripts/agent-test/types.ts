import type { FormDraft } from "@/lib/form-state";
import type { DebugEvent } from "@/lib/live-session";

/** The app's dev event log entries, with a timestamp. */
export type LoggedEvent = { time: string; event: DebugEvent };

export type ToolExchange = {
  name: string;
  args: Record<string, unknown>;
  response: Record<string, unknown>;
};

/** Where the conversation is, from our form state (not from what the agent says). */
export type Phase = "questions" | "readback" | "confirmed";

/** One agent turn: everything the agent said and did after one user message (or the greeting). */
export type Exchange = {
  index: number;
  /** The user message this turn answers; null for the greeting. */
  userText: string | null;
  /** For scripted runs: the field the user's message answered, if it was a normal answer. */
  answeredField?: string;
  agentText: string;
  toolCalls: ToolExchange[];
  /** The next unanswered field before and after this turn, from our form state. */
  fieldBefore: string | null;
  /** Filled field values before this turn, from our form state. */
  savedBefore?: Record<string, string>;
  fieldAfter: string | null;
  phaseBefore: Phase;
  phaseAfter: Phase;
};

export type ExpectedValue = string | string[];

export type RunRecord = {
  name: string;
  mode: "scripted" | "simulated";
  formId: string;
  languageCode: string;
  exchanges: Exchange[];
  events: LoggedEvent[];
  finalDraft: FormDraft;
  /** Set when the run stopped early: timeout, turn limit, connection closed. */
  abortReason?: string;
  /** Set when the test itself failed (not the agent), e.g. the simulated user's model was unavailable. */
  testError?: string;
  /** Scripted runs: special turns that never fired, so the scenario didn't test its case. */
  unfiredTriggers?: string[];
  durationMs: number;
};

export type CheckResult = { name: string; passed: boolean; details: string[] };

/** ERROR: the test side broke, so the run says nothing about the agent. */
export type RunStatus = "PASS" | "FAIL" | "ERROR";

export type RunResult = {
  record: RunRecord;
  checks: CheckResult[];
  status: RunStatus;
};

/** Decides what the person says next. Returns null to end the conversation. */
export type UserDriver = {
  reply(context: DriverContext): Promise<{ text: string; answeredField?: string } | null>;
  /** Special turns that haven't fired yet (scripted drivers only). */
  unfired?(): string[];
};

export type DriverContext = {
  /** The agent turn just finished. */
  exchange: Exchange;
  exchanges: Exchange[];
  draft: FormDraft;
};
