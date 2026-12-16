"use client";

import { useEffect, useRef, useState } from "react";
import { UI_TEXT_ENGLISH, conversationLanguage, type UiTextKey } from "@/config/language";
import { GREETING_CUE } from "@/config/live";
import { defaultForm, findForm, isDevOnlyForm } from "@/forms";
import { buildContinueCue, runFormTool } from "@/lib/form-agent";
import { initialDraft, nextField, type FormDraft } from "@/lib/form-state";
import {
  LiveSession,
  type DebugEvent,
  type LiveStatus,
  type SessionErrorCode,
  type Speaker,
} from "@/lib/live-session";
import { initialReview, type ReviewState } from "@/lib/review";
import Bilingual from "./Bilingual";
import DebugLog, { type LoggedEvent } from "./DebugLog";
import FormPanel from "./FormPanel";
import ReviewPanel from "./ReviewPanel";

// `ended` marks a model turn that has finished, so the next words start a new bubble.
type TranscriptEntry = { id: number; speaker: Speaker; text: string; ended?: boolean };

const IS_DEV = process.env.NODE_ENV === "development";
const SHOW_DEBUG_LOG = IS_DEV;
const DEBUG_LOG_LIMIT = 500;

const ui = conversationLanguage.ui;
const LANG = conversationLanguage.code;

function statusText(status: LiveStatus, error: SessionErrorCode | null): UiTextKey {
  if (error) return error;
  return status === "error" ? "startFailed" : status;
}

function UiText({ text }: { text: UiTextKey }) {
  return <Bilingual native={ui[text]} english={UI_TEXT_ENGLISH[text]} />;
}

const BIG_BUTTON =
  "min-h-16 min-w-40 rounded-full px-8 py-2 text-base font-semibold text-white shadow-lg transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-offset-2 lg:min-h-20 lg:min-w-52";
const GO = "bg-emerald-700 hover:bg-emerald-800 focus-visible:ring-emerald-300";
const STOP = "bg-red-700 hover:bg-red-800 focus-visible:ring-red-300";
const SECONDARY =
  "min-h-16 rounded-full border-2 border-zinc-600 bg-background px-6 py-2 text-base font-semibold text-zinc-900 hover:bg-zinc-100 focus:outline-none focus-visible:ring-4 focus-visible:ring-zinc-300 dark:border-zinc-400 dark:text-zinc-100 dark:hover:bg-zinc-800 lg:min-h-20";

// A turn's text is final once the next turn has started, its turn ended, or
// the session is over; only then is it worth translating.
function turnFinished(transcript: TranscriptEntry[], index: number, active: boolean): boolean {
  return Boolean(transcript[index].ended) || index < transcript.length - 1 || !active;
}

/** An English translation of one turn, or null if it couldn't be had: then nothing is shown. */
async function fetchTranslation(text: string): Promise<string | null> {
  try {
    const res = await fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { translation?: unknown };
    return typeof body.translation === "string" ? body.translation : null;
  } catch {
    return null;
  }
}

const SPEAKER_LABEL: Record<Speaker, string> = { user: "You", model: "Padivam" };

