import { NativeModules } from 'react-native';
import { readCatalog, readReviews } from './entities/deck';
import type { Review } from './entities/deck';

type NativeDeck = {
  selectionCatalog(): Promise<unknown>;
  loadPhoneReviews(): Promise<string>;
  savePhoneReviews(json: string): Promise<void>;
  pick(): Promise<unknown>;
};

function requireDeck() {
  const native = NativeModules.MusicBeeLocalAudio as NativeDeck | undefined;
  if (!native?.selectionCatalog || !native?.loadPhoneReviews || !native?.savePhoneReviews) {
    throw new Error('Native shortlist adapter unavailable');
  }
  return native;
}

export const shortlist = {
  async open() {
    const native = requireDeck();
    const [catalog, saved] = await Promise.all([native.selectionCatalog(), native.loadPhoneReviews()]);
    return { tracks: readCatalog(catalog), reviews: readReviews(saved) };
  },
  async pick() {
    await requireDeck().pick();
    return readCatalog(await requireDeck().selectionCatalog());
  },
  save(reviews: Review[]) {
    return requireDeck().savePhoneReviews(JSON.stringify(reviews));
  },
};
