"use client";

import { useEffect, useRef, useState } from "react";
import { conversationLanguage } from "@/config/language";
import { defaultForm, findForm, isDevOnlyForm } from "@/forms";
import { runFormTool } from "@/lib/form-agent";
import { initialDraft, nextField, type FormDraft } from "@/lib/form-state";
import { LiveSession, type DebugEvent, type LiveStatus, type Speaker } from "@/lib/live-session";
import { initialReview, type ReviewState } from "@/lib/review";
import DebugLog, { type LoggedEvent } from "./DebugLog";
import FormPanel from "./FormPanel";
import ReviewPanel from "./ReviewPanel";

// `ended` marks a model turn that has finished, so the next words start a new bubble.
type TranscriptEntry = { id: number; speaker: Speaker; text: string; ended?: boolean };

const IS_DEV = process.env.NODE_ENV === "development";
const SHOW_DEBUG_LOG = IS_DEV;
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

export default function VoiceSession({ formId }: { formId: string }) {
  const form = findForm(formId, IS_DEV) ?? defaultForm();
  const [status, setStatus] = useState<LiveStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [draft, setDraft] = useState<FormDraft>(() => initialDraft(form));
  // How many times each field's value has changed; a new count replays its highlight.
  const [changeCounts, setChangeCounts] = useState<Record<string, number>>({});
  const [reviewing, setReviewing] = useState(false);
  const [review, setReview] = useState<ReviewState>(initialReview);
  // Tool calls need the latest draft synchronously, before React re-renders.
  const draftRef = useRef(draft);
  // Fields changed since the model last finished speaking; confirm_form is refused until they're read back.
  const changedThisTurn = useRef<string[]>([]);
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
    const reviewStarted = review.checked || review.edited.length > 0;
    if ((reviewing || reviewStarted) && !window.confirm("Start a new form? Current answers will be cleared.")) return;
    setReviewing(false);
    setReview(initialReview());
    // Only one session at a time, even if Start fires twice before a re-render.
    sessionRef.current?.stop();
    setDebugLog([]);
    setError(null);
    setTranscript([]);
    followTranscript.current = true;
    // A new session doesn't know earlier answers, so it starts from a blank form.
    const blank = initialDraft(form);
    draftRef.current = blank;
    changedThisTurn.current = [];
    setDraft(blank);
    setChangeCounts({});

    const session = new LiveSession(form, {
      onStatus: setStatus,
      onError: setError,
      onToolCall: (name, args) => {
        const { draft: next, response, changed } = runFormTool(form, draftRef.current, name, args, {
          changedThisTurn: changedThisTurn.current,
        });
        draftRef.current = next;
        changedThisTurn.current = [...changedThisTurn.current, ...changed];
        setDraft(next);
        if (changed.length > 0) {
          setChangeCounts((prev) => {
            const counts = { ...prev };
            for (const id of changed) counts[id] = (counts[id] ?? 0) + 1;
            return counts;
          });
        }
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
      onTurnEnd: (endedBy) => {
        if (endedBy === "turn complete") changedThisTurn.current = [];
        setTranscript((prev) => {
          const last = prev[prev.length - 1];
          if (!last || last.ended) return prev;
          return [...prev.slice(0, -1), { ...last, ended: true }];
        });
      },
      onDebug: SHOW_DEBUG_LOG ? logDebug : undefined,
    });
    sessionRef.current = session;
    void session.start();
  }

  function stop() {
    sessionRef.current?.stop();
    sessionRef.current = null;
  }

  // The voice session stops first, so the agent and the helper never change the form at the same time.
  function openReview() {
    stop();
    setReviewing(true);
  }

  function onReviewChange(nextDraft: FormDraft, nextReview: ReviewState) {
    draftRef.current = nextDraft;
    setDraft(nextDraft);
    setReview(nextReview);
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

          {isDevOnlyForm(form.id) && (
            <p className="rounded-full bg-violet-100 px-3 py-1 text-sm font-semibold text-violet-900 dark:bg-violet-900 dark:text-violet-100">
              {form.title} form
            </p>
          )}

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
          {reviewing ? (
            <ReviewPanel
              form={form}
              draft={draft}
              review={review}
              languageCode={conversationLanguage.code}
              onChange={onReviewChange}
              onClose={() => setReviewing(false)}
            />
          ) : (
            <FormPanel
              form={form}
              draft={draft}
              languageCode={conversationLanguage.code}
              nextFieldId={active ? nextField(form, draft.fields) : null}
              changeCounts={changeCounts}
              reviewed={review.checked}
              onReview={openReview}
            />
          )}
        </div>
      </div>

      {SHOW_DEBUG_LOG && <DebugLog events={debugLog} />}
    </>
  );
}
