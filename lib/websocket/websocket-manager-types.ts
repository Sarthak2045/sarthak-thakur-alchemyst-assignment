/**
 * websocket-manager-types.ts
 *
 * Supporting types for WebSocketManager. Kept separate from
 * websocket-manager.ts so consumers (stores, hooks, tests) can import
 * just the type surface without pulling in the implementation.
 */

/**
 * Lifecycle state of the managed WebSocket connection.
 *
 * - "disconnected": no socket, no reconnect attempts in progress.
 *   Either never connected, or `disconnect()`/`cleanup()` was called.
 * - "connecting": the very first connection attempt is in flight.
 * - "connected": the socket is open and fully operational (or, for a
 *   first-time connection, has just opened with nothing to resume).
 * - "reconnecting": the socket was lost after a successful connection
 *   (or a connection attempt failed) and a reconnect is scheduled or
 *   in flight.
 * - "resuming": the socket has just reopened after a previous
 *   connection, and the RESUME handshake message is being sent before
 *   the connection is considered fully "connected" again.
 */
export type ConnectionState =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "resuming";

/**
 * Categorizes the kind of failure being reported via `onError`, so
 * callers can decide how to surface it (toast, log, retry, etc.)
 * without parsing the message string.
 */
export type WebSocketManagerErrorType =
  | "connection_error"
  | "parse_error"
  | "protocol_error"
  | "send_error";

/**
 * Error shape passed to `WebSocketManagerCallbacks.onError`.
 *
 * `cause` is `unknown` (never `any`) because it may wrap a caught
 * exception, a DOM `Event`, or simply be absent.
 */
export interface WebSocketManagerError {
  readonly type: WebSocketManagerErrorType;
  readonly message: string;
  readonly cause?: unknown;
}

/**
 * Callback hooks supplied by the consumer (typically a thin adapter
 * into a Zustand store). All three are required and synchronous —
 * WebSocketManager never awaits them.
 */
export interface WebSocketManagerCallbacks {
  /** Invoked whenever the connection lifecycle state changes. */
  readonly onConnectionStateChange: (state: ConnectionState) => void;

  /**
   * Invoked once per event that the OrderingBuffer has determined is
   * safe to emit — i.e. in strict ascending `seq` order, with no
   * duplicates and no gaps.
   */
  readonly onEvent: (event: import("./protocol").ServerToClientMessage) => void;

  /** Invoked for any recoverable error (parse failures, send failures, etc). */
  readonly onError: (error: WebSocketManagerError) => void;
}

/**
 * Optional configuration for WebSocketManager.
 *
 * `reconnectDelaysMs` is exposed primarily so tests can swap in tiny
 * delays instead of waiting up to 10 seconds for real timers.
 */
export interface WebSocketManagerOptions {
  /** WebSocket endpoint. Defaults to the Alchemyst AI dev server. */
  readonly url?: string;

  /**
   * Ordered list of reconnect delays (ms), indexed by attempt number
   * (0-based). The last entry is reused for all further attempts —
   * i.e. it acts as the backoff ceiling.
   *
   * Defaults to: 500, 1000, 2000, 4000, 8000, 10000 (ceiling).
   */
  readonly reconnectDelaysMs?: readonly number[];
}