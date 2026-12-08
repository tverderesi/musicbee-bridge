import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useLastFm } from '../hooks/use-last-fm';

type Colors = { text: string; muted: string; panel: string; error: string };

function Action({ title, busy, onPress, colors }: { title: string; busy: boolean; colors: Colors; onPress: () => Promise<void> }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }}
    disabled={busy} style={[styles.action, { backgroundColor: colors.panel }, busy && styles.disabled]} onPress={() => { void onPress(); }}>
    <Text style={[styles.actionText, { color: colors.text }]}>{title}</Text>
  </Pressable>;
}

export function LastFmSettings({ colors }: { colors: Colors }) {
  const { t } = useTranslation();
  const { state, connect, disconnect, finish } = useLastFm();
  // Offline builds have no native scrobbling host; don't present dead controls.
  if (!state.available) return null;
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>Last.fm</Text>
    <Text style={{ color: colors.muted }}>{t('lastFmDisclosure')}</Text>
    {state.account && <Text style={{ color: colors.muted }}>{t('lastFmAccount', { name: state.account.name })}</Text>}
    {state.pending !== null && <Text style={{ color: colors.muted }}>{t('lastFmPending', { pending: state.pending })}</Text>}
    {state.issue && <Text accessibilityRole="alert" style={{ color: colors.error }}>{t({
      authorization: 'lastFmAuthorizeFirst', connection: 'lastFmConnectionError',
      session: 'lastFmSessionError', storage: 'lastFmStorageError',
    }[state.issue])}</Text>}
    {!state.account && !state.awaitingAuthorization && <Action colors={colors}
      title={t('lastFmConnect')} busy={state.busy} onPress={connect} />}
    {state.awaitingAuthorization && <Action colors={colors} title={t('lastFmFinish')} busy={state.busy} onPress={finish} />}
    {(state.account || state.awaitingAuthorization || state.issue === 'storage') &&
      <Action colors={colors} title={t('lastFmDisconnect')} busy={state.busy} onPress={disconnect} />}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 8, marginVertical: 8 },
  heading: { fontSize: 17, fontWeight: '700', color: '#f3f4f6' },
  action: { alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 14, backgroundColor: '#26324b' },
  actionText: { fontWeight: '600', color: '#f3f4f6' },
  disabled: { opacity: 0.45 },
});
