import { useMemo } from 'react';
import type { Booking, Cleaner, Customer, PageId } from '../../types';
import type { IconName } from '../Icon';

export type SearchResult = { page: PageId; id?: string; label: string; meta: string; icon: IconName; group: string };

export function buildSearchResults(
  bookings: Booking[],
  customers: Customer[],
  cleaners: Cleaner[],
  query: string,
): SearchResult[] {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  const bookingResults = bookings
    .filter((booking) =>
      [booking.id, booking.customer, booking.service, booking.area].join(' ').toLowerCase().includes(term),
    )
    .slice(0, 4)
    .map((booking) => ({
      page: 'bookings' as const,
      id: booking.id,
      label: `${booking.id} · ${booking.customer}`,
      meta: `${booking.service} · ${booking.area}`,
      icon: 'bookings' as const,
      group: 'Bookings',
    }));
  const customerResults = customers
    .filter((customer) =>
      [customer.name, customer.phone, customer.email].join(' ').toLowerCase().includes(term),
    )
    .slice(0, 3)
    .map((customer) => ({
      page: 'customers' as const,
      id: customer.id,
      label: customer.name,
      meta: `${customer.area} · ${customer.bookings} bookings`,
      icon: 'customers' as const,
      group: 'Customers',
    }));
  const cleanerResults = cleaners
    .filter((cleaner) => [cleaner.name, cleaner.area].join(' ').toLowerCase().includes(term))
    .slice(0, 3)
    .map((cleaner) => ({
      page: 'cleaners' as const,
      id: cleaner.id,
      label: cleaner.name,
      meta: `${cleaner.area} · ${cleaner.rating.toFixed(1)} rating`,
      icon: 'cleaners' as const,
      group: 'Cleaners',
    }));
  return [...bookingResults, ...customerResults, ...cleanerResults];
}

export function useGlobalSearch(
  bookings: Booking[],
  customers: Customer[],
  cleaners: Cleaner[],
  query: string,
): SearchResult[] {
  return useMemo(() => buildSearchResults(bookings, customers, cleaners, query), [bookings, customers, cleaners, query]);
}