"use client";

import { useEffect, useState } from "react";
import { initializeWebSocketClient } from "@/lib/websocket/client";
import { useChatStore } from "@/store/chat-store";
import { ChatPanel } from "@/components/chat/ChatPanel";
import { ChatInput } from "@/components/chat/ChatInput";
import { TimelinePanel } from "@/components/timeline/TimelinePanel";
import { ContextInspector } from "@/components/context/ContextInspector";
import { getWebSocketManager } from "@/lib/websocket/client";


// ---------------------------------------------------------------------------
// Panel types
// ---------------------------------------------------------------------------

type MobilePanel = "chat" | "timeline" | "context";
type TabletSecondaryPanel = "timeline" | "context";

const MOBILE_PANELS: ReadonlyArray<{ id: MobilePanel; label: string }> = [
  { id: "chat", label: "Chat" },
  { id: "timeline", label: "Timeline" },
  { id: "context", label: "Context" },
];

// ---------------------------------------------------------------------------
// Visibility class helper
// ---------------------------------------------------------------------------

const VISIBLE_BOTH = "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden";
const VISIBLE_MOBILE_ONLY = "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:hidden lg:flex";
const VISIBLE_TABLET_ONLY = "hidden min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:flex";
const VISIBLE_DESKTOP_ONLY = "hidden min-h-0 min-w-0 flex-1 flex-col overflow-hidden lg:flex";

/**
 * Returns a static Tailwind class string controlling visibility of a
 * panel across the three responsive tiers:
 * - Mobile (<768px): exactly one panel visible at a time, via the bottom
 *   tab bar (`mobileVisible`).
 * - Tablet (768px-1023px): Chat plus one secondary panel (`tabletVisible`).
 * - Desktop (>=1024px): all panels visible (handled by the `lg:flex`
 *   suffix present in every branch).
 *
 * All four possible return values are complete, static class strings so
 * Tailwind's content scanner can detect every class regardless of which
 * branch executes at runtime.
 */
function getPanelVisibilityClass(mobileVisible: boolean, tabletVisible: boolean): string {
  if (mobileVisible && tabletVisible) {
    return VISIBLE_BOTH;
  }
  if (mobileVisible && !tabletVisible) {
    return VISIBLE_MOBILE_ONLY;
  }
  if (!mobileVisible && tabletVisible) {
    return VISIBLE_TABLET_ONLY;
  }
  return VISIBLE_DESKTOP_ONLY;
}

// ---------------------------------------------------------------------------
// MainLayout
// ---------------------------------------------------------------------------

export function MainLayout() {
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>("chat");
  const [tabletSecondary, setTabletSecondary] = useState<TabletSecondaryPanel>("timeline");

  useEffect(() => {
  initializeWebSocketClient();
}, []);
  // `addUserMessage` appends the message to the local transcript
  // immediately. Transmitting `USER_MESSAGE` over the WebSocket is the
  // responsibility of the existing WebSocketManager-backed integration
  // layer, which observes chat-store the same way the timeline/context
  // stores are populated from `onEvent`.
  const addUserMessage = useChatStore((state) => state.addUserMessage);

const handleSendMessage = (content: string) => {
  addUserMessage(content);

  const manager = getWebSocketManager();

  if (manager !== null) {
    manager.send({
      type: "USER_MESSAGE",
      content,
    });
  }
};

  const mobilePanelLabel = MOBILE_PANELS.find((panel) => panel.id === mobilePanel)?.label ?? "";

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-white dark:bg-zinc-950">
      {/* Mobile-only current panel header */}
      <header className="flex h-10 shrink-0 items-center border-b border-zinc-200 px-3 dark:border-zinc-800 md:hidden">
        <h1 className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">{mobilePanelLabel}</h1>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* Chat: always visible on tablet/desktop, mobile via tab */}
        <section
          className={`${getPanelVisibilityClass(mobilePanel === "chat", true)} border-zinc-200 dark:border-zinc-800 md:border-r lg:w-[400px] lg:flex-none`}
        >
          <div className="min-h-0 flex-1 overflow-hidden">
            <ChatPanel />
          </div>
          <ChatInput onSendMessage={handleSendMessage} />
        </section>

        {/* Timeline + Context wrapper (tablet toggle lives here) */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden lg:flex-row">
          {/* Tablet-only secondary panel toggle */}
          <div className="hidden shrink-0 gap-1.5 border-b border-zinc-200 p-1.5 dark:border-zinc-800 md:flex lg:hidden">
            <button
              type="button"
              onClick={() => setTabletSecondary("timeline")}
              aria-pressed={tabletSecondary === "timeline"}
              className={
                tabletSecondary === "timeline"
                  ? "flex-1 rounded-md border border-blue-400 bg-blue-50 px-2 py-1 text-xs font-medium text-blue-700 dark:border-blue-500/60 dark:bg-blue-950/30 dark:text-blue-400"
                  : "flex-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-500 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-950/40 dark:text-zinc-400 dark:hover:border-zinc-700"
              }
            >
              Timeline
            </button>
            <button
              type="button"
              onClick={() => setTabletSecondary("context")}
              aria-pressed={tabletSecondary === "context"}
              className={
                tabletSecondary === "context"
                  ? "flex-1 rounded-md border border-blue-400 bg-blue-50 px-2 py-1 text-xs font-medium text-blue-700 dark:border-blue-500/60 dark:bg-blue-950/30 dark:text-blue-400"
                  : "flex-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-500 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-950/40 dark:text-zinc-400 dark:hover:border-zinc-700"
              }
            >
              Context
            </button>
          </div>

          {/* Timeline */}
          <section
            className={`${getPanelVisibilityClass(mobilePanel === "timeline", tabletSecondary === "timeline")} border-zinc-200 dark:border-zinc-800 lg:border-r`}
          >
            <TimelinePanel />
          </section>

          {/* Context */}
          <section
            className={`${getPanelVisibilityClass(mobilePanel === "context", tabletSecondary === "context")} lg:w-[360px] lg:flex-none`}
          >
            <ContextInspector />
          </section>
        </div>
      </div>

      {/* Mobile tab bar */}
      <nav className="flex border-t border-zinc-200 dark:border-zinc-800 md:hidden">
        {MOBILE_PANELS.map((panel) => (
          <button
            key={panel.id}
            type="button"
            onClick={() => setMobilePanel(panel.id)}
            aria-pressed={mobilePanel === panel.id}
            className={
              mobilePanel === panel.id
                ? "flex-1 border-t-2 border-blue-600 py-2 text-center text-xs font-semibold text-blue-600 dark:border-blue-400 dark:text-blue-400"
                : "flex-1 border-t-2 border-transparent py-2 text-center text-xs font-medium text-zinc-500 dark:text-zinc-400"
            }
          >
            {panel.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

export default MainLayout;