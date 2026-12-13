import { z } from 'zod';
import type { LocalTrack } from './playback';
import { phoneTargetGBSchema } from '../../../phone-storage-target';

export const tabs = ['tracks', 'albums', 'artists', 'folders', 'playlists', 'favorites', 'genres', 'composers'] as const;
export type Tab = typeof tabs[number];
export type GroupTab = 'albums' | 'artists' | 'folders' | 'genres' | 'composers';
export type Group = { id: string; label: string | null; subtitle?: string; tracks: LocalTrack[] };

const playlist = z.object({ id: z.string(), name: z.string().trim().min(1).max(80), trackIds: z.array(z.string()) });
export const preferencesSchema = z.object({
  favorites: z.array(z.string()), playlists: z.array(playlist),
  phoneTargetGB: phoneTargetGBSchema.optional().catch(undefined),
});
export type Preferences = z.infer<typeof preferencesSchema>;
export const emptyPreferences: Preferences = { favorites: [], playlists: [] };

export function groupTracks(tracks: LocalTrack[], tab: GroupTab, locale: string): Group[] {
  const groups = new Map<string, Group>();
  for (const track of tracks) {
    const label = (tab === 'albums' ? track.album : tab === 'artists' ? track.artist : tab === 'genres' ? track.genre : tab === 'composers' ? track.composer : track.folder) ?? null;
    const subtitle = tab === 'albums' && label ? track.albumArtist ?? track.artist : undefined;
    const id = JSON.stringify([label, subtitle]);
    const group = groups.get(id);
    if (group) group.tracks.push(track);
    else groups.set(id, { id, label, subtitle, tracks: [track] });
  }
  if (tab === 'albums') {
    for (const group of groups.values()) {
      group.tracks.sort((a, b) => (a.disc ?? 1) - (b.disc ?? 1)
        || (a.track ?? 10_000) - (b.track ?? 10_000));
    }
  }
  const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  return Array.from(groups.values()).sort((a, b) => {
    if (!a.label) return Number(!!b.label);
    if (!b.label) return -1;
    return collator.compare(a.label, b.label) || collator.compare(a.subtitle ?? '', b.subtitle ?? '');
  });
}

export function matchingTracks(tracks: LocalTrack[], query: string, locale: string): LocalTrack[] {
  const normalize = (value: string) => value.toLocaleLowerCase(locale).normalize('NFD').replace(/\p{M}/gu, '');
  const terms = normalize(query.trim()).split(/\s+/).filter(Boolean);
  if (!terms.length) return tracks;
  return tracks.filter(track => {
    const metadata = normalize([track.title, track.artist, track.album, track.folder, track.genre, track.composer].join(' '));
    return terms.every(term => metadata.includes(term));
  });
}

export function namedPlaylists(tracks: LocalTrack[], preferences: Preferences): Group[] {
  const byId = new Map(tracks.map(track => [track.id, track]));
  return [{ id: 'favorites', label: null, trackIds: preferences.favorites }, ...preferences.playlists].map(item => ({
    id: item.id, label: 'label' in item ? null : item.name,
    tracks: item.trackIds.flatMap(id => { const track = byId.get(id); return track ? [track] : []; }),
  }));
}
