import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { languages } from '../../../i18n';
import { formatTime } from '../entities/playback';
import { usePlaybackView } from '../store';

function Control({ label, onPress, disabled, selected }: {
  label: string; onPress: () => void; disabled?: boolean; selected?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled, selected }}
    style={[styles.button, selected && styles.selected, disabled && styles.disabled]} onPress={onPress} disabled={disabled}>
    <Text style={styles.label}>{label}</Text>
  </Pressable>;
}

export function Player() {
  const { t, i18n } = useTranslation();
  const playback = usePlaybackView();
  const { busy, queue, snapshot, volume, error } = playback;
  const hasTrack = snapshot.trackId !== null;
  const isPlaying = snapshot.status === 'playing';
  const activeTitle = queue.find(track => track.id === snapshot.trackId)?.title;

  return <View style={styles.page}>
    <View style={styles.header}>
      <View><Text accessibilityRole="header" style={styles.title}>{t('appTitle')}</Text>
        <Text style={styles.secondary}>{t('localOnly')}</Text></View>
      <Control label={t('addFiles')} onPress={playback.addFiles} disabled={busy || error === 'errorNative'} />
    </View>
    <View style={styles.card}>
      <Text style={styles.heading} numberOfLines={1}>{activeTitle ?? t('chooseTrack')}</Text>
      <Text style={styles.time}>{formatTime(snapshot.positionMs)} / {formatTime(snapshot.durationMs)}</Text>
      <View style={styles.bar} accessibilityElementsHidden>
        <View style={[styles.progress, { width: `${snapshot.durationMs > 0 ? Math.min(100, snapshot.positionMs / snapshot.durationMs * 100) : 0}%` }]} />
      </View>
      <View style={styles.row}>
        <Control label={t('previous')} onPress={() => { void playback.skip(-1); }} disabled={busy || !hasTrack || queue[0]?.id === snapshot.trackId} />
        <Control label={t('rewind')} onPress={() => { void playback.seekRelative(-15000); }} disabled={busy || !hasTrack} />
        <Control label={t(isPlaying ? 'pause' : 'play')} onPress={playback.togglePlayback} selected disabled={busy || queue.length === 0} />
        <Control label={t('forward')} onPress={() => { void playback.seekRelative(15000); }} disabled={busy || !hasTrack} />
        <Control label={t('next')} onPress={() => { void playback.skip(1); }} disabled={busy || queue.length === 0 || queue.at(-1)?.id === snapshot.trackId} />
      </View>
      <View style={styles.row}>
        <Control label={t('volume', { percent: Math.round(volume * 100) }) + ' −'} onPress={() => { void playback.adjustVolume(-0.1); }} disabled={busy || volume === 0 || error === 'errorNative'} />
        <Control label={t('volume', { percent: Math.round(volume * 100) }) + ' +'} onPress={() => { void playback.adjustVolume(0.1); }} disabled={busy || volume === 1 || error === 'errorNative'} />
      </View>
      {error && <Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text>}
    </View>
    <Text accessibilityRole="header" style={styles.heading}>{t('queue')}</Text>
    <FlatList data={queue} style={styles.queue} keyExtractor={track => track.id}
      ListEmptyComponent={<Text style={styles.secondary}>{t('emptyQueue')}</Text>}
      renderItem={({ item }) => <Control label={item.title} selected={item.id === snapshot.trackId}
        disabled={busy} onPress={() => { void playback.selectTrack(item); }} />} />
    <View style={styles.row}><Text style={styles.secondary}>{t('language')}</Text>
      {languages.map(([locale, label]) => <Control key={locale} label={label}
        selected={i18n.language === locale} onPress={() => { void i18n.changeLanguage(locale); }} />)}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  page: { backgroundColor: '#11131c', flex: 1, padding: 20, gap: 14 },
  header: { alignItems: 'center', justifyContent: 'space-between', flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  title: { color: '#eff1f6', fontSize: 30, fontWeight: '700' },
  heading: { color: '#eff1f6', fontSize: 18, fontWeight: '700' },
  secondary: { color: '#aeb7d0' },
  time: { color: '#c3cae0', fontVariant: ['tabular-nums'] },
  card: { backgroundColor: '#1c2131', gap: 12, padding: 14, borderRadius: 12 },
  row: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { backgroundColor: '#2f3851', paddingHorizontal: 12, paddingVertical: 9, borderRadius: 6 },
  selected: { backgroundColor: '#575198' },
  label: { color: '#fff', fontWeight: '500' },
  disabled: { opacity: 0.45 },
  bar: { backgroundColor: '#313850', borderRadius: 4, overflow: 'hidden', height: 4 },
  progress: { backgroundColor: '#a8a2ff', height: '100%' },
  queue: { flex: 1 },
  error: { color: '#ffb8be' },
});
