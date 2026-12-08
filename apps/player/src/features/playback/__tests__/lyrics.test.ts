import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeLyricIndex, maxLyricsLength, parseLyrics } from '../entities/lyrics';

test('reads BOM and mixed newlines, sorts timestamps, expands repeats, and strips inline word cues', () => {
  assert.deepEqual(parseLyrics('\uFEFF[ti:A Song]\r\n[01:01.3]Late\r[0:03.025][00:12:40]<00:03.025>Óla <00:03.100>mundo\n[0:08]'), [
    { timeMs: 3025, text: 'Óla mundo' },
    { timeMs: 8000, text: '' },
    { timeMs: 12400, text: 'Óla mundo' },
    { timeMs: 61300, text: 'Late' },
  ]);
});

test('advances by a positive file offset, delays for a negative one, and preserves simultaneous text', () => {
  assert.deepEqual(parseLyrics('[00:00.10]Intro\n[00:01][00:01]Chorus\n[00:01]Refrão\n[offset:+300]'), [
    { timeMs: -200, text: 'Intro' },
    { timeMs: 700, text: 'Chorus\nRefrão' },
  ]);
  assert.equal(parseLyrics('[offset:-500]\n[00:01]Intro')[0]?.timeMs, 1500);
});

test('rejects oversized and malformed files, tolerates isolated malformed lines', () => {
  assert.deepEqual(parseLyrics('a'.repeat(maxLyricsLength + 1)), []);
  assert.deepEqual(parseLyrics('[00:01]'.repeat(5001)), []);
  assert.deepEqual(parseLyrics('hello\n[00:65.01]bad\n[00:00.9200]bad\n[00:02][00:70]bad\n[00:03]ok'), [
    { timeMs: 3000, text: 'ok' },
  ]);
});

test('chooses the active line at or before the current position, including backward seeks and pauses', () => {
  const lines = parseLyrics('[00:01]First\n[00:08]\n[00:10]Last');
  assert.deepEqual([0, 1000, 7999, 8000, 10000, 56555, 7999, 0, NaN].map(ms => activeLyricIndex(lines, ms)), [
    -1, 0, 0, 1, 2, 2, 0, -1, -1,
  ]);
  assert.equal(activeLyricIndex([], 6000), -1);
});
