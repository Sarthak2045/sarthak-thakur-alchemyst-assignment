import type {
  AssistantMessage,
  ChatMessage,
  ToolCall,
  UserChatMessage,
} from "@/store/chat-store";

// ---------------------------------------------------------------------------
// Streaming cursor
// ---------------------------------------------------------------------------

/** Blinking caret shown at the end of an assistant message while streaming. */
function StreamingCursor() {
  return (
    <span
      aria-hidden="true"
      className="ml-1 inline-block h-4 w-2 translate-y-0.5 animate-pulse rounded-sm bg-zinc-400 align-middle dark:bg-zinc-500"
    />
  );
}

// ---------------------------------------------------------------------------
// Tool call summary
// ---------------------------------------------------------------------------

/**
 * Compact, generic rendering of a single `ToolCall` so an assistant
 * message never silently drops tool-call information. A dedicated
 * `ToolCallCard` component can replace this with richer per-tool
 * presentation later without changing `MessageBubble`'s contract.
 */
function ToolCallSummary({ toolCall }: { readonly toolCall: ToolCall }) {
  const isPending = toolCall.status === "pending";

  return (
    <div className="w-full rounded-lg border border-zinc-200 bg-white/60 p-2.5 font-mono text-xs shadow-sm dark:border-zinc-700/50 dark:bg-zinc-950/40 sm:text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-semibold text-zinc-700 dark:text-zinc-200">{toolCall.toolName}</span>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${
            isPending
              ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400"
              : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400"
          }`}
        >
          {isPending ? "Running" : "Done"}
        </span>
      </div>

      <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-words text-zinc-500 dark:text-zinc-400">
        {JSON.stringify(toolCall.args, null, 2)}
      </pre>

      {toolCall.result !== null && (
        <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-words border-t border-zinc-200 pt-1.5 text-emerald-700 dark:border-zinc-700/50 dark:text-emerald-400">
          {JSON.stringify(toolCall.result.result, null, 2)}
        </pre>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// User bubble
// ---------------------------------------------------------------------------

function UserBubble({ message }: { readonly message: UserChatMessage }) {
  return (
    <div className="flex w-full justify-end">
      <div className="max-w-[90%] rounded-2xl rounded-br-sm bg-blue-600 px-4 py-3 text-white shadow-sm sm:px-5 sm:py-3.5 md:max-w-[80%]">
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed sm:text-base">
          {message.content}
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Assistant bubble
// ---------------------------------------------------------------------------

function AssistantBubble({ message }: { readonly message: AssistantMessage }) {
  const hasText = message.text.length > 0;
  const hasToolCalls = message.toolCalls.length > 0;
  const showCursorOnText = message.isStreaming && hasText;
  const showCursorAlone = message.isStreaming && !hasText;

  return (
    <div className="flex w-full justify-start">
      <div className="flex max-w-[90%] flex-col gap-2 rounded-2xl rounded-bl-sm border border-zinc-200/60 bg-zinc-50 px-4 py-3 text-zinc-900 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 sm:px-5 sm:py-3.5 md:max-w-[80%]">
        {hasText && (
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed sm:text-base">
            {message.text}
            {showCursorOnText && <StreamingCursor />}
          </p>
        )}

        {showCursorAlone && (
          <p className="leading-relaxed">
            <StreamingCursor />
          </p>
        )}

        {hasToolCalls && (
          <div className="flex w-full flex-col gap-2">
            {message.toolCalls.map((toolCall) => (
              <ToolCallSummary key={toolCall.callId} toolCall={toolCall} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// MessageBubble
// ---------------------------------------------------------------------------

interface MessageBubbleProps {
  readonly message: ChatMessage;
}

export function MessageBubble({ message }: MessageBubbleProps) {
  if (message.role === "user") {
    return <UserBubble message={message} />;
  }

  return <AssistantBubble message={message} />;
}

export default MessageBubble;