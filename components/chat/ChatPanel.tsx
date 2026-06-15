"use client";

import { useEffect, useRef } from "react";
import {
  useChatStore,
  chatStoreSelectors,
  type AssistantMessage,
  type ChatMessage,
  type ToolCall,
  type UserChatMessage,
} from "@/store/chat-store";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Pretty-print a JSON-like payload (tool args / results) for display. */
function formatPayload(value: Record<string, unknown>): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

// ---------------------------------------------------------------------------
// Tool call rendering
// ---------------------------------------------------------------------------

interface ToolCallCardProps {
  readonly toolCall: ToolCall;
  /**
   * Whether the parent AssistantMessage is still streaming. A
   * `"pending"` tool call whose parent stream has already ended (no
   * STREAM_END-after-result, no further tokens) never received a
   * TOOL_RESULT — i.e. it was interrupted.
   */
  readonly parentIsStreaming: boolean;
}

function ToolCallCard({ toolCall, parentIsStreaming }: ToolCallCardProps) {
  const isInterrupted = toolCall.status === "pending" && !parentIsStreaming;
  const isPending = toolCall.status === "pending" && parentIsStreaming;

  if (isPending) {
    return (
      <div className="mt-3 w-full rounded-lg border border-zinc-200 bg-zinc-100 p-3 font-mono text-sm shadow-sm dark:border-zinc-700/50 dark:bg-zinc-800/80">
        <div className="mb-1.5 flex items-center space-x-2 text-zinc-600 dark:text-zinc-400">
          <svg className="h-4 w-4 animate-spin text-blue-500" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            />
          </svg>
          <span>
            Running tool: <span className="font-semibold text-zinc-900 dark:text-zinc-100">{toolCall.toolName}</span>
          </span>
        </div>
        <pre className="overflow-x-auto rounded border border-zinc-100 bg-white p-2 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-400">
          {formatPayload(toolCall.args)}
        </pre>
      </div>
    );
  }

  if (isInterrupted) {
    return (
      <div className="mt-3 w-full rounded-lg border border-amber-200 bg-amber-50 p-3 font-mono text-sm shadow-sm dark:border-amber-900/40 dark:bg-amber-950/20">
        <div className="mb-1.5 flex items-center space-x-2 text-amber-700 dark:text-amber-500">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
          </svg>
          <span className="font-medium">
            Interrupted: <span className="font-semibold">{toolCall.toolName}</span>
          </span>
        </div>
        <pre className="overflow-x-auto rounded border border-amber-100 bg-white/50 p-2 text-amber-700 dark:border-amber-900/20 dark:bg-black/20 dark:text-amber-400">
          {formatPayload(toolCall.args)}
        </pre>
        <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-500/80">
          The stream ended before this tool returned a result.
        </p>
      </div>
    );
  }

  // status === "completed" -- toolCall.result is guaranteed non-null here.
  return (
    <div className="mt-3 w-full rounded-lg border border-emerald-100 bg-emerald-50 p-3 font-mono text-sm shadow-sm dark:border-emerald-900/30 dark:bg-emerald-950/20">
      <div className="mb-1.5 flex items-center space-x-2 text-emerald-600 dark:text-emerald-500">
        <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
        <span className="font-medium">
          {toolCall.toolName} <span className="text-emerald-500/80">completed</span>
        </span>
      </div>
      <pre className="overflow-x-auto rounded border border-emerald-50 bg-white/50 p-2 text-emerald-700 dark:border-emerald-900/20 dark:bg-black/20 dark:text-emerald-400">
        {toolCall.result !== null ? formatPayload(toolCall.result.result) : ""}
      </pre>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Message bubbles
// ---------------------------------------------------------------------------

function UserMessageBubble({ message }: { readonly message: UserChatMessage }) {
  return (
    <div className="flex w-full justify-end">
      <div className="max-w-[90%] rounded-2xl rounded-br-sm bg-blue-600 px-5 py-3.5 text-white shadow-sm md:max-w-[80%]">
        <div className="whitespace-pre-wrap leading-relaxed">{message.content}</div>
      </div>
    </div>
  );
}

function AssistantMessageBubble({ message }: { readonly message: AssistantMessage }) {
  const hasText = message.text.length > 0;
  const hasToolCalls = message.toolCalls.length > 0;

  return (
    <div className="flex w-full justify-start">
      <div className="flex max-w-[90%] flex-col rounded-2xl rounded-bl-sm border border-zinc-200/60 bg-zinc-50 px-5 py-3.5 text-zinc-900 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 md:max-w-[80%]">
        {hasText && (
          <div className="whitespace-pre-wrap leading-relaxed">
            {message.text}
            {message.isStreaming && (
              <span className="ml-1.5 inline-block h-4 w-2 animate-pulse rounded-sm bg-zinc-400 align-middle dark:bg-zinc-500" />
            )}
          </div>
        )}

        {!hasText && message.isStreaming && !hasToolCalls && (
          <span className="inline-block h-4 w-2 animate-pulse rounded-sm bg-zinc-400 align-middle dark:bg-zinc-500" />
        )}

        {hasToolCalls && (
          <div className="w-full space-y-2">
            {message.toolCalls.map((toolCall) => (
              <ToolCallCard
                key={toolCall.callId}
                toolCall={toolCall}
                parentIsStreaming={message.isStreaming}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Thinking indicator
// ---------------------------------------------------------------------------

function ThinkingIndicator() {
  return (
    <div className="flex w-full justify-start">
      <div className="rounded-2xl rounded-bl-sm border border-zinc-200/60 bg-zinc-50 px-5 py-4 text-zinc-500 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center space-x-1.5">
          <div className="h-2 w-2 animate-bounce rounded-full bg-zinc-400 dark:bg-zinc-500" style={{ animationDelay: "0ms" }} />
          <div className="h-2 w-2 animate-bounce rounded-full bg-zinc-400 dark:bg-zinc-500" style={{ animationDelay: "150ms" }} />
          <div className="h-2 w-2 animate-bounce rounded-full bg-zinc-400 dark:bg-zinc-500" style={{ animationDelay: "300ms" }} />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------

function EmptyState() {
  return (
    <div className="flex h-full flex-col items-center justify-center text-zinc-500 dark:text-zinc-400">
      <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-zinc-100 bg-zinc-50 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/80">
        <svg className="h-8 w-8 text-zinc-400 dark:text-zinc-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
          />
        </svg>
      </div>
      <h3 className="mb-2 text-lg font-semibold text-zinc-900 dark:text-zinc-100">How can I help you today?</h3>
      <p className="max-w-sm text-center text-sm">
        Start a conversation to see the agent stream a response and run tools.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ChatPanel
// ---------------------------------------------------------------------------

export function ChatPanel() {
  const messages = useChatStore(chatStoreSelectors.messages);
  const isAnyStreamActive = useChatStore(chatStoreSelectors.isAnyStreamActive);

  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isAnyStreamActive]);

  const lastMessage = messages[messages.length - 1];

  // The "thinking" row covers the gap between sending USER_MESSAGE and
  // the first TOKEN/TOOL_CALL arriving for the new stream — at that
  // point isAnyStreamActive is still false (no AssistantMessage exists
  // yet) but the most recent transcript entry is the user's message.
  const showThinking = lastMessage !== undefined && lastMessage.role === "user" && !isAnyStreamActive;

  return (
    <div className="flex h-full w-full flex-col bg-white font-sans dark:bg-zinc-950">
      <div className="flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">
        {messages.length === 0 && <EmptyState />}

        {messages.map((message: ChatMessage) =>
          message.role === "user" ? (
            <UserMessageBubble key={message.id} message={message} />
          ) : (
            <AssistantMessageBubble key={message.id} message={message} />
          )
        )}

        {showThinking && <ThinkingIndicator />}

        <div ref={bottomRef} className="h-px w-full" />
      </div>
    </div>
  );
}

export default ChatPanel;