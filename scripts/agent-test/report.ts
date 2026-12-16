import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { LoggedEvent, RunResult } from "./types.ts";

export const RESULTS_DIR = new URL("../../test-results/", import.meta.url);

function describeEvent({ time, event }: LoggedEvent): string {
  switch (event.kind) {
    case "session":
      return `${time} **Session** ${event.text}`;
    case "user":
      return `${time} **You said** ${event.text}`;
    case "model":
      return `${time} **Padivam said (${event.endedBy})** ${event.text}`;
    case "tool_call":
      return `${time} **Tool call: ${event.name}** \`${JSON.stringify(event.args)}\``;
    case "tool_response":
      return `${time} **Tool response: ${event.name}** \`${JSON.stringify(event.response)}\``;
  }
}

export function summaryLine(result: RunResult): string {
  const failed = result.checks.filter((c) => !c.passed).map((c) => c.name);
  const turns = result.record.exchanges.length;
  const seconds = Math.round(result.record.durationMs / 1000);
  const notes = [
    ...(failed.length ? [`failed: ${failed.join(", ")}`] : []),
    ...(result.record.testError ? [result.record.testError] : []),
  ];
  return `${result.status}  ${result.record.name} (${turns} turns, ${seconds} s)${notes.length ? ` – ${notes.join(" – ")}` : ""}`;
}

/** "5/6 passed, 1 error" – ERROR runs are counted apart, since they say nothing about the agent. */
export function totals(results: RunResult[]): string {
  const errors = results.filter((r) => r.status === "ERROR").length;
  const judged = results.length - errors;
  const passed = results.filter((r) => r.status === "PASS").length;
  return `${passed}/${judged} passed${errors ? `, ${errors} error${errors === 1 ? "" : "s"} (test side, not the agent)` : ""}`;
}

export function renderReport(title: string, results: RunResult[], stopReason?: string): string {
  const judged = results.filter((r) => r.status !== "ERROR");
  const errored = results.filter((r) => r.status === "ERROR");
  const row = (r: RunResult) => {
    const failed = r.checks.filter((c) => !c.passed).map((c) => c.name).join(", ");
    return `| ${r.record.name} | ${r.status} | ${r.record.exchanges.length} | ${failed || "–"} |`;
  };
  const lines = [
    `# ${title}`,
    "",
    `${new Date().toISOString()} · ${totals(results)}`,
    ...(stopReason ? ["", `**Stopped early:** ${stopReason}`] : []),
    "",
    "| Run | Result | Turns | Failed checks |",
    "| --- | --- | --- | --- |",
    ...judged.map(row),
  ];
  if (errored.length) {
    lines.push(
      "",
      "### Errors (test side, not agent failures)",
      "",
      "| Run | Turns | Error |",
      "| --- | --- | --- |",
      ...errored.map((r) => `| ${r.record.name} | ${r.record.exchanges.length} | ${r.record.testError} |`),
    );
  }

  for (const r of [...judged, ...errored]) {
    lines.push("", `## ${r.record.name}: ${r.status}`, "");
    lines.push(`Mode: ${r.record.mode} · form: ${r.record.formId} · turns: ${r.record.exchanges.length} · ${Math.round(r.record.durationMs / 1000)} s`, "");
    if (r.record.testError) {
      lines.push(`**Error:** ${r.record.testError} The "Finished" and "Final values" checks were skipped.`, "");
    }
    for (const check of r.checks) {
      lines.push(`- ${check.passed ? "✅" : "❌"} ${check.name}`);
      for (const detail of check.details) lines.push(`  - ${detail}`);
    }
    // Passing runs keep their log too: a pass can still hide a case that wasn't really tested.
    lines.push("", "<details><summary>Event log</summary>", "");
    for (const event of r.record.events) lines.push(`- ${describeEvent(event)}`);
    lines.push("", "</details>");
  }
  return `${lines.join("\n")}\n`;
}

export async function writeReport(prefix: string, markdown: string): Promise<string> {
  await mkdir(RESULTS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const url = new URL(`${prefix}-${stamp}.md`, RESULTS_DIR);
  await writeFile(url, markdown);
  return fileURLToPath(url);
}
