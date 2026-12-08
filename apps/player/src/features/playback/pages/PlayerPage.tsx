import { SafeAreaView, StyleSheet } from 'react-native';
import { Player } from '../components/player';
import { PlaybackProvider } from '../store';

export function PlayerPage() {
  return <SafeAreaView style={styles.area}><PlaybackProvider><Player /></PlaybackProvider></SafeAreaView>;
}
const styles = StyleSheet.create({ area: { backgroundColor: '#11131c', flex: 1 } });
