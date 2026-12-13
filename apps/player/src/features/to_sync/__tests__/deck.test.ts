import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeDeck, deckView, PHONE_TARGET_BYTES, readCatalog, readReviews, startDeck } from '../entities/deck';

const track = (id: string, bytes = 40_000_000) => ({ id, title: id, bytes });

test('keep adds one track, skip retains nothing, Undo reverses only the last choice', () => {
  const initial = startDeck([track('one'), track('two')]);
  const kept = changeDeck(initial, { type: 'review', id: 'one', choice: 'keep' });
  assert.deepEqual(deckView(kept).playlist.map(x => x.id), ['one']);
  assert.equal(deckView(kept).bytes, 40_000_000);
  const skipped = changeDeck(kept, { type: 'review', id: 'two', choice: 'skip' });
  assert.equal(deckView(skipped).unreviewed, 0);
  const undone = changeDeck(skipped, { type: 'undo' });
  assert.equal(deckView(undone).current?.id, 'two');
  assert.deepEqual(deckView(undone).playlist.map(x => x.id), ['one']);
});

test('blocks over-budget and stale gesture actions without changing the list', () => {
  const state = startDeck([track('fits', PHONE_TARGET_BYTES - 1), track('overflow', 2), track('small', 1)]);
  const almost = changeDeck(state, { type: 'review', id: 'fits', choice: 'keep' });
  assert.equal(changeDeck(almost, { type: 'review', id: 'fits', choice: 'skip' }), almost);
  assert.equal(changeDeck(almost, { type: 'review', id: 'overflow', choice: 'keep' }), almost);
  const next = changeDeck(almost, { type: 'review', id: 'overflow', choice: 'skip' });
  assert.equal(deckView(changeDeck(next, { type: 'review', id: 'small', choice: 'keep' })).bytes, PHONE_TARGET_BYTES);
});

test('rounds stop after 20 reviews without dropping the playlist', () => {
  let state = startDeck(Array.from({ length: 23 }, (_, i) => track(String(i))));
  for (let i = 0; i < 20; i++) state = changeDeck(state, { type: 'review', id: String(i), choice: 'keep' });
  assert.equal(state.remaining, 0);
  assert.equal(deckView(state).current, undefined);
  assert.equal(deckView(state).playlist.length, 20);
  const next = changeDeck(state, { type: 'nextRound' });
  assert.equal(deckView(next).current?.id, '20');
  assert.equal(deckView(next).playlist.length, 20);
});

test('rejects bogus sizes and duplicate IDs; expired grants do not count toward budget', () => {
  const catalog = readCatalog([track('one'), track('one', 400), track('zero', 0), track('float', 3.6)]);
  assert.deepEqual(catalog, [track('one')]);
  const saved = readReviews('[{"id":"missing","choice":"keep"},{"id":"one","choice":"skip"}]');
  assert.deepEqual(deckView(startDeck(catalog, saved)).playlist, []);
  assert.throws(() => readReviews('[{"id":"one","choice":"delete"}]'));
});

test('restores work in an interrupted round instead of starting it over', () => {
  const catalog = Array.from({ length: 25 }, (_, i) => track(String(i)));
  const reviews = catalog.slice(0, 19).map(item => ({ id: item.id, choice: 'keep' as const }));
  const loaded = startDeck(catalog, reviews);
  assert.equal(loaded.remaining, 1);
  const last = changeDeck(loaded, { type: 'review', id: '19', choice: 'skip' });
  assert.equal(deckView(startDeck(catalog, last.reviews)).current, undefined);
});

test('a lower storage target keeps previous choices and blocks additional keeps', () => {
  const catalog = [track('kept', 2_000_000_000), track('next', 1)];
  const already = [{ id: 'kept', choice: 'keep' as const }];
  const smaller = startDeck(catalog, already, 1);
  assert.equal(deckView(smaller).overBudget, true);
  assert.deepEqual(deckView(smaller).playlist.map(x => x.id), ['kept']);
  assert.equal(changeDeck(smaller, { type: 'review', id: 'next', choice: 'keep' }), smaller);
  assert.equal(changeDeck(smaller, { type: 'review', id: 'next', choice: 'skip' }).reviews.length, 2);
  const bigger = startDeck(catalog, already, 3);
  assert.equal(deckView(bigger).fits, true);
  assert.equal(deckView(bigger).targetBytes, 3_000_000_000);
  assert.equal(deckView(startDeck(catalog)).targetBytes, PHONE_TARGET_BYTES);
  assert.throws(() => startDeck(catalog, [], 0));
});
