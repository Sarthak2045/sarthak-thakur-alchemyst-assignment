/**
 * websocket-manager.ts
 *
 * Owns the single WebSocket connection to the Alchemyst AI server and is
 * the ONLY module in the client that touches the raw socket. Every other
 * module (Zustand stores, hooks, components) interacts with the
 * connection exclusively through this class's public API and callbacks.
 *
 * Responsibilities:
 * - Connection lifecycle: connect / disconnect / cleanup, with a clear
 *   `ConnectionState` exposed to the rest of the app.
 * - Reconnection with exponential backoff after unexpected drops.
 * - RESUME handshake: on every reconnect (not the first connect), sends
 *   a RESUME message as the very first outgoing message, using
 *   `OrderingBuffer.getHighestProcessedSeq()` as `last_seq`.
 * - Heartbeat: replies to server PING with PONG, echoing the challenge
 *   exactly (and safely, even if the PING is malformed).
 * - Ordering: every inbound ServerToClientMessage is pushed through the
 *   provided OrderingBuffer, and only events it deems "ready" are ever
 *   surfaced via `onEvent`.
 * - Tool calls: automatically TOOL_ACKs every TOOL_CALL.
 *
 * Explicitly NOT this module's job:
 * - Interpreting message *content* (chat text, tool results, context
 *   diffs) — that's for the stores/reducers that consume `onEvent`.
 * - Persisting session/resume tokens across page reloads — that's
 *   `connectionStore`'s job (this class is recreated per session).
 */

import type { OrderingBuffer } from "./ordering-buffer";
import {
  isPingMessage,
  isServerToClientMessage,
  isToolCallMessage,
  type ClientToServerMessage,
  type PingMessage,
  type WebSocketMessage,
} from "./protocol";
import type {
  ConnectionState,
  WebSocketManagerCallbacks,
  WebSocketManagerOptions,
} from "./websocket-manager-types";

/** Default endpoint for the Alchemyst AI WebSocket server. */
const DEFAULT_WS_URL = "ws://localhost:4747/ws";

/**
 * Default exponential backoff schedule, in milliseconds, indexed by
 * (0-based) reconnect attempt number. The final value (10000ms) is the
 * ceiling: attempt 5 and every attempt thereafter waits 10 seconds.
 *
 * attempt 0 -> 500ms
 * attempt 1 -> 1000ms
 * attempt 2 -> 2000ms
 * attempt 3 -> 4000ms
 * attempt 4 -> 8000ms
 * attempt 5+ -> 10000ms
 */
const DEFAULT_RECONNECT_DELAYS_MS: readonly number[] = [
  500, 1000, 2000, 4000, 8000, 10000,
];

/**
 * Contractual deadline for acknowledging a TOOL_CALL, per the protocol
 * spec. The implementation below acknowledges essentially immediately
 * (via a zero-delay timer, so it is cancelable during cleanup) — this
 * constant documents the upper bound the implementation must respect,
 * and exists as a single tunable knob if that immediacy ever needs to
 * change (e.g. to batch acks).
 */
const TOOL_ACK_DEADLINE_MS = 2000;

/** Zero-delay timer used to schedule (cancelable) TOOL_ACKs. */
const TOOL_ACK_SEND_DELAY_MS = 0;

/**
 * Runtime check that an unknown value parsed from JSON at least has the
 * shape `{ type: string }`. This is the minimum needed before we can
 * narrow further with the protocol's discriminated-union type guards,
 * which only inspect `.type`.
 *
 * Anything that fails this check is not a valid protocol message at
 * all (e.g. `null`, an array, a bare string, or an object with a
 * missing/non-string `type`) and is reported as a protocol error
 * without crashing.
 */
function hasMessageTypeField(value: unknown): value is { type: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { type?: unknown }).type === "string"
  );
}

export class WebSocketManager {
  private readonly url: string;
  private readonly orderingBuffer: OrderingBuffer;
  private readonly callbacks: WebSocketManagerCallbacks;
  private readonly reconnectDelaysMs: readonly number[];

  /** The live socket, or `null` when disconnected/between attempts. */
  private socket: WebSocket | null = null;

