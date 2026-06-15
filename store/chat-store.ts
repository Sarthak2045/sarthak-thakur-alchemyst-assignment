/**
 * chat-store.ts
 *
 * Zustand store representing the chat transcript: user messages and
 * streamed assistant messages, including any tool calls made during
 * each assistant turn.
 *
 * This store is a pure reducer over already-ordered, deduplicated
 * events. It must only ever be fed events that have passed through
 * `OrderingBuffer.getReadyEvents()` (via `WebSocketManager`'s
 * `onEvent` callback) — it performs no sequencing of its own and
 * assumes `seq` order is correct and gap-free by the time `handleToken`
 * / `handleToolCall` / `handleToolResult` / `handleStreamEnd` are
 * called.
 *
 * Multi-stream support: the server may run multiple concurrent
 * `stream_id`s (e.g. parallel tool-using turns). Each distinct
 * `stream_id` maps to exactly one `AssistantMessage`, identified by
 * `AssistantMessage.id === AssistantMessage.streamId === stream_id`.
 * TOKEN events for a `stream_id` are appended to that single message's
 * `text`; a second TOKEN for the same `stream_id` never creates a
 * second message.
 */

import { create } from "zustand";
import type {
  StreamEndMessage,
  ToolCallMessage,
  ToolResultMessage,
  TokenMessage,
} from "../types/protocol";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * A message authored by the user.
 *
 * Created entirely client-side (via `addUserMessage`) — the protocol
 * does not echo `USER_MESSAGE` back with a `seq`, so user messages are
 * never part of the server's ordered event log.
 */
export interface UserChatMessage {
  readonly id: string;
  readonly role: "user";
  readonly content: string;
  /** Client-local creation time (epoch ms). */
  readonly createdAt: number;
}

/**
 * The result of a tool call, recorded once the corresponding
 * `TOOL_RESULT` event arrives.
 */
export interface ToolResult {
  /** Raw result payload, as sent by the server. */
  readonly result: Record<string, unknown>;
  /** Client-local time the result was received (epoch ms). */
  readonly receivedAt: number;
}

/**
 * A single tool invocation made during an assistant turn.
 *
 * Created when a `TOOL_CALL` event arrives (`status: "pending"`,
 * `result: null`), and updated in place when the matching
 * `TOOL_RESULT` arrives (`status: "completed"`, `result` populated).
 */
export interface ToolCall {
  /** Unique identifier correlating `TOOL_CALL` and `TOOL_RESULT`. */
  readonly callId: string;
  readonly toolName: string;
  readonly args: Record<string, unknown>;
  /** The stream this tool call belongs to. */
  readonly streamId: string;
  readonly status: "pending" | "completed";
  /** `null` until the matching `TOOL_RESULT` arrives. */
  readonly result: ToolResult | null;
  /** Client-local time the `TOOL_CALL` was received (epoch ms). */
  readonly requestedAt: number;
}

/**
 * A streamed assistant turn.
 *
 * `id` and `streamId` are always equal — `id` exists so
 * `AssistantMessage` satisfies the same `{ id, role }` shape as
 * `UserChatMessage` for uniform list rendering, while `streamId` makes
 * the field's purpose explicit at call sites that key off the stream.
 */
export interface AssistantMessage {
  readonly id: string;
  readonly role: "assistant";
  readonly streamId: string;
  /** Accumulated text from all `TOKEN` events for this `stream_id`, in order. */
  readonly text: string;
  /** Tool calls made during this turn, in the order their `TOOL_CALL` events arrived. */
  readonly toolCalls: readonly ToolCall[];
  /**
   * `true` from the moment this message is created until the matching
   * `STREAM_END` event is processed. Drives the "streaming" UI (e.g. a
   * blinking cursor on `StreamingMessage`).
   */
  readonly isStreaming: boolean;
  /** Client-local time this message was first created (epoch ms). */
  readonly createdAt: number;
}

