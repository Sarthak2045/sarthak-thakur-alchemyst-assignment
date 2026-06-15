# Alchemyst Agent Console

A frontend implementation for the Alchemyst AI Full Stack Engineer Assignment.

This application provides a real-time agent console that connects to the provided WebSocket-based agent server and visualizes agent activity through a chat interface, timeline viewer, and context inspector.

---

## Features

### Chat Interface

* Real-time chat experience
* Streaming token rendering
* User and assistant message display
* Tool call and tool result visualization
* Auto-scroll during streaming responses

### Timeline Viewer

* Displays all incoming protocol events
* Chronological event tracking
* Event type filtering
* Search functionality
* Event count and latest event indicators

### Context Inspector

* Context snapshot history
* Snapshot selection
* Context diff visualization
* JSON tree viewer for context data
* Snapshot comparison support

### Connection Management

* WebSocket connection lifecycle tracking
* Automatic reconnection handling
* Resume support
* Connection status indicators

### Protocol Support

* TOKEN events
* TOOL_CALL events
* TOOL_RESULT events
* CONTEXT_SNAPSHOT events
* PING events
* STREAM_END events
* ERROR events

---

## Tech Stack

* Next.js
* React
* TypeScript
* Zustand
* Tailwind CSS
* WebSocket

---

## Project Structure

```text
app/
components/
├── chat/
├── context/
├── layout/
└── timeline/

store/
├── chat-store.ts
├── connection-store.ts
├── context-store.ts
└── timeline-store.ts

lib/
└── websocket/

types/
```

---

## Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Start the Agent Server

Run the provided agent server on:

```text
ws://localhost:4747/ws
```

### 3. Start the Frontend

```bash
npm run dev
```

Application will be available at:

```text
http://localhost:3000
```

---

## Build

Create a production build:

```bash
npm run build
```

Run production mode:

```bash
npm start
```

---

## Implemented Assignment Requirements

* WebSocket-based communication
* Event ordering support
* Timeline visualization
* Context inspection
* Context diffing
* Streaming response rendering
* Connection state management
* Search and filtering
* Responsive layout
* Type-safe implementation using TypeScript

---

## Notes

This project was developed as part of the Alchemyst AI Full Stack Engineer Assignment and is designed to work with the provided agent server implementation.