export default function VoiceSession({ formId }: { formId: string }) {
  const form = findForm(formId, IS_DEV) ?? defaultForm();
  const [status, setStatus] = useState<LiveStatus>("idle");
  const [error, setError] = useState<SessionErrorCode | null>(null);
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
  // English translations of finished turns, by transcript id; null when translation failed.
  const [translations, setTranslations] = useState<Record<number, string | null>>({});
  const translationRequested = useRef(new Set<number>());
  const [showTranslation, setShowTranslation] = useState(true);
  // Follow new messages only while the person hasn't scrolled up to read.
  const followTranscript = useRef(true);

  useEffect(() => () => sessionRef.current?.stop(), []);

  useEffect(() => {
    const box = transcriptBox.current;
    if (box && followTranscript.current) box.scrollTop = box.scrollHeight;
  }, [transcript, translations]);

  function onTranscriptScroll() {
    const box = transcriptBox.current;
    if (!box) return;
    followTranscript.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  }

  const active = status === "connecting" || status === "listening" || status === "speaking";

  // Translated in the background, one request per finished turn, so the voice conversation never waits.
  useEffect(() => {
    if (!showTranslation) return;
    transcript.forEach((entry, index) => {
      if (!turnFinished(transcript, index, active) || !entry.text.trim() || translationRequested.current.has(entry.id)) return;
      translationRequested.current.add(entry.id);
      void fetchTranslation(entry.text).then((translation) =>
        setTranslations((prev) => ({ ...prev, [entry.id]: translation })),
      );
    });
  }, [transcript, active, showTranslation]);
  // Answers survive a dropped or stopped session, so the next one can carry on from them.
  const hasAnswers = Object.values(draft.fields).some((f) => f.status === "filled" || f.status === "skipped");

  function logDebug(event: DebugEvent) {
    console.debug("[padivam]", event);
    const entry = {
      id: nextDebugId.current++,
      time: new Date().toLocaleTimeString(),
      event,
    };
    setDebugLog((prev) => [...prev.slice(-(DEBUG_LOG_LIMIT - 1)), entry]);
  }

  function startNew() {
    const reviewStarted = review.checked || review.edited.length > 0;
    if (
      (hasAnswers || reviewing || reviewStarted) &&
      !window.confirm(`${ui.newFormConfirm}\n${UI_TEXT_ENGLISH.newFormConfirm}`)
    ) {
      return;
    }
    setReviewing(false);
    setReview(initialReview());
    setDebugLog([]);
    setTranscript([]);
    setTranslations({});
    followTranscript.current = true;
    const blank = initialDraft(form);
    draftRef.current = blank;
    setDraft(blank);
    setChangeCounts({});
    begin(GREETING_CUE);
  }

  // A new session knows nothing of the old one, so its first (hidden) message
  // lists what is already saved and the next question, from our own form state.
  function continueSession() {
    setReviewing(false);
    setTranscript((prev) => {
      const last = prev[prev.length - 1];
      if (!last || last.ended) return prev;
      return [...prev.slice(0, -1), { ...last, ended: true }];
    });
    begin(buildContinueCue(form, draftRef.current, conversationLanguage));
  }

  function begin(openingCue: string) {
    // Only one session at a time, even if a button fires twice before a re-render.
    sessionRef.current?.stop();
    setError(null);
    changedThisTurn.current = [];

    const session = new LiveSession(form, openingCue, {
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
          // A change after the helper's check means they have to check again.
          setReview((prev) => (prev.checked ? { ...prev, checked: false } : prev));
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
      {/* Narrow: one column: controls and status, then the transcript, then the form.
          Wide: a screen-high grid where the transcript and the form scroll on their own. */}
      <div className="flex w-full max-w-6xl flex-col gap-4 lg:grid lg:h-[calc(100dvh-2rem)] lg:grid-cols-2 lg:grid-rows-[auto_minmax(0,1fr)] lg:gap-x-8">
        <div className="flex flex-col items-center gap-3 lg:col-start-1">
          <div className="flex flex-wrap items-center justify-center gap-3">
            {active ? (
              <button type="button" onClick={stop} className={`${BIG_BUTTON} ${STOP}`}>
                <UiText text="stop" />
              </button>
            ) : hasAnswers ? (
              <>
                <button type="button" onClick={continueSession} className={`${BIG_BUTTON} ${GO}`}>
                  <UiText text="continue" />
                </button>
                <button type="button" onClick={startNew} className={SECONDARY}>
                  <UiText text="newForm" />
                </button>
              </>
            ) : (
              <button type="button" onClick={startNew} className={`${BIG_BUTTON} ${GO}`}>
                <UiText text="start" />
              </button>
            )}
          </div>

          {isDevOnlyForm(form.id) && (
            <p className="rounded-full bg-violet-100 px-3 py-1 text-sm font-semibold text-violet-900 dark:bg-violet-900 dark:text-violet-100">
              {form.title} form
            </p>
          )}

          <p
            role="status"
            aria-live="polite"
            className={`w-full max-w-xl rounded-xl px-4 py-2 text-center text-xl font-semibold ${
              error
                ? "bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-100"
                : "text-zinc-900 dark:text-zinc-100"
            }`}
          >
            <UiText text={statusText(status, error)} />
          </p>
        </div>

        <div className="flex flex-col gap-2 lg:col-start-1 lg:min-h-0">
          <label className="flex items-center gap-2 self-start text-base">
            <input
              type="checkbox"
              checked={showTranslation}
              onChange={(e) => setShowTranslation(e.target.checked)}
              className="h-5 w-5 accent-emerald-700"
            />
            Show English translation
          </label>
          <div
            ref={transcriptBox}
            onScroll={onTranscriptScroll}
            aria-label="Conversation"
            className="h-64 w-full overflow-y-auto rounded-xl border border-zinc-200 p-3 text-left dark:border-zinc-800 lg:h-auto lg:min-h-0 lg:flex-1"
          >
            {transcript.length === 0 ? (
              <p className="p-2 text-zinc-600 dark:text-zinc-300">The conversation will appear here.</p>
            ) : (
              <ol className="flex flex-col gap-3">
                {transcript.map((entry, index) => (
                  <li
                    key={entry.id}
                    className={`rounded-lg px-4 py-3 ${
                      entry.speaker === "user"
                        ? "bg-zinc-100 dark:bg-zinc-800"
                        : "bg-emerald-50 dark:bg-emerald-950"
                    }`}
                  >
                    <span className="block text-sm font-semibold text-zinc-600 dark:text-zinc-300">
                      {SPEAKER_LABEL[entry.speaker]}
                    </span>
                    <span lang={LANG} className="block break-words text-lg">
                      {entry.text}
                    </span>
                    {showTranslation && turnFinished(transcript, index, active) && entry.text.trim() && (
                      <Translation text={translations[entry.id]} />
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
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

function Translation({ text }: { text: string | null | undefined }) {
  if (text === null) return null;
  if (text === undefined) {
    return <span className="mt-1 block text-lg text-zinc-600 italic dark:text-zinc-300">Translating…</span>;
  }
  return (
    <span lang="en" className="mt-1 block break-words border-t border-zinc-300 pt-1 text-lg dark:border-zinc-600">
      {text}
    </span>
  );
}
