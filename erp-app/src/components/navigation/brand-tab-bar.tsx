import type { BottomTabBarProps } from 'expo-router/js-tabs';
import {
  Activity,
  Banknote,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  House,
  MessageCircle,
  Send,
  Shirt,
  UserRound,
  Users,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTabBadges } from '@/lib/tab-badges';
import { colors, font, radius, shadow, size, space } from '@/theme';

const tabIcons: Record<string, LucideIcon> = {
  home: House,
  laundry: Shirt,
  chat: MessageCircle,
  jobs: Briefcase,
  schedule: CalendarDays,
  cash: Banknote,
  profile: UserRound,
  money: Wallet,
  staff: Users,
  activity: Activity,
  dispatch: Send,
  approvals: CheckCircle2,
  team: UsersRound,
  leads: Users,
  'follow-ups': CalendarDays,
  customers: UsersRound,
  commission: Wallet,
};

/** The tab bar shows at most six tabs for any role. */
const MAX_TABS = 6;

/**
 * Port of the client-app brand tab bar (client-app/src/components/navigation/brand-tab-bar.tsx):
 * same surface, hairline border, yellow active icon pill and label weights, so both apps sit at the
 * same height and rhythm. The native tab bar cannot express the active pill.
 */
export function BrandTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  insets,
  hiddenRoutes,
}: BottomTabBarProps & { hiddenRoutes?: ReadonlySet<string> }) {
  const badges = useTabBadges();

  return (
    <View role="tablist" style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space[2]) }]}>
      {state.routes
        .map((route, index) => ({ route, index }))
        .filter(({ route }) => {
          if (hiddenRoutes?.has(route.name)) return false;
          const options = descriptors[route.key]?.options as { href?: unknown } | undefined;
          return options?.href !== null;
        })
        .slice(0, MAX_TABS)
        .map(({ route, index }) => {
        const focused = state.index === index;
        const options = descriptors[route.key].options;
        const label = typeof options.title === 'string' ? options.title : route.name;
        const Icon = tabIcons[route.name] ?? Briefcase;
        const badge = badges[route.name as keyof typeof badges] ?? 0;
        const badgeLabel = badge > 0 ? `, ${badge} ${badge === 1 ? 'update' : 'updates'}` : '';

        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityLabel={`${options.tabBarAccessibilityLabel ?? label}${badgeLabel}`}
            accessibilityState={focused ? { selected: true } : {}}
            onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
            onPress={() => {
              const event = emitter.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (focused || event.defaultPrevented) return;
              navigateToTab(route.key);
            }}
            style={styles.item}>
            <View style={[styles.iconPill, focused && styles.iconPillOn]}>
              <Icon
                size={22}
                strokeWidth={2}
                color={focused ? colors.green900 : colors.textMuted}
              />
              {badge > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText} maxFontSizeMultiplier={1.1}>
                    {badge > 9 ? '9+' : badge}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text
              maxFontSizeMultiplier={1.3}
              numberOfLines={1}
              style={[styles.label, focused && styles.labelOn]}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: space[2],
    minHeight: size.tabBar,
    ...shadow.floating,
  },
  item: {
    flex: 1,
    minHeight: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  iconPill: {
    width: 48,
    height: 30,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconPillOn: { backgroundColor: colors.yellow500 },
  // Sits slightly left and lower so every badge overlaps its icon a little.
  badge: {
    position: 'absolute',
    top: 1,
    right: 8,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontFamily: font.bodySemi,
    fontSize: 10,
    lineHeight: 13,
    color: colors.surface,
  },
  label: {
    fontFamily: font.bodyMedium,
    fontSize: 11,
    lineHeight: 14,
    color: colors.textMuted,
  },
  labelOn: { color: colors.green900, fontFamily: font.bodySemi },
});
