"use client";

import { useState } from "react";
import type { ToolResult } from "@/store/chat-store";

// ---------------------------------------------------------------------------
// Result state derivation
// ---------------------------------------------------------------------------

/**
 * `ToolResult.result` is `Record<string, unknown>` — the protocol places
 * no constraints on its shape beyond "JSON object". Success/error is
 * therefore derived heuristically from common conventions a tool result
 * might use, rather than a fixed schema. Anything that doesn't match a
 * known convention falls back to "neutral" (a plain result, neither
 * flagged as success nor error).
 */
type ResultState = "success" | "error" | "neutral";

const ERROR_KEYS = ["error", "errors", "exception"] as const;
const BOOLEAN_SUCCESS_KEYS = ["success", "ok"] as const;
const ERROR_STATUS_VALUES = new Set(["error", "failed", "failure", "err"]);
const SUCCESS_STATUS_VALUES = new Set(["success", "ok", "completed", "done"]);

function deriveResultState(result: Record<string, unknown>): ResultState {
  for (const key of ERROR_KEYS) {
    const value = result[key];
    if (value === undefined || value === null || value === false) {
      continue;
    }
    if (typeof value === "string" && value.length === 0) {
      continue;
    }
    return "error";
  }

  for (const key of BOOLEAN_SUCCESS_KEYS) {
    const value = result[key];
    if (typeof value === "boolean") {
      return value ? "success" : "error";
    }
  }

  const status = result.status;
  if (typeof status === "string") {
    const normalized = status.toLowerCase();
    if (ERROR_STATUS_VALUES.has(normalized)) {
      return "error";
    }
    if (SUCCESS_STATUS_VALUES.has(normalized)) {
      return "success";
    }
  }

  return "neutral";
}