/** Union of every entry that can appear in the chat transcript. */
export type ChatMessage = UserChatMessage | AssistantMessage;

// ---------------------------------------------------------------------------
// Type guards (internal narrowing helpers)
// ---------------------------------------------------------------------------

function isUserMessage(message: ChatMessage): message is UserChatMessage {
  return message.role === "user";
}

function isAssistantMessage(
  message: ChatMessage
): message is AssistantMessage {
  return message.role === "assistant";
}

// ---------------------------------------------------------------------------
// State shape
// ---------------------------------------------------------------------------

export interface ChatStoreState {
  /**
   * The full transcript, in display order: user messages and assistant
   * messages interleaved by the order they were created. Each
   * `stream_id` corresponds to at most one `AssistantMessage` in this
   * array.
   */
  readonly messages: readonly ChatMessage[];
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export interface ChatStoreActions {
  /**
   * Append a new user message to the transcript. Call this when the
   * user submits the chat input, before sending `USER_MESSAGE` over
   * the socket.
   */
  readonly addUserMessage: (content: string) => void;

  /**
   * Apply a `TOKEN` event.
   *
   * - If an `AssistantMessage` for `message.stream_id` already exists,
   *   its `text` is extended by `message.text` (no new message is
   *   created — this is the "do not create duplicate messages"
   *   guarantee).
   * - Otherwise, a new `AssistantMessage` is created for this
   *   `stream_id`, seeded with `message.text`.
   */
  readonly handleToken: (message: TokenMessage) => void;

  /**
   * Apply a `TOOL_CALL` event.
   *
   * Creates a new `ToolCall` (status `"pending"`) and appends it to the
   * `AssistantMessage` for `message.stream_id`'s `toolCalls` array. If
   * no `AssistantMessage` exists yet for that stream (a tool call can
   * be the very first event of a turn, before any `TOKEN`), one is
   * created.
   *
   * A duplicate `TOOL_CALL` for a `call_id` already present on that
   * stream is ignored (defensive against replayed/duplicate delivery).
   */
  readonly handleToolCall: (message: ToolCallMessage) => void;

  /**
   * Apply a `TOOL_RESULT` event.
   *
   * Finds the `ToolCall` across all assistant messages whose `callId`
   * matches `message.call_id`, and updates it in place: `status`
   * becomes `"completed"` and `result` is populated. If no matching
   * `ToolCall` is found (e.g. its `TOOL_CALL` was never received), this
   * is a no-op.
   */
  readonly handleToolResult: (message: ToolResultMessage) => void;

  /**
   * Apply a `STREAM_END` event.
   *
   * Marks the `AssistantMessage` for `message.stream_id` as no longer
   * streaming (`isStreaming: false`). If no `AssistantMessage` exists
   * yet for that stream (a stream that ended without ever emitting a
   * `TOKEN` or `TOOL_CALL`), an empty, already-complete one is created
   * so the `stream_id` is represented in the transcript. Idempotent: a
   * duplicate `STREAM_END` for an already-completed stream is a no-op.
   */
  readonly handleStreamEnd: (message: StreamEndMessage) => void;

  /** Clear the entire transcript. Used when starting a new session. */
  readonly reset: () => void;
}

/** Full store type: state plus actions. */
export type ChatStore = ChatStoreState & ChatStoreActions;

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Generate a client-local unique id.
 *
 * Prefers `crypto.randomUUID()` (available in browsers and Node 19+).
 * Falls back to a timestamp + random-suffix scheme so this module never
 * throws in an environment without `crypto.randomUUID` (e.g. older
 * test runners) — uniqueness in that fallback is "good enough" for a
 * client-local, non-persisted identifier.
 */
function generateId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Find the index of the `AssistantMessage` with the given `streamId`,
 * or `-1` if none exists yet.
 */
function findAssistantMessageIndex(
  messages: readonly ChatMessage[],
  streamId: string
): number {
  return messages.findIndex(
    (message) => isAssistantMessage(message) && message.streamId === streamId
  );
}

// ---------------------------------------------------------------------------
// Initial state
// ---------------------------------------------------------------------------

const initialState: ChatStoreState = {
  messages: [],
};

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useChatStore = create<ChatStore>((set) => ({
  ...initialState,

  addUserMessage: (content: string): void => {
    set((state) => {
      const newMessage: UserChatMessage = {
        id: generateId(),
        role: "user",
        content,
        createdAt: Date.now(),
      };
      return { messages: [...state.messages, newMessage] };
    });
  },

  handleToken: (message: TokenMessage): void => {
    set((state) => {
      const index = findAssistantMessageIndex(
        state.messages,
        message.stream_id
      );

      // New stream: create its assistant message, seeded with this token.
      if (index === -1) {
        const newMessage: AssistantMessage = {
          id: message.stream_id,
          role: "assistant",
          streamId: message.stream_id,
          text: message.text,
          toolCalls: [],
          isStreaming: true,
          createdAt: Date.now(),
        };
        return { messages: [...state.messages, newMessage] };
      }

      // Existing stream: append text to the SAME message — never
      // create a second AssistantMessage for a stream_id we've already
      // seen.
      const existing = state.messages[index];
      if (existing === undefined || !isAssistantMessage(existing)) {
        // Unreachable given findAssistantMessageIndex's guarantee, but
        // keeps this branch type-safe under noUncheckedIndexedAccess.
        return state;
      }

      const updated: AssistantMessage = {
        ...existing,
        text: existing.text + message.text,
      };

      const messages = [...state.messages];
      messages[index] = updated;
      return { messages };
    });
  },

  handleToolCall: (message: ToolCallMessage): void => {
    set((state) => {
      const newToolCall: ToolCall = {
        callId: message.call_id,
        toolName: message.tool_name,
        args: message.args,
        streamId: message.stream_id,
        status: "pending",
        result: null,
        requestedAt: Date.now(),
      };

      const index = findAssistantMessageIndex(
        state.messages,
        message.stream_id
      );

      // A TOOL_CALL can be the first event of a turn (before any
      // TOKEN) — create the assistant message if it doesn't exist yet.
      if (index === -1) {
        const newMessage: AssistantMessage = {
          id: message.stream_id,
          role: "assistant",
          streamId: message.stream_id,
          text: "",
          toolCalls: [newToolCall],
          isStreaming: true,
          createdAt: Date.now(),
        };
        return { messages: [...state.messages, newMessage] };
      }

      const existing = state.messages[index];
      if (existing === undefined || !isAssistantMessage(existing)) {
        return state;
      }

      // Defensive de-duplication: ignore a TOOL_CALL whose call_id is
      // already recorded on this stream (e.g. a replayed event that
      // somehow reached the reducer twice).
      const alreadyExists = existing.toolCalls.some(
        (toolCall) => toolCall.callId === message.call_id
      );
      if (alreadyExists) {
        return state;
      }

      const updated: AssistantMessage = {
        ...existing,
        toolCalls: [...existing.toolCalls, newToolCall],
      };

      const messages = [...state.messages];
      messages[index] = updated;
      return { messages };
    });
  },

  handleToolResult: (message: ToolResultMessage): void => {
    set((state) => {
      let found = false;

      const messages = state.messages.map((entry) => {
        if (!isAssistantMessage(entry)) {
          return entry;
        }

        const toolCallIndex = entry.toolCalls.findIndex(
          (toolCall) => toolCall.callId === message.call_id
        );
        if (toolCallIndex === -1) {
          return entry;
        }

        const existingToolCall = entry.toolCalls[toolCallIndex];
        if (existingToolCall === undefined) {
          return entry;
        }

        found = true;

        const updatedToolCall: ToolCall = {
          ...existingToolCall,
          status: "completed",
          result: {
            result: message.result,
            receivedAt: Date.now(),
          },
        };

        const toolCalls = [...entry.toolCalls];
        toolCalls[toolCallIndex] = updatedToolCall;

        return { ...entry, toolCalls };
      });

      // No matching ToolCall anywhere — leave state untouched rather
      // than returning a structurally-identical-but-new array.
      if (!found) {
        return state;
      }

      return { messages };
    });
  },

  handleStreamEnd: (message: StreamEndMessage): void => {
    set((state) => {
      const index = findAssistantMessageIndex(
        state.messages,
        message.stream_id
      );

      // A stream can end without ever emitting TOKEN/TOOL_CALL (e.g.
      // immediately cancelled) — represent it as an empty, already
      // complete message so the stream_id appears in the transcript.
      if (index === -1) {
        const newMessage: AssistantMessage = {
          id: message.stream_id,
          role: "assistant",
          streamId: message.stream_id,
          text: "",
          toolCalls: [],
          isStreaming: false,
          createdAt: Date.now(),
        };
        return { messages: [...state.messages, newMessage] };
      }

      const existing = state.messages[index];
      if (existing === undefined || !isAssistantMessage(existing)) {
        return state;
      }

      // Idempotent: a duplicate STREAM_END for an already-completed
      // stream is a no-op.
      if (!existing.isStreaming) {
        return state;
      }

      const updated: AssistantMessage = {
        ...existing,
        isStreaming: false,
      };

      const messages = [...state.messages];
      messages[index] = updated;
      return { messages };
    });
  },

  reset: (): void => {
    set({ messages: [] });
  },
}));

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

/**
 * Fully typed selectors for use with `useChatStore(selector)`.
 *
 * Factory selectors (`assistantMessageByStreamId`, `toolCallByCallId`,
 * `messageById`) take their argument and return a selector function —
 * call them once (e.g. via `useMemo` or outside the render) to avoid
 * recreating the selector on every render.
 *
 * @example
 * const messages = useChatStore(chatStoreSelectors.messages);
 * const stream = useChatStore(chatStoreSelectors.assistantMessageByStreamId("s1"));
 */
export const chatStoreSelectors = {
  /** The full transcript, in display order. */
  messages: (state: ChatStore): readonly ChatMessage[] => state.messages,

  /** Only user-authored messages, in display order. */
  userMessages: (state: ChatStore): readonly UserChatMessage[] =>
    state.messages.filter(isUserMessage),

  /** Only assistant (streamed) messages, in display order. */
  assistantMessages: (state: ChatStore): readonly AssistantMessage[] =>
    state.messages.filter(isAssistantMessage),

  /** Look up any transcript entry by its `id`. */
  messageById:
    (id: string) =>
    (state: ChatStore): ChatMessage | undefined =>
      state.messages.find((message) => message.id === id),

  /** Look up the assistant message for a given `stream_id`. */
  assistantMessageByStreamId:
    (streamId: string) =>
    (state: ChatStore): AssistantMessage | undefined =>
      state.messages.find(
        (message): message is AssistantMessage =>
          isAssistantMessage(message) && message.streamId === streamId
      ),

  /**
   * Look up a `ToolCall` by its `call_id`, searching across every
   * assistant message. Returns `undefined` if no `TOOL_CALL` with that
   * `call_id` has been recorded.
   */
  toolCallByCallId:
    (callId: string) =>
    (state: ChatStore): ToolCall | undefined => {
      for (const message of state.messages) {
        if (!isAssistantMessage(message)) {
          continue;
        }
        const toolCall = message.toolCalls.find(
          (candidate) => candidate.callId === callId
        );
        if (toolCall !== undefined) {
          return toolCall;
        }
      }
      return undefined;
    },

  /**
   * `true` if any assistant message currently has `isStreaming: true`.
   * Useful for disabling the chat input / showing a global "thinking"
   * indicator.
   */
  isAnyStreamActive: (state: ChatStore): boolean =>
    state.messages.some(
      (message) => isAssistantMessage(message) && message.isStreaming
    ),
} as const;