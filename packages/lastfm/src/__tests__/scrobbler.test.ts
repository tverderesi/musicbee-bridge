import { deepStrictEqual, equal, rejects } from "node:assert/strict";
import { test } from "node:test";
import { createLastFmScrobbler, createStringQueueStore } from "../index.ts";
import type { QueueSnapshot, SendScrobble, TrackMetadata } from "../index.ts";

const start = 1_800_000_000_000;
const metadata = { artist: " Björk ", title: "Jóga", durationMs: 80_000, album: "Homogenic" };

function fixture(send: SendScrobble = async () => ({ kind: "accepted" })) {
  let now = start;
  const data = new Map<string, string>();
  const queue = createStringQueueStore({
    async getItem(key) { return data.get(key) ?? null; },
    async setItem(key, value) { data.set(key, value); },
    async removeItem(key) { data.delete(key); },
  });
  const fresh = () => createLastFmScrobbler({ queue, now: () => now, send });
  const scrobbler = fresh();
  const setTime = (delta: number) => { now = start + delta; };
  const begin = (playId = "play-a", track: TrackMetadata = metadata) =>
    scrobbler.consume({ type: "started", playId, track, startedAtMs: now });
  const progress = (listenedMs: number, playId = "play-a") =>
    scrobbler.consume({ type: "progress", playId, listenedMs });
  return { queue, data, fresh, scrobbler, setTime, begin, progress };
}

test("off by default; rejects too-short or untagged tracks", async () => {
  let sends = 0;
  const f = fixture(async () => { sends++; return { kind: "accepted" }; });
  equal(await f.begin(), "disabled");
  await f.scrobbler.flush();
  equal(f.data.size, 0);
  f.scrobbler.enable("account");
  equal(await f.begin("short", { ...metadata, durationMs: 30_000 }), "skipped");
  equal(await f.begin("untagged", { ...metadata, artist: " " }), "skipped");
  equal(await f.progress(100_000, "untagged"), "skipped");
  await f.scrobbler.flush();
  equal(sends, 0);
});

test("half listened, not a seek or wall time, enqueues one event", async () => {
  const f = fixture();
  f.scrobbler.enable("account");
  equal(await f.begin(), "recording");
  f.setTime(1_000);
  equal(await f.progress(75_000), "recording");
  f.setTime(50_000);
  equal(await f.progress(39_999), "recording");
  equal(await f.progress(40_000), "queued");
  equal(await f.progress(41_000), "duplicate");
  const snapshot = await f.queue.load("account");
  equal(snapshot?.items[0].track.artist, "Björk");
  equal(snapshot?.items[0].startedAtMs, start);
});

test("four-minute cap and durable dedup across process restarts", async () => {
  const sent: string[] = [];
  const f = fixture(async (_scope, event) => { sent.push(event.playId); return { kind: "accepted" }; });
  f.scrobbler.enable("account");
  await f.begin("episode", { ...metadata, durationMs: 3_600_000 });
  f.setTime(240_000);
  equal(await f.progress(240_000, "episode"), "queued");
  const restarted = f.fresh();
  restarted.enable("account");
  equal((await restarted.flush()).accepted, 1);
  await restarted.consume({ type: "started", playId: "episode", track: metadata, startedAtMs: start });
  equal(await restarted.consume({ type: "progress", playId: "episode", listenedMs: 240_000 }), "duplicate");
  equal((await restarted.flush()).accepted, 0);
  deepStrictEqual(sent, ["episode"]);
  const done = await f.queue.load("account");
  deepStrictEqual(Object.keys(done!.completed[0]).sort(), ["outcome", "playId", "recordedAtMs"]);
});

test("explicit remote retry uses durable provider cooldown", async () => {
  let calls = 0;
  const f = fixture(async () => ++calls === 1 ? { kind: "retry", retryAfterMs: 120_000 } : { kind: "accepted" });
  f.scrobbler.enable("account");
  await f.begin();
  f.setTime(40_000);
  await f.progress(40_000);
  equal((await f.scrobbler.flush()).pending, 1);
  const restarted = f.fresh();
  restarted.enable("account");
  f.setTime(159_999);
  equal((await restarted.flush()).pending, 1);
  equal(calls, 1);
  f.setTime(160_000);
  equal((await restarted.flush()).accepted, 1);
});

test("blocked session preserves pending data without using a different account", async () => {
  let calls = 0;
  const f = fixture(async () => { calls++; return { kind: "blocked", reason: "session" }; });
  f.scrobbler.enable("account-a");
  await f.begin();
  f.setTime(40_000);
  await f.progress(40_000);
  equal((await f.scrobbler.flush()).blocked, "session");
  f.scrobbler.enable("account-b");
  equal((await f.scrobbler.flush()).pending, 0);
  equal(calls, 1);
  equal((await f.queue.load("account-a"))?.items.length, 1);
});

test("an unknown server outcome is not retried blindly", async () => {
  let calls = 0;
  const f = fixture(async () => { calls++; throw new Error("Dropped response"); });
  f.scrobbler.enable("account");
  await f.begin();
  f.setTime(40_000);
  await f.progress(40_000);
  equal((await f.scrobbler.flush()).uncertain, 1);
  await f.scrobbler.flush();
  equal(calls, 1);
  equal((await f.queue.load("account"))?.completed[0].outcome, "uncertain");
});

test("a crash leaving a sending marker never replays it", async () => {
  let calls = 0;
  const f = fixture(async () => { calls++; return { kind: "accepted" }; });
  const snapshot: QueueSnapshot = {
    version: 1, completed: [], items: [{
      playId: "interrupted", track: metadata, startedAtMs: start, dueAtMs: start, attempts: 0, state: "sending",
    }],
  };
  await f.queue.save("account", snapshot);
  f.scrobbler.enable("account");
  equal((await f.scrobbler.flush()).uncertain, 1);
  equal(calls, 0);
  equal((await f.queue.load("account"))?.completed[0].outcome, "uncertain");
});

test("disconnect aborts the active request and purges the old account queue", async () => {
  let didEnter!: () => void;
  const entered = new Promise<void>((resolve) => { didEnter = resolve; });
  let aborted = false;
  const f = fixture(async (_scope, _item, signal) => {
    didEnter();
    await new Promise<void>((resolve) => signal.addEventListener("abort", () => { aborted = true; resolve(); }, { once: true }));
    return { kind: "uncertain" };
  });
  f.scrobbler.enable("account");
  await f.begin();
  f.setTime(40_000);
  await f.progress(40_000);
  const flushing = f.scrobbler.flush();
  await entered;
  await Promise.all([flushing, f.scrobbler.disable()]);
  equal(aborted, true);
  equal(await f.queue.load("account"), null);
  equal(await f.begin(), "disabled");
});

test("malformed local state fails closed", async () => {
  const f = fixture();
  f.data.set("musicbee-bridge.lastfm.queue.v1:account", '{"version":1,"items":[{ "state":"sending" }],"completed":[]}');
  f.scrobbler.enable("account");
  await rejects(f.scrobbler.flush(), /queue data cannot be read/);
});
