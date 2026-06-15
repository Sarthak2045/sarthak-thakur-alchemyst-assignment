/**
 * protocol.ts
 *
 * Canonical WebSocket protocol definitions for the Alchemyst AI
 * Full Stack AI Engineer Assignment.
 *
 * This module is the single source of truth for the wire format
 * exchanged between the Next.js client and the WebSocket server.
 * Both client and server code MUST import types from this file —
 * no parallel or duplicated message shapes are permitted.
 *
 * Conventions:
 * - Every message is a discriminated union member, narrowed on `type`.
 * - All server -> client messages carry a monotonically increasing
 *   `seq`, used for ordering, deduplication, and RESUME replay.
 * - Client -> server messages are commands/acks and are not part of
 *   the sequenced event log, so they carry no `seq`.
 */

// ---------------------------------------------------------------------------
// Base message types
// ---------------------------------------------------------------------------

/**
 * Shared shape for every message in the protocol: a string-literal
 * discriminant `type` field used for narrowing via discriminated unions.
 */
export interface BaseMessage<TType extends string> {
  readonly type: TType;
}

/**
 * Shared shape for every message sent by the client to the server.
 * Client -> server messages are commands/acks and intentionally carry
 * no `seq`, since they are not part of the server's ordered event log.
 */
export type BaseClientMessage<TType extends string> = BaseMessage<TType>;

/**
 * Shared shape for every message emitted by the server to the client.
 * All server -> client messages are part of the ordered, resumable
 * event log and therefore carry a monotonically increasing `seq`.
 */
export interface BaseServerMessage<TType extends string>
  extends BaseMessage<TType> {
  readonly seq: number;
}

// ---------------------------------------------------------------------------
// Client -> Server messages
// ---------------------------------------------------------------------------

/** A user-submitted chat message. */
export interface UserMessage extends BaseClientMessage<"USER_MESSAGE"> {
  readonly content: string;
}

/** Heartbeat reply to a server-issued PING, echoing its challenge. */
export interface PongMessage extends BaseClientMessage<"PONG"> {
  readonly echo: string;
}

/**
 * Sent on (re)connect to resume a session. `last_seq` is the highest
 * `seq` the client has successfully applied; the server replays every
 * event with `seq > last_seq` from its event log.
 */
export interface ResumeMessage extends BaseClientMessage<"RESUME"> {
  readonly last_seq: number;
}

/** Acknowledgement that a TOOL_CALL was received and is being handled. */
export interface ToolAckMessage extends BaseClientMessage<"TOOL_ACK"> {
  readonly call_id: string;
}

/** Union of all messages a client may send to the server. */
export type ClientToServerMessage =
  | UserMessage
  | PongMessage
  | ResumeMessage
  | ToolAckMessage;

// ---------------------------------------------------------------------------
// Server -> Client messages
// ---------------------------------------------------------------------------

/** A single streamed token belonging to `stream_id`. */
export interface TokenMessage extends BaseServerMessage<"TOKEN"> {
  readonly text: string;
  readonly stream_id: string;
}

/** The agent is invoking a tool; `call_id` identifies this invocation. */
export interface ToolCallMessage extends BaseServerMessage<"TOOL_CALL"> {
  readonly call_id: string;
  readonly tool_name: string;
  readonly args: Record<string, unknown>;
  readonly stream_id: string;
}

/** The result of a previously issued TOOL_CALL. */
export interface ToolResultMessage extends BaseServerMessage<"TOOL_RESULT"> {
  readonly call_id: string;
  readonly result: Record<string, unknown>;
  readonly stream_id: string;
}

/** A point-in-time snapshot of the agent's context window. */
export interface ContextSnapshotMessage
  extends BaseServerMessage<"CONTEXT_SNAPSHOT"> {
  readonly context_id: string;
  readonly data: Record<string, unknown>;
}

/** Server-issued heartbeat; the client must reply with PONG. */
export interface PingMessage extends BaseServerMessage<"PING"> {
  readonly challenge: string;
}

/** Signals that `stream_id` has finished emitting TOKEN messages. */
export interface StreamEndMessage extends BaseServerMessage<"STREAM_END"> {
  readonly stream_id: string;
}

/** A protocol- or agent-level error. */
export interface ErrorMessage extends BaseServerMessage<"ERROR"> {
  readonly code: string;
  readonly message: string;
}

