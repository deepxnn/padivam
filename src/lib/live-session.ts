import {
  GoogleGenAI,
  type FunctionResponse,
  type LiveServerMessage,
  type LiveServerToolCall,
  type Session,
} from "@google/genai";
import { LIVE_API_VERSION, LIVE_MODEL, liveSessionConfig } from "@/config/live";
import type { FormDefinition } from "@/forms/types";
import {
  INPUT_MIME_TYPE,
  MicCapture,
  MicPermissionError,
  PcmPlayer,
  arrayBufferToBase64,
  base64ToArrayBuffer,
} from "./audio";

export type LiveStatus = "idle" | "connecting" | "listening" | "speaking" | "stopped" | "error";
export type Speaker = "user" | "model";
export type TurnEnd = "turn complete" | "tool call" | "interrupted";

/** Why a session couldn't start or ended on its own. The page shows each in the conversation language. */
export type SessionErrorCode =
  | "micBlocked"
  | "micMissing"
  | "connectFailed"
  | "startFailed"
  | "rateLimited"
  | "connectionLost";

/** Development-only trace of the conversation, for reproducing problems. */
export type DebugEvent =
  | { kind: "session"; text: string }
  | { kind: "user"; text: string }
  | { kind: "model"; text: string; endedBy: TurnEnd }
  | { kind: "tool_call"; id?: string; name: string; args: Record<string, unknown> }
  | { kind: "tool_response"; id?: string; name: string; response: Record<string, unknown> };

export type LiveSessionEvents = {
  onStatus: (status: LiveStatus) => void;
  onTranscript: (speaker: Speaker, text: string) => void;
  /** A model turn ended (completed, paused for a tool call, or interrupted). */
  onTurnEnd: (endedBy: TurnEnd) => void;
  onDebug?: (event: DebugEvent) => void;
  onError: (code: SessionErrorCode) => void;
  /** Runs a tool the model called and returns the result to send back to it. */
  onToolCall: (name: string, args: Record<string, unknown>) => Record<string, unknown>;
};

class SessionError extends Error {
  constructor(readonly code: SessionErrorCode) {
    super(code);
  }
}

export class LiveSession {
  private events: LiveSessionEvents;
  private form: FormDefinition;
  private openingCue: string;
  private mic: MicCapture;
  private player: PcmPlayer;
  private session: Session | null = null;
  private stopped = false;
  private live = false;
  // Transcript text since the last turn boundary, for the debug log only.
  private userText = "";
  private modelText = "";

  // Must be called from a click handler: it creates the AudioContexts.
  // `openingCue` is sent as hidden text once connected, so the model speaks first.
  constructor(form: FormDefinition, openingCue: string, events: LiveSessionEvents) {
    this.form = form;
    this.openingCue = openingCue;
    this.events = events;
    this.mic = new MicCapture();
    this.player = new PcmPlayer((playing) => {
      if (this.live) this.events.onStatus(playing ? "speaking" : "listening");
    });
  }

  async start(): Promise<void> {
    this.events.onStatus("connecting");
    try {
      // Ask for the mic first: the token is only valid for a minute, and a
      // permission prompt can sit open longer than that.
      await this.mic.open();
      if (this.stopped) return;

      const token = await fetchToken(this.form.id);
      if (this.stopped) return;

      await this.connect(token);
      if (this.stopped) return;

      await this.player.resume();
      await this.mic.start((pcm) => {
        this.session?.sendRealtimeInput({
          audio: { data: arrayBufferToBase64(pcm), mimeType: INPUT_MIME_TYPE },
        });
      });
      if (this.stopped) return;

      this.live = true;
      this.session?.sendRealtimeInput({ text: this.openingCue });
      this.debug({ kind: "session", text: `Connected; opening cue sent:\n${this.openingCue}` });
      this.events.onStatus("listening");
    } catch (err) {
      if (this.stopped) return;
      const known = err instanceof MicPermissionError || err instanceof SessionError;
      this.fail(known ? err.code : "connectFailed");
    }
  }

  stop(): void {
    if (this.stopped) return;
    this.debug({ kind: "session", text: "Stopped by user." });
    this.cleanup();
    this.events.onStatus("stopped");
  }

