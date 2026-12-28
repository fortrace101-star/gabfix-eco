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
import { formatDay, formatMoney } from '@/lib/format';
import { callRpc } from '@/lib/rpc';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { colors, radius, shadow, space, text } from '@/theme';

const STAGES = ['lead', 'contacted', 'proposal', 'won', 'lost'] as const;
type Stage = (typeof STAGES)[number];
const STAGE_LABELS: Record<Stage, string> = {
  lead: 'Lead',
  contacted: 'Contacted',
  proposal: 'Proposal',
  won: 'Won',
  lost: 'Lost',
};

type Lead = {
  id: string;
  owner_id: string;
  customer_id: string | null;
  name: string;
  phone: string | null;
  stage: Stage;
  source: string | null;
  notes: string | null;
  created_at: string;
};

type Proposal = {
  id: string;
  lead_id: string;
  title: string | null;
  description: string | null;
  amount: number;
  status: string;
  created_at: string;
};

async function fetchLeads() {
  const [leadsRes, proposalsRes] = await Promise.all([
    supabase
      .from('sales_leads' as never)
      .select('id, owner_id, customer_id, name, phone, stage, source, notes, created_at')
      .order('updated_at', { ascending: false }),
    supabase
      .from('sales_proposals' as never)
      .select('id, lead_id, title, description, amount, status, created_at')
      .order('created_at', { ascending: false }),
  ]);
  const failure = leadsRes.error ?? proposalsRes.error;
  if (failure) throw new Error(failure.message);
  return {
    leads: (leadsRes.data ?? []) as unknown as Lead[],
    proposals: (proposalsRes.data ?? []) as unknown as Proposal[],
  };
}

