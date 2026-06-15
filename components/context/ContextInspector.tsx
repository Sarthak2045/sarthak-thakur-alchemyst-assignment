"use client";

import {
  useContextStore,
  contextStoreSelectors,
  type ContextSnapshot,
} from "@/store/context-store";
import { JsonTree } from "./JsonTree";
import { ContextDiffView } from "./ContextDiffView";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatTime(epochMs: number): string {
  try {
    return new Date(epochMs).toLocaleTimeString();
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------------
// Snapshot history item
// ---------------------------------------------------------------------------

interface SnapshotHistoryItemProps {
  readonly snapshot: ContextSnapshot;
  readonly isSelected: boolean;
  readonly isCurrent: boolean;
  readonly onSelect: () => void;
}

function SnapshotHistoryItem({ snapshot, isSelected, isCurrent, onSelect }: SnapshotHistoryItemProps) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      className={
        isSelected
          ? "flex w-full shrink-0 flex-col items-start gap-0.5 rounded-lg border border-blue-400 bg-blue-50 px-2.5 py-1.5 text-left text-xs transition-colors dark:border-blue-500/60 dark:bg-blue-950/30 sm:w-auto sm:min-w-[160px]"
          : "flex w-full shrink-0 flex-col items-start gap-0.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-left text-xs transition-colors hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-950/40 dark:hover:border-zinc-700 sm:w-auto sm:min-w-[160px]"
      }
    >
      <span className="flex w-full items-center justify-between gap-2 font-mono">
        <span className="truncate text-zinc-700 dark:text-zinc-200">{snapshot.context_id}</span>
        {isCurrent && (
          <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400">
            Latest
          </span>
        )}
      </span>
      <span className="text-zinc-400 dark:text-zinc-500">
        seq {snapshot.seq} · {formatTime(snapshot.timestamp)}
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// ContextInspector
// ---------------------------------------------------------------------------

export function ContextInspector() {
  const current = useContextStore(contextStoreSelectors.currentSnapshot);
  const selected = useContextStore(contextStoreSelectors.selectedSnapshot);
  const snapshotHistory = useContextStore(contextStoreSelectors.snapshotHistory);
  const snapshotCount = useContextStore(contextStoreSelectors.snapshotCount);
  const selectSnapshot = useContextStore((state) => state.selectSnapshot);

  if (snapshotCount === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-zinc-500 dark:text-zinc-400">
        <p className="text-sm font-medium text-zinc-700 dark:text-zinc-200">No context snapshots yet</p>
        <p className="text-xs">Snapshots will appear here as the agent updates its context window.</p>
      </div>
    );
  }

  // snapshotHistory is a Record<string, ContextSnapshot> keyed by
  // context_id — convert to an ordered array for display, oldest first.
  const history = Object.values(snapshotHistory).sort((a, b) => a.seq - b.seq);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-zinc-200 px-3 py-2 dark:border-zinc-800">
        <h2 className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">Context Inspector</h2>
        <span className="text-xs text-zinc-400 dark:text-zinc-500">
          {snapshotCount} snapshot{snapshotCount === 1 ? "" : "s"}
        </span>
      </header>

      {/* History */}
      <div className="flex max-h-40 gap-1.5 overflow-x-auto overflow-y-auto border-b border-zinc-200 p-2 dark:border-zinc-800 sm:flex-col sm:overflow-x-hidden">
        {history.map((snapshot) => (
          <SnapshotHistoryItem
            key={snapshot.context_id}
            snapshot={snapshot}
            isSelected={selected?.context_id === snapshot.context_id}
            isCurrent={current?.context_id === snapshot.context_id}
            onSelect={() => selectSnapshot(snapshot.context_id)}
          />
        ))}
      </div>

      {/* Detail */}
      <div className="flex-1 overflow-y-auto p-3">
        {selected !== null && (
  <>
    <section className="mb-4">
      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        {selected.diffFromPrevious === null
          ? "Initial context"
          : "Diff from previous"}
      </h3>

      {selected.diffFromPrevious !== null && (
        <ContextDiffView diff={selected.diffFromPrevious} />
      )}
    </section>

    <section>
      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        Snapshot data
      </h3>

      <div className="rounded-lg border border-zinc-200 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-950/40">
        <JsonTree data={selected.data} />
      </div>
    </section>
  </>
)}
      </div>
    </div>
  );
}

export default ContextInspector;