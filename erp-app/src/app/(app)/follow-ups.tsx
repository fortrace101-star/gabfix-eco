import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { RequireRole } from '@/components/require-role';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { TextField } from '@/components/ui/text-field';
import { formatDay, formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { colors, radius, shadow, space, text } from '@/theme';

type FollowUp = {
  id: string;
  lead_id: string;
  due_at: string;
  note: string | null;
  sales_leads: { name: string; phone: string | null } | null;
};

type LeadOption = { id: string; name: string };

const dateInput = (value: Date) =>
  `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;

async function fetchFollowUps(profileId: string) {
  const [followUpsRes, leadsRes] = await Promise.all([
    supabase
      .from('sales_follow_ups' as never)
      .select('id, lead_id, due_at, note, sales_leads(name, phone)')
      .eq('owner_id', profileId)
      .is('done_at', null)
      .order('due_at', { ascending: true }),
    supabase
      .from('sales_leads' as never)
      .select('id, name')
      .eq('owner_id', profileId)
      .order('name'),
  ]);
  const failure = followUpsRes.error ?? leadsRes.error;
  if (failure) throw new Error(failure.message);
  return {
    followUps: (followUpsRes.data ?? []) as unknown as FollowUp[],
    leads: (leadsRes.data ?? []) as unknown as LeadOption[],
  };
}

function FollowUpsContent() {
  const { profile, role } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [leadId, setLeadId] = useState<string | null>(null);
  const [date, setDate] = useState(dateInput(new Date()));
  const [time, setTime] = useState('09:00');
  const [note, setNote] = useState('');
  const [showForm, setShowForm] = useState(false);

  const { data, error, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['sales', 'follow-ups', profile?.id],
    queryFn: () => fetchFollowUps(profile!.id),
    enabled: !!profile,
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['sales', 'follow-ups'] }),
      queryClient.invalidateQueries({ queryKey: ['home'] }),
    ]);
  };

  const create = useMutation({
    mutationFn: async () => {
      if (!leadId) throw new Error('Choose a lead first.');
      const parsed = new Date(`${date.trim()}T${time.trim()}:00`);
      if (Number.isNaN(parsed.getTime())) throw new Error('Use date YYYY-MM-DD and time HH:MM.');
      const { error: insertError } = await supabase.from('sales_follow_ups' as never).insert({
        lead_id: leadId,
        owner_id: profile!.id,
        due_at: parsed.toISOString(),
        note: note.trim() || null,
      } as never);
      if (insertError) throw new Error(insertError.message);
    },
    onSuccess: async () => {
      setNote('');
      setShowForm(false);
      await refresh();
    },
    onError: (mutationError) => Alert.alert('Could not save the follow-up', mutationError.message),
  });

  const complete = useMutation({
    mutationFn: async (id: string) => {
      const { error: updateError } = await supabase
        .from('sales_follow_ups' as never)
        .update({ done_at: new Date().toISOString() } as never)
        .eq('id', id);
      if (updateError) throw new Error(updateError.message);
    },
    onSuccess: refresh,
    onError: (mutationError) => Alert.alert('Could not complete the follow-up', mutationError.message),
  });

  const reschedule = useMutation({
    mutationFn: async ({ id, dueAt }: { id: string; dueAt: string }) => {
      const next = new Date(dueAt);
      next.setDate(next.getDate() + 1);
      const { error: updateError } = await supabase
        .from('sales_follow_ups' as never)
        .update({ due_at: next.toISOString() } as never)
        .eq('id', id);
      if (updateError) throw new Error(updateError.message);
    },
    onSuccess: refresh,
    onError: (mutationError) => Alert.alert('Could not reschedule', mutationError.message),
  });

  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endToday = startToday + 86_400_000;
  const rows = data?.followUps ?? [];
  const overdue = rows.filter((row) => new Date(row.due_at).getTime() < startToday);
  const today = rows.filter((row) => {
    const at = new Date(row.due_at).getTime();
    return at >= startToday && at < endToday;
  });
  const upcoming = rows.filter((row) => new Date(row.due_at).getTime() >= endToday);

  const section = (title: string, items: FollowUp[]) => (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {items.length ? (
        items.map((row) => (
          <View key={row.id} style={styles.item}>
            <Text style={styles.bodyStrong}>{row.sales_leads?.name ?? 'Lead'}</Text>
            <Text style={styles.caption}>
              {formatDay(row.due_at)} · {formatTime(row.due_at)}
              {row.sales_leads?.phone ? ` · ${row.sales_leads.phone}` : ''}
              {row.note ? ` · ${row.note}` : ''}
            </Text>
            <View style={styles.actions}>
              <Button
                label="Complete"
                onPress={() => complete.mutate(row.id)}
                loading={complete.isPending}
              />
              <Button
                label="Move +1 day"
                variant="secondary"
                onPress={() => reschedule.mutate({ id: row.id, dueAt: row.due_at })}
                disabled={reschedule.isPending}
              />
            </View>
          </View>
        ))
      ) : (
        <Text style={styles.caption}>Nothing here.</Text>
      )}
    </View>
  );

  if (role === 'customer_relations') {
    return (
      <Screen title="Follow-ups" subtitle="Customer callbacks and reminders">
        <View style={styles.center}>
          <Text style={styles.caption}>No follow-ups due today.</Text>
          <Button label="Open Inbox" variant="secondary" onPress={() => router.push('/support' as never)} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen title="Follow-ups" subtitle="Your private calendar">
      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.green500} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.caption}>Could not load follow-ups.</Text>
          <Text style={styles.caption}>{error.message}</Text>
          <Button label="Try again" variant="secondary" onPress={() => void refetch()} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={() => void refetch()}
              tintColor={colors.green500}
              colors={[colors.green500]}
            />
          }>
          <View style={styles.card}>
            {showForm ? (
              <>
                <Text style={styles.cardTitle}>New follow-up</Text>
                <Text style={styles.label}>Lead</Text>
                <View style={styles.filters}>
                  {(data?.leads ?? []).map((lead) => {
                    const active = leadId === lead.id;
                    return (
                      <Pressable
                        key={lead.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => setLeadId(lead.id)}
                        style={[styles.chip, active && styles.chipOn]}>
                        <Text style={[styles.chipText, active && styles.chipTextOn]}>
                          {lead.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {!data?.leads.length ? (
                  <Text style={styles.caption}>Add a lead first on the Leads tab.</Text>
                ) : null}
                <TextField label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} />
                <TextField label="Time (HH:MM)" value={time} onChangeText={setTime} />
                <TextField
                  label="Note"
                  value={note}
                  onChangeText={setNote}
                  autoCapitalize="sentences"
                  placeholder="Call about the proposal"
                />
                <View style={styles.actions}>
                  <Button label="Save follow-up" onPress={() => create.mutate()} loading={create.isPending} />
                  <Button label="Cancel" variant="secondary" onPress={() => setShowForm(false)} />
                </View>
              </>
            ) : (
              <Button label="Add follow-up" onPress={() => setShowForm(true)} />
            )}
          </View>

          {section('Overdue', overdue)}
          {section('Today', today)}
          {section('Upcoming', upcoming)}
        </ScrollView>
      )}
    </Screen>
  );
}

export default function FollowUpsScreen() {
  return (
    <RequireRole roles={['customer_relations', 'sales_operator', 'admin']}>
      <FollowUpsContent />
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6], gap: space[2] },
  content: { padding: space[4], gap: space[3], paddingBottom: space[8] },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[4],
    gap: space[3],
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  cardTitle: { ...text.h3 },
  item: { gap: space[2], paddingTop: space[2], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  bodyStrong: { ...text.bodyM },
  caption: { ...text.caption },
  label: { ...text.caption, color: colors.textMuted },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: {
    borderRadius: radius.pill,
    paddingHorizontal: space[3],
    paddingVertical: space[1],
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipOn: { backgroundColor: colors.yellow500, borderColor: colors.yellow500 },
  chipText: { ...text.caption },
  chipTextOn: { color: colors.green900 },
});
