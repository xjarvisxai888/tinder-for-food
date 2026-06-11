import React, { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useQuery } from '@tanstack/react-query';
import { listFavorites } from '@/api/favorites';
import { MatchModal } from '@/components/MatchModal';
import { colors, radius, spacing, type as t } from '@/theme/tokens';
import type { Restaurant } from '@/types';

export default function SavedScreen() {
  const { data, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['favorites'],
    queryFn: listFavorites,
  });
  const [selected, setSelected] = useState<Restaurant | null>(null);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <Text style={[t.title, styles.header]}>Saved</Text>
      <FlatList
        data={data ?? []}
        keyExtractor={(r) => r.id}
        refreshing={isRefetching}
        onRefresh={() => void refetch()}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          !isLoading ? (
            <View style={styles.empty}>
              <Text style={styles.emptyEmoji}>🤍</Text>
              <Text style={t.heading}>Nothing saved yet</Text>
              <Text style={styles.emptyBody}>
                Right-swipe a spot, then tap “Save for later” to build your list.
              </Text>
            </View>
          ) : null
        }
        renderItem={({ item }) => (
          <Pressable style={styles.row} onPress={() => setSelected(item)}>
            {item.image_url ? (
              <Image source={{ uri: item.image_url }} style={styles.thumb} contentFit="cover" />
            ) : (
              <View style={[styles.thumb, styles.thumbFallback]}>
                <Text>🍽️</Text>
              </View>
            )}
            <View style={styles.info}>
              <Text style={styles.name} numberOfLines={1}>
                {item.name}
              </Text>
              <Text style={styles.meta} numberOfLines={1}>
                {[item.rating != null ? `★ ${item.rating}` : null, item.price, item.city]
                  .filter(Boolean)
                  .join('  ·  ')}
              </Text>
            </View>
          </Pressable>
        )}
      />
      {selected && (
        <MatchModal
          card={{ ...selected, sponsored: false, campaign_id: null, distance_m: 0 }}
          visible={Boolean(selected)}
          onClose={() => setSelected(null)}
          matchLabel={selected.name}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  list: { padding: spacing.md, gap: spacing.sm, flexGrow: 1 },
  row: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  thumb: { width: 84, height: 84 },
  thumbFallback: {
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { flex: 1, padding: spacing.sm, justifyContent: 'center' },
  name: { color: colors.text, fontSize: 16, fontWeight: '700' },
  meta: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  emptyEmoji: { fontSize: 48 },
  emptyBody: { color: colors.textMuted, textAlign: 'center', paddingHorizontal: spacing.xl },
});
