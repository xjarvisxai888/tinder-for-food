// The match moment: shown on right-swipe. This screen is deliberately free of
// display ads — it sells delivery orders and reservations instead.

import React, { useState } from 'react';
import { Alert, Modal, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/Button';
import {
  DELIVERY_PROVIDERS,
  RESERVATION_PROVIDERS,
  openMonetizedLink,
} from '@/features/links';
import { addFavorite } from '@/api/favorites';
import { colors, radius, spacing } from '@/theme/tokens';
import type { DeckCard, Restaurant } from '@/types';

interface Props {
  card: (DeckCard | Restaurant) & { distance_m?: number };
  visible: boolean;
  onClose: () => void;
  matchLabel?: string; // "It's a Munch!" solo, "Your group matched!" in lobbies
}

export function MatchModal({ card, visible, onClose, matchLabel = "It's a Munch!" }: Props) {
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const open = async (provider: Parameters<typeof openMonetizedLink>[0]) => {
    setBusy(provider);
    try {
      await openMonetizedLink(provider, card);
    } catch {
      Alert.alert('Could not open link', 'Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    try {
      await addFavorite(card.id);
      setSaved(true);
      void queryClient.invalidateQueries({ queryKey: ['favorites'] });
    } catch {
      // favorites are non-critical; the modal stays usable
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>{matchLabel}</Text>
          {(card.photos[0] ?? card.image_url) && (
            <Image
              source={{ uri: card.photos[0] ?? card.image_url ?? undefined }}
              style={styles.photo}
              contentFit="cover"
            />
          )}
          <Text style={styles.name}>{card.name}</Text>
          {card.address ? <Text style={styles.address}>{card.address}</Text> : null}

          <Text style={styles.sectionLabel}>Order delivery</Text>
          <View style={styles.row}>
            {DELIVERY_PROVIDERS.map((p) => (
              <View key={p.id} style={styles.flex}>
                <Button
                  title={p.label}
                  variant="secondary"
                  loading={busy === p.id}
                  onPress={() => void open(p.id)}
                />
              </View>
            ))}
          </View>

          <Text style={styles.sectionLabel}>Book a table</Text>
          <View style={styles.row}>
            {RESERVATION_PROVIDERS.map((p) => (
              <View key={p.id} style={styles.flex}>
                <Button
                  title={p.label}
                  variant="secondary"
                  loading={busy === p.id}
                  onPress={() => void open(p.id)}
                />
              </View>
            ))}
          </View>

          <View style={styles.footer}>
            <View style={styles.flex}>
              <Button
                title={saved ? 'Saved ✓' : 'Save for later'}
                variant="ghost"
                disabled={saved}
                onPress={() => void save()}
              />
            </View>
            <View style={styles.flex}>
              <Button title="Keep swiping" onPress={onClose} />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    padding: spacing.lg,
    paddingBottom: spacing.xl,
    gap: spacing.sm,
  },
  title: { fontSize: 28, fontWeight: '900', color: colors.accent, textAlign: 'center' },
  photo: { height: 140, borderRadius: radius.md, marginTop: spacing.sm },
  name: { fontSize: 22, fontWeight: '800', color: colors.text, marginTop: spacing.xs },
  address: { color: colors.textMuted, fontSize: 14 },
  sectionLabel: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginTop: spacing.sm,
  },
  row: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
  footer: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
});
