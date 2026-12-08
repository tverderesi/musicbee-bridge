import { createContext, useContext } from 'react';
import type { PropsWithChildren } from 'react';
import { usePlayback } from './hooks/use-playback';

const Context = createContext<ReturnType<typeof usePlayback> | null>(null);
export function PlaybackProvider({ children }: PropsWithChildren) {
  const playback = usePlayback();
  return <Context.Provider value={playback}>{children}</Context.Provider>;
}
export function usePlaybackView() {
  const playback = useContext(Context);
  if (!playback) throw new Error('PlaybackProvider must wrap the player');
  return playback;
}
