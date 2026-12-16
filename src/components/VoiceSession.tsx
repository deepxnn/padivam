"use client";

import { useEffect, useRef, useState } from "react";
import { conversationLanguage } from "@/config/language";
import { activeForm } from "@/forms";
import { runFormTool } from "@/lib/form-agent";
import { initialFormState, nextField, type FormState } from "@/lib/form-state";
import { LiveSession, type DebugEvent, type LiveStatus, type Speaker } from "@/lib/live-session";
import DebugLog, { type LoggedEvent } from "./DebugLog";
import FormPanel from "./FormPanel";

// `ended` marks a model turn that has finished, so the next words start a new bubble.
type TranscriptEntry = { id: number; speaker: Speaker; text: string; ended?: boolean };

const SHOW_DEBUG_LOG = process.env.NODE_ENV === "development";
const DEBUG_LOG_LIMIT = 500;

const STATUS_TEXT: Record<LiveStatus, string> = {
  idle: "Press Start and speak.",
  connecting: "Connecting…",
  listening: "Listening…",
  speaking: "Speaking…",
  stopped: "Stopped.",
  error: "Something went wrong.",
};

const SPEAKER_LABEL: Record<Speaker, string> = { user: "You", model: "Padivam" };

export default function VoiceSession() {
  const [status, setStatus] = useState<LiveStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [formState, setFormState] = useState<FormState>(() => initialFormState(activeForm));
  // Tool calls need the latest state synchronously, before React re-renders.
  const formStateRef = useRef(formState);
  const sessionRef = useRef<LiveSession | null>(null);
  const nextId = useRef(0);
  const [debugLog, setDebugLog] = useState<LoggedEvent[]>([]);
  const nextDebugId = useRef(0);
  const transcriptBox = useRef<HTMLDivElement>(null);
  // Follow new messages only while the person hasn't scrolled up to read.
  const followTranscript = useRef(true);

  useEffect(() => () => sessionRef.current?.stop(), []);

  useEffect(() => {
    const box = transcriptBox.current;
    if (box && followTranscript.current) box.scrollTop = box.scrollHeight;
  }, [transcript]);

  function onTranscriptScroll() {
    const box = transcriptBox.current;
    if (!box) return;
    followTranscript.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  }

  const active = status === "connecting" || status === "listening" || status === "speaking";

  function logDebug(event: DebugEvent) {
    console.debug("[padivam]", event);
    const entry = {
      id: nextDebugId.current++,
      time: new Date().toLocaleTimeString(),
      event,
    };
    setDebugLog((prev) => [...prev.slice(-(DEBUG_LOG_LIMIT - 1)), entry]);
  }

  function start() {
    // Only one session at a time, even if Start fires twice before a re-render.
    sessionRef.current?.stop();
    setDebugLog([]);
    setError(null);
    setTranscript([]);
    followTranscript.current = true;
    // A new session doesn't know earlier answers, so it starts from a blank form.
    const blank = initialFormState(activeForm);
    formStateRef.current = blank;
    setFormState(blank);

    const session = new LiveSession({
      onStatus: setStatus,
      onError: setError,
      onToolCall: (name, args) => {
        const { state, response } = runFormTool(activeForm, formStateRef.current, name, args);
        formStateRef.current = state;
        setFormState(state);
        return response;
      },
      // Transcription arrives in small pieces; join pieces from the same
      // speaker into one bubble until that turn ends.
      onTranscript: (speaker, text) =>
        setTranscript((prev) => {
          const last = prev[prev.length - 1];
          if (last?.speaker === speaker && !last.ended) {
            return [...prev.slice(0, -1), { ...last, text: last.text + text }];
          }
          return [...prev, { id: nextId.current++, speaker, text }];
        }),
      onTurnEnd: () =>
        setTranscript((prev) => {
          const last = prev[prev.length - 1];
          if (!last || last.ended) return prev;
          return [...prev.slice(0, -1), { ...last, ended: true }];
        }),
      onDebug: SHOW_DEBUG_LOG ? logDebug : undefined,
    });
    sessionRef.current = session;
    void session.start();
  }

  function stop() {
    sessionRef.current?.stop();
    sessionRef.current = null;
  }

  return (
    <>
      {/* Narrow: one column, with the controls stuck to the top of the page.
          Wide: a screen-high grid where the transcript and the form scroll on their own. */}
      <div className="flex w-full max-w-6xl flex-col gap-4 lg:grid lg:h-[calc(100dvh-2rem)] lg:grid-cols-2 lg:grid-rows-[auto_minmax(0,1fr)] lg:gap-x-8">
        <div className="sticky top-0 z-10 flex flex-col items-center gap-3 bg-background/95 py-3 backdrop-blur lg:static lg:col-start-1 lg:bg-transparent lg:py-0 lg:backdrop-blur-none">
          <button
            type="button"
            onClick={active ? stop : start}
            className={`h-24 w-24 rounded-full text-xl font-semibold text-white shadow-lg transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-offset-2 lg:h-32 lg:w-32 lg:text-2xl ${
              active
                ? "bg-red-600 hover:bg-red-700 focus-visible:ring-red-300"
                : "bg-emerald-600 hover:bg-emerald-700 focus-visible:ring-emerald-300"
            }`}
          >
            {active ? "Stop" : "Start"}
          </button>

          <p role="status" aria-live="polite" className="text-lg text-zinc-700 dark:text-zinc-300">
            {STATUS_TEXT[status]}
          </p>

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-red-800 dark:bg-red-950 dark:text-red-200">
              {error}
            </p>
          )}
        </div>

        <div
          ref={transcriptBox}
          onScroll={onTranscriptScroll}
          aria-label="Conversation"
          className="h-80 w-full overflow-y-auto rounded-xl border border-zinc-200 p-3 text-left dark:border-zinc-800 lg:col-start-1 lg:h-auto lg:min-h-0"
        >
          {transcript.length === 0 ? (
            <p className="p-2 text-zinc-500 dark:text-zinc-400">The conversation will appear here.</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {transcript.map((entry) => (
                <li
                  key={entry.id}
                  className={`rounded-lg px-4 py-3 ${
                    entry.speaker === "user"
                      ? "bg-zinc-100 dark:bg-zinc-800"
                      : "bg-emerald-50 dark:bg-emerald-950"
                  }`}
                >
                  <span className="block text-sm font-semibold text-zinc-500 dark:text-zinc-400">
                    {SPEAKER_LABEL[entry.speaker]}
                  </span>
                  <span className="text-lg">{entry.text}</span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="mt-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:min-h-0 lg:overflow-y-auto lg:pr-2">
          <FormPanel
            form={activeForm}
            state={formState}
            languageCode={conversationLanguage.code}
            nextFieldId={active ? nextField(activeForm, formState) : null}
          />
        </div>
      </div>

      {SHOW_DEBUG_LOG && <DebugLog events={debugLog} />}
    </>
  );
}
