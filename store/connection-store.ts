/**
 * connection-store.ts
 *
 * Zustand store mirroring the connection-level state owned by
 * WebSocketManager. This store is intentionally "dumb": it holds no
 * logic of its own and never talks to the socket directly. Instead,
 * the adapter wiring `WebSocketManagerCallbacks` to this app (e.g. in
 * `lib/ws/client.ts`) calls these actions in response to
 * WebSocketManager's callbacks:
 *
 * - `onConnectionStateChange(state)` -> `setConnectionState(state)`
 * - after draining ready events / calling `orderingBuffer.markProcessed`
 *   -> `setLastProcessedSeq(orderingBuffer.getHighestProcessedSeq())`
 * - on each scheduled reconnect -> `incrementReconnectAttempts()`
 * - on `handleOpen` (successful (re)connection) -> `resetReconnectAttempts()`
 * - on starting a brand-new session (after `session expired` /
 *   `OrderingBuffer.reset()`) -> `reset()`
 *
 * Keeping this store free of WebSocket/transport logic means it can be
 * unit-tested trivially and used by UI components (ConnectionStatusBar,
 * ChaosIndicator, etc.) without pulling in any socket machinery.
 */

import { create } from "zustand";
import type { ConnectionState } from "@/lib/websocket/websocket-manager-types";

// ---------------------------------------------------------------------------
// State shape
// ---------------------------------------------------------------------------

/**
 * Raw state fields persisted by this store.
 *
 * `isConnected` and `isReconnecting` are derived from `connectionState`
 * but stored as plain fields (rather than computed in selectors) so
 * that:
 * - they are kept perfectly in sync with `connectionState` by a single
 *   piece of logic (`deriveFlags`, used only inside `setConnectionState`
 *   and `reset`), and
 * - consumers can select them directly without re-deriving on every
 *   render.
 */
export interface ConnectionStoreState {
  /** Current WebSocket lifecycle state, as reported by WebSocketManager. */
  readonly connectionState: ConnectionState;

  /**
   * Highest event `seq` the OrderingBuffer has confirmed fully
   * processed. This is the value sent as `RESUME.last_seq` on
   * reconnect, and is surfaced here primarily for the trace
   * timeline / debugging UI.
   */
  readonly lastProcessedSeq: number;

  /**
   * Number of reconnect attempts made since the last successful
   * connection (or since `reset()`). Surfaced for UI feedback (e.g.
   * "Reconnecting... (attempt 3)") and for chaos-mode debugging.
   */
  readonly reconnectAttempts: number;

  /**
   * Derived from `connectionState`: `true` only when
   * `connectionState === "connected"`.
   */
  readonly isConnected: boolean;

  /**
   * Derived from `connectionState`: `true` when the connection is in
   * any reconnect-related transient state — i.e. `"reconnecting"` (
   * waiting for / attempting the next connection) or `"resuming"` (
   * socket reopened, RESUME handshake in flight).
   */
  readonly isReconnecting: boolean;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export interface ConnectionStoreActions {
  /**
   * Update `connectionState` and recompute the derived `isConnected` /
   * `isReconnecting` flags to match. This is the single entry point
   * for connection-state changes — call it directly from
   * `WebSocketManagerCallbacks.onConnectionStateChange`.
   */
  readonly setConnectionState: (state: ConnectionState) => void;

  /**
   * Update the resume watermark (`lastProcessedSeq`).
   *
   * Intended to be called with `OrderingBuffer.getHighestProcessedSeq()`
   * after draining ready events. Monotonic by design: a value lower
   * than the current `lastProcessedSeq` is ignored, since the resume
   * watermark must never move backwards (doing so could cause the
   * server to replay events the client has already applied).
   */
  readonly setLastProcessedSeq: (seq: number) => void;

  /**
   * Increment `reconnectAttempts` by 1. Call this each time
   * WebSocketManager schedules a reconnect attempt.
   */
  readonly incrementReconnectAttempts: () => void;

  /**
   * Reset `reconnectAttempts` back to 0. Call this on a successful
   * (re)connection (i.e. when `onConnectionStateChange` first reports
   * `"connected"` after a drop).
   */
  readonly resetReconnectAttempts: () => void;

  /**
   * Reset the entire store back to its initial state — connection
   * state `"disconnected"`, `lastProcessedSeq` and `reconnectAttempts`
   * both `0`, and the derived flags accordingly `false`.
   *
   * Use this only when starting a genuinely new session (e.g. the
   * server reported the previous session/resume token has expired and
   * `OrderingBuffer.reset()` was called) — NOT on an ordinary
   * reconnect, where `lastProcessedSeq` must be preserved so RESUME
   * can replay correctly.
   */
  readonly reset: () => void;
}

/** Full store type: state fields plus actions. */
export type ConnectionStore = ConnectionStoreState & ConnectionStoreActions;

// ---------------------------------------------------------------------------
// Derived-flag helper
// ---------------------------------------------------------------------------

/**
 * Compute `isConnected` / `isReconnecting` from a `ConnectionState`.
 * Centralized here so `setConnectionState` and `reset` can never drift
 * out of sync with each other.
 */
function deriveFlags(
  connectionState: ConnectionState
): Pick<ConnectionStoreState, "isConnected" | "isReconnecting"> {
  return {
    isConnected: connectionState === "connected",
    isReconnecting:
      connectionState === "reconnecting" || connectionState === "resuming",
  };
}

// ---------------------------------------------------------------------------
// Initial state
// ---------------------------------------------------------------------------

const initialConnectionState: ConnectionState = "disconnected";

const initialState: ConnectionStoreState = {
  connectionState: initialConnectionState,
  lastProcessedSeq: 0,
  reconnectAttempts: 0,
  ...deriveFlags(initialConnectionState),
};

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useConnectionStore = create<ConnectionStore>((set) => ({
  ...initialState,

  setConnectionState: (state: ConnectionState): void => {
    set({
      connectionState: state,
      ...deriveFlags(state),
    });
  },

  setLastProcessedSeq: (seq: number): void => {
    set((current) => {
      // Monotonic: never move the resume watermark backwards. A
      // smaller incoming value would typically only occur from a
      // stale/duplicate callback invocation and must not regress the
      // value sent in a future RESUME.
      if (seq <= current.lastProcessedSeq) {
        return current;
      }
      return { lastProcessedSeq: seq };
    });
  },

  incrementReconnectAttempts: (): void => {
    set((current) => ({
      reconnectAttempts: current.reconnectAttempts + 1,
    }));
  },

  resetReconnectAttempts: (): void => {
    set({ reconnectAttempts: 0 });
  },

  reset: (): void => {
    set({ ...initialState });
  },
}));

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

/**
 * Fully typed selectors for use with `useConnectionStore(selector)`.
 * Prefer these over inline lambdas so components subscribe to the
 * narrowest possible slice of state and re-render only when that slice
 * changes.
 *
 * @example
 * const connectionState = useConnectionStore(connectionStoreSelectors.connectionState);
 */
export const connectionStoreSelectors = {
  connectionState: (state: ConnectionStore): ConnectionState =>
    state.connectionState,

  lastProcessedSeq: (state: ConnectionStore): number =>
    state.lastProcessedSeq,

  reconnectAttempts: (state: ConnectionStore): number =>
    state.reconnectAttempts,

  isConnected: (state: ConnectionStore): boolean => state.isConnected,

  isReconnecting: (state: ConnectionStore): boolean => state.isReconnecting,
} as const;