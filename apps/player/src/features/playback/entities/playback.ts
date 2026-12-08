import { z } from 'zod';

export const localTrackSchema = z.object({
  id: z.string().min(1), title: z.string().min(1),
  taggedTitle: z.string().min(1).optional(),
  album: z.string().min(1).optional(), albumArtist: z.string().min(1).optional(),
  artist: z.string().min(1).optional(), folder: z.string().min(1).optional(),
  genre: z.string().min(1).optional(), composer: z.string().min(1).optional(),
});
export const localTracksSchema = z.array(localTrackSchema);
export type LocalTrack = z.infer<typeof localTrackSchema>;

export const snapshotSchema = z.object({
  trackId: z.string().nullable(),
  durationMs: z.number().nonnegative(),
  positionMs: z.number().nonnegative(),
  status: z.enum(['empty', 'ready', 'playing', 'paused', 'ended', 'error']),
});
export type Snapshot = z.infer<typeof snapshotSchema>;
export const emptySnapshot: Snapshot = { durationMs: 0, positionMs: 0, status: 'empty', trackId: null };

export function mergeTracks(existing: LocalTrack[], incoming: LocalTrack[]): LocalTrack[] {
  const queue = new Map(existing.map(track => [track.id, track]));
  for (const track of incoming) if (!queue.has(track.id)) queue.set(track.id, track);
  return [...queue.values()];
}

export function adjacentTrack(queue: LocalTrack[], trackId: string | null, offset: 1 | -1) {
  if (trackId === null) return offset === 1 ? queue[0] : undefined;
  const index = queue.findIndex(track => track.id === trackId);
  return index < 0 ? undefined : queue[index + offset];
}

export function clampPosition(positionMs: number, durationMs: number) {
  return Math.round(Math.max(0, Math.min(positionMs, durationMs)));
}

export function formatTime(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export type Repeat = 'off' | 'all' | 'one';

export function queuedNeighbor(queue: LocalTrack[], trackId: string | null, offset: 1 | -1, repeat: Repeat, automatic = false) {
  if (repeat === 'one' && automatic) return queue.find(track => track.id === trackId);
  const next = adjacentTrack(queue, trackId, offset);
  if (next || repeat !== 'all' || trackId === null || !queue.some(track => track.id === trackId)) return next;
  return offset === 1 ? queue[0] : queue.at(-1);
}

export function shuffleTracks(tracks: LocalTrack[], firstId: string | null, random = Math.random) {
  const shuffled = tracks.filter(track => track.id !== firstId);
  for (let end = shuffled.length - 1; end > 0; end -= 1) {
    const index = Math.floor(random() * (end + 1));
    [shuffled[index], shuffled[end]] = [shuffled[end]!, shuffled[index]!];
  }
  const first = tracks.find(track => track.id === firstId);
  return first ? [first, ...shuffled] : shuffled;
}
