import { SafeAreaView, StyleSheet } from 'react-native';
import { Player } from '../components/player';
import { PlaybackProvider } from '../store';

export function PlayerPage({ onToSync }: { onToSync: () => void }) {
  return <SafeAreaView style={styles.area}><PlaybackProvider><Player onToSync={onToSync} /></PlaybackProvider></SafeAreaView>;
}
const styles = StyleSheet.create({ area: { backgroundColor: '#11131c', flex: 1 } });
