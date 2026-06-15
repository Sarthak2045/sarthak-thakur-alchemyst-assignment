/**
 * timeline-store.ts
 *
 * Zustand store backing the trace timeline UI: an append-only,
 * chronological record of every `ServerToClientMessage` the client has
 * processed (TOKEN, TOOL_CALL, TOOL_RESULT, CONTEXT_SNAPSHOT, PING,
 * STREAM_END, ERROR).
 *
 * Like `chat-store.ts`, this store must only ever receive events that
 * have already passed through `OrderingBuffer.getReadyEvents()` — it
 * assumes `seq` is strictly increasing across calls to `addEvent` and
 * uses that assumption both as a defensive duplicate guard and as the
 * basis for each entry's stable `id`.
 *
 * Unlike `chat-store.ts`, this store does NOT interpret event content
 * for application logic — it is purely a record of "what happened, in
 * what order, when did the client see it", plus search/filter UI state
 * for browsing that record.
 */

import { create } from "zustand";
import {
  assertUnreachable,
  type ContextSnapshotMessage,
  type ErrorMessage,
  type PingMessage,
  type ServerToClientMessage,
  type ServerToClientMessageType,
  type StreamEndMessage,
  type TokenMessage,
  type ToolCallMessage,
  type ToolResultMessage,
} from "@/types/protocol";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * A single entry in the trace timeline: a protocol event plus the
 * client-local time it was recorded.
 *
 * Generic over the specific `ServerToClientMessage` variant so that
 * type-narrowing selectors (see `eventsByType`) can return entries with
 * `event` narrowed to e.g. `TokenMessage`, not the full union.
 */
export interface TimelineEntry<
  TEvent extends ServerToClientMessage = ServerToClientMessage,
> {
  /**
   * Stable identifier for React keys etc. Derived from `event.seq`
   * (stringified), since `seq` is globally unique and strictly
   * increasing for a given session.
   */
  readonly id: string;
  readonly event: TEvent;
  /** Client-local time this event was recorded (epoch ms). */
  readonly receivedAt: number;
}

/**
 * Maps each `ServerToClientMessage` discriminant to its concrete
 * message type. Used to give `eventsByType` a precisely-typed return
 * value (e.g. `eventsByType("TOKEN")` returns `TimelineEntry<TokenMessage>[]`).
 */
interface ServerToClientMessageByType {
  TOKEN: TokenMessage;
  TOOL_CALL: ToolCallMessage;
  TOOL_RESULT: ToolResultMessage;
  CONTEXT_SNAPSHOT: ContextSnapshotMessage;
  PING: PingMessage;
  STREAM_END: StreamEndMessage;
  ERROR: ErrorMessage;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * Maximum number of timeline entries retained.
 *
 * The timeline is "every protocol event", which over a long session
 * (especially with chaos-mode PING/heartbeat traffic and high-frequency
 * TOKEN streams) can grow without bound. To keep the UI responsive and
 * memory bounded, once this cap is exceeded the OLDEST entries are
 * dropped (sliding window) — the timeline always shows the most recent
 * `MAX_TIMELINE_EVENTS` events.
 *
 * This only affects the in-memory trace view; it has no effect on
 * `OrderingBuffer`/RESUME, which track `seq` independently of this
 * store.
 */
export const MAX_TIMELINE_EVENTS = 5000;

// ---------------------------------------------------------------------------
// State shape
// ---------------------------------------------------------------------------

export interface TimelineStoreState {
  /**
   * Every recorded event, oldest first. Bounded to
   * `MAX_TIMELINE_EVENTS` entries (see above).
   */
  readonly events: readonly TimelineEntry[];

  /**
   * Free-text search query for `filteredEvents`. Matched
   * case-insensitively against a per-event-type summary of the event's
   * content (see `getSearchableText`). An empty string matches
   * everything.
   */
  readonly searchQuery: string;

