import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { createLastFmRuntime } from '../runtime';
import type { Host } from '../runtime';
import { createListeningObserver } from '../entities/listening';
import type { Sample } from '../entities/listening';

const origin = 1_800_000_000_000;
const sample = (positionMs: number, fields?: Partial<Sample>): Sample => ({
  status: 'playing', track: { id: 'local://never-serialize', artist: 'Tagged Artist', title: 'Tagged Track' },
  durationMs: 40_000, positionMs, ...fields,
});

function fixture() {
  const sent: unknown[] = [];
  const queue = new Map<string, string>();
  const account = { scope: 'account-1', name: 'Test Profile' };
  let now = origin;
  let authorized = false;
  const host: Host = {
    async restore() { return null; },
    async startAuthorization() { return 'browser-open'; },
    async finishAuthorization() { return authorized ? account : null; },
    async disconnect() { authorized = false; },
    async readQueue(key) { return queue.get(key) ?? null; },
    async writeQueue(key, snapshot) { queue.set(key, snapshot); },
    async removeQueue(key) { queue.delete(key); },
    async send(scope, { playId, startedAtMs, track }) { sent.push({ scope, event: { playId, startedAtMs, track } }); return { kind: 'accepted' }; },
  };
  const runtime = createLastFmRuntime(host, () => now, () => 'test');
  return { runtime, sent, queue, authorize() { authorized = true; }, at(ms: number) { now = origin + ms; } };
}
const settle = () => new Promise<void>(resolve => { setImmediate(resolve); });

test('offline build cannot open auth or create a queue', async () => {
  const runtime = createLastFmRuntime(undefined);
  await runtime.restore();
  await runtime.connect();
  runtime.observe(sample(0));
  equal(runtime.getSnapshot().available, false);
  equal(runtime.getSnapshot().account, null);
});

test('counts playback but never a seek, suspended gap, or a long pause', () => {
  const observer = createListeningObserver(() => 'play');
  equal(observer.observe(sample(0), origin)[0]?.type, 'started');
  deepEqual(observer.observe(sample(12_000, { discontinuity: true }), origin + 100), []);
  deepEqual(observer.observe(sample(14_000), origin + 12100), []);
  deepEqual(observer.observe(sample(14_500, { status: 'paused' }), origin + 12600), []);
  deepEqual(observer.observe(sample(14_500), origin + 15600), []);
  for (let tick = 1; tick < 20; tick++) {
    deepEqual(observer.observe(sample(14_500 + tick * 1000), origin + 15600 + tick * 1000), []);
  }
  // The sample interval is <= 1500 ms, but the seek and pause did not advance the accounting.
  deepEqual(observer.observe(sample(34_500), origin + 35600), [{ type: 'progress', playId: 'play', listenedMs: 20_000 }]);
  deepEqual(observer.observe(sample(34_600), origin + 35700), []);
});

test('fixture account connects only after browser approval; one eligible play sends no local identifier', async () => {
  const f = fixture();
  f.runtime.observe(sample(0));
  await f.runtime.connect();
  await f.runtime.finish();
  equal(f.runtime.getSnapshot().issue, 'authorization');
  equal(f.sent.length, 0);
  f.authorize();
  await f.runtime.finish();
  for (let offset = 0; offset <= 22_000; offset += 1000) {
    f.at(offset);
    f.runtime.observe(sample(offset));
  }
  await settle();
  deepEqual(f.sent, [{ scope: 'account-1', event: { playId: origin + ':test:1', startedAtMs: origin,
    track: { artist: 'Tagged Artist', title: 'Tagged Track', durationMs: 40_000 } } }]);
  const persisted = [...f.queue.values()].join('');
  equal(persisted.includes('never-serialize'), false);
  equal(persisted.includes('Tagged Track'), false);
  await f.runtime.disconnect();
  equal(f.queue.size, 0);
  f.runtime.observe(sample(0));
  equal(f.runtime.getSnapshot().account, null);
});

test('untagged, exactly 30 seconds, and replaced tracks cannot contribute to a later listen', () => {
  const observer = createListeningObserver(() => 'play');
  deepEqual(observer.observe(sample(0, { track: undefined }), origin), []);
  deepEqual(observer.observe(sample(0, { durationMs: 30000 }), origin + 100), []);
  observer.observe(sample(0), origin + 200);
  deepEqual(observer.observe(sample(0, { track: undefined }), origin + 300), [{ type: 'ended', playId: 'play' }]);
});
