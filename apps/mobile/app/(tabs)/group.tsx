// Group Swipe entry: create a lobby (freemium-gated server-side) or join via
// code. LOBBY_LIMIT_REACHED from the RPC routes into the paywall.

import React, { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { createLobby, joinLobby } from '@/api/lobby';
import { Button } from '@/components/Button';
import { useLocationStore } from '@/stores/location';
import { colors, radius, spacing, type as t } from '@/theme/tokens';

export default function GroupScreen() {
  const router = useRouter();
  const { requestAndFetch } = useLocationStore();
  const effectiveCoords = useLocationStore((s) => s.override ?? s.coords);
  const [code, setCode] = useState('');
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);

  const onCreate = async () => {
    setCreating(true);
    try {
      const coords = effectiveCoords ?? (await requestAndFetch());
      if (!coords) {
        Alert.alert('Location needed', 'Enable location to start a group session.');
        return;
      }
      const lobby = await createLobby(coords);
      router.push(`/lobby/${lobby.id}`);
    } catch (e) {
      if (e instanceof Error && e.message === 'LOBBY_LIMIT_REACHED') {
        router.push('/paywall');
      } else {
        Alert.alert('Could not create lobby', e instanceof Error ? e.message : 'Try again.');
      }
    } finally {
      setCreating(false);
    }
  };

  const onJoin = async () => {
    if (code.trim().length < 6) {
      Alert.alert('Enter the 6-character code from your friend.');
      return;
    }
    setJoining(true);
    try {
      const lobby = await joinLobby(code);
      router.push(`/lobby/${lobby.id}`);
    } catch (e) {
      Alert.alert(
        e instanceof Error && e.message === 'LOBBY_NOT_FOUND'
          ? 'Lobby not found or expired'
          : 'Could not join lobby',
      );
    } finally {
      setJoining(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}
      >
        <Text style={t.title}>Group Swipe</Text>
        <Text style={styles.subtitle}>
          Everyone swipes. When the whole table says yes to the same spot — that&apos;s dinner.
        </Text>

        <View style={styles.card}>
          <Text style={t.heading}>Start a session</Text>
          <Text style={styles.cardBody}>
            You get a code to share. Free plan: 3 sessions a week.
          </Text>
          <Button title="Create lobby" loading={creating} onPress={() => void onCreate()} />
        </View>

        <View style={styles.card}>
          <Text style={t.heading}>Join with a code</Text>
          <TextInput
            value={code}
            onChangeText={(v) => setCode(v.toUpperCase())}
            placeholder="ABC123"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={6}
            style={styles.input}
          />
          <Button title="Join lobby" variant="secondary" loading={joining} onPress={() => void onJoin()} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { flex: 1, padding: spacing.md, gap: spacing.md },
  subtitle: { color: colors.textMuted, fontSize: 15, lineHeight: 22 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardBody: { color: colors.textMuted, fontSize: 14 },
  input: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 6,
    textAlign: 'center',
    paddingVertical: 12,
  },
});
