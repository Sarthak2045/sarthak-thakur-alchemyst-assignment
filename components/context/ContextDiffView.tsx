import type { ContextDiff, DiffChange } from "@/store/context-store";

// ---------------------------------------------------------------------------
// Styling
// ---------------------------------------------------------------------------

const TYPE_CONTAINER_CLASSES: Record<DiffChange["type"], string> = {
  ADDED:
    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/20 dark:text-emerald-400",
  REMOVED:
    "border-red-200 bg-red-50 text-red-700 dark:border-red-900/40 dark:bg-red-950/20 dark:text-red-400",
  CHANGED:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-400",
};

const TYPE_PREFIX: Record<DiffChange["type"], string> = {
  ADDED: "+",
  REMOVED: "−",
  CHANGED: "~",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const MAX_VALUE_LENGTH = 120;

function formatPath(path: readonly string[]): string {
  return path.length === 0 ? "(root)" : path.join(".");
}

function formatDiffValue(value: unknown): string {
  if (value === undefined) {
    return "—";
  }
  let json: string;
  try {
    json = JSON.stringify(value) ?? String(value);
  } catch {
    json = String(value);
  }
  return json.length > MAX_VALUE_LENGTH ? `${json.slice(0, MAX_VALUE_LENGTH)}…` : json;
}

// ---------------------------------------------------------------------------
// DiffChangeRow
// ---------------------------------------------------------------------------

function DiffChangeRow({ change }: { readonly change: DiffChange }) {
  return (
    <div className={`rounded-md border px-2 py-1.5 font-mono text-xs ${TYPE_CONTAINER_CLASSES[change.type]}`}>
      <div className="flex items-start gap-2">
        <span className="shrink-0 font-bold">{TYPE_PREFIX[change.type]}</span>
        <span className="min-w-0 flex-1 break-all">
          <span className="font-semibold">{formatPath(change.path)}</span>
          {change.type === "ADDED" && <> = {formatDiffValue(change.newValue)}</>}
          {change.type === "REMOVED" && <> = {formatDiffValue(change.oldValue)}</>}
          {change.type === "CHANGED" && (
            <>
              : {formatDiffValue(change.oldValue)} → {formatDiffValue(change.newValue)}
            </>
          )}
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ContextDiffView
// ---------------------------------------------------------------------------

interface ContextDiffViewProps {
  /** `null` represents the first snapshot — nothing to diff against. */
  readonly diff: ContextDiff | null;
}

export function ContextDiffView({ diff }: ContextDiffViewProps) {
  if (diff === null || diff.changes.length === 0) {
    return (
      <p className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
        {diff === null ? "Initial context — nothing to compare." : "No changes from the previous snapshot."}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      {diff.changes.map((change, index) => (
        <DiffChangeRow key={`${change.type}-${formatPath(change.path)}-${index}`} change={change} />
      ))}
    </div>
  );
}

export default ContextDiffView;