  /** Current lifecycle state, mirrored to the caller via callbacks. */
  private state: ConnectionState = "disconnected";

  /** Number of consecutive failed/dropped connections since last success. */
  private reconnectAttempts = 0;

  /** Handle for the pending reconnect timer, if any. */
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * True once the socket has successfully opened at least once. Used to
   * decide whether a newly-opened socket should send RESUME first
   * ("reconnect") or skip straight to "connected" (first-ever connect).
   */
  private hasConnectedBefore = false;

  /**
   * True when `disconnect()` or `cleanup()` initiated the current
   * closure — suppresses the automatic reconnect that would otherwise
   * follow a `close` event.
   */
  private intentionalDisconnect = false;

  /**
   * True once `cleanup()` has been called. After this, the manager is
   * permanently inert: `connect()` becomes a no-op (reported via
   * `onError`) and no timers will ever be (re)scheduled.
   */
  private isDestroyed = false;

  /**
   * Pending TOOL_ACK send timers, keyed by `call_id`, so they can be
   * cancelled on `disconnect()`/`cleanup()` to avoid sending acks for
   * tool calls from a connection that no longer exists, and so no
   * timer outlives the manager (memory safety).
   */
  private readonly pendingToolAcks = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();

  public constructor(
    orderingBuffer: OrderingBuffer,
    callbacks: WebSocketManagerCallbacks,
    options: WebSocketManagerOptions = {}
  ) {
    this.orderingBuffer = orderingBuffer;
    this.callbacks = callbacks;
    this.url = options.url ?? DEFAULT_WS_URL;
    this.reconnectDelaysMs =
      options.reconnectDelaysMs ?? DEFAULT_RECONNECT_DELAYS_MS;

    if (this.reconnectDelaysMs.length === 0) {
      // Defensive: an empty schedule would make getReconnectDelay()
      // index undefined. Fall back to the documented defaults rather
      // than risk a runtime error deep in a reconnect path.
      this.reconnectDelaysMs = DEFAULT_RECONNECT_DELAYS_MS;
    }
  }

  // ---------------------------------------------------------------------
  // Public API: connection management
  // ---------------------------------------------------------------------

  /**
   * Open the WebSocket connection.
   *
   * Idempotent: calling this while already `connecting` or `connected`
   * is a no-op. Calling it after `disconnect()` re-arms the manager
   * (clears the intentional-disconnect flag) and attempts a fresh
   * connection. Calling it after `cleanup()` is a permanent no-op,
   * reported via `onError`.
   *
   * If the manager has connected successfully before, the resulting
   * connection is treated as a *reconnect*: once open, it will send
   * RESUME as its first message (see `handleOpen`).
   */
  public connect(): void {
    if (this.isDestroyed) {
      this.callbacks.onError({
        type: "connection_error",
        message: "connect() called after cleanup(); manager is destroyed",
      });
      return;
    }

    if (this.socket !== null) {
      const { readyState } = this.socket;
      if (readyState === WebSocket.OPEN || readyState === WebSocket.CONNECTING) {
        // Already connecting or connected — nothing to do.
        return;
      }
    }

    this.intentionalDisconnect = false;
    this.clearReconnectTimer();

    // First-ever attempt -> "connecting". Any attempt after a previous
    // successful connection (whether triggered by the auto-reconnect
    // loop or a manual connect() call) -> "reconnecting" until the
    // socket opens.
    this.setState(this.hasConnectedBefore ? "reconnecting" : "connecting");

    this.openSocket();
  }

  /**
   * Close the connection deliberately and do NOT attempt to reconnect.
   *
   * The manager remains usable afterwards: a subsequent `connect()`
   * call will open a fresh connection (and, since `hasConnectedBefore`
   * is preserved, will treat it as a reconnect and send RESUME).
   */
  public disconnect(): void {
    this.intentionalDisconnect = true;
    this.clearReconnectTimer();
    this.clearPendingToolAcks();
    this.teardownSocket();
    this.setState("disconnected");
  }

