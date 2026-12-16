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
import { formatDay } from '@/lib/format';
import { callRpc } from '@/lib/rpc';
import { staffApi, type AccessCode, type CreatedCode, type TeamMember } from '@/lib/staff-api';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { colors, radius, shadow, space, text } from '@/theme';

const INVITE_ROLES = [
  { value: 'technician', label: 'Technician' },
  { value: 'manager', label: 'Manager' },
  { value: 'customer_relations', label: 'Customer relations' },
  { value: 'sales_operator', label: 'Sales operator' },
  { value: 'laundry_operator', label: 'Laundry operator' },
] as const;

const roleLabel = (role: string) =>
  role === 'admin' ? 'Owner' : (INVITE_ROLES.find((item) => item.value === role)?.label ?? role);

type RequestRow = {
  id: string;
  message: string | null;
  requested_at: string;
  profile_id: string;
  profiles: { full_name: string; role: string } | null;
};

async function fetchStaff() {
  const [membersRes, codesRes, requestsRes] = await Promise.all([
    staffApi.members(),
    staffApi.codes(),
    supabase
      .from('reactivation_requests' as never)
      .select('id, message, requested_at, profile_id, profiles:profile_id(full_name, role)')
      .eq('status', 'pending')
      .order('requested_at', { ascending: true }),
  ]);
  if (requestsRes.error) throw new Error(requestsRes.error.message);
  return {
    members: membersRes.members,
    codes: codesRes.codes,
    requests: (requestsRes.data ?? []) as unknown as RequestRow[],
  };
}

