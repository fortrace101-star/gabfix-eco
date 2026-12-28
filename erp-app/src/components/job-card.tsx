import { ChevronRight, MapPin } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { isNewBooking, isOverdueUnassigned } from '@/lib/booking-beacons';
import { formatDay, formatMoney, formatWindow } from '@/lib/format';
import { statusChip } from '@/lib/status';
import { colors, radius, shadow, space, text } from '@/theme';

export type JobCardJob = {
  id: string;
  reference: string;
  status: string;
  scheduled_start: string;
  scheduled_end: string;
  created_at?: string;
  customer_name: string | null;
  total_price: number | null;
  addresses: { line1: string; area: string | null } | null;
  booking_items: { quantity: number; option_name?: string | null; services: { name: string } | null }[];
  job_assignments?: { crew_role: string; status: string }[];
};

/** Time, area, service, customer and status — used on Today and Jobs. */
export function JobCard({ job, onPress, now }: { job: JobCardJob; onPress: () => void; now?: number }) {
  const chip = statusChip(job.status);
  const isNew = now != null && isNewBooking(job.created_at, now);
  const overdue = now != null && isOverdueUnassigned(job, now);
  const serviceNames = job.booking_items
    .map((line) => {
      const name = line.option_name ?? line.services?.name;
      if (!name) return null;
      return line.quantity > 1 ? `${name} × ${line.quantity}` : name;
    })
    .filter(Boolean)
    .join(', ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${job.reference}, ${chip.label}. Open job`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.top}>
        <View style={styles.topCopy}>
          <Text style={styles.day}>
            {formatDay(job.scheduled_start)} · {formatWindow(job.scheduled_start, job.scheduled_end)}
          </Text>
          {isNew || overdue ? (
            <View style={styles.beacons}>
              {isNew ? (
                <View style={styles.newBeacon}>
                  <View style={styles.newDot} />
                  <Text style={styles.newText}>New</Text>
                </View>
              ) : null}
              {overdue ? (
                <View style={styles.overdueBeacon}>
                  <View style={styles.overdueDot} />
                  <Text style={styles.overdueText}>Overdue</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
        <View style={[styles.chip, { backgroundColor: chip.bg }]}>
          <Text style={[styles.chipText, { color: chip.fg }]}>{chip.label}</Text>
        </View>
      </View>

      <Text style={styles.service} numberOfLines={2}>
        {serviceNames || 'Service to confirm'}
      </Text>

      <View style={styles.metaRow}>
        <MapPin size={15} color={colors.textMuted} />
        <Text style={styles.meta} numberOfLines={1}>
          {job.addresses
            ? `${job.addresses.area ?? job.addresses.line1}${job.customer_name ? ` · ${job.customer_name}` : ''}`
            : 'Address to confirm'}
        </Text>
      </View>

      <View style={styles.bottom}>
        <Text style={styles.reference}>{job.reference}</Text>
        <View style={styles.priceRow}>
          <Text style={styles.price}>{formatMoney(job.total_price)}</Text>
          <ChevronRight size={18} color={colors.textMuted} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[4],
    gap: space[2],
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  pressed: { opacity: 0.9 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space[2] },
  topCopy: { flex: 1, gap: space[1] },
  day: { ...text.caption, color: colors.green700 },
  beacons: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1] },
  newBeacon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space[2],
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.successBg,
  },
  newDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.green500 },
  newText: { ...text.caption, fontSize: 11, color: colors.green700, fontFamily: text.bodyM.fontFamily, textTransform: 'uppercase' },
  overdueBeacon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space[2],
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.errorBg,
  },
  overdueDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.error },
  overdueText: { ...text.caption, fontSize: 11, color: colors.error, fontFamily: text.bodyM.fontFamily, textTransform: 'uppercase' },
  chip: { borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2 },
  chipText: { ...text.caption, fontSize: 11 },
  service: { ...text.h3 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  meta: { ...text.caption, flex: 1 },
  bottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: space[1] },
  reference: { ...text.caption },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  price: { ...text.price, fontSize: 16 },
});
