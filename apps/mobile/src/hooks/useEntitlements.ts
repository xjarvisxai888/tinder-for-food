// Server-side entitlement check (RevenueCat webhook -> entitlements table).
// Server truth beats client receipt state: it survives reinstalls and is the
// same check the create_lobby RPC enforces.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { ENTITLEMENT_PLUS } from '@/lib/purchases';
import { useAuthStore } from '@/stores/auth';

export function useIsPlus(): { isPlus: boolean; refresh: () => void } {
  const session = useAuthStore((s) => s.session);
  const queryClient = useQueryClient();

  const { data } = useQuery({
    queryKey: ['entitlements', session?.user.id],
    enabled: Boolean(session),
    staleTime: 60 * 1000,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase
        .from('entitlements')
        .select('entitlement, expires_at')
        .eq('entitlement', ENTITLEMENT_PLUS)
        .gt('expires_at', new Date().toISOString());
      if (error) return false;
      return (data ?? []).length > 0;
    },
  });

  return {
    isPlus: data ?? false,
    refresh: () =>
      queryClient.invalidateQueries({ queryKey: ['entitlements', session?.user.id] }),
  };
}
