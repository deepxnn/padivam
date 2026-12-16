import { GoogleGenAI, type FunctionResponse, type LiveServerMessage, type Session } from "@google/genai";
import { GREETING_CUE, LIVE_API_VERSION, LIVE_MODEL, liveSessionConfig } from "@/config/live";
import type { FormDefinition } from "@/forms/types";
import { runFormTool } from "@/lib/form-agent";
import { initialDraft, type FormDraft } from "@/lib/form-state";
import type { DebugEvent, TurnEnd } from "@/lib/live-session";
import type { LoggedEvent, ToolExchange } from "./types.ts";

export class RateLimitError extends Error {}

// A turn is over once the server says so and nothing more arrives for a moment:
// transcription can trail the turnComplete message slightly.
const QUIET_MS = 1500;
const TURN_TIMEOUT_MS = 90_000;
const POLL_MS = 100;

const RATE_LIMIT = /quota|rate.?limit|resource.?exhausted|429/i;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A real Live session with the app's config, form tools and tool handling,
 * where the person's turns are sent as text instead of audio. The agent still
 * answers in audio (the config is unchanged); we read its output transcription.
 */
export class TextLiveSession {
  readonly events: LoggedEvent[] = [];
  draft: FormDraft;

  private form: FormDefinition;
  private session: Session | null = null;
  private turnText = "";
  private segmentText = "";
  private toolCalls: ToolExchange[] = [];
  // As in the app: fields changed since the model last finished a turn.
  private changedThisTurn: string[] = [];
  private turnComplete = false;
  private lastActivity = Date.now();
  private closedReason: string | null = null;
  private rateLimited = false;

  constructor(form: FormDefinition) {
    this.form = form;
    this.draft = initialDraft(form);
  }

  async connect(apiKey: string): Promise<void> {
    const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: LIVE_API_VERSION } });
    await new Promise<void>((resolve, reject) => {
      let ready = false;
      ai.live
        .connect({
          model: LIVE_MODEL,
          config: liveSessionConfig(this.form),
          callbacks: {
            onmessage: (msg) => {
              if (msg.setupComplete && !ready) {
                ready = true;
                resolve();
              }
              this.handleMessage(msg);
            },
            onerror: (e) => {
              const text = `Connection error: ${String((e as { message?: string }).message ?? e)}`;
              this.close(text);
              if (!ready) reject(this.errorFor(text));
            },
            onclose: (e) => {
              const text = `Closed by server: code ${e.code} ${e.reason}`.trim();
              this.close(text);
              if (!ready) reject(this.errorFor(text));
            },
          },
        })
        .then((session) => {
          this.session = session;
        }, reject);
    });
    this.log({ kind: "session", text: `Connected to ${LIVE_MODEL} with the ${this.form.id} form.` });
  }

  /** The same cue the app sends, so the agent greets first. */
  greet(): void {
    this.startTurn();
    this.session?.sendRealtimeInput({ text: GREETING_CUE });
    this.log({ kind: "session", text: "Greeting cue sent." });
  }

  sendUserText(text: string): void {
    this.startTurn();
    this.log({ kind: "user", text });
    this.session?.sendClientContent({ turns: [{ role: "user", parts: [{ text }] }], turnComplete: true });
  }

  /** Waits for the agent to finish its turn, and returns what it said and did. */
  async waitForTurn(): Promise<{ agentText: string; toolCalls: ToolExchange[] }> {
    const started = Date.now();
    for (;;) {
      if (this.rateLimited) throw new RateLimitError(this.closedReason ?? "Rate limited.");
      if (this.closedReason) throw new Error(this.closedReason);
      if (this.turnComplete && Date.now() - this.lastActivity >= QUIET_MS) break;
      if (Date.now() - started > TURN_TIMEOUT_MS) {
        throw new Error(`The agent didn't finish its turn within ${TURN_TIMEOUT_MS / 1000} s.`);
      }
      await sleep(POLL_MS);
    }
    const result = { agentText: this.turnText.trim(), toolCalls: this.toolCalls };
    this.turnText = "";
    this.toolCalls = [];
    return result;
  }

  end(): void {
    this.log({ kind: "session", text: "Stopped by the test runner." });
    this.closedReason ??= "Stopped by the test runner.";
    this.session?.close();
    this.session = null;
  }

  private startTurn(): void {
    this.turnComplete = false;
    this.lastActivity = Date.now();
  }

  private handleMessage(msg: LiveServerMessage): void {
    this.lastActivity = Date.now();
    const content = msg.serverContent;
    if (content) {
      const text = content.outputTranscription?.text;
      if (text) {
        this.turnText += text;
        this.segmentText += text;
      }
      if (content.interrupted) this.endSegment("interrupted");
      if (content.turnComplete) {
        this.endSegment("turn complete");
        this.changedThisTurn = [];
        this.turnComplete = true;
      }
    }
    if (msg.toolCall) {
      this.endSegment("tool call");
      this.turnComplete = false;
      this.handleToolCall(msg);
    }
    if (msg.goAway) this.log({ kind: "session", text: `Server will disconnect soon: ${JSON.stringify(msg.goAway)}` });
  }

  // As in the app's LiveSession: one response per call, matched by id, sent together.
  private handleToolCall(msg: LiveServerMessage): void {
    const functionResponses: FunctionResponse[] = (msg.toolCall?.functionCalls ?? []).map((call) => {
      const name = call.name ?? "";
      const args = call.args ?? {};
      this.log({ kind: "tool_call", id: call.id, name, args });
      let response: Record<string, unknown>;
      try {
        const result = runFormTool(this.form, this.draft, name, args, { changedThisTurn: this.changedThisTurn });
        this.draft = result.draft;
        this.changedThisTurn = [...this.changedThisTurn, ...result.changed];
        response = result.response;
      } catch {
        response = { ok: false, reason: "Saving failed because of an app error. Ask the question again." };
      }
      this.log({ kind: "tool_response", id: call.id, name, response });
      this.toolCalls.push({ name, args, response });
      return { id: call.id, name, response };
    });
    if (functionResponses.length) this.session?.sendToolResponse({ functionResponses });
  }

  private endSegment(endedBy: TurnEnd): void {
    if (this.segmentText.trim()) this.log({ kind: "model", text: this.segmentText.trim(), endedBy });
    this.segmentText = "";
  }

  private close(reason: string): void {
    if (this.closedReason) return;
    this.closedReason = reason;
    this.rateLimited = RATE_LIMIT.test(reason);
    this.log({ kind: "session", text: reason });
  }

  private errorFor(text: string): Error {
    return RATE_LIMIT.test(text) ? new RateLimitError(text) : new Error(text);
  }

  private log(event: DebugEvent): void {
    this.events.push({ time: new Date().toISOString().slice(11, 23), event });
  }
}