function StaffContent() {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const [role, setRole] = useState<string>('technician');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [created, setCreated] = useState<CreatedCode | null>(null);
  const [recovery, setRecovery] = useState<{ name: string; code: string } | null>(null);

  const { data, error, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['staff'],
    queryFn: fetchStaff,
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['staff'] }),
      queryClient.invalidateQueries({ queryKey: ['home'] }),
    ]);
  };

  const invite = useMutation({
    mutationFn: () =>
      staffApi.createInvite({
        role,
        inviteeName: name.trim() || undefined,
        inviteePhone: phone.trim() || undefined,
      }),
    onSuccess: async (result) => {
      setCreated(result);
      setName('');
      setPhone('');
      await refresh();
    },
    onError: (mutationError) => Alert.alert('Could not create the invite', mutationError.message),
  });

  const revoke = useMutation({
    mutationFn: (id: string) => staffApi.revokeCode(id),
    onSuccess: refresh,
    onError: (mutationError) => Alert.alert('Could not revoke the code', mutationError.message),
  });

  const setActive = useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { error: rpcError } = await callRpc('set_staff_active', {
        p_profile: id,
        p_active: active,
      });
      if (rpcError) throw new Error(rpcError.message);
    },
    onSuccess: refresh,
    onError: (mutationError) => Alert.alert('Could not change access', mutationError.message),
  });

  const decideRequest = useMutation({
    mutationFn: async ({ id, approve }: { id: string; approve: boolean }) => {
      const { error: rpcError } = await callRpc('decide_reactivation_request', {
        p_request: id,
        p_approve: approve,
      });
      if (rpcError) throw new Error(rpcError.message);
    },
    onSuccess: refresh,
    onError: (mutationError) => Alert.alert('Could not save the decision', mutationError.message),
  });

  const resetPhone = useMutation({
    mutationFn: async (member: TeamMember) => {
      const result = await staffApi.resetMemberPhone(member.id);
      return { name: member.fullName, code: result.code };
    },
    onSuccess: async (result) => {
      setRecovery(result);
      await refresh();
    },
    onError: (mutationError) => Alert.alert('Could not reset the number', mutationError.message),
  });

  const members = data?.members ?? [];
  const pendingCodes = (data?.codes ?? []).filter(
    (code: AccessCode) => code.status === 'active',
  );
  const requests = data?.requests ?? [];

  return (
    <Screen title="Staff" subtitle="Invites, access and reactivation requests">
      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.green500} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.caption}>Could not load staff.</Text>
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
          {requests.length ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Reactivation requests</Text>
              {requests.map((row) => (
                <View key={row.id} style={styles.item}>
                  <Text style={styles.bodyStrong}>
                    {row.profiles?.full_name ?? 'Staff member'} ·{' '}
                    {roleLabel(row.profiles?.role ?? '')}
                  </Text>
                  <Text style={styles.caption}>
                    {formatDay(row.requested_at)}
                    {row.message ? ` · ${row.message}` : ''}
                  </Text>
                  <View style={styles.actions}>
                    <Button
                      label="Reactivate"
                      onPress={() => decideRequest.mutate({ id: row.id, approve: true })}
                      loading={decideRequest.isPending}
                    />
                    <Button
                      label="Decline"
                      variant="secondary"
                      onPress={() => decideRequest.mutate({ id: row.id, approve: false })}
                      disabled={decideRequest.isPending}
                    />
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Invite a team member</Text>
            <View style={styles.roles}>
              {INVITE_ROLES.map((item) => {
                const on = role === item.value;
                return (
                  <Pressable
                    key={item.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => setRole(item.value)}
                    style={[styles.roleChip, on && styles.roleChipOn]}>
                    <Text style={[styles.roleText, on && styles.roleTextOn]}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <TextField label="Name (optional)" value={name} onChangeText={setName} />
            <TextField
              label="Phone (optional)"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              placeholder="07XX XXX XXX"
            />
            <Button
              label={invite.isPending ? 'Creating…' : 'Create invite code'}
              onPress={() => invite.mutate()}
              loading={invite.isPending}
            />
            {created ? (
              <View style={styles.codeBox}>
                <Text style={styles.caption}>Share this code once. It is not shown again.</Text>
                <Text style={styles.code}>{created.code}</Text>
                <Text style={styles.caption}>
                  Invite for {roleLabel(created.role)} · expires {formatDay(created.expiresAt)}
                </Text>
              </View>
            ) : null}
            {recovery ? (
              <View style={styles.codeBox}>
                <Text style={styles.caption}>
                  Recovery code for {recovery.name}. Share it once.
                </Text>
                <Text style={styles.code}>{recovery.code}</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Active codes</Text>
            {pendingCodes.length ? (
              pendingCodes.map((code) => (
                <View key={code.id} style={styles.rowBetween}>
                  <View style={styles.rowText}>
                    <Text style={styles.body}>
                      {code.kind === 'invite' ? 'Invite' : 'Recovery'} · {roleLabel(code.role)}
                      {code.inviteeName ? ` · ${code.inviteeName}` : ''}
                    </Text>
                    <Text style={styles.caption}>
                      Ends {code.hint} · expires {formatDay(code.expiresAt)}
                    </Text>
                  </View>
                  <Button
                    label="Revoke"
                    variant="secondary"
                    onPress={() => revoke.mutate(code.id)}
                    loading={revoke.isPending}
                  />
                </View>
              ))
            ) : (
              <Text style={styles.caption}>No active codes.</Text>
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Team</Text>
            {members.map((member) => (
              <View key={member.id} style={styles.item}>
                <View style={styles.rowBetween}>
                  <View style={styles.rowText}>
                    <Text style={styles.bodyStrong}>{member.fullName}</Text>
                    <Text style={styles.caption}>
                      {roleLabel(member.role)} ·{' '}
                      {member.status === 'active' ? 'Active' : 'Deactivated'}
                      {member.phoneMasked ? ` · ${member.phoneMasked}` : ''}
                    </Text>
                  </View>
                </View>
                {member.id === profile?.id ? null : (
                  <View style={styles.actions}>
                    <Button
                      label={member.status === 'active' ? 'Deactivate' : 'Reactivate'}
                      variant="secondary"
                      onPress={() =>
                        Alert.alert(
                          member.status === 'active'
                            ? `Deactivate ${member.fullName}?`
                            : `Reactivate ${member.fullName}?`,
                          member.status === 'active'
                            ? 'They will not be able to sign in until reactivated.'
                            : 'They can sign in again.',
                          [
                            { text: 'Cancel', style: 'cancel' },
                            {
                              text: member.status === 'active' ? 'Deactivate' : 'Reactivate',
                              style: member.status === 'active' ? 'destructive' : 'default',
                              onPress: () =>
                                setActive.mutate({
                                  id: member.id,
                                  active: member.status !== 'active',
                                }),
                            },
                          ],
                        )
                      }
                      disabled={setActive.isPending}
                    />
                    {member.role !== 'admin' && member.status === 'active' ? (
                      <Button
                        label="Reset phone"
                        variant="secondary"
                        onPress={() =>
                          Alert.alert(
                            `Reset the phone for ${member.fullName}?`,
                            'Their current number stops working for sign-in. Give them the recovery code and they can set a new number.',
                            [
                              { text: 'Cancel', style: 'cancel' },
                              {
                                text: 'Reset',
                                style: 'destructive',
                                onPress: () => resetPhone.mutate(member),
                              },
                            ],
                          )
                        }
                        disabled={resetPhone.isPending}
                      />
                    ) : null}
                  </View>
                )}
              </View>
            ))}
            {!members.length ? <Text style={styles.caption}>No staff accounts yet.</Text> : null}
          </View>
        </ScrollView>
      )}
    </Screen>
  );
}

export default function StaffScreen() {
  return (
    <RequireRole roles={['admin']}>
      <StaffContent />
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
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  rowText: { flex: 1, gap: 2 },
  body: { ...text.body },
  bodyStrong: { ...text.bodyM },
  caption: { ...text.caption },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  roles: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  roleChip: {
    borderRadius: radius.pill,
    paddingHorizontal: space[3],
    paddingVertical: space[1],
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  roleChipOn: { backgroundColor: colors.yellow500, borderColor: colors.yellow500 },
  roleText: { ...text.caption },
  roleTextOn: { color: colors.green900 },
  codeBox: {
    backgroundColor: colors.green50,
    borderRadius: radius.input,
    padding: space[3],
    gap: space[1],
    alignItems: 'center',
  },
  code: { ...text.h2, color: colors.green900, letterSpacing: 1 },
});
