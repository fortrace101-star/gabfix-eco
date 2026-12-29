import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { serviceContentBySlug, type ServiceContent } from '@/config/service-content';
import {
  getServiceContent,
  readCachedServiceContent,
} from '@/lib/api/service-content';
import { hasApiBaseUrl } from '@/lib/config';

export type ServiceContentState = {
  content: ServiceContent | null;
  loading: boolean;
  error: string | null;
  /** True when the screen is showing saved server copy because the read failed. */
  offline: boolean;
  refresh: () => void;
};

type Result = {
  key: string;
  content: ServiceContent | null;
  error: string | null;
  offline: boolean;
};

const messageFrom = (cause: unknown) =>
  cause instanceof Error ? cause.message : 'We could not load this service.';

/**
 * Loads one service landing payload. Cache first, then the server. A server
 * answer updates the cache when its content changed; when offline the cached
 * server copy stays on screen with an offline signal. With no cache, the screen
 * gets the offline/error state instead of bundled fallback copy.
 */
export function useServiceContent(slug: string): ServiceContentState {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const key = `${slug}:${attempt}`;
  const local = serviceContentBySlug(slug) ?? null;

  useFocusEffect(
    useCallback(() => {
      if (!slug) return;
      if (!hasApiBaseUrl) {
        setResult({ key, content: local, error: null, offline: false });
        return;
      }

      let cancelled = false;
      void (async () => {
        const cached = await readCachedServiceContent(slug);
        if (cancelled) return;
        if (cached) setResult({ key, content: cached, error: null, offline: false });

        try {
          const content = await getServiceContent(slug);
          if (cancelled) return;
          setResult({ key, content, error: null, offline: false });
        } catch (cause: unknown) {
          if (cancelled) return;
          if (cached) {
            setResult({ key, content: cached, error: messageFrom(cause), offline: true });
          } else {
            setResult({ key, content: null, error: messageFrom(cause), offline: true });
          }
        }
      })();

      return () => {
        cancelled = true;
      };
    }, [key, local, slug]),
  );

  const refresh = useCallback(() => setAttempt((value) => value + 1), []);
  const current = result?.key === key ? result : null;

  return {
    content: current ? current.content : hasApiBaseUrl ? null : local,
    loading: hasApiBaseUrl && current === null,
    error: current?.error ?? null,
    offline: current?.offline ?? false,
    refresh,
  };
}
