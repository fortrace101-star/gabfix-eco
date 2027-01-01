import type { PageId } from '../types';

/** Full page title, used in the document title and the top bar breadcrumb. */
export const PAGE_LABELS: Record<PageId, string> = {
  overview: 'Overview',
  bookings: 'Bookings',
  approvals: 'Approvals',
  quotes: 'Quotes & inspections',
  support: 'Support',
  'chat-archive': 'Chat Archive',
  costs: 'Job costs',
  payments: 'Payments',
  cash: 'Cash collections',
  customers: 'Customers',
  cleaners: 'Cleaners',
  catalogue: 'Service catalogue',
  services: 'Services & pricing',
  forms: 'Booking forms',
  promos: 'Promos',
  reports: 'Reports',
  reviews: 'Customer reviews',
  audit: 'Audit log',
  settings: 'Settings',
  team: 'Team access',
};

/** Short label for the sidebar navigation. */
export const NAV_LABELS: Partial<Record<PageId, string>> = {
  catalogue: 'Catalogue',
  team: 'Team',
};

/** Label shown in the sidebar for a page id. */
export function navLabel(id: PageId): string {
  return NAV_LABELS[id] ?? PAGE_LABELS[id];
}
