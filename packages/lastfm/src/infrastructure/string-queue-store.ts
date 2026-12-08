import type { PendingScrobble, QueueSnapshot, QueueStore, Tombstone } from "../application/queue.ts";
import { normalizeTrack } from "../domain/playback.ts";
import type { TrackMetadata } from "../domain/playback.ts";

/** setItem must replace the complete value atomically and settle after it has been persisted. */
export interface AtomicStringStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null &&
  typeof value === "object" && !Array.isArray(value);
const isInteger = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isIdentifier = (value: unknown): value is string => typeof value === "string" && value.length >= 1 && value.length <= 128;

function decodeTrack(value: unknown): TrackMetadata | null {
  if (!isRecord(value) || typeof value.artist !== "string" || typeof value.title !== "string" ||
      typeof value.durationMs !== "number") return null;
  const { artist, title, durationMs, album, albumArtist, trackNumber, mbid } = value;
  return normalizeTrack({
    artist, title, durationMs,
    ...(typeof album === "string" && { album }),
    ...(typeof albumArtist === "string" && { albumArtist }),
    ...(typeof trackNumber === "number" && { trackNumber }),
    ...(typeof mbid === "string" && { mbid }),
  });
}

function decodeItem(value: unknown): PendingScrobble | null {
  if (!isRecord(value) || (value.state !== "pending" && value.state !== "sending") ||
      !isIdentifier(value.playId) || !isInteger(value.dueAtMs) || !isInteger(value.startedAtMs) ||
      value.startedAtMs === 0 || !isInteger(value.attempts)) return null;
  const track = decodeTrack(value.track);
  return track ? {
    state: value.state, playId: value.playId, track, dueAtMs: value.dueAtMs,
    startedAtMs: value.startedAtMs, attempts: value.attempts,
  } : null;
}

function decodeTombstone(value: unknown): Tombstone | null {
  if (!isRecord(value) || !isIdentifier(value.playId) || !isInteger(value.recordedAtMs) ||
      (value.outcome !== "accepted" && value.outcome !== "ignored" && value.outcome !== "uncertain" && value.outcome !== "expired")) return null;
  return { playId: value.playId, recordedAtMs: value.recordedAtMs, outcome: value.outcome };
}

function decodeSnapshot(input: string): QueueSnapshot {
  function corrupt(): never { throw new Error("Last.fm queue data cannot be read"); }
  if (input.length > 8_000_000) return corrupt();
  let value: unknown;
  try { value = JSON.parse(input); } catch { return corrupt(); }
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.items) ||
      value.items.length > 1_000 || !Array.isArray(value.completed) || value.completed.length > 10_000) return corrupt();
  const items: PendingScrobble[] = value.items.map((entry) => decodeItem(entry) ?? corrupt());
  const completed: Tombstone[] = value.completed.map((entry) => decodeTombstone(entry) ?? corrupt());
  const identifiers = new Set([...items.map((entry) => entry.playId), ...completed.map((entry) => entry.playId)]);
  if (identifiers.size !== items.length + completed.length) return corrupt();
  return { version: 1, items, completed };
}

export function createStringQueueStore(storage: AtomicStringStorage): QueueStore {
  const keyFor = (scope: string) => "musicbee-bridge.lastfm.queue.v1:" + encodeURIComponent(scope);
  return {
    async load(scope) {
      const raw = await storage.getItem(keyFor(scope));
      return raw === null ? null : decodeSnapshot(raw);
    },
    async save(scope, snapshot) {
      await storage.setItem(keyFor(scope), JSON.stringify(snapshot));
    },
    async clear(scope) {
      await storage.removeItem(keyFor(scope));
    },
  };
}