/** Extract a human-readable error message, if the result represents an error. */
function extractErrorMessage(result: Record<string, unknown>): string | null {
  for (const key of ERROR_KEYS) {
    const value = result[key];
    if (value === undefined || value === null) {
      continue;
    }
    if (typeof value === "string" && value.length > 0) {
      return value;
    }
    if (typeof value === "object" && !Array.isArray(value)) {
      const message = (value as Record<string, unknown>).message;
      if (typeof message === "string") {
        return message;
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Execution metadata extraction
// ---------------------------------------------------------------------------

/**
 * Known "metadata-ish" keys a tool result might include, mapped to a
 * display label. Any of these present on `result` are surfaced as small
 * chips above the raw result — purely additive, the raw JSON below
 * always shows everything regardless.
 */
const METADATA_LABELS: Record<string, string> = {
  duration_ms: "Duration",
  duration: "Duration",
  latency_ms: "Latency",
  execution_time_ms: "Execution time",
  elapsed_ms: "Elapsed",
  tokens: "Tokens",
  tokens_used: "Tokens",
  cost: "Cost",
  model: "Model",
};

interface MetadataEntry {
  readonly label: string;
  readonly value: string;
}

function formatMetadataValue(key: string, value: unknown): string {
  if (typeof value === "number") {
    if (key.endsWith("_ms")) {
      return `${value}ms`;
    }
    if (key === "cost") {
      return `$${value}`;
    }
    return String(value);
  }
  if (typeof value === "string" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}

function extractMetadata(result: Record<string, unknown>): readonly MetadataEntry[] {
  const entries: MetadataEntry[] = [];
  for (const [key, label] of Object.entries(METADATA_LABELS)) {
    const value = result[key];
    if (value === undefined || value === null) {
      continue;
    }
    entries.push({ label, value: formatMetadataValue(key, value) });
  }
  return entries;
}

// ---------------------------------------------------------------------------
// JSON formatting
// ---------------------------------------------------------------------------

function formatJson(value: Record<string, unknown>): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function formatTimestamp(epochMs: number): string {
  try {
    return new Date(epochMs).toLocaleTimeString();
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------------
// Icons
// ---------------------------------------------------------------------------

function CheckCircleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}

function XCircleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 9l-6 6m0-6l6 6m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}

function InfoCircleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
      />
    </svg>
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

function ClipboardIcon() {
  return (
    <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// State header configuration
// ---------------------------------------------------------------------------

interface StateConfig {
  readonly label: string;
  readonly containerClassName: string;
  readonly iconClassName: string;
  readonly Icon: () => ReturnType<typeof CheckCircleIcon>;
}

const STATE_CONFIG: Record<ResultState, StateConfig> = {
  success: {
    label: "Success",
    containerClassName: "border-emerald-200 bg-emerald-50 dark:border-emerald-900/40 dark:bg-emerald-950/20",
    iconClassName: "text-emerald-600 dark:text-emerald-500",
    Icon: CheckCircleIcon,
  },
  error: {
    label: "Error",
    containerClassName: "border-red-200 bg-red-50 dark:border-red-900/40 dark:bg-red-950/20",
    iconClassName: "text-red-600 dark:text-red-500",
    Icon: XCircleIcon,
  },
  neutral: {
    label: "Result",
    containerClassName: "border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950/60",
    iconClassName: "text-zinc-500 dark:text-zinc-400",
    Icon: InfoCircleIcon,
  },
};

// ---------------------------------------------------------------------------
// Copy-to-clipboard button
// ---------------------------------------------------------------------------

function CopyButton({ value }: { readonly value: string }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    setTimeout(() => setCopyState("idle"), 1500);
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-500 transition-colors hover:bg-zinc-50 hover:text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
    >
      {copyState === "copied" ? (
        <>
          <CheckIcon />
          Copied
        </>
      ) : copyState === "failed" ? (
        <>Copy failed</>
      ) : (
        <>
          <ClipboardIcon />
          Copy
        </>
      )}
    </button>
  );
}

// ---------------------------------------------------------------------------
// ToolResultCard
// ---------------------------------------------------------------------------

interface ToolResultCardProps {
  readonly toolResult: ToolResult;
}

export function ToolResultCard({ toolResult }: ToolResultCardProps) {
  const [expanded, setExpanded] = useState(false);

  const state = deriveResultState(toolResult.result);
  const config = STATE_CONFIG[state];
  const errorMessage = state === "error" ? extractErrorMessage(toolResult.result) : null;
  const metadata = extractMetadata(toolResult.result);
  const jsonString = formatJson(toolResult.result);

  return (
    <div className={`w-full overflow-hidden rounded-xl border shadow-sm ${config.containerClassName}`}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className={`flex items-center gap-1.5 text-sm font-semibold ${config.iconClassName}`}>
          <config.Icon />
          <span className="text-zinc-800 dark:text-zinc-100">{config.label}</span>
        </div>
        <span className="text-xs text-zinc-400 dark:text-zinc-500">{formatTimestamp(toolResult.receivedAt)}</span>
      </div>

      {/* Error message */}
      {errorMessage !== null && (
        <p className="mx-3 mb-2 rounded-md border border-red-200 bg-white/60 px-2.5 py-1.5 text-sm text-red-700 dark:border-red-900/30 dark:bg-black/20 dark:text-red-400">
          {errorMessage}
        </p>
      )}

      {/* Execution metadata */}
      {metadata.length > 0 && (
        <div className="mx-3 mb-2 flex flex-wrap gap-1.5">
          {metadata.map((entry) => (
            <span
              key={entry.label}
              className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
            >
              {entry.label}: {entry.value}
            </span>
          ))}
        </div>
      )}

      {/* Collapsible raw result */}
      <div className="border-t border-zinc-100 px-3 py-2 dark:border-zinc-800/80">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="flex items-center gap-1.5 py-1 text-left text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            <ChevronIcon expanded={expanded} />
            Raw result
          </button>

          {expanded && <CopyButton value={jsonString} />}
        </div>

        {expanded && (
          <pre className="mt-1.5 max-h-72 overflow-auto rounded-lg border border-zinc-200 bg-white p-2.5 text-xs leading-relaxed text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
            {jsonString}
          </pre>
        )}
      </div>
    </div>
  );
}

export default ToolResultCard;