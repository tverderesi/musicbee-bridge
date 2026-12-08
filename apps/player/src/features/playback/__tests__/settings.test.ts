import assert from 'node:assert/strict';
import test from 'node:test';
import { playbackRateSchema, playbackRates, sleepDeadline, sleepSecondsRemaining } from '../entities/settings';

test('timer uses a wall-clock deadline independent of paused playback, skips, speed, or suspended ticks', () => {
  const deadline = sleepDeadline(100, 15);
  assert.equal(sleepSecondsRemaining(deadline, 100), 900);
  assert.equal(sleepSecondsRemaining(deadline, deadline - 1), 1);
  assert.equal(sleepSecondsRemaining(deadline, deadline), 0);
  assert.equal(sleepSecondsRemaining(deadline, deadline + 60_000), 0);
});

test('only advertised playback rates can be set', () => {
  for (const rate of playbackRates) assert.equal(playbackRateSchema.parse(rate), rate);
  for (const rate of [0, 1.1, 3, NaN, Infinity]) assert.equal(playbackRateSchema.safeParse(rate).success, false);
});
