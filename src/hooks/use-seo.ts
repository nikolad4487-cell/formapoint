import { useQuery } from '@tanstack/react-query';
import { configured, requireDb } from '../lib/supabase';
import { emptySeo, type SeoData } from '../../seo/center.mjs';
export function useSeoPublic(enabled = true) {
  return useQuery({
    queryKey: ['seo-public'],
    enabled: configured && enabled,
    queryFn: async () => {
      const { data, error } = await requireDb().rpc('seo_public_data');
      if (error) {
        if (['PGRST202', '42883'].includes(error.code)) return emptySeo();
        throw error;
      }
      return (data && Array.isArray(data.pages) ? data : emptySeo()) as SeoData;
    },
  });
}
