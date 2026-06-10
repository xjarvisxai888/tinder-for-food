// Lobby lifecycle: waiting room (share code, watch members join live) ->
// synchronized group deck -> realtime match celebration for every member.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { getRestaurant } from '@/api/deck';
import { recordGroupSwipe, startLobby } from '@/api/lobby';
import { ActionBar } from '@/components/ActionBar';
import { Button } from '@/components/Button';
import { EmptyDeck } from '@/components/EmptyDeck';
import { MatchModal } from '@/components/MatchModal';
import { SwipeDeck, type SwipeDeckHandle } from '@/components/SwipeDeck';
import { useDeck } from '@/hooks/useDeck';
import { useGroupLobby } from '@/hooks/useGroupLobby';
import { useAuthStore } from '@/stores/auth';
import { colors, radius, spacing, type as t } from '@/theme/tokens';
import type { DeckCard, SwipeDirection } from '@/types';

export default function LobbyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const session = useAuthStore((s) => s.session);
  const { lobby, members, matches, connected } = useGroupLobby(id ?? null);

  const lobbyCoords = useMemo(
    () => (lobby ? { latitude: lobby.latitude, longitude: lobby.longitude } : null),
    [lobby],
  );
  const deck = useDeck({
    groupMode: true,
    radiusM: lobby?.radius_m,
    coords: lobbyCoords,
  });

  const deckRef = useRef<SwipeDeckHandle>(null);
  const [starting, setStarting] = useState(false);
  const [dismissedMatch, setDismissedMatch] = useState(false);

  const isHost = lobby?.host_id === session?.user.id;
  const firstMatch = matches[0] ?? null;

  const { data: matchedRestaurant } = useQuery({
    queryKey: ['restaurant', firstMatch?.restaurant_id],
    enabled: Boolean(firstMatch),
    queryFn: () => getRestaurant(firstMatch!.restaurant_id),
  });

  // Reset the celebration if a newer lobby match somehow supersedes.
  useEffect(() => setDismissedMatch(false), [firstMatch?.restaurant_id]);

  const onSwipe = (card: DeckCard, direction: SwipeDirection) => {
    deck.swipe(card, direction, null);
    recordGroupSwipe(id!, card.id, direction).catch(() => {
      // The unique constraint makes re-sends safe; realtime refresh reconciles.
    });
  };

  if (!lobby) {
    return (
      <SafeAreaView style={styles.safe}>
        <EmptyDeck reason="loading" onRetry={() => router.back()} />
      </SafeAreaView>
    );
  }

  if (lobby.status === 'open') {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.container}>
          <Text style={t.title}>Waiting room</Text>
          <View style={styles.codeCard}>
            <Text style={styles.codeLabel}>Share this code</Text>
            <Text style={styles.code}>{lobby.code}</Text>
            <Button
              title="Invite friends"
              variant="secondary"
              onPress={() =>
                void Share.share({
                  message: `Help us pick where to eat! Join my Munch Match group with code ${lobby.code}`,
                })
              }
            />
          </View>

          <Text style={t.heading}>
            {members.length} {members.length === 1 ? 'person' : 'people'} here
            {!connected ? '  ·  reconnecting…' : ''}
          </Text>
          {members.map((m) => (
            <Text key={m.user_id} style={styles.member}>
              {m.profiles?.username ?? 'Hungry guest'}
              {m.user_id === lobby.host_id ? '  👑' : ''}
            </Text>
          ))}

          <View style={styles.footer}>
            {isHost ? (
              <Button
                title={members.length < 2 ? 'Waiting for friends…' : 'Start swiping'}
                disabled={members.length < 2}
                loading={starting}
                onPress={() => {
                  setStarting(true);
                  startLobby(lobby.id)
                    .catch(() => undefined)
                    .finally(() => setStarting(false));
                }}
              />
            ) : (
              <Text style={styles.waiting}>Waiting for the host to start…</Text>
            )}
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <Text style={styles.header}>
        Group session · {members.length} swiping{!connected ? ' · reconnecting…' : ''}
      </Text>
      <View style={styles.deckArea}>
        {deck.cards.length > 0 ? (
          <>
            <SwipeDeck
              ref={deckRef}
              cards={deck.cards}
              onSwipe={(card, direction) => onSwipe(card, direction)}
              onPressDetail={() => undefined}
            />
            <ActionBar
              onNope={() => deckRef.current?.swipeTop('left')}
              onLike={() => deckRef.current?.swipeTop('right')}
            />
          </>
        ) : (
          <EmptyDeck
            reason={deck.loading ? 'loading' : deck.error ? 'error' : 'exhausted'}
            errorMessage={deck.error}
            onRetry={deck.reload}
          />
        )}
      </View>

      {matchedRestaurant && !dismissedMatch && (
        <MatchModal
          card={{ ...matchedRestaurant, sponsored: false, campaign_id: null, distance_m: 0 }}
          visible
          matchLabel="Your group matched! 🎉"
          onClose={() => setDismissedMatch(true)}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { flex: 1, padding: spacing.md, gap: spacing.md },
  codeCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.sm,
  },
  codeLabel: { color: colors.textMuted, fontSize: 13, fontWeight: '600' },
  code: { color: colors.accent, fontSize: 40, fontWeight: '900', letterSpacing: 8 },
  member: { color: colors.text, fontSize: 16, paddingVertical: 2 },
  footer: { marginTop: 'auto', paddingBottom: spacing.md },
  waiting: { color: colors.textMuted, textAlign: 'center', fontSize: 15 },
  header: {
    color: colors.textMuted,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '600',
    paddingVertical: spacing.sm,
  },
  deckArea: { flex: 1, paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
});
