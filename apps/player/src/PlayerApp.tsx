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
  const [shortlist, setShortlist] = useState(false);
  return <View style={styles.root}>
    <View style={[styles.root, shortlist && styles.hidden]} accessibilityElementsHidden={shortlist}
      importantForAccessibility={shortlist ? 'no-hide-descendants' : 'auto'}>
      <PlayerPage onToSync={() => setShortlist(true)} settingsContent={<LastFmSettings colors={colors} />} />
    </View>
    {shortlist && <ToSyncPage onBack={() => setShortlist(false)} />}
  </View>;
}
const styles = StyleSheet.create({ root: { flex: 1 }, hidden: { display: 'none' } });
