import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useState, type PropsWithChildren } from 'react';
import { useTranslation } from 'react-i18next';
import { languages } from '../../../i18n';
import { parsePhoneTargetInput, standardPhoneTargetGB } from '../../../phone-storage-target';
import { formatTime } from '../entities/playback';
import { playbackRates, sleepMinutes } from '../entities/settings';
import { usePlaybackView } from '../store';
import { useMusicColors } from './music-ui';

function Section({ title, children }: PropsWithChildren<{ title: string }>) {
  const c = useMusicColors();
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={[styles.heading, { color: c.muted }]}>{title}</Text>
    <View style={[styles.card, { backgroundColor: c.panel }]}>{children}</View>
  </View>;
}

function Row({ title, description, children, divided }: PropsWithChildren<{ title: string; description?: string; divided?: boolean }>) {
  const c = useMusicColors();
  return <View style={[styles.row, divided && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
    <Text style={[styles.label, { color: c.text }]}>{title}</Text>
    {description && <Text style={[styles.description, { color: c.muted }]}>{description}</Text>}
    {children}
  </View>;
}

function Choice({ label, onPress, selected, disabled }: {
  label: string; onPress: () => void; selected?: boolean; disabled?: boolean;
}) {
  const c = useMusicColors();
  return <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [styles.choice, {
      backgroundColor: selected ? c.accent : c.bg, opacity: disabled ? 0.5 : pressed ? 0.7 : 1,
    }]}>
    <Text style={{ color: selected ? c.onAccent : c.text, fontWeight: '600' }}>{label}</Text>
  </Pressable>;
}

export function PlayerSettings({ onToSync }: { onToSync: (targetGB: number) => void }) {
  const { t, i18n } = useTranslation();
  const c = useMusicColors();
  const p = usePlaybackView();
  const locale = i18n.resolvedLanguage ?? 'en';
  const [targetDraft, setTargetDraft] = useState<string | null>(null);
  const targetGB = p.preferences.phoneTargetGB ?? standardPhoneTargetGB;
  const parsedTarget = targetDraft === null ? targetGB : parsePhoneTargetInput(targetDraft);
  const seconds = p.sleepTimer.seconds;
  const canPlay = p.error !== 'errorNative';
  const repeatLabel = p.repeat === 'off' ? t('repeatOff') : p.repeat === 'all' ? t('repeatAll') : t('repeatOne');
  const localizedRate = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  return <View style={styles.sections}>
    <Section title={t('settingsPlayback')}>
      <Row title={t('settingsSleepTimer')} description={t('settingsSleepTimerHint')}>
        <Text style={{ color: c.accent }}>{seconds === null
          ? t('settingsOff') : t('settingsTimeRemaining', { time: formatTime(seconds * 1000) })}</Text>
        <View style={styles.choices}>
          {sleepMinutes.map(minutes => <Choice key={minutes} label={t('settingsMinutes', { minutes })}
            disabled={!canPlay} onPress={() => p.sleepTimer.start(minutes)} />)}
          {seconds !== null && <Choice label={t('settingsCancelTimer')} onPress={p.sleepTimer.cancel} />}
        </View>
      </Row>
      {p.speedAvailable && <Row divided title={t('settingsPlaybackSpeed')}>
        <View style={styles.choices}>{playbackRates.map(rate => <Choice key={rate} label={t('settingsRate', { rate: localizedRate.format(rate) })}
          selected={rate === p.speed} disabled={p.busy} onPress={() => { void p.setSpeed(rate); }} />)}</View>
      </Row>}
    </Section>
    <Section title={t('queue')}>
      <Row title={t('shuffle')}>
        <Switch accessibilityLabel={t('shuffle')} value={p.shuffled} onValueChange={p.toggleShuffle} />
      </Row>
      <Row divided title={t('settingsRepeat')}>
        <View style={styles.choices}><Choice label={repeatLabel} onPress={p.cycleRepeat} /></View>
      </Row>
    </Section>
    <Section title={t('localLibrary')}>
      <Row title={t('importMusic')} description={t('localOnly')}>
        <View style={styles.choices}>
          <Choice label={t('addFiles')} disabled={p.busy || !canPlay} onPress={() => { void p.addFiles(); }} />
          {p.foldersAvailable && <Choice label={t('addFolder')} disabled={p.busy} onPress={() => { void p.addFolder(); }} />}
          {p.deviceLibraryAvailable && <Choice label={t('importDeviceMusic')} disabled={p.busy} onPress={() => { void p.importDeviceLibrary(); }} />}
        </View>
      </Row>
      <Row divided title={t('settingsPhoneTarget')} description={t('settingsPhoneTargetHint')}>
        <View style={styles.choices}>
          <TextInput accessibilityLabel={t('settingsPhoneTarget')} keyboardType="number-pad"
            editable={p.preferences.ready} maxLength={4} selectTextOnFocus
            value={targetDraft ?? String(targetGB)} onChangeText={setTargetDraft}
            style={[styles.targetInput, { color: c.text, backgroundColor: c.bg }]} />
          <Choice label={t('settingsPhoneTargetSave')}
            disabled={!p.preferences.ready || parsedTarget === null || parsedTarget === targetGB}
            onPress={() => {
              if (parsedTarget !== null && p.preferences.setPhoneTarget(parsedTarget)) setTargetDraft(null);
            }} />
        </View>
        {targetDraft !== null && parsedTarget === null &&
          <Text accessibilityRole="alert" style={{ color: c.error }}>{t('settingsPhoneTargetInvalid')}</Text>}
        <Choice label={t('settingsOpenDeck')} onPress={() => onToSync(targetGB)} />
      </Row>
    </Section>
    <Section title={t('settingsAppearance')}>
      <Row title={t('language')}>
        <View style={styles.choices}>
          {languages.map(([code, label]) => <Choice key={code} label={label} selected={code === locale}
            onPress={() => { void i18n.changeLanguage(code); }} />)}
        </View>
      </Row>
    </Section>
    <Section title={t('settingsPermissions')}>
      <Row title={t('settingsLocalAudioAccess')} description={p.deviceLibraryAvailable ? t('settingsAndroidPermissionsHint') : t('settingsPickerPermissionsHint')}>
        {p.deviceLibraryAvailable && <View style={styles.choices}><Choice label={t('settingsOpenSystem')}
          disabled={p.busy} onPress={() => { void p.openDeviceSettings(); }} /></View>}
      </Row>
    </Section>
  </View>;
}

const styles = StyleSheet.create({
  sections: { gap: 24, width: '100%', maxWidth: 640, alignSelf: 'center' },
  section: { gap: 8 },
  heading: { paddingHorizontal: 14, fontSize: 14, fontWeight: '600' },
  card: { paddingHorizontal: 16, borderRadius: 24 },
  row: { paddingVertical: 15, gap: 7, alignItems: 'flex-start' },
  label: { fontSize: 17, fontWeight: '600' },
  description: { lineHeight: 19 },
  targetInput: { minWidth: 72, minHeight: 44, borderRadius: 12, paddingHorizontal: 12, fontSize: 16 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 44, justifyContent: 'center', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 },
});
