import { useEffect, useRef, useState } from 'react';
import { audio } from '../service';
import { phoneTargetGBSchema } from '../../../phone-storage-target';
import { emptyPreferences, preferencesSchema } from '../entities/library';
import type { Preferences } from '../entities/library';

export function useLibraryPreferences() {
  const current = useRef(emptyPreferences);
  const [preferences, setPreferences] = useState(emptyPreferences);
  const [ready, setReady] = useState(!audio.preferencesAvailable);
  const [error, setError] = useState(false);
  const writable = useRef(!audio.preferencesAvailable);
  const queued = useRef(Promise.resolve());
  useEffect(() => {
    if (!audio.preferencesAvailable) return;
    let active = true;
    void audio.readPreferences().then((stored) => {
      if (!active) return;
      current.current = stored;
      setPreferences(stored);
      writable.current = true;
      setReady(true);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, []);

  function update(transform: (previous: Preferences) => Preferences): boolean {
    if (!writable.current) return false;
    const candidate = preferencesSchema.safeParse(transform(current.current));
    if (!candidate.success) return false;
    current.current = candidate.data;
    setPreferences(candidate.data);
    if (audio.preferencesAvailable) {
      queued.current = queued.current
        .then(() => audio.savePreferences(candidate.data))
        .then(() => setError(false))
        .catch(() => setError(true));
    }
    return true;
  }
  return {
    ready, error, ...preferences,
    setPhoneTarget: (gb: number) => {
      const parsed = phoneTargetGBSchema.safeParse(gb);
      return parsed.success && update(prev => ({ ...prev, phoneTargetGB: parsed.data }));
    },
    toggleFavorite: (id: string) => update(prev => ({
      ...prev, favorites: prev.favorites.includes(id) ? prev.favorites.filter(value => value !== id) : [...prev.favorites, id],
    })),
    createPlaylist: (name: string) => update(prev => ({
      ...prev, playlists: [...prev.playlists, { id: 'local:' + Date.now() + ':' + prev.playlists.length, name, trackIds: [] }],
    })),
    addToPlaylist: (playlistId: string, trackId: string) => update(prev => ({
      ...prev, playlists: prev.playlists.map(item => item.id !== playlistId || item.trackIds.includes(trackId)
        ? item : { ...item, trackIds: [...item.trackIds, trackId] }),
    })),
    removeFromPlaylist: (playlistId: string, trackId: string) => update(prev => ({
      ...prev, playlists: prev.playlists.map(item => item.id !== playlistId
        ? item : { ...item, trackIds: item.trackIds.filter(id => id !== trackId) }),
    })),
  };
}
