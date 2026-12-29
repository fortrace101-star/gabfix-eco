import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { serviceCategories, type ServiceCategory } from '@/config/service-categories';
import {
  getServiceCategories,
  readCachedServiceCategories,
} from '@/lib/api/discovery';
import { hasApiBaseUrl } from '@/lib/config';

/**
 * Category chips for discovery. The saved server list paints first and the
 * server refresh replaces it when it answers; the bundled list is only used
 * while nothing has ever been cached (and in builds with no API configured).
 */
export function useServiceCategories(): readonly ServiceCategory[] {
  const [categories, setCategories] = useState<readonly ServiceCategory[]>(serviceCategories);

  const load = useCallback(() => {
    if (!hasApiBaseUrl) return;

    let cancelled = false;
    void (async () => {
      const cached = await readCachedServiceCategories();
      if (!cancelled && cached && cached.length > 0) setCategories(cached);

      try {
        const next = await getServiceCategories();
        if (!cancelled && next.length > 0) setCategories(next);
      } catch {
        // The services hook surfaces the offline error; keep the saved/bundled chips.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useFocusEffect(load);

  return categories;
}
