"use client";

import { useState } from "react";
import type { ToolCall } from "@/store/chat-store";

// ---------------------------------------------------------------------------
// Display status
// ---------------------------------------------------------------------------

/**
 * UI-level status for a tool call, derived from `ToolCall.status` plus
 * whether the parent assistant message/stream is still active.
 *
 * `ToolCall.status` from `chat-store` is only `"pending" | "completed"` —
 * "running" and "interrupted" are both represented by `"pending"` in the
 * data model and disambiguated here by `isStreamActive`:
 * - `status === "pending"` and the stream is still active -> "running"
 * - `status === "pending"` and the stream has ended -> "interrupted"
 *   (a `TOOL_RESULT` never arrived before `STREAM_END`)
 * - `status === "completed"` -> "completed"
 *
 * `"pending"` is included as a display status for forward-compatibility
 * with a possible future "acknowledged but not yet started" protocol
 * state — `getDisplayStatus` never currently produces it, but the badge
 * styling below supports it so adding that state later is a one-line
 * change to `getDisplayStatus`, not a new component.
 */
type ToolCallDisplayStatus = "pending" | "running" | "completed" | "interrupted";

function getDisplayStatus(toolCall: ToolCall, isStreamActive: boolean): ToolCallDisplayStatus {
  if (toolCall.status === "completed") {
    return "completed";
  }
  return isStreamActive ? "running" : "interrupted";
}

interface StatusConfig {
  readonly label: string;
  readonly badgeClassName: string;
  readonly icon: () => ReturnType<typeof StatusIconBase>;
}

// ---------------------------------------------------------------------------
// Icons
// ---------------------------------------------------------------------------

function StatusIconBase({ children }: { readonly children: React.ReactNode }) {
  return <span className="flex h-4 w-4 shrink-0 items-center justify-center">{children}</span>;
}

function ClockIcon() {
  return (
    <StatusIconBase>
      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6l4 2m6-2a10 10 0 11-20 0 10 10 0 0120 0z" />
      </svg>
    </StatusIconBase>
  );
}

function SpinnerIcon() {
  return (
    <StatusIconBase>
      <svg className="h-3.5 w-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path
          className="opacity-75"
          fill="currentColor"
          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
        />
      </svg>
    </StatusIconBase>
  );
}

function CheckIcon() {
  return (
    <StatusIconBase>
      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
      </svg>
    </StatusIconBase>
  );
}

function WarningIcon() {
  return (
    <StatusIconBase>
      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z"
        />
      </svg>
    </StatusIconBase>
  );
}

function ChevronIcon({ expanded }: { readonly expanded: boolean }) {
  return (
    <svg
      className={`h-3.5 w-3.5 shrink-0 transition-transform ${expanded ? "rotate-90" : ""}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Status badge configuration
// ---------------------------------------------------------------------------

const STATUS_CONFIG: Record<ToolCallDisplayStatus, StatusConfig> = {
  pending: {
    label: "Pending",
    badgeClassName: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
    icon: ClockIcon,
  },
  running: {
    label: "Running",
    badgeClassName: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400",
    icon: SpinnerIcon,
  },
  completed: {
    label: "Completed",
    badgeClassName: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400",
    icon: CheckIcon,
  },
  interrupted: {
    label: "Interrupted",
    badgeClassName: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400",
    icon: WarningIcon,
  },
};

function StatusBadge({ status }: { readonly status: ToolCallDisplayStatus }) {
  const config = STATUS_CONFIG[status];
  const Icon = config.icon;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide ${config.badgeClassName}`}
    >
      <Icon />
      {config.label}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Pretty-printed JSON block
// ---------------------------------------------------------------------------

function formatJson(value: Record<string, unknown>): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function JsonBlock({ value }: { readonly value: Record<string, unknown> }) {
  return (
    <pre className="max-h-64 overflow-auto rounded-lg border border-zinc-200 bg-white p-2.5 text-xs leading-relaxed text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
      {formatJson(value)}
    </pre>
  );
}

// ---------------------------------------------------------------------------
// Collapsible section
// ---------------------------------------------------------------------------

interface CollapsibleSectionProps {
  readonly title: string;
  readonly defaultExpanded?: boolean;
  readonly children: React.ReactNode;
}

function CollapsibleSection({ title, defaultExpanded = false, children }: CollapsibleSectionProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <div className="w-full">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="flex w-full items-center gap-1.5 py-1 text-left text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200"
      >
        <ChevronIcon expanded={expanded} />
        {title}
      </button>
      {expanded && <div className="mt-1.5">{children}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ToolCallCard
// ---------------------------------------------------------------------------

interface ToolCallCardProps {
  readonly toolCall: ToolCall;
  /**
   * Whether the parent assistant message/stream is still active.
   * Determines whether a `"pending"` tool call is shown as "Running"
   * (stream active, result may still arrive) or "Interrupted" (stream
   * ended without a `TOOL_RESULT`). Defaults to `true`.
   */
  readonly isStreamActive?: boolean;
}

export function ToolCallCard({ toolCall, isStreamActive = true }: ToolCallCardProps) {
  const status = getDisplayStatus(toolCall, isStreamActive);

  return (
    <div className="w-full overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-950/60">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 bg-zinc-50/80 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/60">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-mono text-sm font-semibold text-zinc-800 dark:text-zinc-100">
            {toolCall.toolName}
          </span>
          <span
            className="hidden truncate text-xs text-zinc-400 dark:text-zinc-500 sm:inline"
            title={toolCall.callId}
          >
            #{toolCall.callId}
          </span>
        </div>
        <StatusBadge status={status} />
      </div>

      {/* Body */}
      <div className="flex flex-col gap-2 px-3 py-2.5">
        <CollapsibleSection title="Arguments">
          <JsonBlock value={toolCall.args} />
        </CollapsibleSection>

        {status === "running" && (
          <p className="flex items-center gap-1.5 text-xs text-blue-600 dark:text-blue-400">
            <SpinnerIcon />
            Waiting for result…
          </p>
        )}

        {status === "interrupted" && (
          <p className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-500">
            <WarningIcon />
            The stream ended before this tool returned a result.
          </p>
        )}

        {status === "completed" && toolCall.result !== null && (
          <CollapsibleSection title="Result" defaultExpanded>
            <JsonBlock value={toolCall.result.result} />
          </CollapsibleSection>
        )}
      </div>
    </div>
  );
}

export default ToolCallCard;