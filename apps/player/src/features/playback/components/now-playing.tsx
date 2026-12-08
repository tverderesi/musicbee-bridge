import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useTranslation } from 'react-i18next';
import { usePlaybackView } from '../store';
import { Cover, MusicButton, MusicPill, useMusicColors } from './music-ui';

export function MiniPlayer({ onExpand }: { onExpand: () => void }) {
  const c = useMusicColors();
  const { t } = useTranslation();
  const p = usePlaybackView();
  const track = p.currentTrack;
  if (!track) return null;
  return <View style={[styles.mini, { backgroundColor: c.panel }]}>
    <View style={[styles.miniProgress, { width: `${p.progressPercent}%`, backgroundColor: c.accent }]} />
    <Pressable accessibilityRole="button" accessibilityLabel={t('nowPlaying')} onPress={onExpand} style={styles.miniTrack}>
      <Cover artwork={p.artwork} size={42} seed={track.album ?? track.title} />
      <View style={styles.flex}><Text numberOfLines={1} style={[styles.miniTitle, { color: c.text }]}>{track.title}</Text>
        <Text numberOfLines={1} style={{ color: c.muted }}>{track.artist ?? t('unknownArtist')}</Text></View>
    </Pressable>
    <MusicButton icon={p.snapshot.status === 'playing' ? 'pause' : 'play'} label={t(p.snapshot.status === 'playing' ? 'pause' : 'play')} onPress={p.togglePlayback} disabled={p.busy} />
    <MusicButton icon="next" label={t('next')} onPress={() => { void p.skip(1); }} disabled={p.busy || !p.canGoForward} />
  </View>;
}

export function NowPlaying({ onBack, onQueue, onLyrics, returnLabel }: { onBack: () => void; onQueue: () => void; onLyrics: () => void; returnLabel: string }) {
  const c = useMusicColors();
  const { t } = useTranslation();
  const p = usePlaybackView();
  const { width, height } = useWindowDimensions();
  const [barWidth, setBarWidth] = useState(0);
  const track = p.currentTrack;
  const playing = p.snapshot.status === 'playing';
  const favorite = track ? p.preferences.favorites.includes(track.id) : false;
  const seekDisabled = p.busy || p.snapshot.durationMs <= 0;
  return <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.now}>
    <View style={styles.nowHeader}>
      <MusicButton icon="collapse" label={returnLabel} onPress={onBack} />
      <Text style={[styles.eyebrow, { color: c.muted }]} accessibilityRole="header">{t('nowPlaying')}</Text>
      <MusicButton icon="queue" label={t('queue')} onPress={onQueue} />
    </View>
    <Cover artwork={p.artwork} size={Math.max(120, Math.min(width - 64, height * 0.43, 344))} seed={track?.album ?? track?.title ?? ''} style={styles.hero} />
    <View style={styles.trackHeading}>
      <View style={styles.flex}>
        <Text style={[styles.trackTitle, { color: c.text }]} numberOfLines={2}>{track?.title ?? t('chooseTrack')}</Text>
        <Text style={[styles.artist, { color: c.muted }]} numberOfLines={1}>{track?.artist ?? t('unknownArtist')}</Text>
      </View>
      <MusicButton icon={favorite ? 'favorite' : 'heart'} label={t(favorite ? 'unfavorite' : 'favorite')} selected={favorite}
        disabled={!track || !p.preferences.ready} onPress={() => { if (track) p.preferences.toggleFavorite(track.id); }} />
    </View>
    <Pressable accessibilityRole="adjustable" accessibilityLabel={t('position')}
      accessibilityState={{ disabled: seekDisabled }} accessibilityValue={{ min: 0, max: 100, now: Math.round(p.progressPercent) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={({ nativeEvent }) => { if (!seekDisabled) void p.seekRelative(nativeEvent.actionName === 'increment' ? 15000 : -15000); }}
      onLayout={event => setBarWidth(event.nativeEvent.layout.width)} disabled={seekDisabled}
      onPress={event => { if (barWidth > 0) void p.seekFraction(event.nativeEvent.locationX / barWidth); }}
      style={styles.seek}>
      <View pointerEvents="none" style={[styles.seekLine, { backgroundColor: c.line }]}>
        <View style={[styles.fill, { width: `${p.progressPercent}%`, backgroundColor: c.accent }]} />
      </View>
      <View pointerEvents="none" style={[styles.thumb, { left: Math.max(0, Math.min(barWidth - 12, barWidth * p.progressPercent / 100 - 6)), backgroundColor: c.accent }]} />
    </Pressable>
    <View style={styles.times}><Text style={{ color: c.muted }}>{p.elapsedText}</Text><Text style={{ color: c.muted }}>{p.durationText}</Text></View>
    <View style={styles.transport}>
      <MusicButton icon="shuffle" label={t('shuffle')} onPress={p.toggleShuffle} disabled={p.busy || p.queue.length < 2} selected={p.shuffled} />
      <MusicButton icon="previous" label={t('previous')} onPress={() => { void p.skip(-1); }} disabled={p.busy || !p.canGoBack} />
      <MusicButton icon={playing ? 'pause' : 'play'} label={t(playing ? 'pause' : 'play')} onPress={p.togglePlayback} disabled={p.busy || !p.queue.length} size={72} filled />
      <MusicButton icon="next" label={t('next')} onPress={() => { void p.skip(1); }} disabled={p.busy || !p.canGoForward} />
      <MusicButton icon={p.repeat === 'one' ? 'repeatOne' : 'repeat'} label={t(p.repeat === 'one' ? 'repeatOne' : p.repeat === 'all' ? 'repeatAll' : 'repeatOff')}
        onPress={p.cycleRepeat} selected={p.repeat !== 'off'} />
    </View>
    <View style={styles.times}>
      <MusicPill label={t('volumeDown')} disabled={p.busy || p.volume <= 0} onPress={() => { void p.adjustVolume(-0.1); }} />
      <Text style={{ color: c.muted }}>{t('volume', { percent: Math.round(p.volume * 100) })}</Text>
      <MusicPill label={t('volumeUp')} disabled={p.busy || p.volume >= 1} onPress={() => { void p.adjustVolume(0.1); }} />
    </View>
    <View style={styles.lyricsControl}>
      <MusicPill label={t('lyrics')} onPress={onLyrics} disabled={!track} />
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  mini: { minHeight: 64, margin: 12, borderRadius: 21, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 7 },
  miniProgress: { position: 'absolute', top: 0, left: 0, height: 2, opacity: 0.65 },
  miniTrack: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 4, minHeight: 56 },
  miniTitle: { fontWeight: '700', fontSize: 15 },
  now: { width: '100%', maxWidth: 650, alignSelf: 'center', paddingHorizontal: 24, paddingBottom: 24 },
  nowHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 },
  eyebrow: { fontSize: 14, letterSpacing: 1, fontWeight: '700' },
  hero: { alignSelf: 'center', marginBottom: 24 },
  trackHeading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  trackTitle: { fontSize: 28, fontWeight: '800' },
  artist: { fontSize: 16, marginTop: 4 },
  seek: { height: 44, marginTop: 6, justifyContent: 'center' },
  seekLine: { height: 4, borderRadius: 8, overflow: 'hidden' },
  fill: { height: '100%' },
  thumb: { width: 12, height: 12, top: 16, borderRadius: 6, position: 'absolute' },
  times: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  lyricsControl: { marginTop: 16, alignSelf: 'center' },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 16 },
});
