/**
 * Navigation as data (Notifs & State §9.2).
 *
 * A role sees only the tabs and Home sections its capabilities allow. The
 * database policy stays the real gate; this map only keeps unusable entries
 * off the tab bar and off Home.
 */
import {
  Activity,
  Banknote,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  House,
  LifeBuoy,
  MessageCircle,
  Send,
  Shirt,
  Tag,
  UserRound,
  Users,
  UsersRound,
  Wallet,
  WashingMachine,
  type LucideIcon,
} from 'lucide-react-native';

import type { Capability, Role } from './capabilities';

export type TabKey =
  | 'home'
  | 'jobs'
  | 'schedule'
  | 'cash'
  | 'chat'
  | 'laundry'
  | 'profile'
  | 'money'
  | 'staff'
  | 'activity'
  | 'dispatch'
  | 'approvals'
  | 'team'
  | 'leads'
  | 'follow-ups'
  | 'customers'
  | 'commission'
  | 'machines'
  | 'prices';

export type NavItem = {
  key: TabKey;
  title: string;
  icon: LucideIcon;
  /** When set, the tab is shown only if the role has this capability. */
  requires?: Capability;
};

/** At most five tabs for any role (§9.1 rule 2). */
export const MAX_TABS = 5;

const HOME_TAB: NavItem = { key: 'home', title: 'Home', icon: House };
const PROFILE_TAB: NavItem = { key: 'profile', title: 'Profile', icon: UserRound };
const JOBS_TAB: NavItem = { key: 'jobs', title: 'Jobs', icon: Briefcase };
const CASH_TAB: NavItem = { key: 'cash', title: 'Cash', icon: Banknote };
const CHAT_TAB: NavItem = { key: 'chat', title: 'Chat', icon: MessageCircle };
const LAUNDRY_TAB: NavItem = { key: 'laundry', title: 'Laundry', icon: Shirt };
const MONEY_TAB: NavItem = { key: 'money', title: 'Money', icon: Wallet };
const STAFF_TAB: NavItem = { key: 'staff', title: 'Staff', icon: Users };
const ACTIVITY_TAB: NavItem = { key: 'activity', title: 'Activity', icon: Activity };
const DISPATCH_TAB: NavItem = { key: 'dispatch', title: 'Dispatch', icon: Send };
const APPROVALS_TAB: NavItem = { key: 'approvals', title: 'Approvals', icon: CheckCircle2 };
const TEAM_TAB: NavItem = { key: 'team', title: 'Team', icon: UsersRound };
const LEADS_TAB: NavItem = { key: 'leads', title: 'Leads', icon: Users };
const FOLLOW_UPS_TAB: NavItem = { key: 'follow-ups', title: 'Follow-ups', icon: CalendarDays };
const CUSTOMERS_TAB: NavItem = { key: 'customers', title: 'Customers', icon: UsersRound };
const COMMISSION_TAB: NavItem = { key: 'commission', title: 'Commission', icon: Wallet };
const MACHINES_TAB: NavItem = { key: 'machines', title: 'Machines', icon: WashingMachine };
const PRICES_TAB: NavItem = { key: 'prices', title: 'Prices', icon: Tag };

/**
 * Tabs per role. Chat is not a permanent tab (§9.3): it opens from a job or a
 * Home quick action, so the bar stays at five entries.
 */
export const ROLE_NAV: Record<Role, readonly NavItem[]> = {
  // Today replaces Home. Jobs takes in Schedule (List and Calendar switch).
  // Money is the Cash screen.
  technician: [
    { ...HOME_TAB, title: 'Today' },
    JOBS_TAB,
    { ...CASH_TAB, title: 'Money', icon: Wallet },
    PROFILE_TAB,
  ],
  manager: [HOME_TAB, DISPATCH_TAB, APPROVALS_TAB, TEAM_TAB, PROFILE_TAB],
  // Admin can dispatch too. Activity stays in Home quick actions.
  admin: [{ ...HOME_TAB, title: 'Overview' }, DISPATCH_TAB, MONEY_TAB, STAFF_TAB, PROFILE_TAB],
  customer_relations: [{ ...HOME_TAB, title: 'Inbox' }, CUSTOMERS_TAB, FOLLOW_UPS_TAB, PROFILE_TAB],
  sales_operator: [{ ...HOME_TAB, title: 'Today' }, LEADS_TAB, CUSTOMERS_TAB, COMMISSION_TAB, PROFILE_TAB],
  laundry_operator: [
    { ...HOME_TAB, title: 'Today' },
    { ...LAUNDRY_TAB, title: 'Orders' },
    MACHINES_TAB,
    PRICES_TAB,
    PROFILE_TAB,
  ],
  customer: [HOME_TAB, PROFILE_TAB],
};

