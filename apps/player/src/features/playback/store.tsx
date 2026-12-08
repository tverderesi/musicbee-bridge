import { createContext, useContext } from 'react';
import type { PropsWithChildren } from 'react';
import { usePlayback } from './hooks/use-playback';
import { useLibraryPreferences } from './hooks/use-library-preferences';

const Context = createContext<(ReturnType<typeof usePlayback> & { preferences: ReturnType<typeof useLibraryPreferences> }) | null>(null);
export function PlaybackProvider({ children }: PropsWithChildren) {
  const playback = usePlayback();
  const preferences = useLibraryPreferences();
  return <Context.Provider value={{ ...playback, preferences }}>{children}</Context.Provider>;
}
export function usePlaybackView() {
  const playback = useContext(Context);
  if (!playback) throw new Error('PlaybackProvider must wrap the player');
  return playback;
}