  /**
   * When non-null, `filteredEvents` includes only entries whose
   * `event.type` is in this set. `null` (the default) means "no type
   * filter — show all types".
   */
  readonly eventFilter: ReadonlySet<ServerToClientMessageType> | null;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export interface TimelineStoreActions {
  /**
   * Record a new protocol event at the end of the timeline.
   *
   * Defensive ordering guard: if `event.seq` is not strictly greater
   * than the most recently recorded event's `seq`, the event is
   * dropped as a duplicate/out-of-order entry. Under normal operation
   * this should never trigger, since `OrderingBuffer` already
   * guarantees strictly increasing, gap-free delivery — this guard
   * exists purely as defense-in-depth so a bug elsewhere cannot corrupt
   * the timeline's ordering invariant.
   *
   * If adding this event would exceed `MAX_TIMELINE_EVENTS`, the oldest
   * entries are dropped to make room (sliding window).
   */
  readonly addEvent: (event: ServerToClientMessage) => void;

  /** Clear all recorded events. Search query and type filter are preserved. */
  readonly clearEvents: () => void;

  /** Update the free-text search query used by `filteredEvents`. */
  readonly setSearchQuery: (query: string) => void;

  /**
   * Set the set of event types `filteredEvents` should include.
   *
   * Passing `null` or an empty array clears the filter (all types are
   * shown). Passing a non-empty array restricts `filteredEvents` to
   * only those types.
   */
  readonly setEventFilter: (
    types: readonly ServerToClientMessageType[] | null
  ) => void;
}

/** Full store type: state plus actions. */
export type TimelineStore = TimelineStoreState & TimelineStoreActions;

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Produce a lowercase, human-searchable summary of an event's content,
 * used by `filteredEvents` for free-text search.
 *
 * Always includes the event's `type` and `seq` so a search for e.g.
 * "error" or "12" matches by those alone. The `switch` is exhaustive
 * (enforced via `assertUnreachable`) so adding a new
 * `ServerToClientMessage` variant to the protocol without updating this
 * function is a compile-time error.
 */
function getSearchableText(event: ServerToClientMessage): string {
  const common = `${event.type} ${event.seq}`;

  switch (event.type) {
    case "TOKEN":
      return `${common} ${event.stream_id} ${event.text}`;
    case "TOOL_CALL":
      return `${common} ${event.stream_id} ${event.call_id} ${event.tool_name} ${JSON.stringify(event.args)}`;
    case "TOOL_RESULT":
      return `${common} ${event.stream_id} ${event.call_id} ${JSON.stringify(event.result)}`;
    case "CONTEXT_SNAPSHOT":
      return `${common} ${event.context_id} ${JSON.stringify(event.data)}`;
    case "PING":
      return `${common} ${event.challenge}`;
    case "STREAM_END":
      return `${common} ${event.stream_id}`;
    case "ERROR":
      return `${common} ${event.code} ${event.message}`;
    default:
      return assertUnreachable(event);
  }
}

// ---------------------------------------------------------------------------
// Initial state
// ---------------------------------------------------------------------------

const initialState: TimelineStoreState = {
  events: [],
  searchQuery: "",
  eventFilter: null,
};

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useTimelineStore = create<TimelineStore>((set) => ({
  ...initialState,

  addEvent: (event: ServerToClientMessage): void => {
    set((state) => {
      const lastEntry = state.events[state.events.length - 1];

      // Defense-in-depth: OrderingBuffer already guarantees strictly
      // increasing seq, but never let an out-of-order or duplicate
      // event corrupt the timeline's chronological invariant.
      if (lastEntry !== undefined && event.seq <= lastEntry.event.seq) {
        return state;
      }

      const entry: TimelineEntry = {
        id: String(event.seq),
        event,
        receivedAt: Date.now(),
      };

      const events = [...state.events, entry];

      // Sliding window: drop oldest entries once over the cap.
      if (events.length > MAX_TIMELINE_EVENTS) {
        return { events: events.slice(events.length - MAX_TIMELINE_EVENTS) };
      }

      return { events };
    });
  },

  clearEvents: (): void => {
    set({ events: [] });
  },

  setSearchQuery: (query: string): void => {
    set({ searchQuery: query });
  },

  setEventFilter: (types: readonly ServerToClientMessageType[] | null): void => {
    if (types === null || types.length === 0) {
      set({ eventFilter: null });
      return;
    }
    set({ eventFilter: new Set(types) });
  },
}));

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

/**
 * Fully typed selectors for use with `useTimelineStore(selector)`.
 *
 * `eventsByType` and `eventCountByType` are factory selectors — call
 * them with a `ServerToClientMessageType` to get back a selector
 * function. Memoize the resulting selector (e.g. via `useMemo`) if used
 * inside a render to avoid creating a new function each render.
 *
 * @example
 * const filtered = useTimelineStore(timelineStoreSelectors.filteredEvents);
 * const tokenEvents = useTimelineStore(timelineStoreSelectors.eventsByType("TOKEN"));
 * // tokenEvents[0].event.text -- typed as `string`, no narrowing needed
 */
export const timelineStoreSelectors = {
  /**
   * All recorded events, oldest first, filtered by both `eventFilter`
   * (event type) and `searchQuery` (free-text, case-insensitive).
   *
   * Filtering order: type filter is applied first (cheap `Set` lookup),
   * then the search query (more expensive string matching) — so the
   * search only runs over the already-narrowed set of types.
   */
  filteredEvents: (state: TimelineStore): readonly TimelineEntry[] => {
    let result: readonly TimelineEntry[] = state.events;

    if (state.eventFilter !== null) {
      const filter = state.eventFilter;
      result = result.filter((entry) => filter.has(entry.event.type));
    }

    const query = state.searchQuery.trim().toLowerCase();
    if (query.length > 0) {
      result = result.filter((entry) =>
        getSearchableText(entry.event).toLowerCase().includes(query)
      );
    }

    return result;
  },

  /**
   * All recorded events of a single type, oldest first, narrowed to
   * that type's concrete message shape. Ignores `searchQuery` and
   * `eventFilter` — this is a direct lookup over the full, unfiltered
   * timeline.
   */
  eventsByType:
    <TType extends ServerToClientMessageType>(type: TType) =>
    (
      state: TimelineStore
    ): readonly TimelineEntry<ServerToClientMessageByType[TType]>[] =>
      state.events.filter(
        (entry): entry is TimelineEntry<ServerToClientMessageByType[TType]> =>
          entry.event.type === type
      ),

  /** Total number of recorded events (unfiltered). */
  eventCount: (state: TimelineStore): number => state.events.length,

  /**
   * The most recently recorded event, or `undefined` if the timeline is
   * empty. Ignores `searchQuery`/`eventFilter` — always the true latest
   * event.
   */
  latestEvent: (state: TimelineStore): TimelineEntry | undefined =>
    state.events[state.events.length - 1],
} as const;