  /**
   * Permanently tear down the manager: closes the socket, cancels every
   * pending timer (reconnect + tool acks), and marks the manager as
   * destroyed so it can be safely garbage-collected and can never
   * reconnect or fire further callbacks.
   *
   * Call this from the owning hook/component's unmount/teardown path.
   */
  public cleanup(): void {
    this.isDestroyed = true;
    this.intentionalDisconnect = true;
    this.clearReconnectTimer();
    this.clearPendingToolAcks();
    this.teardownSocket();
    this.setState("disconnected");
  }

  /** Returns the current connection lifecycle state. */
  public getState(): ConnectionState {
    return this.state;
  }

  /**
   * Send a client -> server message.
   *
   * Exposed publicly so the UI layer can send `USER_MESSAGE`. RESUME,
   * PONG, and TOOL_ACK are sent internally by this class as part of the
   * heartbeat/resume/tool-ack protocols and do not need to be (and
   * generally should not be) sent by callers directly.
   *
   * If the socket is not currently open, the message is dropped and
   * reported via `onError("send_error")` — this class does not queue
   * messages for later delivery, since the only client -> server
   * messages in this protocol (USER_MESSAGE, PONG, RESUME, TOOL_ACK)
   * are either re-derivable or time-sensitive, and silently queuing
   * a stale TOOL_ACK or PONG across a reconnect would be incorrect.
   */
  public send(message: ClientToServerMessage): void {
    if (this.socket === null || this.socket.readyState !== WebSocket.OPEN) {
      this.callbacks.onError({
        type: "send_error",
        message: `Cannot send "${message.type}": socket is not open`,
      });
      return;
    }

    try {
      this.socket.send(JSON.stringify(message));
    } catch (cause) {
      this.callbacks.onError({
        type: "send_error",
        message: `Failed to send "${message.type}"`,
        cause,
      });
    }
  }

  // ---------------------------------------------------------------------
  // Socket lifecycle (internal)
  // ---------------------------------------------------------------------

  /**
   * Create the underlying WebSocket and wire up its event handlers.
   * Any synchronous error thrown by the `WebSocket` constructor (e.g.
   * an invalid URL) is treated the same as a failed connection attempt
   * and feeds into the reconnect/backoff path.
   */
  private openSocket(): void {
    try {
      const socket = new WebSocket(this.url);
      this.socket = socket;

      socket.onopen = (): void => this.handleOpen();
      socket.onmessage = (event: MessageEvent): void =>
        this.handleMessage(event);
      socket.onerror = (): void => this.handleSocketError();
      socket.onclose = (): void => this.handleClose();
    } catch (cause) {
      this.callbacks.onError({
        type: "connection_error",
        message: "Failed to construct WebSocket",
        cause,
      });
      this.socket = null;
      this.scheduleReconnect();
    }
  }

  /**
   * Called when the socket successfully opens.
   *
   * - Resets the reconnect attempt counter (we're connected again).
   * - If this is NOT the first-ever successful connection, sends
   *   RESUME as the first message on the new connection, using the
   *   highest `seq` the OrderingBuffer has confirmed processed.
   * - Transitions to "connected".
   */
  private handleOpen(): void {
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;

    if (this.hasConnectedBefore) {
      this.setState("resuming");

      const lastSeq = this.orderingBuffer.getHighestProcessedSeq();
      this.send({ type: "RESUME", last_seq: lastSeq });
    }

    this.hasConnectedBefore = true;
    this.setState("connected");
  }

  /**
   * Called when the socket closes, for any reason (clean close, error,
   * or network drop).
   *
   * If the closure was intentional (`disconnect()`/`cleanup()` was
   * called) or the manager has been destroyed, settle into
   * "disconnected" and stop. Otherwise this is an unexpected drop:
   * transition to "reconnecting" and schedule the next attempt with
   * exponential backoff.
   */
  private handleClose(): void {
    // The socket object itself is now closed/closing; drop our
    // reference so `connect()`/`send()` don't mistake it for live.
    this.detachSocketHandlers();
    this.socket = null;

    if (this.isDestroyed || this.intentionalDisconnect) {
      this.setState("disconnected");
      return;
    }

    this.setState("reconnecting");
    this.scheduleReconnect();
  }

