import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adjacentTrack, clampPosition, formatTime, localTracksSchema, mergeTracks, snapshotSchema } from '../entities/playback';

const tracks = [{ id: 'first', title: 'First' }, { id: 'second', title: 'Second' }];

test('preserves queue order and deduplicates repeated picker entries', () => {
  assert.deepEqual(mergeTracks([tracks[0]], [tracks[0], tracks[1], tracks[1]]), tracks);
});
test('queue navigation does not wrap or advance an unknown entry', () => {
  assert.equal(adjacentTrack(tracks, null, 1), tracks[0]);
  assert.equal(adjacentTrack(tracks, 'first', 1), tracks[1]);
  assert.equal(adjacentTrack(tracks, 'second', -1), tracks[0]);
  assert.equal(adjacentTrack(tracks, 'missing', 1), undefined);
  assert.equal(adjacentTrack(tracks, 'second', 1), undefined);
  assert.equal(adjacentTrack(tracks, 'first', -1), undefined);
});
test('seek and time display are bounded', () => {
  assert.equal(clampPosition(-10, 5000), 0);
  assert.equal(clampPosition(5046, 5000), 5000);
  assert.equal(formatTime(65321), '1:05');
});
test('native data is validated at the service boundary', () => {
  assert.equal(localTracksSchema.safeParse([{ id: '', title: 'Invalid' }]).success, false);
  assert.equal(snapshotSchema.safeParse({ trackId: null, durationMs: -1, positionMs: 1, status: 'finished' }).success, false);
});
