import {
  assertUnreachable,
  type ServerToClientMessage,
  type ServerToClientMessageType,
} from "@/types/protocol";
import type { TimelineEntry } from "@/store/timeline-store";

// ---------------------------------------------------------------------------
// Per-type styling
// ---------------------------------------------------------------------------

const TYPE_BADGE_CLASSES: Record<ServerToClientMessageType, string> = {
  TOKEN: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400",
  TOOL_CALL: "bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-400",
  TOOL_RESULT: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400",
  CONTEXT_SNAPSHOT: "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-400",
  PING: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
  STREAM_END: "bg-zinc-200 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-300",
  ERROR: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function truncate(text: string, maxLength: number): string {
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

function formatTime(epochMs: number): string {
  try {
    return new Date(epochMs).toLocaleTimeString();
  } catch {
    return "";
  }
}

/**
 * A one-line, human-readable summary of an event's content. Exhaustive
 * over `ServerToClientMessage` via `assertUnreachable` so adding a new
 * protocol event type is a compile-time error here.
 */
export function getEventSummary(event: ServerToClientMessage): string {
  switch (event.type) {
    case "TOKEN":
      return `stream ${event.stream_id} · "${truncate(event.text, 48)}"`;
    case "TOOL_CALL":
      return `${event.tool_name} → ${event.call_id} (stream ${event.stream_id})`;
    case "TOOL_RESULT":
      return `${event.call_id} (stream ${event.stream_id})`;
    case "CONTEXT_SNAPSHOT":
      return `context ${event.context_id}`;
    case "PING":
      return `challenge "${event.challenge}"`;
    case "STREAM_END":
      return `stream ${event.stream_id}`;
    case "ERROR":
      return `${event.code}: ${event.message}`;
    default:
      return assertUnreachable(event);
  }
}

// ---------------------------------------------------------------------------
// TimelineEventRow
// ---------------------------------------------------------------------------

interface TimelineEventRowProps {
  readonly entry: TimelineEntry;
}

export function TimelineEventRow({ entry }: TimelineEventRowProps) {
  const { event, receivedAt } = entry;

  return (
    <div className="flex items-center gap-2 px-3 py-2 text-xs">
      <span
        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${TYPE_BADGE_CLASSES[event.type]}`}
      >
        {event.type}
      </span>
      <span className="shrink-0 font-mono text-zinc-400 dark:text-zinc-500">#{event.seq}</span>
      <span className="min-w-0 flex-1 truncate text-zinc-600 dark:text-zinc-300">
        {getEventSummary(event)}
      </span>
      <span className="shrink-0 text-zinc-400 dark:text-zinc-500">{formatTime(receivedAt)}</span>
    </div>
  );
}

export default TimelineEventRow;