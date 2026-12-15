/**
 * Navigation as data (Notifs & State §9.2).
 *
 * A role sees only the tabs its capabilities allow. The database policy stays
 * the real gate; this map only keeps unusable entries off the tab bar.
 */
import {
  Activity,
  Banknote,
  CalendarDays,
  ClipboardList,
  LifeBuoy,
  Send,
  UserRound,
  Users,
  UsersRound,
  Wallet,
  WashingMachine,
  type LucideIcon,
} from 'lucide-react-native';

import type { Capability, Role } from './capabilities';

export type TabKey = 'home' | 'jobs' | 'schedule' | 'cash' | 'chat' | 'laundry';

export const NAV_TABS: readonly { key: TabKey; title: string; icon: LucideIcon }[] = [
  { key: 'home', title: 'Home', icon: UserRound },
  { key: 'jobs', title: 'Jobs', icon: ClipboardList },
  { key: 'schedule', title: 'Schedule', icon: CalendarDays },
  { key: 'cash', title: 'Cash', icon: Banknote },
  { key: 'chat', title: 'Chat', icon: Send },
  { key: 'laundry', title: 'Laundry', icon: WashingMachine },
];

/** At most six tabs, whatever the role. */
export const MAX_TABS = 6;

/** Tabs shown per role. Chat and Home are kept for every signed-in role. */
export const TAB_VISIBILITY: Record<Role, readonly TabKey[]> = {
  technician: ['home', 'jobs', 'schedule', 'cash', 'chat'],
  manager: ['home', 'jobs', 'schedule', 'cash', 'chat'],
  admin: ['home', 'jobs', 'schedule', 'cash', 'chat'],
  customer_relations: ['home', 'jobs', 'chat'],
  sales_operator: ['home', 'jobs', 'chat'],
  laundry_operator: ['home', 'laundry', 'chat'],
  customer: ['home', 'chat'],
};

export function visibleTabsFor(role: Role | null): readonly TabKey[] {
  if (!role) return ['home'];
  return TAB_VISIBILITY[role];
}

/** Routes kept inside the tab stack but hidden from the bar itself. */
export const HIDDEN_TAB_ROUTES = ['index', 'notifications', 'inspections'] as const;

export type HomeSection = {
  id: string;
  title: string;
  icon: LucideIcon;
  /** Shown when the role has nothing to do yet. */
  emptyText: string;
  /** Cap applied when the section lists items. */
  maxItems?: number;
};

/**
 * One Home shell with a role-specific set of sections. The list is data so a
 * role change never rewrites the page (§9.3).
 */
export const HOME_SECTIONS: Record<Role, readonly HomeSection[]> = {
  technician: [
    { id: 'next-job', title: 'Next job', icon: ClipboardList, emptyText: 'Nothing scheduled. Pull down to refresh.', maxItems: 1 },
    { id: 'today', title: "Today's work", icon: CalendarDays, emptyText: 'No jobs booked for today.', maxItems: 6 },
    { id: 'inspections', title: 'Inspection visits', icon: ClipboardList, emptyText: 'No inspection visits waiting.' },
    { id: 'actions', title: 'Quick actions', icon: LifeBuoy, emptyText: '' },
  ],
  manager: [
    { id: 'decisions', title: 'Decision queue', icon: Activity, emptyText: 'Nothing waiting on you.' },
    { id: 'team', title: "Today's team jobs", icon: UsersRound, emptyText: 'No active jobs today.' },
    { id: 'exceptions', title: 'Exceptions', icon: Wallet, emptyText: 'No exceptions to review.' },
    { id: 'actions', title: 'Quick actions', icon: LifeBuoy, emptyText: '' },
  ],
  admin: [
    { id: 'pulse', title: 'Company pulse', icon: Activity, emptyText: 'No company data yet.' },
    { id: 'needs-you', title: 'Needs you', icon: ClipboardList, emptyText: 'Nothing waiting on the desk.' },
    { id: 'new-bookings', title: 'New bookings', icon: CalendarDays, emptyText: 'No new bookings.' },
    { id: 'actions', title: 'Quick actions', icon: LifeBuoy, emptyText: '' },
  ],
  customer: [
    { id: 'support', title: 'Support', icon: LifeBuoy, emptyText: 'No support needs right now.' },
    { id: 'jobs', title: "Today's work", icon: CalendarDays, emptyText: 'No jobs booked for today.' },
    { id: 'actions', title: 'Quick actions', icon: LifeBuoy, emptyText: '' },
  ],
  customer_relations: [
    { id: 'queue', title: 'Awaiting a reply', icon: LifeBuoy, emptyText: 'No tickets or chats awaiting you.' },
    { id: 'follow-ups', title: 'Follow-ups due today', icon: CalendarDays, emptyText: 'Nothing due today.' },
    { id: 'customers', title: 'Customer search', icon: Users, emptyText: 'Search a customer by name or phone.' },
    { id: 'actions', title: 'Quick actions', icon: LifeBuoy, emptyText: '' },
  ],
  sales_operator: [
    { id: 'follow-ups', title: "Today's follow-ups", icon: CalendarDays, emptyText: 'No follow-ups due today.' },
    { id: 'pipeline', title: 'Pipeline by stage', icon: UsersRound, emptyText: 'No leads yet.' },
    { id: 'actions', title: 'Quick actions', icon: LifeBuoy, emptyText: '' },
  ],
  laundry_operator: [
    { id: 'orders', title: 'Orders by stage', icon: WashingMachine, emptyText: 'No orders yet.' },
    { id: 'due-today', title: 'Pickups and deliveries due today', icon: CalendarDays, emptyText: 'Nothing due today.' },
    { id: 'shop', title: 'Shop cash and machines', icon: Wallet, emptyText: 'No takings today.' },
    { id: 'actions', title: 'Quick actions', icon: LifeBuoy, emptyText: '' },
  ],
};