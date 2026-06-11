// Deck state machine: paged fetching with an epoch guard (a location change
// abandons in-flight fetches so stale-city cards never land in the new deck),
// optimistic card removal, effect-driven prefetch, and a retry queue that
// captures swipe-time session/coords so offline swipes replay faithfully.

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchDeck, recordSwipe } from '@/api/deck';
import { uuidv4 } from '@/lib/uuid';
import { useLocationStore } from '@/stores/location';
import type { DeckCard, SwipeDirection } from '@/types';

const PREFETCH_AT = 5;

interface Coords {
  latitude: number;
  longitude: number;
}

interface PendingSwipe {
  card: DeckCard;
  direction: SwipeDirection;
  visiblePhotoUrl: string | null;
  sessionId: string;
  coords: Coords | null;
}

export function useDeck(options?: {
  groupMode?: boolean;
  radiusM?: number;
  coords?: Coords | null;
}) {
  const storeCoords = useLocationStore((s) => s.override ?? s.coords);
  // Group lobbies pin the deck to the lobby's coordinates so every member
  // gets an identical card sequence (the search cache key matches). Group
  // mode must never fall back to device location — until the lobby row
  // loads, there is no deck.
  const coords = options?.groupMode
    ? (options.coords ?? null)
    : (options?.coords ?? storeCoords);

  const [cards, setCards] = useState<DeckCard[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exhausted, setExhausted] = useState(false);

  const pageRef = useRef(0);
  const fetchingRef = useRef(false);
  const epochRef = useRef(0);
  const sessionIdRef = useRef(uuidv4());
  const retryQueueRef = useRef<PendingSwipe[]>([]);
  const coordsKey = coords ? `${coords.latitude.toFixed(3)}:${coords.longitude.toFixed(3)}` : null;

  const loadPage = useCallback(
    async (page: number, replace: boolean) => {
      if (!coords || fetchingRef.current) return;
      const epoch = epochRef.current;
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
        if (epoch !== epochRef.current) return; // stale location — discard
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
        if (epoch === epochRef.current) {
          setError(e instanceof Error ? e.message : 'Could not load restaurants');
        }
      } finally {
        if (epoch === epochRef.current) {
          fetchingRef.current = false;
          setLoading(false);
        }
      }
    },
    [coords, options?.groupMode, options?.radiusM],
  );

  // New location (incl. Passport override / lobby load) => abandon any
  // in-flight fetch and start a fresh session + deck.
  useEffect(() => {
    if (!coordsKey) return;
    epochRef.current += 1;
    fetchingRef.current = false;
    sessionIdRef.current = uuidv4();
    setExhausted(false);
    setCards([]);
    void loadPage(0, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coordsKey]);

  // Prefetch as an effect (not inside a setState updater, which must stay
  // pure) — also naturally retries once an in-flight fetch settles.
  useEffect(() => {
    if (cards.length > 0 && cards.length <= PREFETCH_AT && !exhausted && !loading) {
      void loadPage(pageRef.current + 1, false);
    }
  }, [cards.length, exhausted, loading, loadPage]);

  const flushRetryQueue = useCallback(async () => {
    const queue = retryQueueRef.current;
    retryQueueRef.current = [];
    for (const pending of queue) {
      try {
        await recordSwipe({
          card: pending.card,
          direction: pending.direction,
          sessionId: pending.sessionId,
          visiblePhotoUrl: pending.visiblePhotoUrl,
          coords: pending.coords,
        });
      } catch {
        retryQueueRef.current.push(pending);
      }
    }
  }, []);

  const swipe = useCallback(
    (card: DeckCard, direction: SwipeDirection, visiblePhotoUrl: string | null) => {
      setCards((prev) => prev.filter((c) => c.id !== card.id));

      // Group swipes are recorded by the lobby screen via record_group_swipe.
      if (options?.groupMode) return;

      // Capture swipe-time values: a Passport/location change before a retry
      // must not relabel this swipe with the new session or coordinates.
      const pending: PendingSwipe = {
        card,
        direction,
        visiblePhotoUrl,
        sessionId: sessionIdRef.current,
        coords,
      };
      recordSwipe(pending)
        .then(() => flushRetryQueue())
        .catch(() => {
          retryQueueRef.current.push(pending);
        });
    },
    [coords, flushRetryQueue, options?.groupMode],
  );

  const reload = useCallback(() => {
    epochRef.current += 1;
    fetchingRef.current = false;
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
