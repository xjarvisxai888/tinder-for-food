import { supabase } from '@/lib/supabase';
import type { Restaurant } from '@/types';

export async function addFavorite(restaurantId: string): Promise<void> {
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error('No session');
  const { error } = await supabase
    .from('favorites')
    .upsert({ user_id: data.user.id, restaurant_id: restaurantId });
  if (error) throw error;
}

export async function removeFavorite(restaurantId: string): Promise<void> {
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error('No session');
  const { error } = await supabase
    .from('favorites')
    .delete()
    .eq('user_id', data.user.id)
    .eq('restaurant_id', restaurantId);
  if (error) throw error;
}

export async function listFavorites(): Promise<Restaurant[]> {
  const { data, error } = await supabase
    .from('favorites')
    .select('restaurant_id, restaurants(*)')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? [])
    .map((row) => row.restaurants as unknown as Restaurant)
    .filter(Boolean);
}
