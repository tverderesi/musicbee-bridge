import type { Scrobble } from "../domain/playback.ts";

export interface PendingScrobble extends Scrobble {
  readonly state: "pending" | "sending";
  readonly attempts: number;
  readonly dueAtMs: number;
}

export interface Tombstone {
  readonly playId: string;
  readonly recordedAtMs: number;
  readonly outcome: "accepted" | "ignored" | "uncertain" | "expired";
}

/** Versioned snapshot. Use atomic replace and only one active writer per account scope. */
export interface QueueSnapshot {
  readonly version: 1;
  readonly items: readonly PendingScrobble[];
  readonly completed: readonly Tombstone[];
}

export interface QueueStore {
  load(scope: string): Promise<QueueSnapshot | null>;
  save(scope: string, snapshot: QueueSnapshot): Promise<void>;
  clear(scope: string): Promise<void>;
}

export type SendOutcome =
  | { readonly kind: "accepted" }
  | { readonly kind: "ignored"; readonly code: number }
  | { readonly kind: "retry"; readonly retryAfterMs?: number }
  | { readonly kind: "blocked"; readonly reason: "session" | "configuration" }
  | { readonly kind: "uncertain" };

/** Call only while opted in; the transport must resolve the session for this same scope. */
export type SendScrobble = (scope: string, scrobble: Scrobble, signal: AbortSignal) => Promise<SendOutcome>;
