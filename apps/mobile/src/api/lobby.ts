import { supabase } from '@/lib/supabase';
import type { GroupMatch, Lobby, LobbyMember, SwipeDirection } from '@/types';

export async function createLobby(coords: {
  latitude: number;
  longitude: number;
}): Promise<Lobby> {
  const { data, error } = await supabase.rpc('create_lobby', {
    p_lat: coords.latitude,
    p_lng: coords.longitude,
    p_radius_m: 5000,
  });
  if (error) {
    if (error.message.includes('LOBBY_LIMIT_REACHED')) {
      throw new Error('LOBBY_LIMIT_REACHED');
    }
    throw error;
  }
  return data as Lobby;
}

export async function joinLobby(code: string): Promise<Lobby> {
  const { data, error } = await supabase.rpc('join_lobby', { p_code: code });
  if (error) {
    if (error.message.includes('LOBBY_NOT_FOUND')) throw new Error('LOBBY_NOT_FOUND');
    throw error;
  }
  return data as Lobby;
}

export async function startLobby(lobbyId: string): Promise<void> {
  const { error } = await supabase.rpc('start_lobby', { p_lobby_id: lobbyId });
  if (error) throw error;
}

export async function getLobby(lobbyId: string): Promise<Lobby | null> {
  const { data, error } = await supabase
    .from('group_lobbies')
    .select('*')
    .eq('id', lobbyId)
    .maybeSingle();
  if (error) throw error;
  return data as Lobby | null;
}

export async function listMembers(lobbyId: string): Promise<LobbyMember[]> {
  const { data, error } = await supabase
    .from('group_members')
    .select('lobby_id, user_id, joined_at, profiles(username)')
    .eq('lobby_id', lobbyId)
    .order('joined_at');
  if (error) throw error;
  return (data ?? []) as unknown as LobbyMember[];
}

export async function listMatches(lobbyId: string): Promise<GroupMatch[]> {
  const { data, error } = await supabase
    .from('group_matches')
    .select('*')
    .eq('lobby_id', lobbyId)
    .order('matched_at');
  if (error) throw error;
  return (data ?? []) as GroupMatch[];
}

export async function recordGroupSwipe(
  lobbyId: string,
  restaurantId: string,
  direction: SwipeDirection,
): Promise<void> {
  const { error } = await supabase.rpc('record_group_swipe', {
    p_lobby_id: lobbyId,
    p_restaurant_id: restaurantId,
    p_direction: direction,
  });
  if (error) throw error;
}
