import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

export interface AppConfig {
  adsEnabled: boolean;
  freeLobbiesPerWeek: number;
}

const DEFAULTS: AppConfig = { adsEnabled: false, freeLobbiesPerWeek: 3 };

export function useAppConfig(): AppConfig {
  const { data } = useQuery({
    queryKey: ['app_config'],
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<AppConfig> => {
      const { data, error } = await supabase.from('app_config').select('key, value');
      if (error) return DEFAULTS;
      const map = Object.fromEntries((data ?? []).map((r) => [r.key, r.value]));
      return {
        adsEnabled: map['ads_enabled'] === true,
        freeLobbiesPerWeek: Number(map['free_lobbies_per_week'] ?? 3),
      };
    },
  });
  return data ?? DEFAULTS;
}
