import React, { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Button } from '@/components/Button';
import { useIsPlus } from '@/hooks/useEntitlements';
import { purchasePlus, restorePurchases } from '@/lib/purchases';
import { colors, radius, spacing, type as t } from '@/theme/tokens';

const PERKS = [
  ['👥', 'Unlimited Group Swipe sessions'],
  ['✈️', 'Passport: swipe in any city before you travel'],
  ['🎛️', 'Cuisine, price & dietary deck filters'],
  ['🚫', 'No ads, ever'],
] as const;

export default function PaywallScreen() {
  const router = useRouter();
  const { refresh } = useIsPlus();
  const [buying, setBuying] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const buy = async () => {
    setBuying(true);
    try {
      const ok = await purchasePlus();
      if (ok) {
        refresh();
        router.back();
      }
    } catch (e) {
      Alert.alert('Purchase failed', e instanceof Error ? e.message : 'Try again later.');
    } finally {
      setBuying(false);
    }
  };

  const restore = async () => {
    setRestoring(true);
    try {
      const ok = await restorePurchases();
      refresh();
      if (ok) router.back();
      else Alert.alert('No purchases found for this account.');
    } catch (e) {
      Alert.alert('Restore failed', e instanceof Error ? e.message : 'Try again later.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <Text style={styles.badge}>MUNCH MATCH</Text>
        <Text style={[t.title, styles.center]}>
          Plus<Text style={{ color: colors.accent }}>+</Text>
        </Text>
        <Text style={styles.price}>$2.99 / month</Text>

        <View style={styles.perks}>
          {PERKS.map(([emoji, label]) => (
            <View key={label} style={styles.perkRow}>
              <Text style={styles.perkEmoji}>{emoji}</Text>
              <Text style={styles.perkText}>{label}</Text>
            </View>
          ))}
        </View>

        <Button title="Get Plus" loading={buying} onPress={() => void buy()} />
        <Button
          title="Restore purchases"
          variant="ghost"
          loading={restoring}
          onPress={() => void restore()}
        />
        <Button title="Not now" variant="ghost" onPress={() => router.back()} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { flex: 1, padding: spacing.lg, gap: spacing.sm, justifyContent: 'center' },
  badge: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 3,
    textAlign: 'center',
  },
  center: { textAlign: 'center' },
  price: { color: colors.textMuted, fontSize: 16, textAlign: 'center', marginBottom: spacing.md },
  perks: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  perkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  perkEmoji: { fontSize: 22 },
  perkText: { color: colors.text, fontSize: 15, fontWeight: '600', flex: 1 },
});
