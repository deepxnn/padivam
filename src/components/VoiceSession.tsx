"use client";

import { useEffect, useRef, useState } from "react";
import { LiveSession, type LiveStatus, type Speaker } from "@/lib/live-session";

type TranscriptEntry = { id: number; speaker: Speaker; text: string };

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
  const sessionRef = useRef<LiveSession | null>(null);
  const nextId = useRef(0);

  useEffect(() => () => sessionRef.current?.stop(), []);

  const active = status === "connecting" || status === "listening" || status === "speaking";

  function start() {
    setError(null);
    setTranscript([]);

    const session = new LiveSession({
      onStatus: setStatus,
      onError: setError,
      // Transcription arrives in small pieces; join consecutive pieces from the
      // same speaker into one line.
      onTranscript: (speaker, text) =>
        setTranscript((prev) => {
          const last = prev[prev.length - 1];
          if (last?.speaker === speaker) {
            return [...prev.slice(0, -1), { ...last, text: last.text + text }];
          }
          return [...prev, { id: nextId.current++, speaker, text }];
        }),
    });
    sessionRef.current = session;
    void session.start();
  }

  function stop() {
    sessionRef.current?.stop();
    sessionRef.current = null;
  }

  return (
    <div className="flex w-full max-w-xl flex-col items-center gap-6">
      <button
        type="button"
        onClick={active ? stop : start}
        className={`h-32 w-32 rounded-full text-2xl font-semibold text-white shadow-lg transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-offset-2 ${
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

      {transcript.length > 0 && (
        <ol className="flex w-full flex-col gap-3 text-left">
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
  );
}
