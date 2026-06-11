// Main solo deck. Right swipe => MatchModal (delivery/reservation links);
// end-of-deck => optional interstitial (dark-launched, Plus users exempt).

import React, { useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ActionBar } from '@/components/ActionBar';
import { EmptyDeck } from '@/components/EmptyDeck';
import { MatchModal } from '@/components/MatchModal';
import { SwipeDeck, type SwipeDeckHandle } from '@/components/SwipeDeck';
import { useAppConfig } from '@/hooks/useAppConfig';
import { useDeck } from '@/hooks/useDeck';
import { useIsPlus } from '@/hooks/useEntitlements';
import { initAds, loadEndOfDeckAd } from '@/lib/ads';
import { useLocationStore } from '@/stores/location';
import { colors, spacing } from '@/theme/tokens';
import type { DeckCard } from '@/types';

export default function SwipeScreen() {
  const { coords, permission, requestAndFetch } = useLocationStore();
  const { cards, loading, error, exhausted, swipe, reload, hasLocation } = useDeck();
  const config = useAppConfig();
  const { isPlus } = useIsPlus();

  const deckRef = useRef<SwipeDeckHandle>(null);
  const [matched, setMatched] = useState<DeckCard | null>(null);
  const adRef = useRef<ReturnType<typeof loadEndOfDeckAd>>(null);
  const adShownRef = useRef(false);

  useEffect(() => {
    void requestAndFetch();
  }, [requestAndFetch]);

  useEffect(() => {
    if (!config.adsEnabled) return;
    let disposed = false;
    void initAds(true).then(() => {
      if (disposed) return; // unmounted while consent/init was in flight
      adRef.current = loadEndOfDeckAd(true, isPlus);
    });
    return () => {
      disposed = true;
      adRef.current?.destroy();
      adRef.current = null;
    };
  }, [config.adsEnabled, isPlus]);

  useEffect(() => {
    if (exhausted && !adShownRef.current && adRef.current) {
      adShownRef.current = true;
      adRef.current.show();
    }
  }, [exhausted]);

  const onSwipe = (card: DeckCard, direction: 'left' | 'right', photoUrl: string | null) => {
    swipe(card, direction, photoUrl);
    if (direction === 'right') setMatched(card);
  };

  let content: React.ReactNode;
  if (!hasLocation) {
    content = (
      <EmptyDeck
        reason={permission === 'denied' ? 'no-location' : 'loading'}
        onRetry={() => void requestAndFetch()}
        onOpenSettings={() => void Linking.openSettings()}
      />
    );
  } else if (error && cards.length === 0) {
    content = <EmptyDeck reason="error" errorMessage={error} onRetry={reload} />;
  } else if (exhausted) {
    content = <EmptyDeck reason="exhausted" onRetry={reload} />;
  } else if (cards.length === 0) {
    // Covers both an active fetch and transient gaps between pages — never
    // render an empty deck area with live-looking action buttons.
    content = <EmptyDeck reason="loading" onRetry={reload} />;
  } else {
    content = (
      <>
        <SwipeDeck
          ref={deckRef}
          cards={cards}
          onSwipe={onSwipe}
          onPressDetail={(card) => setMatched(card)}
        />
        <ActionBar
          disabled={cards.length === 0}
          onNope={() => deckRef.current?.swipeTop('left')}
          onLike={() => deckRef.current?.swipeTop('right')}
        />
      </>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <Text style={styles.logo}>
        Munch <Text style={{ color: colors.accent }}>Match</Text>
      </Text>
      <View style={styles.deckArea}>{content}</View>
      {matched && (
        <MatchModal
          card={matched}
          visible={Boolean(matched)}
          onClose={() => setMatched(null)}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  logo: {
    fontSize: 20,
    fontWeight: '900',
    color: colors.text,
    textAlign: 'center',
    paddingVertical: spacing.sm,
  },
  deckArea: { flex: 1, paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
});