  /**
   * Called on a socket-level error. The browser/runtime will follow
   * this with a `close` event, which drives the actual reconnect
   * decision in `handleClose` — this handler only reports the error.
   */
  private handleSocketError(): void {
    this.callbacks.onError({
      type: "connection_error",
      message: "WebSocket connection error",
    });
  }

  /**
   * Schedule the next reconnect attempt using the exponential backoff
   * schedule, then increment the attempt counter.
   *
   * Schedule (defaults): 500ms, 1000ms, 2000ms, 4000ms, 8000ms, then
   * 10000ms for every attempt thereafter.
   */
  private scheduleReconnect(): void {
    if (this.isDestroyed || this.intentionalDisconnect) {
      return;
    }

    this.clearReconnectTimer();

    const lastIndex = this.reconnectDelaysMs.length - 1;
    const index = Math.min(this.reconnectAttempts, lastIndex);
    // `index` is clamped to [0, lastIndex], and the array is guaranteed
    // non-empty (see constructor), so this is always a number.
    const delayMs = this.reconnectDelaysMs[index] as number;

    this.reconnectAttempts += 1;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delayMs);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  /**
   * Detach all event handlers from the current socket without closing
   * it. Used when we already know the socket is closing/closed (in
   * `handleClose`) so a late event from the old socket can never fire
   * into this manager again.
   */
  private detachSocketHandlers(): void {
    if (this.socket === null) {
      return;
    }
    this.socket.onopen = null;
    this.socket.onmessage = null;
    this.socket.onerror = null;
    this.socket.onclose = null;
  }

  /**
   * Detach handlers and, if the socket is open or still connecting,
   * close it. Used for deliberate teardown (`disconnect()`/`cleanup()`)
   * where — unlike `handleClose` — the socket may still be live and
   * needs to be actively closed.
   */
  private teardownSocket(): void {
    if (this.socket === null) {
      return;
    }

    const socket = this.socket;
    this.detachSocketHandlers();

    if (
      socket.readyState === WebSocket.OPEN ||
      socket.readyState === WebSocket.CONNECTING
    ) {
      socket.close();
    }

    this.socket = null;
  }

  // ---------------------------------------------------------------------
  // Incoming message handling
  // ---------------------------------------------------------------------

  /**
   * Parse and validate an incoming message, then route it through the
   * OrderingBuffer. Designed to never throw, regardless of how
   * malformed the payload is — at worst it reports a
   * `parse_error`/`protocol_error` via `onError` and drops the message.
   */
  private handleMessage(event: MessageEvent): void {
    if (typeof event.data !== "string") {
      this.callbacks.onError({
        type: "parse_error",
        message: "Received non-string WebSocket message data",
      });
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(event.data);
    } catch (cause) {
      this.callbacks.onError({
        type: "parse_error",
        message: "Failed to parse incoming message as JSON",
        cause,
      });
      return;
    }

    if (!hasMessageTypeField(parsed)) {
      this.callbacks.onError({
        type: "protocol_error",
        message: "Received message with no valid string `type` field",
      });
      return;
    }

    // `parsed` is now known to be `{ type: string } & object`. Narrow it
    // to the full protocol union via an `unknown` intermediate cast (no
    // `any`) so the discriminated-union type guards can run.
    const message = parsed as unknown as WebSocketMessage;

    if (!isServerToClientMessage(message)) {
      this.callbacks.onError({
        type: "protocol_error",
        message: `Received message with non-server-to-client type "${message.type}"`,
      });
      return;
    }

    // `seq` is required for ordering. A message that claims to be a
    // valid server type but is missing/has a malformed `seq` (e.g. a
    // chaos-corrupted payload) cannot be safely ordered — report and
    // drop it rather than feeding `NaN`/`undefined` into the buffer.
    const rawSeq: unknown = (message as unknown as Record<string, unknown>)
      .seq;
    if (typeof rawSeq !== "number" || !Number.isFinite(rawSeq)) {
      this.callbacks.onError({
        type: "protocol_error",
        message: `Received "${message.type}" with missing or invalid seq`,
      });
      return;
    }

    // Heartbeat replies are intentionally handled OUTSIDE the ordering
    // pipeline: PONG is a liveness signal, and delaying it behind a
    // sequencing gap (e.g. while waiting for a chaos-dropped TOKEN to
    // be replayed) could cause the server to consider the connection
    // dead even though the transport is healthy. The PING itself is
    // still pushed into the OrderingBuffer below so it appears in
    // `onEvent` (e.g. for the trace timeline) at its correct position.
    if (isPingMessage(message)) {
      this.handlePing(message);
    }

    this.orderingBuffer.add(message);
    this.drainReadyEvents();
  }