  // Resolves once the server has accepted our setup, so no audio is sent before it's ready.
  private connect(token: string): Promise<void> {
    return new Promise((resolve, reject) => {
      let ready = false;
      const ai = new GoogleGenAI({ apiKey: token, httpOptions: { apiVersion: LIVE_API_VERSION } });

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
            onerror: () => {
              if (!ready) reject(new SessionError("connectFailed"));
              else this.fail("connectionLost");
            },
            onclose: (e) => {
              if (this.stopped) return;
              this.debug({ kind: "session", text: `Closed by server: code ${e.code} ${e.reason}`.trim() });
              if (!ready) reject(new SessionError("connectFailed"));
              else this.fail("connectionLost");
            },
          },
        })
        .then((session) => {
          this.session = session;
          // Stop was pressed while connecting.
          if (this.stopped) session.close();
        }, () => reject(new SessionError("connectFailed")));
    });
  }

  private handleMessage(msg: LiveServerMessage): void {
    if (this.stopped) return;
    // The connection will close soon (the Live API's connection time limit).
    // The page offers Continue when it does, so there's nothing to do here.
    if (msg.goAway) this.debug({ kind: "session", text: `GoAway: ${msg.goAway.timeLeft ?? "?"} left` });
    const content = msg.serverContent;

    if (content) {
      // The user started talking over the model: drop everything still queued.
      if (content.interrupted) this.player.stopAll();

      for (const part of content.modelTurn?.parts ?? []) {
        const audio = part.inlineData;
        if (audio?.data && audio.mimeType?.startsWith("audio/")) {
          this.player.play(base64ToArrayBuffer(audio.data));
        }
      }

      if (content.inputTranscription?.text) {
        this.userText += content.inputTranscription.text;
        this.events.onTranscript("user", content.inputTranscription.text);
      }
      if (content.outputTranscription?.text) {
        this.modelText += content.outputTranscription.text;
        this.events.onTranscript("model", content.outputTranscription.text);
      }

      if (content.interrupted) this.endTurn("interrupted");
      else if (content.turnComplete) this.endTurn("turn complete");
    }

    if (msg.toolCall) {
      this.endTurn("tool call");
      this.handleToolCall(msg.toolCall);
    }
  }

  private endTurn(endedBy: TurnEnd): void {
    if (this.userText) this.debug({ kind: "user", text: this.userText });
    if (this.modelText) this.debug({ kind: "model", text: this.modelText, endedBy });
    this.userText = "";
    this.modelText = "";
    this.events.onTurnEnd(endedBy);
  }

  private debug(event: DebugEvent): void {
    this.events.onDebug?.(event);
  }

  // One response per call, matched by id, all sent back together.
  private handleToolCall(toolCall: LiveServerToolCall): void {
    const functionResponses: FunctionResponse[] = (toolCall.functionCalls ?? []).map((call) => {
      const name = call.name ?? "";
      const args = call.args ?? {};
      this.debug({ kind: "tool_call", id: call.id, name, args });
      let response: Record<string, unknown>;
      try {
        response = this.events.onToolCall(name, args);
      } catch {
        response = { ok: false, reason: "Saving failed because of an app error. Ask the question again." };
      }
      this.debug({ kind: "tool_response", id: call.id, name, response });
      return { id: call.id, name, response };
    });
    if (functionResponses.length) this.session?.sendToolResponse({ functionResponses });
  }

  private fail(code: SessionErrorCode): void {
    if (this.stopped) return;
    this.cleanup();
    this.events.onError(code);
    this.events.onStatus("error");
  }

  private cleanup(): void {
    this.stopped = true;
    this.live = false;
    this.mic.close();
    this.player.close();
    this.session?.close();
    this.session = null;
  }
}

async function fetchToken(formId: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch("/api/live-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ formId }),
    });
  } catch {
    throw new SessionError("connectFailed");
  }
  if (res.status === 429) throw new SessionError("rateLimited");
  const body = (await res.json().catch(() => null)) as { token?: string } | null;
  if (!res.ok || !body?.token) throw new SessionError("startFailed");
  return body.token;
}

