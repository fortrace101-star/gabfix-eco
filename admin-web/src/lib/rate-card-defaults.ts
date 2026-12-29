import type { RateCard } from '../types';

/**
 * Desk-only starting values for the rate card editor. They live in the admin
 * console, never in the customer app. The live rate card row replaces them
 * when present.
 */
export const defaultRateCard: RateCard = {
  hourlyRates: [
    { minHours: 8, rate: 10_000 },
    { minHours: 4, rate: 10_000 },
    { minHours: 3, rate: 11_000 },
    { minHours: 2, rate: 12_000 },
  ],
  materialsPerHour: 3_000,
  vatRate: 0,
  minimumHours: 2,
  maximumHours: 8,
  addOnMinutes: 30,
  frequencyDiscounts: {
    once: 0,
    weekly: 0.1,
    severalPerWeek: 0.15,
    monthly: 0.05,
  },
  addOns: {
    inside_fridge: 5_000,
    inside_oven: 8_000,
    laundry: 10_000,
    balcony: 6_000,
  },
};
