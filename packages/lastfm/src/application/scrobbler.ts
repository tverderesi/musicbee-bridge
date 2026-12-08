import { eligibleAfterMs, normalizeTrack } from "../domain/playback.ts";
import type { PlaybackEvent, Scrobble } from "../domain/playback.ts";
import type { PendingScrobble, QueueSnapshot, QueueStore, SendOutcome, SendScrobble, Tombstone } from "./queue.ts";

const maxAgeMs = 14 * 24 * 60 * 60_000;
const maxQueue = 1_000;
const maxCompleted = 10_000;
const minDelayMs = 30_000;
const maxDelayMs = 6 * 60 * 60_000;
const empty = (): QueueSnapshot => ({ version: 1, items: [], completed: [] });

export type ConsumeResult = "disabled" | "recording" | "skipped" | "queued" | "duplicate" | "queue-full";
export interface FlushResult {
  readonly accepted: number;
  readonly ignored: number;
  readonly uncertain: number;
  readonly pending: number;
  readonly blocked?: "session" | "configuration";
}

export function createLastFmScrobbler({
  queue, send, now = Date.now,
}: {
  readonly queue: QueueStore;
  readonly send: SendScrobble;
  readonly now?: () => number;
}) {
  let scope: string | null = null;
  let playback: Scrobble | null = null;
  let inFlight: AbortController | null = null;
  let generation = 0;
  let tail: Promise<void> = Promise.resolve();

  function serial<T>(operation: () => Promise<T>): Promise<T> {
    const next = tail.then(operation);
    tail = next.then(() => undefined, () => undefined);
    return next;
  }

  // A persisted sending marker means the provider may have received the request before a crash.
  // Never silently send the same listening event again if the provider's outcome is unknown.
  function cleanup(snapshot: QueueSnapshot, nowMs: number): QueueSnapshot {
    const complete = [...snapshot.completed.filter((entry) => entry.recordedAtMs > nowMs - maxAgeMs)];
    const items = snapshot.items.filter((entry) => {
      const outcome = entry.state === "sending" ? "uncertain" : entry.startedAtMs <= nowMs - maxAgeMs ? "expired" : null;
      if (outcome) complete.push({ playId: entry.playId, recordedAtMs: nowMs, outcome });
      return outcome === null;
    });
    return { version: 1, items, completed: complete.slice(-maxCompleted) };
  }

  function enable(accountScope: string): void {
    if (!accountScope.trim() || accountScope.length > 128) throw new Error("A valid account scope is required");
    if (accountScope === scope) return;
    scope = accountScope;
    playback = null;
    generation++;
    inFlight?.abort();
  }

  function disable(): Promise<void> {
    const previous = scope;
    scope = null;
    playback = null;
    generation++;
    inFlight?.abort();
    return serial(async () => { if (previous !== null) await queue.clear(previous); });
  }

  function consume(event: PlaybackEvent): Promise<ConsumeResult> {
    const account = scope;
    const epoch = generation;
    return serial(async () => {
      if (!account || epoch !== generation) return "disabled";
      if (!event.playId || event.playId.length > 128) return "skipped";
      if (event.type === "started") {
        if (playback?.playId === event.playId) return "duplicate";
        const track = normalizeTrack(event.track);
        const time = now();
        if (!track || !Number.isSafeInteger(event.startedAtMs) || event.startedAtMs <= 0 ||
            event.startedAtMs > time || event.startedAtMs <= time - maxAgeMs) {
          playback = null;
          return "skipped";
        }
        playback = { playId: event.playId, track, startedAtMs: event.startedAtMs };
        return "recording";
      }
      if (playback?.playId !== event.playId) return "skipped";
      if (event.type === "ended") {
        playback = null;
        return "skipped";
      }
      const threshold = eligibleAfterMs(playback.track);
      if (threshold === null || !Number.isFinite(event.listenedMs) || event.listenedMs < threshold) return "recording";
      const scrobble = playback;
      const time = now();
      if (event.listenedMs > time - scrobble.startedAtMs) return "recording";
      const snapshot = cleanup(await queue.load(account) ?? empty(), time);
      if (epoch !== generation) return "disabled";
      if (snapshot.items.some((entry) => entry.playId === scrobble.playId) ||
          snapshot.completed.some((entry) => entry.playId === scrobble.playId)) return "duplicate";
      if (snapshot.items.length >= maxQueue) return "queue-full";
      const pending: PendingScrobble = { ...scrobble, state: "pending", dueAtMs: time, attempts: 0 };
      await queue.save(account, { ...snapshot, items: [...snapshot.items, pending] });
      return "queued";
    });
  }

  function flush({ limit = 25 }: { readonly limit?: number } = {}): Promise<FlushResult> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) return Promise.reject(new Error("Invalid flush limit"));
    const account = scope;
    const epoch = generation;
    return serial(async () => {
      let accepted = 0;
      let ignored = 0;
      let uncertain = 0;
      if (!account || epoch !== generation) return { accepted, ignored, uncertain, pending: 0 };
      const saved = await queue.load(account) ?? empty();
      uncertain += saved.items.filter((item) => item.state === "sending").length;
      let snapshot = cleanup(saved, now());
      if (epoch !== generation) return { accepted, ignored, uncertain, pending: snapshot.items.length };
      if (snapshot.items.length !== saved.items.length || snapshot.completed.length !== saved.completed.length) {
        await queue.save(account, snapshot);
      }
      for (let i = 0; i < limit && epoch === generation; i++) {
        const time = now();
        const item = snapshot.items[0];
        if (!item || item.dueAtMs > time) break; // FIFO, including provider cooldown.
        const controller = new AbortController();
        inFlight = controller;
        const replace = (entry: PendingScrobble): QueueSnapshot => ({
          ...snapshot, items: snapshot.items.map((candidate) => candidate.playId === item.playId ? entry : candidate),
        });
        try {
          await queue.save(account, replace({ ...item, state: "sending" }));
          if (epoch !== generation) {
            await queue.save(account, replace(item));
            break;
          }
          let outcome: SendOutcome;
          try { outcome = await send(account, item, controller.signal); }
          catch { outcome = { kind: "uncertain" }; }

          if (outcome.kind === "retry" || outcome.kind === "blocked") {
            const attempts = item.attempts + 1;
            const fallback = Math.min(maxDelayMs, minDelayMs * 2 ** Math.min(attempts - 1, 10));
            const providerDelay = outcome.kind === "retry" && Number.isFinite(outcome.retryAfterMs)
              ? outcome.retryAfterMs ?? 0 : 0;
            const delay = outcome.kind === "blocked" ? 0 : Math.max(fallback, Math.min(maxAgeMs, providerDelay));
            snapshot = replace({ ...item, attempts, dueAtMs: now() + delay });
            await queue.save(account, snapshot);
            if (outcome.kind === "blocked") return { accepted, ignored, uncertain, pending: snapshot.items.length, blocked: outcome.reason };
            break;
          }

          if (outcome.kind === "accepted") accepted++;
          else if (outcome.kind === "ignored") ignored++;
          else uncertain++;
          const tombstone: Tombstone = { playId: item.playId, recordedAtMs: now(), outcome: outcome.kind };
          snapshot = {
            ...snapshot, items: snapshot.items.filter((entry) => entry.playId !== item.playId),
            completed: [...snapshot.completed, tombstone].slice(-maxCompleted),
          };
          await queue.save(account, snapshot);
        } finally {
          if (inFlight === controller) inFlight = null;
        }
      }
      return { accepted, ignored, uncertain, pending: snapshot.items.length };
    });
  }
  return { enable, disable, consume, flush };
}
