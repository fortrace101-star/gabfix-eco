import { router } from 'expo-router';
import {
  Banknote,
  Bell,
  CalendarDays,
  ClipboardCheck,
  LifeBuoy,
  Megaphone,
  Wallet,
  type LucideIcon,
} from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Screen } from '@/components/ui/screen';
import { formatDay, formatTime } from '@/lib/format';
import { useNotifications, type NotificationRow } from '@/lib/notifications';
import { routeForNotificationData, syncPushToken } from '@/lib/push';
import { useAuth } from '@/store/auth';
import { colors, radius, space, text } from '@/theme';

type Segment = 'unread' | 'all';

function categoryColor(row: NotificationRow): string {
  switch (row.category ?? 'booking') {
    case 'cash':
      return colors.green500;
    case 'inspection':
      return colors.warning;
    case 'support':
      return colors.error;
    case 'system':
      return colors.info;
    case 'promo':
      return colors.yellow600;
    case 'sales':
      return colors.green500;
    default:
      return colors.green700;
  }
}

function categoryIcon(row: NotificationRow): LucideIcon {
  switch (row.category ?? 'booking') {
    case 'cash':
      return Banknote;
    case 'inspection':
      return ClipboardCheck;
    case 'support':
      return LifeBuoy;
    case 'system':
      return Bell;
    case 'promo':
      return Megaphone;
    case 'sales':
      return Wallet;
    default:
      return CalendarDays;
  }
}

export default function NotificationsScreen() {
  const { profile, role } = useAuth();
  const { rows, unread, isLoading, error, markRead, toggleRead, markAllRead, pushPermission, refreshPushPermission } =
    useNotifications();
  const [segment, setSegment] = useState<Segment>('unread');
  const isCompany = role === 'admin' || role === 'manager';
  const visible = segment === 'unread' ? rows.filter((row) => !row.read_at) : rows;

  const open = (item: NotificationRow) => {
    if (!item.read_at) markRead(item.id);
    const route = routeForNotificationData(item.data ?? { type: item.type });
    router.push(route as never);
  };

  const enableAlerts = () => {
    if (pushPermission === 'undetermined' && profile?.id) {
      void syncPushToken(profile.id).finally(refreshPushPermission);
      return;
    }
    void Linking.openSettings();
  };

  return (
    <Screen
      title="Alerts"
      subtitle={unread ? `${unread} unread` : 'All caught up'}
      action={
        unread ? (
          <Pressable accessibilityRole="button" onPress={() => markAllRead()}>
            <Text style={styles.markRead}>Mark read</Text>
          </Pressable>
        ) : undefined
      }>
      {pushPermission !== 'granted' && pushPermission !== 'unavailable' ? (
        <View style={styles.permissionBanner}>
          <View style={styles.permissionBody}>
            <Text style={styles.permissionTitle}>Notifications are off</Text>
            <Text style={styles.caption}>
              {pushPermission === 'denied'
                ? 'Allow notifications for Gabfix Portal in device settings to hear about new jobs.'
                : 'Turn on notifications so new jobs and updates reach this phone.'}
            </Text>
          </View>
          <Pressable accessibilityRole="button" onPress={enableAlerts} style={styles.permissionButton}>
            <Text style={styles.permissionButtonText}>
              {pushPermission === 'denied' ? 'Open settings' : 'Turn on'}
            </Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.segments}>
        {(['unread', 'all'] as Segment[]).map((value) => {
          const active = segment === value;
          const count = value === 'unread' ? unread : rows.length;
          return (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setSegment(value)}
              style={[styles.segment, active && styles.segmentOn]}>
              <Text style={[styles.segmentText, active && styles.segmentTextOn]}>
                {value === 'unread' ? 'Unread' : 'All'} ({count})
              </Text>
            </Pressable>
          );
        })}
      </View>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.green500} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.caption}>Could not load alerts.</Text>
          <Text style={styles.caption}>{error.message}</Text>
        </View>
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <View style={styles.center}>
              <Text style={styles.emptyTitle}>
                {segment === 'unread' ? 'Nothing unread' : 'Nothing yet'}
              </Text>
              <Text style={styles.caption}>
                {segment === 'unread'
                  ? 'New alerts will show up here as they arrive.'
                  : isCompany
                    ? 'Company updates will show up here: new bookings, job changes, cash, and tickets.'
                    : 'When dispatch assigns you work or something changes, it shows up here.'}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const isUnread = !item.read_at;
            const Icon = categoryIcon(item);
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${isUnread ? 'Unread. ' : ''}${item.title}. ${item.body}. Open`}
                onPress={() => open(item)}
                onLongPress={() => toggleRead(item)}
                style={[styles.card, isUnread && styles.unread]}>
                <View style={styles.row}>
                  <View style={[styles.iconBadge, { backgroundColor: `${categoryColor(item)}1A` }]}>
                    <Icon size={16} color={categoryColor(item)} />
                    {isUnread ? <View style={[styles.unreadDot, { backgroundColor: categoryColor(item) }]} /> : null}
                  </View>
                  <Text style={[styles.title, !isUnread && styles.readText]} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text style={styles.caption}>
                    {formatDay(item.created_at)} · {formatTime(item.created_at)}
                  </Text>
                </View>
                <Text style={[styles.body, !isUnread && styles.readText]}>{item.body}</Text>
              </Pressable>
            );
          }}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6], gap: space[2] },
  list: { padding: space[4], gap: space[3], paddingBottom: space[8] },
  segments: { flexDirection: 'row', gap: space[2], paddingHorizontal: space[4], paddingBottom: space[2] },
  segment: {
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  segmentOn: { backgroundColor: colors.green50, borderColor: colors.green300 },
  segmentText: { ...text.caption, color: colors.textMuted },
  segmentTextOn: { color: colors.green700 },
  permissionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    marginHorizontal: space[4],
    marginBottom: space[2],
    padding: space[3],
    borderRadius: radius.card,
    backgroundColor: colors.warningBg,
    borderWidth: 1,
    borderColor: colors.warning,
  },
  permissionBody: { flex: 1, gap: 2 },
  permissionTitle: { ...text.bodyM, color: colors.yellow800 },
  permissionButton: {
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.pill,
    backgroundColor: colors.green500,
  },
  permissionButtonText: { ...text.caption, color: colors.surface },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[4],
    gap: space[1],
    borderWidth: 1,
    borderColor: colors.border,
  },
  unread: { borderColor: colors.green300, backgroundColor: colors.green50 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
  iconBadge: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.surface,
  },
  title: { ...text.h3, flex: 1 },
  body: { ...text.body },
  readText: { opacity: 0.55 },
  caption: { ...text.caption },
  emptyTitle: { ...text.h3 },
  markRead: { ...text.bodyM, color: colors.green500 },
});
