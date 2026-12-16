import type { DebugEvent } from "@/lib/live-session";

export type LoggedEvent = { id: number; time: string; event: DebugEvent };

function describe(event: DebugEvent): { label: string; body: string } {
  switch (event.kind) {
    case "session":
      return { label: "Session", body: event.text };
    case "user":
      return { label: "You said", body: event.text };
    case "model":
      return { label: `Padivam said (${event.endedBy})`, body: event.text };
    case "tool_call":
      return { label: `Tool call: ${event.name}`, body: JSON.stringify(event.args) };
    case "tool_response":
      return { label: `Tool response: ${event.name}`, body: JSON.stringify(event.response) };
  }
}

export default function DebugLog({ events }: { events: LoggedEvent[] }) {
  return (
    <details className="w-full max-w-6xl rounded-xl border border-dashed border-zinc-300 p-3 text-left dark:border-zinc-700">
      <summary className="cursor-pointer text-sm font-semibold text-zinc-600 dark:text-zinc-400">
        Event log (development only) · {events.length} events
      </summary>
      <ol className="mt-3 flex max-h-96 flex-col gap-1 overflow-y-auto font-mono text-xs">
        {events.map(({ id, time, event }) => {
          const { label, body } = describe(event);
          return (
            <li key={id} className="break-words">
              <span className="text-zinc-500">{time}</span>{" "}
              <span className="font-semibold">{label}</span> {body}
            </li>
          );
        })}
      </ol>
    </details>
  );
}
