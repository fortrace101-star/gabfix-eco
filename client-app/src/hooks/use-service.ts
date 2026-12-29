import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { serviceBySlug, type Service } from '@/config/services';
import { getService, readCachedService } from '@/lib/api/discovery';
import { hasApiBaseUrl } from '@/lib/config';

export type ServiceState = {
  service: Service | undefined;
  loading: boolean;
  error: string | null;
  /** True when the screen is showing the saved server copy because the read failed. */
  offline: boolean;
  refresh: () => void;
};

type Result = {
  /** Request this result belongs to, so a stale response can never replace a newer one. */
  key: string;
  service: Service | null;
  error: string | null;
  offline: boolean;
};

const messageFrom = (cause: unknown) =>
  cause instanceof Error ? cause.message : 'We could not load this service.';

/**
 * One catalogue service with its price and items. The cached server copy paints
 * first; a fresh server answer replaces it and updates the cache. When the read
 * fails, the cached service stays with an offline flag. With no cache, the
 * service stays unset so screens show loading/offline instead of a fallback price.
 */
export function useServiceState(slug: string): ServiceState {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const key = `${slug}:${attempt}`;
  const local = hasApiBaseUrl ? undefined : serviceBySlug(slug);

  useFocusEffect(
    useCallback(() => {
      if (!hasApiBaseUrl || !slug) return;

      let cancelled = false;
      void (async () => {
        const cached = await readCachedService(slug);
        if (cancelled) return;
        if (cached) setResult({ key, service: cached, error: null, offline: false });

        try {
          const service = await getService(slug);
          if (cancelled) return;
          if (service) {
            setResult({ key, service, error: null, offline: false });
          } else if (!cached) {
            setResult({ key, service: null, error: 'We could not find this service.', offline: false });
          }
        } catch (cause: unknown) {
          if (cancelled) return;
          setResult({
            key,
            service: cached,
            error: messageFrom(cause),
            offline: true,
          });
        }
      })();

      return () => {
        cancelled = true;
      };
    }, [key, slug]),
  );

  const refresh = useCallback(() => setAttempt((value) => value + 1), []);
  const current = result?.key === key ? result : null;

  return {
    service: current ? (current.service ?? undefined) : local,
    loading: hasApiBaseUrl && current === null,
    error: current?.error ?? null,
    offline: current?.offline ?? false,
    refresh,
  };
}

/**
 * One catalogue service. Kept for screens that only need the row; use
 * `useServiceState` when the screen also needs the loading/offline signal.
 */
export function useService(slug: string): Service | undefined {
  return useServiceState(slug).service;
}
