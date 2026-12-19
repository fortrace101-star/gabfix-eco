import { useEffect, useState } from 'react';

const TIME_ZONE = 'Africa/Kampala';

/** Returns today's ISO date (YYYY-MM-DD) in Africa/Kampala. */
function todayISO(): string {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Milliseconds until the next midnight in Africa/Kampala. */
function msUntilMidnight(): number {
  const now = new Date();
  // Build "tomorrow 00:00" in Kampala, convert to epoch.
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(tomorrow);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  const midnightISO = `${get('year')}-${get('month')}-${get('day')}T00:00:00+03:00`;
  const midnight = new Date(midnightISO).getTime();
  return Math.max(1000, midnight - now.getTime());
}

/**
 * Returns today's date in Africa/Kampala. Re-evaluates at midnight and when the
 * tab becomes visible again, so a tab left open overnight stops showing yesterday.
 */
export function useToday(): string {
  const [today, setToday] = useState(todayISO);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setToday(todayISO());
        schedule();
      }, msUntilMidnight());
    };
    schedule();

    const onVisible = () => {
      if (document.visibilityState === 'visible') setToday(todayISO());
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return today;
}