  /**
   * Reply to a PING with a PONG that echoes the challenge exactly.
   *
   * Defensive against malformed PINGs: although `PingMessage.challenge`
   * is typed as `string`, the value actually received over the wire
   * (especially under chaos mode) may be missing or of the wrong type.
   * In that case we echo an empty string rather than `undefined`,
   * `null`, or a stringified object — satisfying "handle empty
   * challenge safely" and "never crash on malformed PING".
   */
  private handlePing(message: PingMessage): void {
    const rawChallenge: unknown = (
      message as unknown as Record<string, unknown>
    ).challenge;

    const echo = typeof rawChallenge === "string" ? rawChallenge : "";

    this.send({ type: "PONG", echo });
  }

  /**
   * Drain every event the OrderingBuffer currently considers safe to
   * emit, in order. For each event:
   * - mark it processed (advances the RESUME watermark), then
   * - if it's a TOOL_CALL, schedule the automatic TOOL_ACK, then
   * - forward it to the caller via `onEvent`.
   *
   * `markProcessed` is called before `onEvent` so that even if
   * `onEvent` throws (a misbehaving consumer), the RESUME watermark has
   * already advanced and won't cause the same event to be redelivered
   * forever after a reconnect.
   */
  private drainReadyEvents(): void {
    for (const message of this.orderingBuffer.getReadyEvents()) {
      this.orderingBuffer.markProcessed(message.seq);

      if (isToolCallMessage(message)) {
        this.scheduleToolAck(message.call_id);
      }

      this.callbacks.onEvent(message);
    }
  }

  // ---------------------------------------------------------------------
  // Tool call acknowledgement
  // ---------------------------------------------------------------------

  /**
   * Schedule a TOOL_ACK for the given `call_id`.
   *
   * Sent via a zero-delay timer (well within the
   * `TOOL_ACK_DEADLINE_MS` = 2000ms contractual deadline) rather than
   * synchronously, so that:
   * - it is cancelable (see `clearPendingToolAcks`) if the connection
   *   is torn down between receiving the TOOL_CALL and the ack firing,
   *   avoiding a send attempt on a dead/closing socket, and
   * - a duplicate TOOL_CALL for a `call_id` already pending an ack
   *   (e.g. a chaos-mode duplicate delivery — note the OrderingBuffer
   *   already prevents the *same* TOOL_CALL seq from being emitted
   *   twice, but this guard is cheap insurance) does not schedule a
   *   second ack.
   */
  private scheduleToolAck(callId: string): void {
    if (this.pendingToolAcks.has(callId)) {
      return;
    }

    const timer = setTimeout(() => {
      this.pendingToolAcks.delete(callId);
      this.send({ type: "TOOL_ACK", call_id: callId });
    }, TOOL_ACK_SEND_DELAY_MS);

    this.pendingToolAcks.set(callId, timer);
  }

  /** Cancel every pending TOOL_ACK timer. Called on disconnect/cleanup. */
  private clearPendingToolAcks(): void {
    for (const timer of this.pendingToolAcks.values()) {
      clearTimeout(timer);
    }
    this.pendingToolAcks.clear();
  }

  // ---------------------------------------------------------------------
  // State transitions
  // ---------------------------------------------------------------------

  private setState(state: ConnectionState): void {
    if (this.state === state) {
      return;
    }
    this.state = state;
    this.callbacks.onConnectionStateChange(state);
  }
}

export { DEFAULT_WS_URL, DEFAULT_RECONNECT_DELAYS_MS, TOOL_ACK_DEADLINE_MS };