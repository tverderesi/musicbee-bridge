import { LastFmSettings } from './features/last_fm/components/last-fm-settings';
import { useMusicColors } from './features/playback/components/music-ui';
import { useLastFmRuntime } from './features/last_fm/hooks/use-last-fm';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { PlayerPage } from './features/playback/pages/PlayerPage';
import { ToSyncPage } from './features/to_sync/pages/ToSyncPage';

// Keep the playback provider mounted while browsing the independent deck.
export function PlayerApp() {
  useLastFmRuntime();
  const colors = useMusicColors();
  const [shortlist, setShortlist] = useState<number | null>(null);
  const showingShortlist = shortlist !== null;
  return <View style={styles.root}>
    <View style={[styles.root, showingShortlist && styles.hidden]} accessibilityElementsHidden={showingShortlist}
      importantForAccessibility={showingShortlist ? 'no-hide-descendants' : 'auto'}>
      <PlayerPage onToSync={setShortlist} settingsContent={<LastFmSettings colors={colors} />} />
    </View>
    {shortlist !== null && <ToSyncPage targetGB={shortlist} onBack={() => setShortlist(null)} />}
  </View>;
}
const styles = StyleSheet.create({ root: { flex: 1 }, hidden: { display: 'none' } });
