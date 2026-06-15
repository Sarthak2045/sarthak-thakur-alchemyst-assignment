"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  useConnectionStore,
  connectionStoreSelectors,
} from "@/store/connection-store";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * Max height (px) the textarea will auto-grow to before scrolling
 * internally. Must match the `max-h-[...]` Tailwind class on the
 * textarea below.
 */
const MAX_TEXTAREA_HEIGHT_PX = 200;

// ---------------------------------------------------------------------------
// Connection status display
// ---------------------------------------------------------------------------

/** Derived from connection-store's own selector — avoids a separate type import. */
type ConnectionStateValue = ReturnType<typeof connectionStoreSelectors.connectionState>;

interface StatusDisplay {
  readonly label: string;
  readonly dotClassName: string;
}

function getStatusDisplay(
  connectionState: ConnectionStateValue,
  reconnectAttempts: number
): StatusDisplay {
  switch (connectionState) {
    case "connected":
      return { label: "Connected", dotClassName: "bg-emerald-500" };
    case "connecting":
      return { label: "Connecting…", dotClassName: "bg-amber-400 animate-pulse" };
    case "reconnecting":
      return {
        label:
          reconnectAttempts > 0
            ? `Reconnecting… (attempt ${reconnectAttempts})`
            : "Reconnecting…",
        dotClassName: "bg-amber-400 animate-pulse",
      };
    case "resuming":
      return { label: "Resuming session…", dotClassName: "bg-amber-400 animate-pulse" };
    case "disconnected":
      return { label: "Disconnected", dotClassName: "bg-red-500" };
    default:
      return { label: "Unknown", dotClassName: "bg-zinc-400" };
  }
}

// ---------------------------------------------------------------------------
// ChatInput
// ---------------------------------------------------------------------------

interface ChatInputProps {
  /**
   * Called with the trimmed message content when the user submits a
   * non-empty message (Enter, or clicking Send). The caller is
   * responsible for sending it over the WebSocket (e.g. via
   * `chatStore.addUserMessage` + `websocketManager.send(...)`) — this
   * component never touches the socket or any store other than
   * `connection-store` directly.
   */
  readonly onSendMessage: (content: string) => void;
}

export function ChatInput({ onSendMessage }: ChatInputProps) {
  const connectionState = useConnectionStore(connectionStoreSelectors.connectionState);
  const isConnected = useConnectionStore(connectionStoreSelectors.isConnected);
  const reconnectAttempts = useConnectionStore(connectionStoreSelectors.reconnectAttempts);

  const [value, setValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Auto-grow: recompute height whenever the content changes (including
  // when it's cleared back to "" after sending).
  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea === null) {
      return;
    }
    textarea.style.height = "auto";
    const nextHeight = Math.min(textarea.scrollHeight, MAX_TEXTAREA_HEIGHT_PX);
    textarea.style.height = `${nextHeight}px`;
  }, [value]);

  const isDisabled = !isConnected;
  const trimmedValue = value.trim();
  const canSend = isConnected && trimmedValue.length > 0;

  const handleSend = () => {
    if (!canSend) {
      return;
    }
    onSendMessage(trimmedValue);
    setValue("");
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleSend();
    }
  };

  const status = getStatusDisplay(connectionState, reconnectAttempts);

  return (
    <div className="border-t border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950 sm:px-4 sm:py-3">
      <div className="mx-auto flex max-w-3xl flex-col gap-2">
        {/* Connection status */}
        <div className="flex items-center gap-1.5 px-1 text-xs text-zinc-500 dark:text-zinc-400">
          <span className={`inline-block h-1.5 w-1.5 rounded-full ${status.dotClassName}`} aria-hidden="true" />
          <span>{status.label}</span>
        </div>

        {/* Input row */}
        <div className="flex items-end gap-2 rounded-2xl border border-zinc-200 bg-zinc-50 p-1.5 shadow-sm transition-colors focus-within:border-blue-400 dark:border-zinc-800 dark:bg-zinc-900 sm:p-2">
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isDisabled}
            rows={1}
            placeholder={isDisabled ? "Waiting for connection…" : "Send a message…"}
            aria-label="Message"
            className="max-h-[200px] min-h-[2.25rem] flex-1 resize-none overflow-y-auto bg-transparent px-2 py-1.5 text-sm leading-relaxed text-zinc-900 placeholder:text-zinc-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:text-zinc-100 dark:placeholder:text-zinc-500 sm:text-base"
          />

          <button
            type="button"
            onClick={handleSend}
            disabled={!canSend}
            aria-label="Send message"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-500 dark:disabled:bg-zinc-700 dark:disabled:text-zinc-400 sm:h-10 sm:w-10"
          >
            <svg
              className="h-4 w-4 sm:h-5 sm:w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5m0 0l-6 6m6-6l6 6" />
            </svg>
          </button>
        </div>

        {/* Helper hint */}
        <p className="px-1 text-xs text-zinc-400 dark:text-zinc-500 sm:hidden">
          Enter to send · Shift+Enter for a new line
        </p>
        <p className="hidden px-1 text-xs text-zinc-400 dark:text-zinc-500 sm:block">
          Press Enter to send, Shift+Enter for a new line
        </p>
      </div>
    </div>
  );
}

export default ChatInput;