import type { ReactNode } from 'react';
import { SafeAreaView, StatusBar, StyleSheet } from 'react-native';
import { useMusicColors } from '../components/music-ui';
import { Player } from '../components/player';
import { PlaybackProvider } from '../store';

export function PlayerPage({ onToSync, settingsContent }: { onToSync: (targetGB: number) => void; settingsContent?: ReactNode }) {
  const colors = useMusicColors();
  return <SafeAreaView style={[styles.area, { backgroundColor: colors.bg }]}>
    <StatusBar barStyle={colors.bg === '#f8f9fd' ? 'dark-content' : 'light-content'} />
    <PlaybackProvider><Player onToSync={onToSync} settingsContent={settingsContent} /></PlaybackProvider>
  </SafeAreaView>;
}
const styles = StyleSheet.create({ area: { flex: 1 } });
