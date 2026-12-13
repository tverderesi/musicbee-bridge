import { z } from 'zod';

import { phoneTargetBytes, standardPhoneTargetGB } from '../../../phone-storage-target';

export const PHONE_TARGET_BYTES = phoneTargetBytes(standardPhoneTargetGB);
export const ROUND_SIZE = 20;
const trackSchema = z.object({
  id: z.string().min(1).max(128),
  title: z.string().min(1),
  bytes: z.number().int().positive(),
});
export type Track = z.infer<typeof trackSchema>;

export function readCatalog(value: unknown): Track[] {
  if (!Array.isArray(value)) throw new Error('Invalid catalog');
  const tracks = new Map<string, Track>();
  for (const item of value) {
    const parsed = trackSchema.safeParse(item);
    if (parsed.success && !tracks.has(parsed.data.id)) tracks.set(parsed.data.id, parsed.data);
  }
  return [...tracks.values()];
}
const reviewSchema = z.object({
  id: z.string().min(1).max(128),
  choice: z.enum(['keep', 'skip']),
});
export type Review = z.infer<typeof reviewSchema>;
export const readReviews = (json: string): Review[] => z.array(reviewSchema).max(2000).parse(JSON.parse(json));
export type Deck = { tracks: Track[]; reviews: Review[]; remaining: number; targetBytes: number };

export function startDeck(tracks: Track[], reviews: Review[] = [], targetGB = standardPhoneTargetGB): Deck {
  const completed = reviews.length % ROUND_SIZE;
  return { tracks, reviews, targetBytes: phoneTargetBytes(targetGB), remaining: reviews.length === 0 ? ROUND_SIZE : completed === 0 ? 0 : ROUND_SIZE - completed };
}

export function deckView(state: Deck) {
  const decisions = new Map(state.reviews.map(review => [review.id, review.choice]));
  const playlist = state.tracks.filter(track => decisions.get(track.id) === 'keep');
  const bytes = playlist.reduce((sum, track) => sum + track.bytes, 0);
  const unreviewed = state.tracks.filter(track => !decisions.has(track.id));
  const current = state.remaining > 0 ? unreviewed[0] : undefined;
  return { playlist, bytes, targetBytes: state.targetBytes, overBudget: bytes > state.targetBytes, unreviewed: unreviewed.length, current,
    fits: current !== undefined && current.bytes <= state.targetBytes - bytes };
}

export type DeckEvent =
  | { type: 'review'; id: string; choice: Review['choice'] }
  | { type: 'undo' }
  | { type: 'nextRound' };

export function changeDeck(state: Deck, event: DeckEvent): Deck {
  if (event.type === 'undo') {
    if (state.reviews.length === 0) return state;
    return { ...state, remaining: Math.min(ROUND_SIZE, state.remaining + 1), reviews: state.reviews.slice(0, -1) };
  }
  const view = deckView(state);
  if (event.type === 'nextRound') return state.remaining === 0 && view.unreviewed > 0
    ? { ...state, remaining: ROUND_SIZE } : state;
  if (event.id !== view.current?.id || (event.choice === 'keep' && !view.fits)) return state;
  return { ...state, remaining: state.remaining - 1, reviews: [...state.reviews, { id: event.id, choice: event.choice }] };
}
