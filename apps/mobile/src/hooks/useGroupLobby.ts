// Realtime lobby state: members joining, status transitions, and the match
// moment all stream over one Supabase Realtime channel. Postgres RLS scopes
// events to lobby members.

import { useCallback, useEffect, useState } from 'react';
import { getLobby, listMatches, listMembers } from '@/api/lobby';
import { supabase } from '@/lib/supabase';
import type { GroupMatch, Lobby, LobbyMember } from '@/types';

export function useGroupLobby(lobbyId: string | null) {
  const [lobby, setLobby] = useState<Lobby | null>(null);
  const [members, setMembers] = useState<LobbyMember[]>([]);
  const [matches, setMatches] = useState<GroupMatch[]>([]);
  const [connected, setConnected] = useState(false);

  const refresh = useCallback(async () => {
    if (!lobbyId) return;
    const [l, m, x] = await Promise.all([
      getLobby(lobbyId),
      listMembers(lobbyId),
      listMatches(lobbyId),
    ]);
    setLobby(l);
    setMembers(m);
    setMatches(x);
  }, [lobbyId]);

  useEffect(() => {
    if (!lobbyId) return;
    let cancelled = false;

    void refresh();

    const channel = supabase
      .channel(`lobby:${lobbyId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'group_members', filter: `lobby_id=eq.${lobbyId}` },
        () => {
          if (!cancelled) void listMembers(lobbyId).then(setMembers);
        },
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'group_matches', filter: `lobby_id=eq.${lobbyId}` },
        (payload) => {
          if (cancelled) return;
          const match = payload.new as GroupMatch;
          setMatches((prev) =>
            prev.some((m) => m.restaurant_id === match.restaurant_id) ? prev : [...prev, match],
          );
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'group_lobbies', filter: `id=eq.${lobbyId}` },
        (payload) => {
          if (!cancelled) setLobby(payload.new as Lobby);
        },
      )
      .subscribe((status) => {
        if (cancelled) return;
        setConnected(status === 'SUBSCRIBED');
        // On (re)connect, reconcile state we may have missed while offline.
        if (status === 'SUBSCRIBED') void refresh();
      });

    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
  }, [lobbyId, refresh]);

  return { lobby, members, matches, connected, refresh };
}
