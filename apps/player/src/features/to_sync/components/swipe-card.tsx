import { useMemo, useRef } from 'react';
import { Animated, PanResponder, StyleSheet, Text } from 'react-native';

export function SwipeCard({ title, size, hint, onSwipe }: {
  title: string; size: string; hint: string; onSwipe: (keep: boolean) => void;
}) {
  const offset = useRef(new Animated.Value(0)).current;
  const action = useRef(onSwipe);
  action.current = onSwipe;
  const responder = useMemo(() => {
    const reset = () => Animated.spring(offset, { toValue: 0, useNativeDriver: false }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, move) => Math.abs(move.dx) > 12 && Math.abs(move.dx) > Math.abs(move.dy),
      onPanResponderMove: (_, move) => offset.setValue(Math.max(-150, Math.min(150, move.dx))),
      onPanResponderRelease: (_, move) => {
        if (Math.abs(move.dx) > 72) action.current(move.dx > 0);
        reset();
      },
      onPanResponderTerminate: reset,
    });
  }, [offset]);
  return <Animated.View {...responder.panHandlers} style={[styles.card, { transform: [{ translateX: offset }] }]}>
    <Text style={styles.mark}>FLAC</Text>
    <Text accessibilityRole="header" style={styles.title} numberOfLines={3}>{title}</Text>
    <Text style={styles.detail}>{size}</Text>
    <Text style={styles.detail}>{hint}</Text>
  </Animated.View>;
}
const styles = StyleSheet.create({
  card: { minHeight: 190, padding: 20, gap: 10, borderRadius: 20, borderWidth: 1, borderColor: '#524a77',
    backgroundColor: '#251c3c', justifyContent: 'center' },
  mark: { color: '#ccbaff', fontSize: 12, fontWeight: '800', letterSpacing: 2 },
  title: { color: '#f3edff', fontSize: 30, fontWeight: '800' },
  detail: { color: '#d5caeb' },
});
