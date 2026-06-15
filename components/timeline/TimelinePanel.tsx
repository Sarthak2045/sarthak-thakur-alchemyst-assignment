"use client";

import { useMemo } from "react";

import {
  useTimelineStore,
  timelineStoreSelectors,
} from "@/store/timeline-store";
import type { ServerToClientMessageType } from "@/types/protocol";
import { getEventSummary, TimelineEventRow } from "./TimelineEventRow";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const EVENT_TYPES: readonly ServerToClientMessageType[] = [
  "TOKEN",
  "TOOL_CALL",
  "TOOL_RESULT",
  "CONTEXT_SNAPSHOT",
  "PING",
  "STREAM_END",
  "ERROR",
];

const ACTIVE_CHIP_CLASSES =
  "rounded-full border border-blue-400 bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-700 transition-colors dark:border-blue-500/60 dark:bg-blue-950/30 dark:text-blue-400";

const INACTIVE_CHIP_CLASSES =
  "rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-500 transition-colors hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-950/40 dark:text-zinc-400 dark:hover:border-zinc-700";

function formatTime(epochMs: number): string {
  try {
    return new Date(epochMs).toLocaleTimeString();
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------------
// TimelinePanel
// ---------------------------------------------------------------------------

export function TimelinePanel() {
  const events = useTimelineStore((state) => state.events);

const eventCount = useTimelineStore(timelineStoreSelectors.eventCount);
const latestEvent = useTimelineStore(timelineStoreSelectors.latestEvent);

const searchQuery = useTimelineStore((state) => state.searchQuery);
const eventFilter = useTimelineStore((state) => state.eventFilter);

const filteredEvents = useMemo(() => {
  let result = events;

  if (eventFilter !== null) {
    result = result.filter((entry) =>
      eventFilter.has(entry.event.type)
    );
  }

  const query = searchQuery.trim().toLowerCase();

  if (query.length > 0) {
    result = result.filter((entry) =>
      getEventSummary(entry.event)
        .toLowerCase()
        .includes(query)
    );
  }

  return result;
}, [events, searchQuery, eventFilter]);


  const setSearchQuery = useTimelineStore((state) => state.setSearchQuery);
  const setEventFilter = useTimelineStore((state) => state.setEventFilter);
  const clearEvents = useTimelineStore((state) => state.clearEvents);

  const isTypeActive = (type: ServerToClientMessageType): boolean =>
    eventFilter === null || eventFilter.has(type);

  const toggleType = (type: ServerToClientMessageType): void => {
    const next = new Set<ServerToClientMessageType>(eventFilter ?? EVENT_TYPES);
    if (next.has(type)) {
      next.delete(type);
    } else {
      next.add(type);
    }

    if (next.size === EVENT_TYPES.length) {
      setEventFilter(null);
    } else {
      setEventFilter(Array.from(next));
    }
  };

  const isFiltered = eventFilter !== null || searchQuery.trim().length > 0;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header */}
      <header className="flex flex-col gap-2 border-b border-zinc-200 p-3 dark:border-zinc-800">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">Timeline</h2>
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-400 dark:text-zinc-500">
              {isFiltered ? `${filteredEvents.length} of ${eventCount}` : `${eventCount}`} event
              {eventCount === 1 ? "" : "s"}
            </span>
            <button
              type="button"
              onClick={clearEvents}
              disabled={eventCount === 0}
              className="rounded-md border border-zinc-200 px-2 py-0.5 text-[11px] font-medium text-zinc-500 transition-colors hover:border-zinc-300 hover:text-zinc-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-200"
            >
              Clear
            </button>
          </div>
        </div>

        {/* Latest event */}
        <div className="truncate text-xs text-zinc-500 dark:text-zinc-400">
          {latestEvent === undefined ? (
            "No events yet"
          ) : (
            <>
              <span className="font-medium text-zinc-600 dark:text-zinc-300">Latest:</span>{" "}
              {latestEvent.event.type} · #{latestEvent.event.seq} · {getEventSummary(latestEvent.event)} ·{" "}
              {formatTime(latestEvent.receivedAt)}
            </>
          )}
        </div>

        {/* Search */}
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Search events…"
          aria-label="Search timeline events"
          className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500"
        />

        {/* Type filter chips */}
        <div className="flex flex-wrap gap-1.5">
          {EVENT_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => toggleType(type)}
              aria-pressed={isTypeActive(type)}
              className={isTypeActive(type) ? ACTIVE_CHIP_CLASSES : INACTIVE_CHIP_CLASSES}
            >
              {type}
            </button>
          ))}
        </div>
      </header>

      {/* Event list */}
      <div className="flex-1 overflow-y-auto">
        {filteredEvents.length === 0 ? (
          <div className="flex h-full items-center justify-center p-6 text-center text-sm text-zinc-400 dark:text-zinc-500">
            {eventCount === 0 ? "No events yet" : "No events match your search or filters"}
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {filteredEvents.map((entry) => (
              <TimelineEventRow key={entry.id} entry={entry} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default TimelinePanel;