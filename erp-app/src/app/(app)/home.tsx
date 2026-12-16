import { useQueryClient } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Bell, Briefcase } from 'lucide-react-native';
import { useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { OfflineBanner } from '@/components/offline-banner';
import { renderSection } from '@/features/home/sections';
import { HOME_SECTIONS } from '@/lib/nav';
import { useNotifications } from '@/lib/notifications';
import { useAuth } from '@/store/auth';
import { auth, colors, font, radius, space, text } from '@/theme';

/**
 * Home host (Notifs & State §9.2). It owns only the header and the scroll
 * frame; each role's content comes from HOME_SECTIONS[role] and lives under
 * src/features/<role>/home.tsx, so changing one role never touches another.
 */
export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { profile, role } = useAuth();
  const { unread } = useNotifications();
  const [refreshing, setRefreshing] = useState(false);

  const today = new Date();
  const displayName = profile?.full_name?.trim() || 'there';
  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || 'G';
  const roleLabel = role ? role.replaceAll('_', ' ') : 'Staff';
  const sections = role ? HOME_SECTIONS[role] : [];

  const refresh = async () => {
    setRefreshing(true);
    try {
      await queryClient.refetchQueries();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            colors={[colors.green500]}
            onRefresh={() => void refresh()}
            refreshing={refreshing}
            tintColor={colors.green500}
          />
        }>
        <LinearGradient
          colors={[auth.bgTop, auth.bgBottom]}
          start={{ x: 0.2, y: 0 }}
          end={{ x: 0.8, y: 1 }}
          style={[styles.hero, { paddingTop: insets.top + space[3] }]}>
          <View style={styles.heroTop}>
            <View style={styles.nameBlock}>
              <Text style={styles.greeting}>Hello,</Text>
              <Text style={styles.name} numberOfLines={1}>
                {displayName}
              </Text>
            </View>
            <View style={styles.heroActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Account menu, signed in as ${displayName}`}
                onPress={() => router.push('/profile')}
                hitSlop={8}
                style={({ pressed }) => [styles.avatar, pressed && styles.avatarPressed]}>
                <Text style={styles.avatarText}>{initials}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={unread ? `Alerts, ${unread} unread` : 'Alerts'}
                onPress={() => router.push('/notifications')}
                hitSlop={8}
                style={styles.bell}>
                <Bell size={20} color={colors.surface} strokeWidth={2} />
                {unread ? (
                  <View style={styles.bellBadge}>
                    <Text style={styles.bellBadgeText}>{unread > 99 ? '99+' : unread}</Text>
                  </View>
                ) : null}
              </Pressable>
            </View>
          </View>

          <View style={styles.areaPill}>
            <Briefcase size={14} color={colors.surface} strokeWidth={2} />
            <Text style={styles.areaText} numberOfLines={1}>
              {roleLabel}
            </Text>
            <Text style={styles.areaDivider}>·</Text>
            <Text style={styles.areaText} numberOfLines={1}>
              {today.toLocaleDateString('en-GB', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
              })}
            </Text>
          </View>
        </LinearGradient>

        <View style={styles.body}>
          <OfflineBanner />
          {sections.map((section) => renderSection(section, role))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  scroll: { paddingBottom: space[6] },
  hero: {
    paddingHorizontal: space[4],
    paddingBottom: space[10] + space[4],
    borderBottomLeftRadius: radius.sheet,
    borderBottomRightRadius: radius.sheet,
    overflow: 'hidden',
    gap: space[3],
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  nameBlock: { flex: 1, gap: 0 },
  greeting: { ...text.body, color: auth.textSoft },
  name: { fontFamily: font.poppinsSemi, fontSize: 20, lineHeight: 28, color: colors.surface },
  heroActions: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  bell: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.whiteOverlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadge: {
    position: 'absolute',
    top: 2,
    right: 2,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.yellow500,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadgeText: { fontFamily: font.bodySemi, fontSize: 10, lineHeight: 12, color: colors.green900 },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.yellow500,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarPressed: { opacity: 0.75 },
  avatarText: { fontFamily: font.poppinsSemi, fontSize: 13, lineHeight: 18, color: colors.green900 },
  areaPill: {
    alignSelf: 'flex-start',
    height: 32,
    paddingHorizontal: space[3],
    borderRadius: radius.pill,
    backgroundColor: colors.whiteOverlay,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    maxWidth: '100%',
  },
  areaText: { fontFamily: font.bodySemi, fontSize: 13, lineHeight: 18, color: colors.surface, flexShrink: 1 },
  areaDivider: { color: colors.whiteTextMuted, fontSize: 13 },
  body: { padding: space[4], gap: space[4], marginTop: -space[10] - space[2] },
});
