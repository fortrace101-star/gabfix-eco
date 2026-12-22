import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getPushPermission, setAppBadgeCount, type PushPermission } from '@/lib/push';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { colors, font, radius, shadow, space } from '@/theme';

export type NotificationRow = {
  id: string;
  title: string;
  body: string;
  type: string;
  category: string | null;
  data: Record<string, unknown> | null;
  read_at: string | null;
  created_at: string;
};

const COLUMNS = 'id, title, body, type, category, data, read_at, created_at';
/** Read alerts older than this drop out of the Alerts list; unread ones stay. */
const ARCHIVE_DAYS = 30;

async function fetchNotifications(userId: string): Promise<NotificationRow[]> {
  const cutoff = new Date(Date.now() - ARCHIVE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from('notifications')
    .select(COLUMNS)
    .eq('user_id', userId)
    // Chat opens from the Chat tab, not the Alerts list.
    .neq('type', 'chat')
    .or(`read_at.is.null,created_at.gte.${cutoff}`)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as NotificationRow[];
}

type NotificationsContextValue = {
  rows: NotificationRow[];
  unread: number;
  isLoading: boolean;
  error: Error | null;
  markRead: (id: string) => void;
  toggleRead: (row: NotificationRow) => void;
  markAllRead: () => void;
  pushPermission: PushPermission;
  refreshPushPermission: () => void;
};

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

/**
 * One live source for the Alerts list, the bell badge and Home's unread count.
 * Mounted once after sign-in; listens to this profile's `notifications` rows so
 * a new alert appears without reopening the screen.
 */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const profileId = profile?.id ?? null;
  const queryKey = useMemo(() => ['notifications', profileId], [profileId]);
  const [toast, setToast] = useState<{ id: number; title: string; body: string } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pushPermission, setPushPermission] = useState<PushPermission>('undetermined');

  const refreshPushPermission = useCallback(() => {
    void getPushPermission().then(setPushPermission).catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshPushPermission();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshPushPermission();
    });
    return () => subscription.remove();
  }, [refreshPushPermission]);

  const { data, error, isLoading } = useQuery({
    queryKey,
    queryFn: () => fetchNotifications(profileId!),
    enabled: Boolean(profileId),
  });

  // Live subscription: INSERT prepends the row (and shows a toast), UPDATE
  // (read on another device) patches the row in place.
  useEffect(() => {
    if (!profileId) return;
    const channel = supabase
      .channel(`notifications:${profileId}:${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${profileId}`,
        },
        (payload) => {
          const row = payload.new as NotificationRow;
          if (!row?.id || row.type === 'chat') return;
          queryClient.setQueryData<NotificationRow[]>(queryKey, (current) => {
            const list = current ?? [];
            if (list.some((item) => item.id === row.id)) return list;
            return [row, ...list].slice(0, 100);
          });
          setToast({ id: Date.now(), title: row.title, body: row.body });
          if (toastTimer.current) clearTimeout(toastTimer.current);
          toastTimer.current = setTimeout(() => setToast(null), 3_500);
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${profileId}`,
        },
        (payload) => {
          const row = payload.new as NotificationRow;
          if (!row?.id) return;
          queryClient.setQueryData<NotificationRow[]>(queryKey, (current) =>
            (current ?? []).map((item) => (item.id === row.id ? row : item)),
          );
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [profileId, queryClient, queryKey]);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  const markRead = useCallback(
    (id: string) => {
      const now = new Date().toISOString();
      queryClient.setQueryData<NotificationRow[]>(queryKey, (current) =>
        (current ?? []).map((item) =>
          item.id === id && !item.read_at ? { ...item, read_at: now } : item,
        ),
      );
      void supabase
        .from('notifications')
        .update({ read_at: now })
        .eq('id', id)
        .eq('user_id', profileId!)
        .is('read_at', null)
        .then(({ error: markError }) => {
          if (markError) void queryClient.invalidateQueries({ queryKey });
        });
    },
    [profileId, queryClient, queryKey],
  );

  const toggleRead = useCallback(
    (row: NotificationRow) => {
      const next = row.read_at ? null : new Date().toISOString();
      queryClient.setQueryData<NotificationRow[]>(queryKey, (current) =>
        (current ?? []).map((item) => (item.id === row.id ? { ...item, read_at: next } : item)),
      );
      void supabase
        .from('notifications')
        .update({ read_at: next })
        .eq('id', row.id)
        .eq('user_id', profileId!)
        .then(({ error: markError }) => {
          if (markError) void queryClient.invalidateQueries({ queryKey });
        });
    },
    [profileId, queryClient, queryKey],
  );

  const markAllRead = useCallback(() => {
    const now = new Date().toISOString();
    queryClient.setQueryData<NotificationRow[]>(queryKey, (current) =>
      (current ?? []).map((item) => (item.read_at ? item : { ...item, read_at: now })),
    );
    void supabase
      .from('notifications')
      .update({ read_at: now })
      .eq('user_id', profileId!)
      .is('read_at', null)
      .then(({ error: markError }) => {
        if (markError) void queryClient.invalidateQueries({ queryKey });
      });
  }, [profileId, queryClient, queryKey]);

  const rows = useMemo(() => data ?? [], [data]);
  const unread = useMemo(() => rows.filter((row) => !row.read_at).length, [rows]);

  // Launcher icon badge mirrors the unread Alerts count; cleared on sign-out.
  useEffect(() => {
    void setAppBadgeCount(profileId ? unread : 0);
  }, [profileId, unread]);

  const value = useMemo<NotificationsContextValue>(
    () => ({
      rows,
      unread,
      isLoading,
      error: error instanceof Error ? error : null,
      markRead,
      toggleRead,
      markAllRead,
      pushPermission,
      refreshPushPermission,
    }),
    [
      rows,
      unread,
      isLoading,
      error,
      markRead,
      toggleRead,
      markAllRead,
      pushPermission,
      refreshPushPermission,
    ],
  );

  return (
    <NotificationsContext.Provider value={value}>
      <View style={styles.host}>
        {children}
        {toast ? (
          <View
            pointerEvents="none"
            accessibilityLiveRegion="polite"
            style={[styles.toast, { top: insets.top + space[2] }]}>
            <Text style={styles.toastTitle} numberOfLines={1}>
              {toast.title}
            </Text>
            <Text style={styles.toastBody} numberOfLines={2}>
              {toast.body}
            </Text>
          </View>
        ) : null}
      </View>
    </NotificationsContext.Provider>
  );
}

export function useNotifications(): NotificationsContextValue {
  const context = useContext(NotificationsContext);
  if (!context) throw new Error('useNotifications must be used inside NotificationsProvider');
  return context;
}

const styles = StyleSheet.create({
  host: { flex: 1 },
  toast: {
    position: 'absolute',
    left: space[4],
    right: space[4],
    padding: space[3],
    gap: 2,
    borderRadius: radius.card,
    backgroundColor: colors.green900,
    ...shadow.floating,
  },
  toastTitle: { fontFamily: font.bodySemi, fontSize: 14, lineHeight: 20, color: colors.surface },
  toastBody: { fontFamily: font.body, fontSize: 13, lineHeight: 18, color: colors.surface },
});
