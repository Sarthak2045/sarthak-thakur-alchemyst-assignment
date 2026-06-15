/**
 * ordering-buffer.ts
 *
 * Guarantees that `ServerToClientMessage` events (each carrying a globally
 * increasing `seq`) are surfaced to the rest of the client in strict
 * ascending order, with no gaps and no duplicates — regardless of the
 * order, duplication, or replay behavior of the underlying transport.
 *
 * This is the layer that sits directly on top of the raw WebSocket
 * connection. It does NOT interpret message content — it only reasons
 * about `seq`. Application-level reducers (chat, trace, context stores)
 * must only ever receive events via `getReadyEvents()`, never directly
 * from the socket.
 *
 * ---------------------------------------------------------------------
 * Core invariant
 * ---------------------------------------------------------------------
 * At any point in time there is a single `nextExpectedSeq` cursor.
 * `getReadyEvents()` returns the maximal contiguous run of buffered
 * events starting at `nextExpectedSeq` (i.e. nextExpectedSeq,
 * nextExpectedSeq + 1, nextExpectedSeq + 2, ...) and advances the
 * cursor past them. Anything with a gap before it is held back until
 * the missing seq arrives.
 *
 * Because returned events are removed from the internal buffer and the
 * cursor only ever moves forward, the same seq can never be emitted
 * twice — covering duplicates received live AND duplicates received via
 * RESUME replay after a reconnect.
 *
 * ---------------------------------------------------------------------
 * Relationship between nextExpectedSeq and highestProcessedSeq
 * ---------------------------------------------------------------------
 * - `nextExpectedSeq` is the ordering cursor: it controls what is safe
 *   to *emit* and is the sole source of truth for de-duplication.
 * - `highestProcessedSeq` (driven by `markProcessed`) is a separate,
 *   caller-controlled watermark — typically used to populate the
 *   `last_seq` field of a RESUME message after a reconnect. The caller
 *   is expected to call `markProcessed(event.seq)` once it has fully
 *   applied an event returned from `getReadyEvents()`.
 *
 * These two are deliberately decoupled: `getReadyEvents()` can be called
 * (and can advance the cursor) even if the caller has not yet finished
 * processing a previous batch, without corrupting the resume watermark.
 */

import type { ServerToClientMessage } from "./protocol";

export class OrderingBuffer {
  /**
   * Holds out-of-order events that have arrived but cannot yet be
   * emitted because one or more lower `seq` values are still missing.
   *
   * Keyed by `seq` for O(1) gap lookups and O(1) duplicate detection.
   * Entries are removed as soon as they become part of a contiguous
   * ready run, so this map only ever holds the *current* gap — it
   * cannot grow without bound from a single chaos burst (it is bounded
   * by the size of the largest outstanding gap, not by total traffic).
   */
  private readonly buffer: Map<number, ServerToClientMessage>;

  /**
   * The next `seq` that must be emitted before any higher `seq` can be
   * emitted. Starts at 1 because the protocol's sequence numbers begin
   * at 1 (seq 0 is not used).
   */
  private nextExpectedSeq: number;

  /**
   * Highest `seq` the caller has confirmed it has fully processed, via
   * `markProcessed`. Used as the resume watermark (`last_seq` on a
   * RESUME message). 0 means "nothing processed yet".
   */
  private highestProcessedSeq: number;

  public constructor() {
    this.buffer = new Map<number, ServerToClientMessage>();
    this.nextExpectedSeq = 1;
    this.highestProcessedSeq = 0;
  }

  /**
   * Add an event received from the transport (live or replayed via
   * RESUME) to the buffer.
   *
   * Rules enforced here:
   * - If `event.seq` is below `nextExpectedSeq`, it has already been
   *   emitted (either in this connection or a prior one before a
   *   reconnect) — this is a duplicate or a stale RESUME replay and is
   *   silently ignored.
   * - If `event.seq` is already present in the buffer, it is a
   *   duplicate of a not-yet-emitted event (e.g. chaos-mode duplicate
   *   delivery) and is silently ignored — the first copy received is
   *   kept.
   * - Otherwise the event is stored, awaiting any lower `seq` values
   *   that have not yet arrived.
   *
   * This method never emits anything and never throws on duplicates —
   * duplicates and stale replays are expected, normal traffic in chaos
   * mode and after RESUME.
   */
  public add(event: ServerToClientMessage): void {
    const { seq } = event;

    // Already emitted in a previous (or this) connection — ignore.
    // Covers: live duplicates after the cursor has passed this seq, and
    // RESUME replays of events the client already applied before the
    // reconnect.
    if (seq < this.nextExpectedSeq) {
      return;
    }

    // Already buffered, awaiting earlier seqs — ignore the duplicate
    // copy and keep the one already held.
    if (this.buffer.has(seq)) {
      return;
    }

    this.buffer.set(seq, event);
  }

  /**
   * Return the maximal contiguous run of events starting at
   * `nextExpectedSeq`, in ascending order, and advance the internal
   * cursor past them.
   *
   * If `nextExpectedSeq` itself has not arrived yet (a gap), returns an
   * empty array — nothing is "safe" to emit until the gap is filled,
   * even if higher-seq events are sitting in the buffer.
   *
   * Each event is removed from the internal buffer as it is returned,
   * so calling this repeatedly never returns the same event twice, and
   * the buffer never retroactively grows for seqs that have already
   * been emitted.
   */
  public getReadyEvents(): ServerToClientMessage[] {
    const ready: ServerToClientMessage[] = [];

    let next = this.buffer.get(this.nextExpectedSeq);
    while (next !== undefined) {
      ready.push(next);
      this.buffer.delete(this.nextExpectedSeq);
      this.nextExpectedSeq += 1;
      next = this.buffer.get(this.nextExpectedSeq);
    }

    return ready;
  }

  /**
   * Record that the event with the given `seq` has been fully applied
   * by the caller (e.g. reduced into application state).
   *
   * This only ever moves `highestProcessedSeq` forward — a stale or
   * out-of-order `markProcessed` call (smaller than the current value)
   * is a no-op, so callers do not need to pre-sort their
   * acknowledgements.
   *
   * Typical usage:
   * ```ts
   * for (const event of buffer.getReadyEvents()) {
   *   applyEvent(event);
   *   buffer.markProcessed(event.seq);
   * }
   * ```
   */
  public markProcessed(seq: number): void {
    if (seq > this.highestProcessedSeq) {
      this.highestProcessedSeq = seq;
    }
  }

  /**
   * Returns the highest `seq` confirmed via `markProcessed`. This is
   * the value to send as `last_seq` in a RESUME message after a
   * reconnect, so the server knows where to start replaying from.
   *
   * Returns 0 if nothing has been processed yet.
   */
  public getHighestProcessedSeq(): number {
    return this.highestProcessedSeq;
  }

  /**
   * Fully reset the buffer to its initial state: clears all buffered
   * (unemitted) events, resets the ordering cursor back to 1, and
   * resets the processed watermark back to 0.
   *
   * Use this when starting a brand-new session — e.g. the server
   * responded that the previous session/resume token has expired and
   * its event log can no longer be replayed, so all prior sequencing
   * state is meaningless and must be discarded.
   *
   * Do NOT call this for an ordinary reconnect+RESUME — in that case
   * the existing cursor and watermark are exactly what should be
   * preserved and sent back to the server.
   */
  public reset(): void {
    this.buffer.clear();
    this.nextExpectedSeq = 1;
    this.highestProcessedSeq = 0;
  }
}