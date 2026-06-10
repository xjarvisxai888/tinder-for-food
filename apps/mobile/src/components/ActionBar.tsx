import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '@/theme/tokens';

interface Props {
  onNope: () => void;
  onLike: () => void;
  disabled?: boolean;
}

export function ActionBar({ onNope, onLike, disabled }: Props) {
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityLabel="Pass"
        onPress={onNope}
        disabled={disabled}
        style={({ pressed }) => [styles.button, styles.nope, pressed && styles.pressed]}
      >
        <Text style={styles.nopeIcon}>✕</Text>
      </Pressable>
      <Pressable
        accessibilityLabel="Munch"
        onPress={onLike}
        disabled={disabled}
        style={({ pressed }) => [styles.button, styles.like, pressed && styles.pressed]}
      >
        <Text style={styles.likeIcon}>♥</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 32,
    paddingVertical: 12,
  },
  button: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
    borderWidth: 2,
  },
  pressed: { transform: [{ scale: 0.92 }] },
  nope: { borderColor: colors.danger },
  like: { borderColor: colors.accent },
  nopeIcon: { fontSize: 26, color: colors.danger, fontWeight: '700' },
  likeIcon: { fontSize: 28, color: colors.accent },
});
