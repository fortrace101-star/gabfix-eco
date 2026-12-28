import { useRouter, type Href } from 'expo-router';
import {
  Bell,
  Banknote,
  Briefcase,
  CalendarDays,
  LifeBuoy,
  MessageCircle,
  Shirt,
  Tag,
  Users,
  UsersRound,
  Wallet,
  WashingMachine,
  type LucideIcon,
} from 'lucide-react-native';
import type { ComponentType } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  NewBookingsSection,
  NeedsYouSection,
  PulseSection,
  StaffSection,
} from '@/features/admin/home';
import { CustomersSection, FollowUpsSection, QueueSection } from '@/features/customer-relations/home';
import {
  CustomerTodaySection,
  PipelineSection,
  SalesCommissionSection,
  SalesFollowUpsSection,
  SupportSection,
} from '@/features/generic/home';
import { SectionHead, type SectionProps } from '@/features/home/kit';
import { DueTodaySection, OrdersSection, ShopSection } from '@/features/laundry/home';
import { DecisionsSection, ExceptionsSection, TeamSection } from '@/features/manager/home';
import { InspectionsSection, NextJobSection, TodaySection } from '@/features/technician/home';
import type { Role } from '@/lib/capabilities';
import { visibleTabsFor, type HomeSection, type SectionId } from '@/lib/nav';
import { useAuth } from '@/store/auth';
import { colors, radius, space, text } from '@/theme';

type QuickAction = { label: string; icon: LucideIcon; href: Href };

const ACTIONS: Record<Role, QuickAction[]> = {
  technician: [
    { label: 'Jobs', icon: Briefcase, href: '/jobs' },
    { label: 'Schedule', icon: CalendarDays, href: '/schedule' },
    { label: 'Cash', icon: Banknote, href: '/cash' },
    { label: 'Chat', icon: MessageCircle, href: '/chat' as Href },
  ],
  manager: [
    { label: 'Jobs', icon: Briefcase, href: '/jobs' },
    { label: 'Schedule', icon: CalendarDays, href: '/schedule' },
    { label: 'Cash', icon: Banknote, href: '/cash' },
    { label: 'Chat', icon: MessageCircle, href: '/chat' as Href },
  ],
  admin: [
    { label: 'Money', icon: Banknote, href: '/money' },
    { label: 'Staff', icon: Users, href: '/staff' },
    { label: 'Activity', icon: Bell, href: '/activity' },
    { label: 'Chat', icon: MessageCircle, href: '/chat' as Href },
  ],
  customer_relations: [
    { label: 'Support', icon: LifeBuoy, href: '/support' as Href },
    { label: 'Chat', icon: MessageCircle, href: '/chat' as Href },
    { label: 'Jobs', icon: Briefcase, href: '/jobs' },
  ],
  sales_operator: [
    { label: 'Leads', icon: Users, href: '/leads' },
    { label: 'Follow-ups', icon: CalendarDays, href: '/follow-ups' },
    { label: 'Customers', icon: UsersRound, href: '/customers' },
    { label: 'Commission', icon: Wallet, href: '/commission' },
  ],
  laundry_operator: [
    { label: 'Orders', icon: Shirt, href: '/laundry' as Href },
    { label: 'Machines', icon: WashingMachine, href: '/laundry/machines' as Href },
    { label: 'Prices', icon: Tag, href: '/laundry/prices' as Href },
    { label: 'Alerts', icon: Bell, href: '/notifications' },
  ],
  customer: [
    { label: 'Support', icon: LifeBuoy, href: '/support' as Href },
    { label: 'Chat', icon: MessageCircle, href: '/chat' as Href },
  ],
};

export function QuickActionsSection({ section }: SectionProps) {
  const router = useRouter();
  const { role } = useAuth();
  // Do not repeat a tab that is already on the bottom bar for this role.
  const tabRoutes = new Set(visibleTabsFor(role).map((tab) => `/${tab}`));
  const actions = (role ? ACTIONS[role] : []).filter((action) => !tabRoutes.has(`${action.href}`));
  if (!actions.length) return null;
  return (
    <>
      <SectionHead title={section.title} />
      <View style={styles.actions}>
        {actions.map((action) => {
          const Icon = action.icon;
          return (
            <Pressable
              key={action.label}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              onPress={() => router.push(action.href)}
              style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
              <View style={styles.actionIcon}>
                <Icon size={20} color={colors.green700} strokeWidth={2} />
              </View>
              <Text style={styles.actionLabel}>{action.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

type SectionComponent = ComponentType<SectionProps>;

const SECTION_COMPONENTS: Record<SectionId, SectionComponent> = {
  'next-job': NextJobSection,
  today: TodaySection,
  inspections: InspectionsSection,
  decisions: DecisionsSection,
  team: TeamSection,
  exceptions: ExceptionsSection,
  pulse: PulseSection,
  'needs-you': NeedsYouSection,
  'new-bookings': NewBookingsSection,
  staff: StaffSection,
  queue: QueueSection,
  'follow-ups': FollowUpsSection,
  customers: CustomersSection,
  orders: OrdersSection,
  'due-today': DueTodaySection,
  shop: ShopSection,
  support: SupportSection,
  pipeline: PipelineSection,
  commission: SalesCommissionSection,
  actions: QuickActionsSection,
};

/** Role-specific override: same id, different body for two roles. */
export function renderSection(section: HomeSection, role: Role | null) {
  if (section.id === 'follow-ups' && role === 'sales_operator') {
    return <SalesFollowUpsSection key={section.id} section={section} />;
  }
  if (section.id === 'today' && role === 'customer') {
    return <CustomerTodaySection key={section.id} section={section} />;
  }
  const Component = SECTION_COMPONENTS[section.id] ?? QuickActionsSection;
  return <Component key={section.id} section={section} />;
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  action: {
    flexBasis: '22%',
    flexGrow: 1,
    alignItems: 'center',
    gap: space[2],
    paddingVertical: space[3],
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pressed: { opacity: 0.85 },
  actionIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.green50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: { ...text.caption, color: colors.text },
});
