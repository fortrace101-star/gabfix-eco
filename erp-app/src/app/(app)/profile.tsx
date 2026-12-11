import { useQueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { flushActionQueue, listPendingActions, type QueuedAction } from '@/lib/action-queue';
import { formatUGPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { colors, radius, space, text } from '@/theme';

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrator',
  manager: 'Manager',
  customer_relations: 'Customer relations',
  sales_operator: 'Sales operator',
  technician: 'Technician',
  laundry_operator: 'Laundry operator',
  customer: 'Customer',
};

export default function ProfileScreen() {
  const { profile, session, role, signOut } = useAuth();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<QueuedAction[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [skills, setSkills] = useState<string[]>([]);

  const refreshPending = useCallback(async () => {
    setPending(await listPendingActions());
  }, []);

  useEffect(() => {
    let alive = true;
    void listPendingActions().then((actions) => {
      if (alive) setPending(actions);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Skills are what dispatch matches a job against; the desk can add more as they
  // learn a trade, so this is read from the live row rather than the session.
  useEffect(() => {
    if (role !== 'technician' || !profile?.id) return;
    let alive = true;
    void supabase
      .from('technician_skills')
      .select('skills(name)')
      .eq('technician_id', profile.id)
      .then(({ data }) => {
        if (!alive) return;
        const names = (data ?? [])
          .map((row) => row.skills?.name)
          .filter((name): name is string => typeof name === 'string')
          .sort();
        setSkills(names);
      });
    return () => {
      alive = false;
    };
  }, [profile?.id, role]);

  const retryPending = async () => {
    setSyncing(true);
    await flushActionQueue();
    await refreshPending();
    await queryClient.invalidateQueries();
    setSyncing(false);
  };

  return (
    <Screen title="Profile" subtitle="Account and app details">
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{profile?.full_name?.slice(0, 1).toUpperCase() ?? '?'}</Text>
          </View>
          <Text style={styles.name}>{profile?.full_name ?? 'Staff member'}</Text>
          <Text style={styles.role}>{role ? ROLE_LABELS[role] ?? role : 'Role loading'}</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Contact</Text>
          <Text style={styles.body}>{session?.user.email ?? '—'}</Text>
          <Text style={styles.caption}>
            {profile?.phone ? formatUGPhone(profile.phone) : 'No phone on the profile'}
            {profile?.phone ? (profile.phone_verified_at ? ' · Verified ✓' : ' · Not verified') : ''}
          </Text>
          <Text style={styles.caption}>
            To change your number, ask your administrator.
          </Text>
        </View>

        {role === 'technician' ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Skills</Text>
            {skills.length ? (
              <View style={styles.skillList}>
                {skills.map((skill) => (
                  <View key={skill} style={styles.skillChip}>
                    <Text style={styles.skillText}>{skill}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={styles.caption}>No skills on your profile yet.</Text>
            )}
            <Text style={styles.caption}>
              Jobs are offered against these skills. Ask the desk to add a new trade when you
              qualify for it.
            </Text>
          </View>
        ) : null}

        {pending.length ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Waiting to sync</Text>
            <Text style={styles.caption}>
              {pending.length} action{pending.length === 1 ? '' : 's'} saved on this device. They
              replay automatically when the connection returns.
            </Text>
            {pending.map((action) => (
              <View key={action.id} style={styles.row}>
                <Text style={styles.body}>{action.label}</Text>
                <Text style={styles.caption}>
                  {new Date(action.createdAt).toLocaleTimeString('en-GB', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </Text>
              </View>
            ))}
            <Button
              label={syncing ? 'Syncing…' : 'Retry now'}
              variant="secondary"
              disabled={syncing}
              onPress={() => void retryPending()}
            />
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>App</Text>
          <View style={styles.row}>
            <Text style={styles.body}>Version</Text>
            <Text style={styles.caption}>{Constants.expoConfig?.version ?? '1.0.0'}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.body}>Build</Text>
            <Text style={styles.caption}>{Constants.expoConfig?.name ?? 'Gabfix Portal'}</Text>
          </View>
        </View>

        <Button label="Sign out" variant="secondary" onPress={() => void signOut()} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: space[4], gap: space[3], paddingBottom: space[8] },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[4],
    gap: space[2],
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'flex-start',
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.green50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { ...text.h2, color: colors.green700 },
  name: { ...text.h2 },
  role: { ...text.caption },
  sectionTitle: { ...text.caption, textTransform: 'uppercase', color: colors.textMuted },
  body: { ...text.body },
  caption: { ...text.caption },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignSelf: 'stretch' },
  skillList: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  skillChip: {
    backgroundColor: colors.green50,
    borderRadius: radius.pill,
    paddingHorizontal: space[3],
    paddingVertical: space[1],
  },
  skillText: { ...text.caption, color: colors.green700, textTransform: 'capitalize' },
});
