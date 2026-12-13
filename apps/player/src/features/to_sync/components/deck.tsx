import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { bytesPerGB } from '../../../phone-storage-target';
import { useDeckView } from '../store';
import { SwipeCard } from './swipe-card';

function Button({ label, onPress, disabled, filled }: {
  label: string; onPress: () => void; disabled?: boolean; filled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
    onPress={onPress} style={[styles.button, filled && styles.filled, disabled && styles.disabled]}>
    <Text style={styles.buttonText}>{label}</Text>
  </Pressable>;
}

export function Deck({ onBack }: { onBack: () => void }) {
  const { t, i18n } = useTranslation();
  const deck = useDeckView();
  const number = (value: number) => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }).format(value);
  const fileSize = (bytes: number) => t('deckMB', { size: number(bytes / 1_000_000) });
  const review = (keep: boolean) => {
    if (deck.current) deck.update({ type: 'review', id: deck.current.id, choice: keep ? 'keep' : 'skip' });
  };
  return <View style={styles.page}>
    <View style={styles.row}>
      <Button label={t('deckBack')} onPress={onBack} />
      <Button label={t(deck.showList ? 'deckReview' : 'deckList')} onPress={() => deck.setShowList(!deck.showList)} />
      {deck.kind === 'local' && <Button label={t('addFiles')} disabled={deck.busy}
        onPress={() => { void deck.addTracks(); }} />}
    </View>
    <Text accessibilityRole="header" style={styles.title}>{t(deck.showList ? 'deckList' : 'deckTitle')}</Text>
    <Text accessibilityLiveRegion="polite" style={styles.detail}>
      {t('deckBudget', { used: number(deck.bytes / bytesPerGB), total: number(deck.targetBytes / bytesPerGB) })}
    </Text>
    {deck.overBudget && <Text accessibilityRole="alert" style={styles.detail}>{t('deckOverTarget')}</Text>}
    {deck.kind === 'demo' && <Text style={styles.detail}>{t('deckDemoMode')}</Text>}
    {deck.error && <Text accessibilityRole="alert" style={styles.detail}>{t(deck.error)}</Text>}
    {deck.showList ? <FlatList data={deck.playlist} keyExtractor={track => track.id}
      ListHeaderComponent={<Text style={styles.detail}>{t('deckNoTransfer')}</Text>}
      ListEmptyComponent={<Text style={styles.detail}>{t('deckEmptyList')}</Text>}
      renderItem={({ item }) => <Text style={styles.listItem}>{item.title} · {fileSize(item.bytes)}</Text>} />
      : !deck.busy && deck.current ? <View style={styles.content}>
        <Text style={styles.detail}>{t('deckRound', { count: Math.min(deck.remaining, deck.unreviewed) })}</Text>
        <SwipeCard key={deck.current.id} title={deck.current.title} size={fileSize(deck.current.bytes)}
          hint={t('deckHint')} onSwipe={review} />
        {!deck.fits && <Text accessibilityRole="alert" style={styles.detail}>{t('deckTooBig')}</Text>}
        <View style={styles.row}>
          <Button label={t('deckSkip')} onPress={() => review(false)} />
          <Button label={t('deckKeep')} onPress={() => review(true)} disabled={!deck.fits} filled />
        </View>
      </View> : <View style={styles.content}>
        <Text style={styles.detail}>{t(deck.busy ? 'deckLoading' : deck.unreviewed ? 'deckRoundDone' :
          deck.canUndo ? 'deckAllDone' : 'deckNoTracks')}</Text>
        {!deck.busy && deck.unreviewed > 0 && !deck.current && <Button label={t('deckNextRound')}
          onPress={() => deck.update({ type: 'nextRound' })} filled />}
        {!deck.busy && !deck.canUndo && !deck.unreviewed && deck.kind !== 'demo' &&
          <Button label={t('deckDemo')} onPress={deck.demo} />}
      </View>}
    <View style={styles.row}><Button label={t('deckUndo')} disabled={!deck.canUndo || deck.busy}
      onPress={() => deck.update({ type: 'undo' })} /></View>
  </View>;
}
const styles = StyleSheet.create({
  page: { flex: 1, padding: 18, gap: 12, backgroundColor: '#151121' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  title: { color: '#f3edff', fontSize: 27, fontWeight: '800' },
  detail: { color: '#d5caeb', marginVertical: 2 },
  content: { gap: 12 },
  button: { minHeight: 44, paddingVertical: 10, paddingHorizontal: 13, borderRadius: 10, backgroundColor: '#39304e',
    justifyContent: 'center' },
  buttonText: { color: '#fff', fontWeight: '700' },
  filled: { backgroundColor: '#6850b0' },
  disabled: { opacity: 0.45 },
  listItem: { paddingVertical: 9, color: '#f3edff' },
});
