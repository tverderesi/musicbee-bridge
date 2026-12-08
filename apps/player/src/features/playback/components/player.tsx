import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { BackHandler, FlatList, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useTranslation } from 'react-i18next';
import { languages } from '../../../i18n';
import { groupTracks, matchingTracks, namedPlaylists, tabs } from '../entities/library';
import type { Group, Tab } from '../entities/library';
import type { LocalTrack } from '../entities/playback';
import { LastFmSettings } from '../../last_fm/components/last-fm-settings';
import { usePlaybackView } from '../store';
import { Cover, MusicButton, MusicPill, useMusicColors } from './music-ui';
import { MiniPlayer, NowPlaying } from './now-playing';

type Screen = 'library' | 'now' | 'queue' | 'settings';
const symbols = { albums: 'albums', artists: 'artists', composers: 'composers', folders: 'folder', genres: 'genres', playlists: 'playlists', tracks: 'tracks' } as const;

export function Player({ onToSync }: { onToSync: () => void }) {
  const { t, i18n } = useTranslation();
  const c = useMusicColors();
  const p = usePlaybackView();
  const { width } = useWindowDimensions();
  const [screen, setScreen] = useState<Screen>('library');
  const [tab, setTab] = useState<Tab>('tracks');
  const [groupId, setGroupId] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [managing, setManaging] = useState<LocalTrack | null>(null);
  const [newName, setNewName] = useState('');
  const deferredQuery = useDeferredValue(query);
  const locale = i18n.resolvedLanguage ?? 'en';
  const tracks = useMemo(() => matchingTracks(p.library, deferredQuery, locale), [p.library, deferredQuery, locale]);
  const groups = useMemo(() => tab === 'tracks' ? [] : tab === 'playlists'
    ? namedPlaylists(tracks, { favorites: p.preferences.favorites, playlists: p.preferences.playlists })
    : groupTracks(tracks, tab, locale), [tab, tracks, locale, p.preferences.favorites, p.preferences.playlists]);
  const group = groups.find(value => value.id === groupId);
  const displayName = (item: Group) => item.id === 'favorites' ? t('favorites') : item.label ?? t('unknownGroup');
  const inQueue = screen === 'queue';
  const displayedTracks = inQueue ? p.queue : group ? group.tracks : tracks;
  const problem = p.error ?? p.notice ?? (p.preferences.error ? 'playlistSaveError' : null);
  const status = problem ? <Text accessibilityRole="alert" style={[styles.status, { color: p.error || p.preferences.error ? c.error : c.muted }]}>{t(problem)}</Text> : null;

  function chooseTab(next: Tab) { setTab(next); setGroupId(null); setManaging(null); setNewName(''); }
  function openNow() { setManaging(null); setScreen('now'); }
  function library() { setManaging(null); setScreen('library'); }

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (managing) { setManaging(null); return true; }
      if (screen !== 'library') { setScreen(screen === 'queue' ? 'now' : 'library'); return true; }
      if (groupId !== null) { setGroupId(null); return true; }
      if (searching) { setSearching(false); setQuery(''); return true; }
      return false;
    });
    return () => subscription.remove();
  }, [groupId, managing, screen, searching]);

  if (screen === 'now') return <View style={styles.root}>{status}<NowPlaying onBack={library} onQueue={() => setScreen('queue')} /></View>;

  if (screen === 'settings') return <View style={styles.root}>
    <View style={styles.topLine}><MusicButton icon="back" label={t('backToLibrary')} onPress={library} />
      <Text accessibilityRole="header" style={[styles.detailTitle, { color: c.text }]}>{t('librarySettings')}</Text></View>
    {status}
    <ScrollView contentContainerStyle={styles.settings}>
      <Text style={[styles.subtitle, { color: c.muted }]}>{t('localOnly')}</Text>
      <MusicPill primary label={t('addFiles')} onPress={p.addFiles} disabled={p.busy || p.error === 'errorNative'} />
      {p.foldersAvailable && <MusicPill label={t('addFolder')} onPress={p.addFolder} disabled={p.busy} />}
      {p.deviceLibraryAvailable && <MusicPill label={t('importDeviceMusic')} onPress={p.importDeviceLibrary} disabled={p.busy} />}
      <MusicPill label={t('deckTitle')} onPress={onToSync} />
      <LastFmSettings colors={c} />
      <Text style={[styles.detailTitle, { color: c.text }]}>{t('language')}</Text>
      {languages.map(([language, label]) => <MusicPill key={language} label={label} primary={locale === language} onPress={() => { void i18n.changeLanguage(language); }} />)}
    </ScrollView>
    <MiniPlayer onExpand={openNow} />
  </View>;

  const showTracks = inQueue || tab === 'tracks' || !!group;
  const columns = tab === 'albums' ? (width > 600 ? 4 : 2) : 1;
  return <View style={styles.root}>
    <View style={styles.topLine}>
      {(group || inQueue) && <MusicButton icon="back" label={t('backToLibrary')} onPress={() => { if (inQueue) openNow(); else setGroupId(null); }} />}
      {inQueue || group ? <Text accessibilityRole="header" numberOfLines={1} style={[styles.detailTitle, styles.flex, { color: c.text }]}>{inQueue ? t('queue') : displayName(group!)}</Text>
        : <View style={styles.flex} />}
      <MusicButton icon="search" label={t('searchLibrary')} selected={searching} onPress={() => { if (inQueue) library(); setSearching(!searching); setQuery(''); }} />
      <MusicButton icon="add" label={t('importMusic')} onPress={() => { setManaging(null); setScreen('settings'); }} />
      <MusicButton icon="menu" label={t('librarySettings')} onPress={() => { setManaging(null); setScreen('settings'); }} />
    </View>
    {!inQueue && !group && !searching && <View style={styles.masthead}>
      <Text style={[styles.eyebrow, { color: c.accent }]}>{t('localLibrary')}</Text>
      <Text accessibilityRole="header" style={[styles.header, { color: c.text }]}>{t('appTitle')}</Text>
      <Text style={[styles.subtitle, { color: c.muted }]}>{t('trackCount', { count: p.library.length })}</Text>
    </View>}
    {searching && !inQueue && <TextInput accessibilityLabel={t('searchLibrary')} placeholder={t('searchLibrary')} placeholderTextColor={c.muted}
      autoFocus value={query} onChangeText={value => { setQuery(value); }} autoCorrect={false}
      style={[styles.search, { backgroundColor: c.panel, color: c.text }]} />}
    {!inQueue && !group && <View style={[styles.tabStrip, { borderBottomColor: c.line }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
        {tabs.map(value => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: value === tab }}
          onPress={() => chooseTab(value)} style={[styles.tab, { borderBottomColor: value === tab ? c.accent : 'transparent' }]}>
          <Text style={[styles.tabText, { color: value === tab ? c.accent : c.muted }]}>{t(value)}</Text>
        </Pressable>)}
      </ScrollView>
    </View>}
    {status}
    {managing && <View style={[styles.manage, { backgroundColor: c.panel }]}>
      <View style={styles.topLine}><Text numberOfLines={1} style={[styles.detailTitle, styles.flex, { color: c.text }]}>{managing.title}</Text>
        <MusicPill label={t('done')} onPress={() => setManaging(null)} /></View>
      <ScrollView horizontal contentContainerStyle={styles.actionRow}>
        <MusicPill label={t(p.preferences.favorites.includes(managing.id) ? 'unfavorite' : 'favorite')} disabled={!p.preferences.ready} onPress={() => p.preferences.toggleFavorite(managing.id)} />
        {p.preferences.playlists.map(list => {
          const present = list.trackIds.includes(managing.id);
          return <MusicPill key={list.id} label={t(present ? 'removeFromPlaylist' : 'addToPlaylist', { name: list.name })} disabled={!p.preferences.ready}
            onPress={() => present ? p.preferences.removeFromPlaylist(list.id, managing.id) : p.preferences.addToPlaylist(list.id, managing.id)} />;
        })}
      </ScrollView>
    </View>}
    {showTracks ? <FlatList key="tracks" style={styles.flex} data={displayedTracks} keyExtractor={track => track.id}
      contentContainerStyle={styles.content}
      ListHeaderComponent={!inQueue && displayedTracks.length > 0 ? <View style={styles.actionRow}>
        <MusicPill label={t('playAll')} primary disabled={p.busy} onPress={() => { void p.playCollection(displayedTracks, false); }} />
        <MusicPill label={t('shuffleAll')} disabled={p.busy} onPress={() => { void p.playCollection(displayedTracks, true); }} />
      </View> : null}
      ListEmptyComponent={<View style={styles.empty}><Cover seed="empty" size={76} /><Text style={[styles.detailTitle, { color: c.text }]}>{t(p.library.length ? 'noMatches' : 'noTracks')}</Text>
        <Text style={[styles.subtitle, { color: c.muted, textAlign: 'center' }]}>{t(p.library.length ? 'emptySelection' : 'emptyQueue')}</Text>
        {!p.library.length && <MusicPill primary label={t('importMusic')} onPress={() => setScreen('settings')} />}</View>}
      renderItem={({ item }) => {
        const selected = item.id === p.snapshot.trackId;
        return <View style={[styles.trackRow, selected && { backgroundColor: c.panel }]}>
          <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled: p.busy }} disabled={p.busy}
            onPress={() => { void p.selectTrack(item, inQueue ? undefined : displayedTracks); }} style={styles.rowBody}>
            <Cover artwork={selected ? p.artwork : undefined} seed={item.album ?? item.title} size={46} />
            <View style={styles.flex}><Text style={[styles.trackLabel, { color: selected ? c.accent : c.text }]} numberOfLines={1}>{item.title}</Text>
              <Text style={[styles.subtitle, { color: c.muted }]} numberOfLines={1}>{item.artist ?? item.folder ?? t('unknownArtist')}</Text></View>
          </Pressable>
          <MusicButton icon="menu" label={t('trackOptions', { title: item.title })} onPress={() => setManaging(item)} />
        </View>;
      }} /> : <FlatList key={`groups-${columns}`} numColumns={columns} style={styles.flex} data={groups} keyExtractor={item => item.id} contentContainerStyle={styles.content}
      ListHeaderComponent={tab === 'playlists' ? <View style={styles.actionRow}>
        <TextInput accessibilityLabel={t('playlistName')} placeholder={t('playlistName')} placeholderTextColor={c.muted}
          value={newName} onChangeText={setNewName} maxLength={80} style={[styles.playlistInput, { color: c.text, backgroundColor: c.panel }]} />
        <MusicPill label={t('createPlaylist')} onPress={() => { if (p.preferences.createPlaylist(newName)) setNewName(''); }} disabled={!p.preferences.ready || !newName.trim()} />
      </View> : null}
      ListEmptyComponent={<Text style={[styles.status, { color: c.muted }]}>{t('emptySelection')}</Text>}
      renderItem={({ item }) => columns > 1
        ? <Pressable accessibilityRole="button" onPress={() => { setGroupId(item.id); setManaging(null); }} style={[styles.albumTile, { width: `${100 / columns}%` }]}>
          <Cover seed={item.id} icon="albums" size={140} style={styles.albumCover} />
          <Text style={[styles.trackLabel, { color: c.text }]} numberOfLines={1}>{displayName(item)}</Text>
          <Text style={[styles.subtitle, { color: c.muted }]} numberOfLines={1}>{item.subtitle ?? t('trackCount', { count: item.tracks.length })}</Text>
        </Pressable>
        : <Pressable accessibilityRole="button" onPress={() => { setGroupId(item.id); setManaging(null); }} style={styles.rowBody}>
        <Cover seed={item.id} icon={item.id === 'favorites' ? 'heart' : symbols[tab]} />
        <View style={styles.flex}><Text style={[styles.trackLabel, { color: c.text }]} numberOfLines={1}>{displayName(item)}</Text>
          <Text style={[styles.subtitle, { color: c.muted }]} numberOfLines={1}>{[item.subtitle, t('trackCount', { count: item.tracks.length })].filter(Boolean).join(' · ')}</Text></View>
        <Text style={[styles.chevron, { color: c.muted }]}>›</Text>
      </Pressable>} />}
    <MiniPlayer onExpand={openNow} />
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, width: '100%', maxWidth: 920, alignSelf: 'center' },
  flex: { flex: 1, minWidth: 0 },
  topLine: { minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 2 },
  masthead: { paddingHorizontal: 22, paddingTop: 16, paddingBottom: 18 },
  eyebrow: { fontSize: 12, fontWeight: '800', letterSpacing: 1.5 },
  header: { fontSize: 46, fontWeight: '800', letterSpacing: -2, marginTop: 1 },
  detailTitle: { fontSize: 18, fontWeight: '700' },
  subtitle: { fontSize: 13 },
  tabStrip: { borderBottomWidth: StyleSheet.hairlineWidth },
  tabs: { paddingHorizontal: 15, gap: 8 },
  tab: { paddingHorizontal: 8, minHeight: 46, justifyContent: 'center', borderBottomWidth: 3 },
  tabText: { fontSize: 14, fontWeight: '700' },
  content: { paddingHorizontal: 12, paddingTop: 7, paddingBottom: 12 },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7, paddingHorizontal: 4 },
  trackRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, paddingRight: 2 },
  rowBody: { flex: 1, minWidth: 0, padding: 8, minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12 },
  trackLabel: { fontSize: 16, fontWeight: '600', marginBottom: 3 },
  empty: { minHeight: 240, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  status: { paddingHorizontal: 18, paddingVertical: 7 },
  search: { marginHorizontal: 16, marginVertical: 8, paddingHorizontal: 16, minHeight: 45, borderRadius: 22 },
  manage: { margin: 10, borderRadius: 14, padding: 6 },
  settings: { padding: 20, gap: 12 },
  chevron: { fontSize: 25 },
  albumTile: { padding: 8, minWidth: 0 },
  albumCover: { width: '100%', maxWidth: 218, height: undefined, aspectRatio: 1, marginBottom: 7 },
  playlistInput: { flex: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 12, borderRadius: 22 },
});
