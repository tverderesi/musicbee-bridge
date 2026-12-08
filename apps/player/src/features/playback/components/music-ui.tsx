import { Image, Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

const light = { bg: '#f8f9fd', panel: '#edf1fa', text: '#151923', muted: '#525e72', line: '#dce2ee', accent: '#064fc2', onAccent: '#ffffff', error: '#970e32' };
const dark = { bg: '#101217', panel: '#202638', text: '#f1f4fb', muted: '#abb7d0', line: '#303b50', accent: '#9ecaff', onAccent: '#112344', error: '#ffafbd' };
export function useMusicColors() { return useColorScheme() === 'light' ? light : dark; }

const glyphs = {
  add: '+', back: '‹', collapse: '⌄', search: '⌕', menu: '⋯', play: '▶', pause: 'Ⅱ', previous: '￨◀',
  next: '▶￨', queue: '☰', shuffle: '⤨', repeat: '↻', repeatOne: '↻¹', heart: '♡', favorite: '♥',
  folder: '▤', tracks: '♫', albums: '◎', artists: '♬', playlists: '≡', genres: '◉', composers: '♪',
} as const;

export function MusicButton({ icon, label, onPress, disabled, selected, filled, size = 44 }: {
  icon: keyof typeof glyphs; label: string; onPress: () => void; disabled?: boolean; selected?: boolean; filled?: boolean; size?: number;
}) {
  const c = useMusicColors();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, selected }}
    onPress={onPress} disabled={disabled} style={({ pressed }) => [ui.button, {
      width: size, height: size, opacity: disabled ? 0.4 : pressed ? 0.65 : 1, backgroundColor: filled ? c.accent : 'transparent',
    }]}>
    <Text allowFontScaling={false} style={{ color: filled ? c.onAccent : selected ? c.accent : c.text, fontSize: size >= 64 ? 28 : icon === 'previous' || icon === 'next' ? 16 : 23, fontWeight: '700' }}>{glyphs[icon]}</Text>
  </Pressable>;
}

export function MusicPill({ label, onPress, primary, disabled }: { label: string; onPress: () => void; primary?: boolean; disabled?: boolean }) {
  const c = useMusicColors();
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [ui.pill, { backgroundColor: primary ? c.accent : c.panel, opacity: disabled ? 0.45 : pressed ? 0.75 : 1 }]}>
    <Text style={{ color: primary ? c.onAccent : c.text, fontWeight: '700' }}>{label}</Text>
  </Pressable>;
}

const palettes = ['#234f99', '#5c378e', '#24615f', '#8b3759', '#514978', '#29566f'];
export function Cover({ seed, icon = 'tracks', size = 46, style, artwork }: { artwork?: string; seed: string; icon?: keyof typeof glyphs; size?: number; style?: StyleProp<ViewStyle> }) {
  const hash = Array.from(seed.slice(0, 80)).reduce((value, char) => ((value << 5) - value + char.charCodeAt(0)) | 0, 0);
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[
    ui.cover, { width: size, height: size, borderRadius: Math.round(size * 0.17), backgroundColor: palettes[Math.abs(hash) % palettes.length] }, style,
  ]}>
    <View style={[ui.ring, { width: size * 0.86, height: size * 0.86, borderRadius: size, right: -size * 0.12, bottom: -size * 0.15 }]} />
    {artwork ? <Image source={{ uri: artwork }} style={StyleSheet.absoluteFill} resizeMode="cover" /> :
      <Text allowFontScaling={false} style={{ color: '#fff', fontSize: size * 0.4, fontWeight: '600' }}>{glyphs[icon]}</Text>}
  </View>;
}

const ui = StyleSheet.create({
  button: { alignItems: 'center', justifyContent: 'center', borderRadius: 40 },
  pill: { minHeight: 44, borderRadius: 24, paddingHorizontal: 17, paddingVertical: 8, alignItems: 'center', justifyContent: 'center' },
  cover: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  ring: { borderWidth: 2, borderColor: '#ffffff44', position: 'absolute' },
});
