export interface TrackMetadata {
  readonly artist: string;
  readonly title: string;
  readonly durationMs: number;
  readonly album?: string;
  readonly albumArtist?: string;
  readonly trackNumber?: number;
  readonly mbid?: string;
}

export type PlaybackEvent =
  | { readonly type: "started"; readonly playId: string; readonly track: TrackMetadata; readonly startedAtMs: number }
  | { readonly type: "progress"; readonly playId: string; readonly listenedMs: number }
  | { readonly type: "ended"; readonly playId: string };

export interface Scrobble {
  readonly playId: string;
  readonly track: TrackMetadata;
  readonly startedAtMs: number;
}

export function eligibleAfterMs(track: TrackMetadata): number | null {
  if (!Number.isFinite(track.durationMs) || track.durationMs <= 30_000) return null;
  return Math.min(track.durationMs / 2, 240_000);
}

export function normalizeTrack(track: TrackMetadata): TrackMetadata | null {
  const artist = track.artist.trim();
  const title = track.title.trim();
  if (!artist || !title || artist.length > 512 || title.length > 512 || eligibleAfterMs(track) === null) return null;
  const album = track.album?.trim().slice(0, 512) || undefined;
  const albumArtist = track.albumArtist?.trim().slice(0, 512) || undefined;
  const trackNumber = Number.isSafeInteger(track.trackNumber) && (track.trackNumber ?? 0) > 0 ? track.trackNumber : undefined;
  const mbid = track.mbid?.trim();
  return {
    artist, title, durationMs: track.durationMs,
    ...(album && { album }),
    ...(albumArtist && { albumArtist }),
    ...(trackNumber && { trackNumber }),
    ...(mbid && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(mbid) && { mbid }),
  };
}