/** Union of all messages the server may send to the client. */
export type ServerToClientMessage =
  | TokenMessage
  | ToolCallMessage
  | ToolResultMessage
  | ContextSnapshotMessage
  | PingMessage
  | StreamEndMessage
  | ErrorMessage;

// ---------------------------------------------------------------------------
// Combined protocol union
// ---------------------------------------------------------------------------

/** Every message exchanged over the WebSocket, in either direction. */
export type WebSocketMessage = ClientToServerMessage | ServerToClientMessage;

/** Literal union of every `type` discriminant a client may send. */
export type ClientToServerMessageType = ClientToServerMessage["type"];

/** Literal union of every `type` discriminant the server may send. */
export type ServerToClientMessageType = ServerToClientMessage["type"];

/** Literal union of every `type` discriminant in the protocol. */
export type WebSocketMessageType = WebSocketMessage["type"];

// ---------------------------------------------------------------------------
// Type guards — Client -> Server
// ---------------------------------------------------------------------------

export function isUserMessage(
  message: WebSocketMessage
): message is UserMessage {
  return message.type === "USER_MESSAGE";
}

export function isPongMessage(
  message: WebSocketMessage
): message is PongMessage {
  return message.type === "PONG";
}

export function isResumeMessage(
  message: WebSocketMessage
): message is ResumeMessage {
  return message.type === "RESUME";
}

export function isToolAckMessage(
  message: WebSocketMessage
): message is ToolAckMessage {
  return message.type === "TOOL_ACK";
}

/** True if `message` is one the client is permitted to send. */
export function isClientToServerMessage(
  message: WebSocketMessage
): message is ClientToServerMessage {
  switch (message.type) {
    case "USER_MESSAGE":
    case "PONG":
    case "RESUME":
    case "TOOL_ACK":
      return true;
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
// Type guards — Server -> Client
// ---------------------------------------------------------------------------

export function isTokenMessage(
  message: WebSocketMessage
): message is TokenMessage {
  return message.type === "TOKEN";
}

export function isToolCallMessage(
  message: WebSocketMessage
): message is ToolCallMessage {
  return message.type === "TOOL_CALL";
}

export function isToolResultMessage(
  message: WebSocketMessage
): message is ToolResultMessage {
  return message.type === "TOOL_RESULT";
}

export function isContextSnapshotMessage(
  message: WebSocketMessage
): message is ContextSnapshotMessage {
  return message.type === "CONTEXT_SNAPSHOT";
}

export function isPingMessage(
  message: WebSocketMessage
): message is PingMessage {
  return message.type === "PING";
}

export function isStreamEndMessage(
  message: WebSocketMessage
): message is StreamEndMessage {
  return message.type === "STREAM_END";
}

export function isErrorMessage(
  message: WebSocketMessage
): message is ErrorMessage {
  return message.type === "ERROR";
}

/** True if `message` is one the server is permitted to send. */
export function isServerToClientMessage(
  message: WebSocketMessage
): message is ServerToClientMessage {
  switch (message.type) {
    case "TOKEN":
    case "TOOL_CALL":
    case "TOOL_RESULT":
    case "CONTEXT_SNAPSHOT":
    case "PING":
    case "STREAM_END":
    case "ERROR":
      return true;
    default:
      return false;
  }
}

/**
 * Common interface for any message that carries a sequence number.
 * Useful for ordering, deduplication and replay handling.
 */
export interface SequencedMessage {
  readonly seq: number;
}

/**
 * Type guard for messages that contain a sequence number.
 * All Server -> Client messages are sequenced.
 */
export function hasSequenceNumber(
  message: WebSocketMessage
): message is ServerToClientMessage {
  return "seq" in message;
}

// ---------------------------------------------------------------------------
// Exhaustive typing helper
// ---------------------------------------------------------------------------

/**
 * Use in the `default` branch of a `switch` over a discriminated union
 * to force the compiler to error at build time if a new variant is
 * added without being handled. At runtime, throws — this branch should
 * be unreachable as long as the switch is exhaustive.
 *
 * @example
 * switch (message.type) {
 *   case "TOKEN":
 *     return handleToken(message);
 *   case "TOOL_CALL":
 *     return handleToolCall(message);
 *   // ...every other variant handled...
 *   default:
 *     return assertUnreachable(message);
 * }
 */
export function assertUnreachable(value: never): never {
  throw new Error(
    `Unhandled discriminated union member: ${JSON.stringify(value)}`
  );
}