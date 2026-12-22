import { useCallback, useEffect, useRef, useState } from 'react';

import { supabase } from './supabase';

/** One row from the server notifications table, as the bell shows it. */
export type InboxNotification = {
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
const LIMIT = 50;

async function fetchInbox(): Promise<InboxNotification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select(COLUMNS)
    .neq('type', 'chat')
    .is('read_at', null)
    .order('created_at', { ascending: false })
    .limit(LIMIT);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as InboxNotification[];
}

/**
 * Server notifications for the bell (Notifs & State §8.5): persisted read
 * state, live inserts and updates for this profile, history limited to the
 * newest 50 rows. Chat stays in the Support/Chat area.
 */
export function useServerNotifications(userId: string | null) {
  const [rows, setRows] = useState<InboxNotification[]>([]);
  const [loaded, setLoaded] = useState(false);
  /** The newest alert that arrived while the console is open, for the popup. */
  const [incoming, setIncoming] = useState<InboxNotification | null>(null);
  const seq = useRef(0);

  const dismissIncoming = useCallback(() => setIncoming(null), []);

  const refresh = useCallback(async () => {
    if (!userId) return;
    try {
      setRows(await fetchInbox());
    } catch {
      // Keep the last list; the bell is not the main error surface.
    } finally {
      setLoaded(true);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setRows([]);
      setLoaded(false);
      return;
    }
    void refresh();
  }, [userId, refresh]);

  useEffect(() => {
    if (!userId) return;
    seq.current += 1;
    const channel = supabase.channel(`console-notifications-${userId}-${seq.current}`);
    channel.on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
      (payload) => {
        const row = payload.new as InboxNotification;
        if (!row?.id || row.type === 'chat') return;
        setRows((current) =>
          current.some((item) => item.id === row.id) ? current : [row, ...current].slice(0, LIMIT),
        );
        setIncoming(row);
      },
    );
    channel.on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
      (payload) => {
        const row = payload.new as InboxNotification;
        if (!row?.id) return;
        // A read notification leaves the bell.
        if (row.read_at) {
          setRows((current) => current.filter((item) => item.id !== row.id));
          return;
        }
        setRows((current) => current.map((item) => (item.id === row.id ? row : item)));
      },
    );
    channel.subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  // A different account starts with no popup left over from the last one.
  useEffect(() => {
    setIncoming(null);
  }, [userId]);

  const markRead = useCallback((id: string) => {
    const now = new Date().toISOString();
    // Remove it from the bell right away, then mark it read in the database.
    setRows((current) => current.filter((item) => item.id !== id));
    void supabase
      .from('notifications')
      .update({ read_at: now })
      .eq('id', id)
      .is('read_at', null);
  }, []);

  const markAllRead = useCallback(() => {
    const now = new Date().toISOString();
    // Clear the bell list right away, then mark all as read in the database.
    setRows([]);
    void supabase.from('notifications').update({ read_at: now }).is('read_at', null);
  }, []);

  const unread = rows.filter((row) => !row.read_at).length;

  // Browser/OS app badge mirrors the unread alerts; optional on some browsers.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('setAppBadge' in navigator)) return;
    try {
      if (userId && unread > 0) void navigator.setAppBadge(unread);
      else if ('clearAppBadge' in navigator) void navigator.clearAppBadge();
    } catch {
      // Badging API is progressive enhancement.
    }
  }, [userId, unread]);

  return { rows, unread, loaded, markRead, markAllRead, refresh, incoming, dismissIncoming };
}
