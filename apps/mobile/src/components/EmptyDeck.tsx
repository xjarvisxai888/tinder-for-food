import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/Button';
import { colors, spacing, type as t } from '@/theme/tokens';

interface Props {
  reason: 'loading' | 'exhausted' | 'error' | 'no-location';
  errorMessage?: string | null;
  onRetry: () => void;
  onOpenSettings?: () => void;
}

const COPY: Record<Props['reason'], { title: string; body: string; cta: string }> = {
  loading: {
    title: 'Finding food near you…',
    body: 'Shuffling the tastiest spots in your area.',
    cta: 'Refresh',
  },
  exhausted: {
    title: "You've seen everything nearby",
    body: 'Widen your radius, change filters, or check back later for new spots.',
    cta: 'Start over',
  },
  error: {
    title: "Couldn't load restaurants",
    body: 'Check your connection and try again.',
    cta: 'Retry',
  },
  'no-location': {
    title: 'Where are you eating?',
    body: 'Munch Match needs your location to deal the deck. Enable it in Settings, or set a city manually.',
    cta: 'Enable location',
  },
};

export function EmptyDeck({ reason, errorMessage, onRetry, onOpenSettings }: Props) {
  const copy = COPY[reason];
  return (
    <View style={styles.container}>
      <Text style={styles.emoji}>{reason === 'exhausted' ? '🥡' : '🍜'}</Text>
      <Text style={t.heading}>{copy.title}</Text>
      <Text style={styles.body}>{errorMessage ?? copy.body}</Text>
      <Button title={copy.cta} onPress={reason === 'no-location' && onOpenSettings ? onOpenSettings : onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
  },
  emoji: { fontSize: 56 },
  body: { color: colors.textMuted, fontSize: 15, textAlign: 'center', lineHeight: 22 },
});
