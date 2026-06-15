import { OrderingBuffer } from "./ordering-buffer";
import { WebSocketManager } from "./websocket-manager";

import { useChatStore } from "@/store/chat-store";
import { useTimelineStore } from "@/store/timeline-store";
import { useContextStore } from "@/store/context-store";
import { useConnectionStore } from "@/store/connection-store";

import type { ServerToClientMessage } from "@/types/protocol";

let manager: WebSocketManager | null = null;

export function getWebSocketManager(): WebSocketManager | null {
  return manager;
}

export function initializeWebSocketClient(): WebSocketManager {
  if (manager !== null) {
    return manager;
  }

  const orderingBuffer = new OrderingBuffer();

  manager = new WebSocketManager(orderingBuffer, {
    onConnectionStateChange: (state) => {
      const connectionStore = useConnectionStore.getState();

      connectionStore.setConnectionState(state);

      if (state === "connected") {
        connectionStore.resetReconnectAttempts();
      }

      if (state === "reconnecting") {
        connectionStore.incrementReconnectAttempts();
      }
    },

    onEvent: (event: ServerToClientMessage) => {
      useTimelineStore.getState().addEvent(event);

      switch (event.type) {
        case "TOKEN":
          useChatStore.getState().handleToken(event);
          break;

        case "TOOL_CALL":
          useChatStore.getState().handleToolCall(event);
          break;

        case "TOOL_RESULT":
          useChatStore.getState().handleToolResult(event);
          break;

        case "CONTEXT_SNAPSHOT":
          useContextStore.getState().handleContextSnapshot(event);
          break;

        case "STREAM_END":
          useChatStore.getState().handleStreamEnd(event);
          break;

        case "PING":
          break;

        case "ERROR":
          break;
      }

      const connectionStore = useConnectionStore.getState();

      if ("seq" in event) {
        connectionStore.setLastProcessedSeq(event.seq);
      }
    },

    onError: (error) => {
      console.error("[WebSocketManager]", error);
    },
  });

  manager.connect();

  return manager;
}