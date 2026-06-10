// Deck state machine: paged fetching, optimistic card removal, prefetch when
// the deck runs low, and a retry queue so swipes recorded offline aren't lost.

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchDeck, recordSwipe } from '@/api/deck';
import { uuidv4 } from '@/lib/uuid';
import { useLocationStore } from '@/stores/location';
import type { DeckCard, SwipeDirection } from '@/types';

const PREFETCH_AT = 5;

interface PendingSwipe {
  card: DeckCard;
  direction: SwipeDirection;
  visiblePhotoUrl: string | null;
}

export function useDeck(options?: {
  groupMode?: boolean;
  radiusM?: number;
  coords?: { latitude: number; longitude: number } | null;
}) {
  const storeCoords = useLocationStore((s) => s.override ?? s.coords);
  // Group lobbies pin the deck to the lobby's coordinates so every member
  // gets an identical card sequence (the search cache key matches).
  const coords = options?.coords ?? storeCoords;
  const [cards, setCards] = useState<DeckCard[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exhausted, setExhausted] = useState(false);

  const pageRef = useRef(0);
  const fetchingRef = useRef(false);
  const sessionIdRef = useRef(uuidv4());
  const retryQueueRef = useRef<PendingSwipe[]>([]);
  const coordsKey = coords ? `${coords.latitude.toFixed(3)}:${coords.longitude.toFixed(3)}` : null;

  const loadPage = useCallback(
    async (page: number, replace: boolean) => {
      if (!coords || fetchingRef.current) return;
      fetchingRef.current = true;
      setLoading(true);
      setError(null);
      try {
        const res = await fetchDeck({
          latitude: coords.latitude,
          longitude: coords.longitude,
          radiusM: options?.radiusM ?? 8000,
          page,
        });
        let incoming = res.cards;
        if (options?.groupMode) {
          // Group decks must be identical for every member; sponsored slots
          // vary per user (frequency caps), so they're excluded here.
          incoming = incoming.filter((c) => !c.sponsored);
        }
        setCards((prev) => {
          const base = replace ? [] : prev;
          const known = new Set(base.map((c) => c.id));
          return [...base, ...incoming.filter((c) => !known.has(c.id))];
        });
        pageRef.current = page;
        setExhausted(res.exhausted);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not load restaurants');
      } finally {
        fetchingRef.current = false;
        setLoading(false);
      }
    },
    [coords, options?.groupMode, options?.radiusM],
  );

  // New location (incl. Passport override) => fresh session + fresh deck.
  useEffect(() => {
    if (!coordsKey) return;
    sessionIdRef.current = uuidv4();
    setExhausted(false);
    setCards([]);
    void loadPage(0, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coordsKey]);

  const flushRetryQueue = useCallback(async () => {
    const queue = retryQueueRef.current;
    retryQueueRef.current = [];
    for (const pending of queue) {
      try {
        await recordSwipe({
          card: pending.card,
          direction: pending.direction,
          sessionId: sessionIdRef.current,
          visiblePhotoUrl: pending.visiblePhotoUrl,
          coords,
        });
      } catch {
        retryQueueRef.current.push(pending);
      }
    }
  }, [coords]);

  const swipe = useCallback(
    (card: DeckCard, direction: SwipeDirection, visiblePhotoUrl: string | null) => {
      setCards((prev) => {
        const next = prev.filter((c) => c.id !== card.id);
        if (next.length <= PREFETCH_AT && !exhausted) {
          void loadPage(pageRef.current + 1, false);
        }
        return next;
      });

      // Group swipes are recorded by the lobby screen via record_group_swipe.
      if (options?.groupMode) return;

      recordSwipe({
        card,
        direction,
        sessionId: sessionIdRef.current,
        visiblePhotoUrl,
        coords,
      })
        .then(() => flushRetryQueue())
        .catch(() => {
          retryQueueRef.current.push({ card, direction, visiblePhotoUrl });
        });
    },
    [coords, exhausted, loadPage, flushRetryQueue, options?.groupMode],
  );

  const reload = useCallback(() => {
    sessionIdRef.current = uuidv4();
    setExhausted(false);
    void loadPage(0, true);
  }, [loadPage]);

  return {
    cards,
    loading,
    error,
    exhausted: exhausted && cards.length === 0,
    sessionId: sessionIdRef.current,
    swipe,
    reload,
    hasLocation: Boolean(coords),
  };
}
