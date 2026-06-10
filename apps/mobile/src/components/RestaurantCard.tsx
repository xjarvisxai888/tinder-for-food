import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, radius, spacing } from '@/theme/tokens';
import type { DeckCard } from '@/types';

function formatDistance(m: number): string {
  const miles = m / 1609.34;
  return miles < 0.2 ? 'nearby' : `${miles.toFixed(1)} mi`;
}

interface Props {
  card: DeckCard;
  onPress: () => void;
  onVisiblePhotoChange?: (url: string | null) => void;
}

export function RestaurantCard({ card, onPress, onVisiblePhotoChange }: Props) {
  const photos = card.photos.length > 0 ? card.photos : card.image_url ? [card.image_url] : [];
  const [photoIndex, setPhotoIndex] = useState(0);

  useEffect(() => {
    onVisiblePhotoChange?.(photos[photoIndex] ?? null);
  }, [photoIndex, photos, onVisiblePhotoChange]);

  const cycle = (delta: number) => {
    if (photos.length < 2) return;
    setPhotoIndex((i) => (i + delta + photos.length) % photos.length);
  };

  const categories = card.categories
    .slice(0, 2)
    .map((c) => c.title)
    .join(' · ');

  return (
    <View style={styles.card}>
      {photos.length > 0 ? (
        <Image
          source={{ uri: photos[photoIndex] }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={150}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.noPhoto]}>
          <Text style={styles.noPhotoEmoji}>🍽️</Text>
        </View>
      )}

      {/* Tap zones: left/right thirds cycle photos, center opens detail. */}
      <View style={StyleSheet.absoluteFill}>
        <View style={styles.tapRow}>
          <Pressable style={styles.tapZone} onPress={() => cycle(-1)} />
          <Pressable style={styles.tapZone} onPress={onPress} />
          <Pressable style={styles.tapZone} onPress={() => cycle(1)} />
        </View>
      </View>

      {photos.length > 1 && (
        <View style={styles.dots}>
          {photos.map((_, i) => (
            <View key={i} style={[styles.dot, i === photoIndex && styles.dotActive]} />
          ))}
        </View>
      )}

      {card.sponsored && (
        <View style={styles.sponsoredBadge}>
          <Text style={styles.sponsoredText}>Sponsored</Text>
        </View>
      )}

      <LinearGradient
        colors={['transparent', 'rgba(0,0,0,0.85)']}
        style={styles.infoGradient}
        pointerEvents="none"
      >
        <Text style={styles.name} numberOfLines={1}>
          {card.name}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {[
            card.rating != null ? `★ ${card.rating}` : null,
            card.price,
            categories || null,
            formatDistance(card.distance_m),
          ]
            .filter(Boolean)
            .join('  ·  ')}
        </Text>
      </LinearGradient>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: radius.card,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  noPhoto: { alignItems: 'center', justifyContent: 'center' },
  noPhotoEmoji: { fontSize: 64 },
  tapRow: { flex: 1, flexDirection: 'row' },
  tapZone: { flex: 1 },
  dots: {
    position: 'absolute',
    top: spacing.sm,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 4,
  },
  dot: {
    width: 28,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  dotActive: { backgroundColor: '#fff' },
  sponsoredBadge: {
    position: 'absolute',
    top: spacing.md + 8,
    right: spacing.md,
    backgroundColor: colors.sponsored,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  sponsoredText: { fontSize: 11, fontWeight: '700', color: '#3A2A00' },
  infoGradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xl * 2,
    paddingBottom: spacing.md,
  },
  name: { fontSize: 26, fontWeight: '800', color: '#fff' },
  meta: { fontSize: 14, fontWeight: '600', color: 'rgba(255,255,255,0.85)', marginTop: 4 },
});
