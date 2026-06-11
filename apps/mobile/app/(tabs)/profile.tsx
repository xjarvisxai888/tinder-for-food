// Profile: guest -> account upgrade (Apple/Google), Plus status, Passport
// (travel mode) city override, sign out.

import React, { useState } from 'react';
import { Alert, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { Button } from '@/components/Button';
import { useIsPlus } from '@/hooks/useEntitlements';
import { useAuthStore } from '@/stores/auth';
import { useLocationStore } from '@/stores/location';
import { colors, radius, spacing, type as t } from '@/theme/tokens';

export default function ProfileScreen() {
  const router = useRouter();
  const { session, isGuest, signInWithApple, signInWithGoogle, signOut } = useAuthStore();
  const { override, setOverride } = useLocationStore();
  const { isPlus } = useIsPlus();
  const [city, setCity] = useState('');
  const [geocoding, setGeocoding] = useState(false);

  const setPassport = async () => {
    if (!isPlus) {
      router.push('/paywall');
      return;
    }
    if (!city.trim()) return;
    setGeocoding(true);
    try {
      const results = await Location.geocodeAsync(city.trim());
      if (results.length === 0) {
        Alert.alert('City not found', 'Try “Austin, TX” or “Tokyo”.');
        return;
      }
      setOverride({ latitude: results[0].latitude, longitude: results[0].longitude });
      Alert.alert('Passport set ✈️', `Your deck now shows ${city.trim()}.`);
    } catch {
      Alert.alert('Could not look up that city', 'Check your connection and try again.');
    } finally {
      setGeocoding(false);
    }
  };

  const upgrade = async (provider: 'apple' | 'google') => {
    try {
      if (provider === 'apple') await signInWithApple();
      else await signInWithGoogle();
    } catch (e) {
      Alert.alert('Sign-in failed', e instanceof Error ? e.message : 'Try again.');
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.container}>
        <Text style={t.title}>Profile</Text>
        <Text style={styles.status}>
          {isGuest ? 'Guest account' : (session?.user.email ?? 'Signed in')}
          {isPlus ? '  ·  Plus+' : ''}
        </Text>

        {isGuest && (
          <View style={styles.card}>
            <Text style={t.heading}>Save your taste</Text>
            <Text style={styles.cardBody}>
              Create an account to keep your saved spots and join groups from any device.
            </Text>
            {Platform.OS === 'ios' && (
              <Button title=" Continue with Apple" onPress={() => void upgrade('apple')} />
            )}
            <Button
              title="Continue with Google"
              variant="secondary"
              onPress={() => void upgrade('google')}
            />
          </View>
        )}

        <View style={styles.card}>
          <Text style={t.heading}>Passport ✈️ {!isPlus && <Text style={styles.plusTag}>PLUS</Text>}</Text>
          <Text style={styles.cardBody}>
            Heading somewhere? Swipe that city&apos;s restaurants before you land.
          </Text>
          {override ? (
            <Button title="Back to my location" variant="secondary" onPress={() => setOverride(null)} />
          ) : (
            <>
              <TextInput
                value={city}
                onChangeText={setCity}
                placeholder="City, e.g. Austin, TX"
                placeholderTextColor={colors.textMuted}
                style={styles.input}
              />
              <Button title="Set destination" loading={geocoding} onPress={() => void setPassport()} />
            </>
          )}
        </View>

        {!isPlus && (
          <Button title="Get Munch Match Plus+" onPress={() => router.push('/paywall')} />
        )}

        {/* Guests have no credentials to return with — signing them out
            would orphan their swipes and saves forever. */}
        {!isGuest && (
          <View style={styles.footer}>
            <Button
              title="Sign out"
              variant="ghost"
              onPress={() =>
                void signOut().catch(() => Alert.alert('Could not sign out. Try again.'))
              }
            />
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { flex: 1, padding: spacing.md, gap: spacing.md },
  status: { color: colors.textMuted, fontSize: 14 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardBody: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  plusTag: { color: colors.sponsored, fontSize: 12, fontWeight: '800' },
  input: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    fontSize: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  footer: { marginTop: 'auto' },
});
