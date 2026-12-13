import { useEffect, useReducer, useRef, useState } from 'react';
import { changeDeck, deckView, startDeck } from '../entities/deck';
import type { Deck, DeckEvent } from '../entities/deck';
import { shortlist } from '../service';

const sample = Array.from({ length: 23 }, (_, index) => ({
  id: `demo-${index + 1}`, title: `Demo track ${index + 1}`, bytes: (22 + index) * 1_000_000,
}));

type Event = DeckEvent | { type: 'replace'; deck: Deck };
const reduce = (deck: Deck, event: Event) => event.type === 'replace' ? event.deck : changeDeck(deck, event);

export function useDeck(targetGB: number) {
  const [deck, dispatch] = useReducer(reduce, startDeck([], [], targetGB));
  const [kind, setKind] = useState<'demo' | 'local' | null>(null);
  const [busy, setBusy] = useState(true);
  const [showList, setShowList] = useState(false);
  const [error, setError] = useState<'deckErrorLoad' | 'deckErrorSave' | null>(null);
  const active = useRef(false);
  const writes = useRef<Promise<void>>(Promise.resolve());
  const lastSaved = useRef<Deck['reviews'] | null>(null);

  useEffect(() => {
    active.current = true;
    let cancelled = false;
    void shortlist.open().then(({ tracks, reviews }) => {
      if (cancelled) return;
      lastSaved.current = reviews;
      dispatch({ type: 'replace', deck: startDeck(tracks, reviews, targetGB) });
      setKind('local');
    }).catch(() => { if (!cancelled) setError('deckErrorLoad'); })
      .finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; active.current = false; };
  }, [targetGB]);

  function update(event: DeckEvent) {
    if (busy) return;
    const next = changeDeck(deck, event);
    if (next === deck) return;
    dispatch(event);
  }

  useEffect(() => {
    if (kind !== 'local' || lastSaved.current === deck.reviews) return;
    const reviews = deck.reviews;
    lastSaved.current = reviews;
    writes.current = writes.current.catch(() => {}).then(() => shortlist.save(reviews)).then(() => {
      if (active.current) setError(null);
    }, () => {
      if (active.current) setError('deckErrorSave');
    });
  }, [deck.reviews, kind]);

  async function addTracks() {
    if (busy || kind !== 'local') return;
    setBusy(true);
    try {
      const tracks = await shortlist.pick();
      if (active.current) dispatch({ type: 'replace', deck: { ...deck, tracks } });
    } catch {
      if (active.current) setError('deckErrorLoad');
    } finally {
      if (active.current) setBusy(false);
    }
  }

  function demo() {
    if (busy || kind === 'demo' || deck.tracks.length > 0) return;
    setKind('demo');
    dispatch({ type: 'replace', deck: startDeck(sample, [], targetGB) });
    setError(null);
  }

  return { ...deckView(deck), remaining: deck.remaining, canUndo: deck.reviews.length > 0, busy, error, kind,
    showList, setShowList, demo, addTracks, update };
}