export function navFor(role: Role | null, capabilities: readonly string[] = []): readonly NavItem[] {
  if (!role) return [HOME_TAB];
  return ROLE_NAV[role]
    .filter((item) => !item.requires || capabilities.includes(item.requires))
    .slice(0, MAX_TABS);
}

export function visibleTabsFor(role: Role | null): readonly TabKey[] {
  return navFor(role).map((item) => item.key);
}

/** Routes kept inside the tab stack but hidden from the bar itself. */
export const HIDDEN_TAB_ROUTES = ['index', 'notifications', 'inspections', 'support/index'] as const;

export type SectionId =
  | 'next-job'
  | 'today'
  | 'inspections'
  | 'decisions'
  | 'team'
  | 'exceptions'
  | 'pulse'
  | 'needs-you'
  | 'new-bookings'
  | 'staff'
  | 'queue'
  | 'follow-ups'
  | 'customers'
  | 'orders'
  | 'due-today'
  | 'shop'
  | 'support'
  | 'pipeline'
  | 'commission'
  | 'actions';

export type HomeSection = {
  id: SectionId;
  title: string;
  icon: LucideIcon;
  /** Shown when the role has nothing to do yet. */
  emptyText: string;
};

/**
 * One Home shell with a role-specific set of sections. The list is data so a
 * role change never rewrites the page (§9.3).
 */
export const HOME_SECTIONS: Record<Role, readonly HomeSection[]> = {
  technician: [
    { id: 'next-job', title: 'Now', icon: ClipboardList, emptyText: 'Nothing scheduled. Pull down to refresh.' },
    { id: 'today', title: 'Later today', icon: CalendarDays, emptyText: 'No more jobs booked for today.' },
    { id: 'inspections', title: 'Inspection visits', icon: ClipboardList, emptyText: 'No inspection visits waiting.' },
    { id: 'actions', title: 'Quick actions', icon: LifeBuoy, emptyText: '' },
  ],
  manager: [
    { id: 'decisions', title: 'Needs action', icon: Activity, emptyText: 'Nothing waiting on you.' },
    { id: 'team', title: "Today's team jobs", icon: UsersRound, emptyText: 'No active jobs today.' },
    { id: 'exceptions', title: 'Exceptions', icon: Wallet, emptyText: 'No exceptions to review.' },
    { id: 'actions', title: 'Quick actions', icon: LifeBuoy, emptyText: '' },
  ],
  admin: [
    { id: 'pulse', title: 'Today', icon: Activity, emptyText: 'No company data yet.' },
    { id: 'needs-you', title: 'Needs your attention', icon: ClipboardList, emptyText: 'Nothing waiting on the desk.' },
    { id: 'new-bookings', title: 'New bookings', icon: CalendarDays, emptyText: 'No new bookings.' },
    { id: 'staff', title: 'Staff', icon: Users, emptyText: 'No pending invites or requests.' },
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
    { id: 'commission', title: 'Commission this month', icon: Wallet, emptyText: 'No commission entries yet.' },
    { id: 'actions', title: 'Quick actions', icon: LifeBuoy, emptyText: '' },
  ],
  customer: [
    { id: 'support', title: 'Support', icon: LifeBuoy, emptyText: 'No support needs right now.' },
    { id: 'today', title: "Today's work", icon: CalendarDays, emptyText: 'No jobs booked for today.' },
    { id: 'actions', title: 'Quick actions', icon: LifeBuoy, emptyText: '' },
  ],
  laundry_operator: [
    { id: 'orders', title: 'Orders by stage', icon: WashingMachine, emptyText: 'No orders yet.' },
    { id: 'due-today', title: 'Pickups and deliveries due today', icon: CalendarDays, emptyText: 'Nothing due today.' },
    { id: 'shop', title: 'Shop cash and machines', icon: Wallet, emptyText: 'No takings today.' },
    { id: 'actions', title: 'Quick actions', icon: LifeBuoy, emptyText: '' },
  ],
};
