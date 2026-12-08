import { createContext, useContext } from 'react';
import type { PropsWithChildren } from 'react';
import { usePlayback } from './hooks/use-playback';
import { useLyrics } from './hooks/use-lyrics';
import { useLibraryPreferences } from './hooks/use-library-preferences';

const Context = createContext<(ReturnType<typeof usePlayback> & { preferences: ReturnType<typeof useLibraryPreferences>; lyrics: ReturnType<typeof useLyrics> }) | null>(null);
export function PlaybackProvider({ children }: PropsWithChildren) {
  const playback = usePlayback();
  const preferences = useLibraryPreferences();
  const lyrics = useLyrics(playback.snapshot.trackId, playback.snapshot.positionMs);
  return <Context.Provider value={{ ...playback, preferences, lyrics }}>{children}</Context.Provider>;
}
export function usePlaybackView() {
  const playback = useContext(Context);
  if (!playback) throw new Error('PlaybackProvider must wrap the player');
  return playback;
}
