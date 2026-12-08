import { SafeAreaView, StatusBar, StyleSheet } from 'react-native';
import { useMusicColors } from '../components/music-ui';
import { Player } from '../components/player';
import { PlaybackProvider } from '../store';

export function PlayerPage({ onToSync }: { onToSync: () => void }) {
  const colors = useMusicColors();
  return <SafeAreaView style={[styles.area, { backgroundColor: colors.bg }]}>
    <StatusBar barStyle={colors.bg === '#f8f9fd' ? 'dark-content' : 'light-content'} />
    <PlaybackProvider><Player onToSync={onToSync} /></PlaybackProvider>
  </SafeAreaView>;
}
const styles = StyleSheet.create({ area: { flex: 1 } });
