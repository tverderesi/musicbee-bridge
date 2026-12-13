import { createContext, useContext, type PropsWithChildren } from 'react';
import { useDeck } from './hooks/use-deck';

const Context = createContext<ReturnType<typeof useDeck> | null>(null);
export function DeckProvider({ children, targetGB }: PropsWithChildren<{ targetGB: number }>) {
  const deck = useDeck(targetGB);
  return <Context.Provider value={deck}>{children}</Context.Provider>;
}
export function useDeckView() {
  const deck = useContext(Context);
  if (!deck) throw new Error('DeckProvider is required');
  return deck;
}
