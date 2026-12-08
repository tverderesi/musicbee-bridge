import { useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { DisplayLyric } from '../hooks/use-lyrics';
import { usePlaybackView } from '../store';
import { MiniPlayer } from './now-playing';
import { MusicButton, MusicPill, useMusicColors } from './music-ui';

export function Lyrics({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation();
  const colors = useMusicColors();
  const player = usePlaybackView();
  const [following, setFollowing] = useState(true);
  const { lines, activeIndex, loading } = player.lyrics;
  const trackId = player.snapshot.trackId;
  const isSeekDisabled = player.busy || player.snapshot.durationMs <= 0;
  const active = lines?.[activeIndex];

  function renderLine(line: DisplayLyric, index: number) {
    const selected = index === activeIndex;
    if (!line.text) return <View style={styles.pause} />;
    return <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled: isSeekDisabled }}
      accessibilityLabel={t('lyricsSeek', { line: line.text, time: line.timeLabel })}
      onPress={() => { if (trackId) void player.seekAt(trackId, line.timeMs); }} disabled={isSeekDisabled}
      style={[styles.lyricRow, selected && { backgroundColor: colors.panel }]}>
      <Text style={[styles.timestamp, { color: colors.muted }]}>{line.timeLabel}</Text>
      <Text style={[styles.lyricText, { color: selected ? colors.accent : colors.text }]}>{line.text}</Text>
    </Pressable>;
  }

  return <View style={styles.root}>
    <View style={styles.header}>
      <MusicButton icon="back" label={t('nowPlaying')} onPress={onBack} />
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{t('lyrics')}</Text>
        {player.currentTrack && <Text numberOfLines={1} style={{ color: colors.muted }}>{player.currentTrack.title}</Text>}
      </View>
    </View>
    {loading ? <Text style={[styles.message, { color: colors.muted }]}>{t('lyricsLoading')}</Text> : !lines?.length
      ? <Text style={[styles.message, { color: colors.muted }]}>{t('lyricsMissing')}</Text>
      : <>
        <View style={styles.mode}><MusicPill label={t(following ? 'lyricsBrowse' : 'lyricsFollow')} onPress={() => setFollowing(!following)} /></View>
        {following ? <ScrollView key={`${trackId}:${activeIndex}`} style={styles.fill} contentContainerStyle={styles.synced}>
          <Text style={[styles.context, { color: colors.muted }]}>{lines[activeIndex - 1]?.text}</Text>
          <Text style={[styles.current, { color: colors.accent }]}>{active?.text || t('lyricsWaiting')}</Text>
          <Text style={[styles.context, { color: colors.muted }]}>{lines[activeIndex + 1]?.text}</Text>
        </ScrollView> : <FlatList key={trackId ?? undefined} data={lines} style={styles.fill} contentContainerStyle={styles.list} extraData={activeIndex}
          keyExtractor={(line, index) => `${line.timeMs}:${index}`} renderItem={({ item, index }) => renderLine(item, index)} />}
      </>}
    <MiniPlayer onExpand={onBack} />
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 12 },
  heading: { flex: 1, minWidth: 0 },
  title: { fontWeight: '800', fontSize: 25 },
  message: { flex: 1, padding: 24, fontSize: 16 },
  mode: { margin: 16, alignSelf: 'flex-end' },
  list: { paddingHorizontal: 12, paddingBottom: 12 },
  lyricRow: { flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 12, gap: 12, minHeight: 48, borderRadius: 10 },
  timestamp: { width: 56, fontVariant: ['tabular-nums'], paddingTop: 2 },
  lyricText: { fontSize: 17, flexShrink: 1 },
  pause: { height: 12 },
  synced: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 24, gap: 16, maxWidth: 660, width: '100%', alignSelf: 'center' },
  context: { fontSize: 20, textAlign: 'center' },
  current: { fontSize: 31, fontWeight: '800', textAlign: 'center' },
});