function LeadsContent() {
  const { profile, role } = useAuth();
  const queryClient = useQueryClient();
  const canEdit = role === 'sales_operator' || role === 'admin';
  const [segment, setSegment] = useState<'leads' | 'proposals'>('leads');
  const [filter, setFilter] = useState<'all' | Stage>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [source, setSource] = useState('');
  const [notes, setNotes] = useState('');
  const [proposalLead, setProposalLead] = useState<string | null>(null);
  const [proposalTitle, setProposalTitle] = useState('');
  const [proposalAmount, setProposalAmount] = useState('');
  const [proposalNotes, setProposalNotes] = useState('');
  const [outcome, setOutcome] = useState('');

  const { data, error, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['sales', 'leads'],
    queryFn: fetchLeads,
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['sales'] }),
      queryClient.invalidateQueries({ queryKey: ['home'] }),
    ]);
  };

  const createLead = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error('Enter a name for the lead.');
      const { error: insertError } = await supabase.from('sales_leads' as never).insert({
        owner_id: profile!.id,
        name: name.trim(),
        phone: phone.trim() || null,
        source: source.trim() || null,
        notes: notes.trim() || null,
        stage: 'lead',
      } as never);
      if (insertError) throw new Error(insertError.message);
    },
    onSuccess: async () => {
      setName('');
      setPhone('');
      setSource('');
      setNotes('');
      setShowNew(false);
      await refresh();
    },
    onError: (mutationError) => Alert.alert('Could not save the lead', mutationError.message),
  });

  const setStage = useMutation({
    mutationFn: async ({ leadId, stage }: { leadId: string; stage: Stage }) => {
      const { error: rpcError } = await callRpc('set_sales_lead_stage', {
        p_lead: leadId,
        p_stage: stage,
      });
      if (rpcError) throw new Error(rpcError.message);
    },
    onSuccess: refresh,
    onError: (mutationError) => Alert.alert('Could not change the stage', mutationError.message),
  });

  const createProposal = useMutation({
    mutationFn: async (leadId: string) => {
      const parsed = Number(proposalAmount.replace(',', '.'));
      if (!Number.isFinite(parsed) || parsed <= 0) throw new Error('Enter a positive amount.');
      const { error: insertError } = await supabase.from('sales_proposals' as never).insert({
        lead_id: leadId,
        owner_id: profile!.id,
        title: proposalTitle.trim() || null,
        description: proposalNotes.trim() || null,
        amount: parsed,
        status: 'proposed',
      } as never);
      if (insertError) throw new Error(insertError.message);
      const lead = (data?.leads ?? []).find((row) => row.id === leadId);
      if (lead && lead.stage !== 'proposal' && lead.stage !== 'won') {
        const { error: rpcError } = await callRpc('set_sales_lead_stage', {
          p_lead: leadId,
          p_stage: 'proposal',
        });
        if (rpcError) throw new Error(rpcError.message);
      }
    },
    onSuccess: async () => {
      setProposalLead(null);
      setProposalTitle('');
      setProposalAmount('');
      setProposalNotes('');
      await refresh();
    },
    onError: (mutationError) => Alert.alert('Could not save the proposal', mutationError.message),
  });

  const logOutcome = useMutation({
    mutationFn: async (leadId: string) => {
      if (!outcome.trim()) throw new Error('Enter an outcome first.');
      const lead = (data?.leads ?? []).find((row) => row.id === leadId);
      const next = [lead?.notes, `Outcome (${new Date().toLocaleDateString('en-GB')}): ${outcome.trim()}`]
        .filter(Boolean)
        .join('\n');
      const { error: updateError } = await supabase
        .from('sales_leads' as never)
        .update({ notes: next } as never)
        .eq('id', leadId);
      if (updateError) throw new Error(updateError.message);
    },
    onSuccess: async () => {
      setOutcome('');
      await refresh();
    },
    onError: (mutationError) => Alert.alert('Could not log the outcome', mutationError.message),
  });

  const leads = data?.leads ?? [];
  const proposals = data?.proposals ?? [];
  const visible = filter === 'all' ? leads : leads.filter((lead) => lead.stage === filter);
  const leadName = (id: string) => leads.find((row) => row.id === id)?.name ?? 'Lead';

  return (
    <Screen title="Leads" subtitle="Pipeline and proposals">
      <View style={styles.segment}>
        {(['leads', 'proposals'] as const).map((key) => {
          const active = segment === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setSegment(key)}
              style={[styles.segmentItem, active && styles.segmentItemOn]}>
              <Text style={[styles.segmentText, active && styles.segmentTextOn]}>
                {key === 'leads' ? `Leads · ${leads.length}` : `Proposals · ${proposals.length}`}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.green500} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.caption}>Could not load leads.</Text>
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
          {segment === 'leads' ? (
            <>
              {canEdit ? (
                <View style={styles.card}>
                  {showNew ? (
                    <>
                      <Text style={styles.cardTitle}>New lead</Text>
                      <TextField label="Name" value={name} onChangeText={setName} autoCapitalize="words" />
                      <TextField
                        label="Phone"
                        value={phone}
                        onChangeText={setPhone}
                        keyboardType="phone-pad"
                        placeholder="07XX XXX XXX"
                      />
                      <TextField label="Source" value={source} onChangeText={setSource} placeholder="Referral, walk-in, event" />
                      <TextField label="Notes" value={notes} onChangeText={setNotes} autoCapitalize="sentences" />
                      <View style={styles.actions}>
                        <Button
                          label="Save lead"
                          onPress={() => createLead.mutate()}
                          loading={createLead.isPending}
                        />
                        <Button label="Cancel" variant="secondary" onPress={() => setShowNew(false)} />
                      </View>
                    </>
                  ) : (
                    <Button label="Add lead" onPress={() => setShowNew(true)} />
                  )}
                </View>
              ) : null}

              <View style={styles.filters}>
                {(['all', ...STAGES] as const).map((stage) => {
                  const active = filter === stage;
                  const count = stage === 'all' ? leads.length : leads.filter((lead) => lead.stage === stage).length;
                  return (
                    <Pressable
                      key={stage}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => setFilter(stage)}
                      style={[styles.filterChip, active && styles.filterChipOn]}>
                      <Text style={[styles.filterText, active && styles.filterTextOn]}>
                        {stage === 'all' ? 'All' : STAGE_LABELS[stage]} · {count}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {visible.map((lead) => {
                const open = expanded === lead.id;
                const leadProposals = proposals.filter((row) => row.lead_id === lead.id);
                return (
                  <View key={lead.id} style={styles.card}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: open }}
                      onPress={() => setExpanded(open ? null : lead.id)}
                      style={styles.cardHead}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.bodyStrong}>{lead.name}</Text>
                        <View style={styles.stageChip}>
                          <Text style={styles.stageChipText}>{STAGE_LABELS[lead.stage]}</Text>
                        </View>
                      </View>
                      <Text style={styles.caption}>
                        {lead.phone ?? 'No phone'}
                        {lead.source ? ` · ${lead.source}` : ''}
                        {lead.customer_id ? ' · linked to a customer account' : ''}
                      </Text>
                      {lead.notes ? <Text style={styles.caption}>{lead.notes}</Text> : null}
                      <Text style={styles.caption}>Added {formatDay(lead.created_at)}</Text>
                    </Pressable>

                    {open ? (
                      <View style={styles.panel}>
                        {canEdit ? (
                          <>
                            <Text style={styles.panelTitle}>Move stage</Text>
                            <View style={styles.filters}>
                              {STAGES.map((stage) => (
                                <Pressable
                                  key={stage}
                                  accessibilityRole="button"
                                  accessibilityState={{ selected: lead.stage === stage }}
                                  onPress={() => setStage.mutate({ leadId: lead.id, stage })}
                                  style={[
                                    styles.filterChip,
                                    lead.stage === stage && styles.filterChipOn,
                                  ]}>
                                  <Text
                                    style={[
                                      styles.filterText,
                                      lead.stage === stage && styles.filterTextOn,
                                    ]}>
                                    {STAGE_LABELS[stage]}
                                  </Text>
                                </Pressable>
                              ))}
                            </View>
                          </>
                        ) : null}

                        {canEdit ? (
                          <View style={styles.form}>
                            <Text style={styles.panelTitle}>Log outcome</Text>
                            <TextField
                              label="Outcome"
                              value={outcome}
                              onChangeText={setOutcome}
                              autoCapitalize="sentences"
                              placeholder="Called, sent proposal, won the job"
                            />
                            <Button
                              label="Save outcome"
                              variant="secondary"
                              onPress={() => logOutcome.mutate(lead.id)}
                              loading={logOutcome.isPending}
                            />
                          </View>
                        ) : null}

                        <Text style={styles.panelTitle}>Proposals</Text>
                        {leadProposals.length ? (
                          leadProposals.map((row) => (
                            <View key={row.id} style={styles.proposalRow}>
                              <View style={styles.rowText}>
                                <Text style={styles.body}>{row.title ?? 'Proposal'}</Text>
                                <Text style={styles.caption}>
                                  {formatMoney(Number(row.amount))} · {row.status}
                                </Text>
                              </View>
                            </View>
                          ))
                        ) : (
                          <Text style={styles.caption}>No proposals for this lead yet.</Text>
                        )}

                        {canEdit ? (
                          proposalLead === lead.id ? (
                            <View style={styles.form}>
                              <TextField
                                label="Title"
                                value={proposalTitle}
                                onChangeText={setProposalTitle}
                                autoCapitalize="sentences"
                                placeholder="e.g. Deep clean, 3 bedrooms"
                              />
                              <TextField
                                label="Amount (UGX)"
                                value={proposalAmount}
                                onChangeText={setProposalAmount}
                                keyboardType="decimal-pad"
                                placeholder="e.g. 250000"
                              />
                              <TextField
                                label="Notes"
                                value={proposalNotes}
                                onChangeText={setProposalNotes}
                                autoCapitalize="sentences"
                              />
                              <View style={styles.actions}>
                                <Button
                                  label="Save proposal"
                                  onPress={() => createProposal.mutate(lead.id)}
                                  loading={createProposal.isPending}
                                />
                                <Button
                                  label="Cancel"
                                  variant="secondary"
                                  onPress={() => setProposalLead(null)}
                                />
                              </View>
                            </View>
                          ) : (
                            <Button
                              label="New proposal"
                              variant="secondary"
                              onPress={() => setProposalLead(lead.id)}
                            />
                          )
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                );
              })}
              {!visible.length ? (
                <View style={styles.empty}>
                  <Text style={styles.bodyStrong}>No leads here yet</Text>
                  <Text style={styles.caption}>
                    {canEdit ? 'Add a lead to start your pipeline.' : 'No leads match this stage.'}
                  </Text>
                </View>
              ) : null}
            </>
          ) : (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Proposals</Text>
              {proposals.length ? (
                proposals.map((row) => (
                  <View key={row.id} style={styles.proposalRow}>
                    <View style={styles.rowText}>
                      <Text style={styles.body}>{row.title ?? 'Proposal'}</Text>
                      <Text style={styles.caption}>
                        {leadName(row.lead_id)} · {formatMoney(Number(row.amount))} · {row.status}
                      </Text>
                      {row.description ? (
                        <Text style={styles.caption}>{row.description}</Text>
                      ) : null}
                    </View>
                  </View>
                ))
              ) : (
                <Text style={styles.caption}>No proposals yet.</Text>
              )}
            </View>
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

export default function LeadsScreen() {
  return (
    <RequireRole roles={['sales_operator', 'manager', 'admin']}>
      <LeadsContent />
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6], gap: space[2] },
  segment: {
    flexDirection: 'row',
    gap: space[1],
    marginHorizontal: space[4],
    marginBottom: space[3],
    padding: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  segmentItem: { flex: 1, minHeight: 36, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  segmentItemOn: { backgroundColor: colors.yellow500 },
  segmentText: { ...text.caption },
  segmentTextOn: { color: colors.green900 },
  content: { padding: space[4], paddingTop: 0, gap: space[3], paddingBottom: space[8] },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  cardHead: { padding: space[4], gap: space[1] },
  cardTitle: { ...text.h3 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  rowText: { flex: 1, gap: 2 },
  body: { ...text.body },
  bodyStrong: { ...text.bodyM },
  caption: { ...text.caption },
  stageChip: {
    borderRadius: radius.pill,
    paddingHorizontal: space[2],
    paddingVertical: 2,
    backgroundColor: colors.green50,
  },
  stageChipText: { ...text.caption, color: colors.green700 },
  panel: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    padding: space[4],
    gap: space[2],
    backgroundColor: colors.bg,
    borderBottomLeftRadius: radius.card,
    borderBottomRightRadius: radius.card,
  },
  panelTitle: { ...text.caption, color: colors.textMuted, textTransform: 'uppercase' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  filterChip: {
    borderRadius: radius.pill,
    paddingHorizontal: space[3],
    paddingVertical: space[1],
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipOn: { backgroundColor: colors.yellow500, borderColor: colors.yellow500 },
  filterText: { ...text.caption },
  filterTextOn: { color: colors.green900 },
  proposalRow: {
    paddingVertical: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  form: { gap: space[2] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  empty: { alignItems: 'center', gap: space[1], padding: space[6] },
});
