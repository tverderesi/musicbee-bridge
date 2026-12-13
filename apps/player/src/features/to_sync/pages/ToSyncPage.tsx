import { SafeAreaView, StyleSheet } from 'react-native';
import { Deck } from '../components/deck';
import { DeckProvider } from '../store';

export function ToSyncPage({ onBack, targetGB }: { onBack: () => void; targetGB: number }) {
  return <SafeAreaView style={styles.area}><DeckProvider targetGB={targetGB}><Deck onBack={onBack} /></DeckProvider></SafeAreaView>;
}
const styles = StyleSheet.create({ area: { flex: 1, backgroundColor: '#151121' } });
