import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { activeServices as localServices, type Service } from '@/config/services';
import { getServices, readCachedServices } from '@/lib/api/discovery';
import { hasApiBaseUrl } from '@/lib/config';

export type ServicesState = {
  services: readonly Service[];
  loading: boolean;
  error: string | null;
  /** True when the list shown is the saved server copy because the refresh failed. */
  offline: boolean;
  refresh: () => void;
};

type Result = {
  /** Request this result belongs to, so a stale response can never replace a newer one. */
  key: string;
  services: readonly Service[];
  error: string | null;
  offline: boolean;
};

const messageFrom = (cause: unknown) =>
  cause instanceof Error ? cause.message : 'We could not load the services.';

/**
 * Loads the discovery catalogue. The saved server copy paints first; a fresh
 * server answer replaces it and updates the cache. When the refresh fails, the
 * saved list stays with an offline flag. No bundled price is used.
 *
 * The catalogue is admin-editable, so it is re-read every time the screen is focused:
 * a service added on the dashboard shows up without restarting the app.
 */
export function useServices(): ServicesState {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const key = `catalogue:${attempt}`;

  useFocusEffect(
    useCallback(() => {
      if (!hasApiBaseUrl) {
        setResult({ key, services: localServices, error: null, offline: false });
        return;
      }

      let cancelled = false;
      void (async () => {
        const cached = await readCachedServices();
        if (cancelled) return;
        if (cached) setResult({ key, services: cached, error: null, offline: false });

        try {
          const services = await getServices();
          if (!cancelled) setResult({ key, services, error: null, offline: false });
        } catch (cause: unknown) {
          if (cancelled) return;
          setResult({
            key,
            services: cached ?? [],
            error: messageFrom(cause),
            offline: true,
          });
        }
      })();

      return () => {
        cancelled = true;
      };
    }, [key]),
  );

  const refresh = useCallback(() => setAttempt((value) => value + 1), []);
  const current = result?.key === key ? result : null;

  return {
    services: current?.services ?? (hasApiBaseUrl ? [] : localServices),
    loading: hasApiBaseUrl && current === null,
    error: current?.error ?? null,
    offline: current?.offline ?? false,
    refresh,
  };
}
