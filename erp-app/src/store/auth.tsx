import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { ROLE_CAPABILITIES, type Capability, type Role } from '@/lib/capabilities';
import { stopLocationSharing } from '@/lib/location-sharing';
import { staffApi, type ChallengeResponse } from '@/lib/staff-api';
import { supabase } from '@/lib/supabase';

export type StaffProfile = {
  id: string;
  full_name: string;
  phone: string | null;
  phone_verified_at?: string | null;
  role: Role;
  status: 'active' | 'deactivated';
};

type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

export type Challenge = ChallengeResponse & { purpose: 'signin' | 'signup' | 'recover' };

type AuthContextValue = {
  status: AuthStatus;
  session: Session | null;
  profile: StaffProfile | null;
  role: Role | null;
  capabilities: Capability[];
  beginSignIn: (email: string, password: string) => Promise<void>;
  beginSignUp: (input: { code: string; fullName: string; email: string; phone: string; password: string }) => Promise<void>;
  beginRecovery: (input: {
    code: string;
    email: string;
    newPassword: string;
    phone?: string;
  }) => Promise<void>;
  verifyOtp: (code: string) => Promise<void>;
  resendOtp: () => Promise<void>;
  cancelChallenge: () => void;
  challenge: Challenge | null;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [capabilities, setCapabilities] = useState<Capability[]>([]);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const loadedProfileFor = useRef<string | null>(null);

  const loadProfile = useCallback(async (nextSession: Session | null) => {
    if (!nextSession) {
      loadedProfileFor.current = null;
      setProfile(null);
      setCapabilities([]);
      return;
    }
    if (loadedProfileFor.current === nextSession.user.id) return;

    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, phone, phone_verified_at, role, status')
      .eq('auth_user_id', nextSession.user.id)
      .maybeSingle();

    if (error || !data) {
      setProfile(null);
      setCapabilities([]);
      return;
    }

    loadedProfileFor.current = nextSession.user.id;
    setProfile(data);
    setCapabilities(ROLE_CAPABILITIES[data.role] ?? []);

    // The database table is the source of truth; the static map above is the
    // fallback for the moment before this returns or if it fails.
    const { data: rows } = await supabase
      .from('role_capabilities')
      .select('capability')
      .eq('role', data.role);

    if (rows && rows.length > 0) {
      setCapabilities(rows.map((row) => row.capability as Capability));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    supabase.auth.getSession().then(async ({ data }) => {
      if (cancelled) return;
      setSession(data.session);
      await loadProfile(data.session);
      if (!cancelled) setStatus(data.session ? 'signedIn' : 'signedOut');
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) {
        loadProfile(null);
        setStatus('signedOut');
        return;
      }
      setStatus('signedIn');
      void loadProfile(nextSession);
    });

    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const beginSignIn = useCallback(async (email: string, password: string) => {
    const next = await staffApi.signIn(email, password);
    setChallenge({ ...next, purpose: 'signin' });
  }, []);

  const beginSignUp = useCallback(
    async (input: { code: string; fullName: string; email: string; phone: string; password: string }) => {
      const next = await staffApi.signUp(input);
      setChallenge({ ...next, purpose: 'signup' });
    },
    [],
  );

  const beginRecovery = useCallback(async (input: {
    code: string;
    email: string;
    newPassword: string;
    phone?: string;
  }) => {
    const next = await staffApi.recover(input);
    setChallenge({ ...next, purpose: 'recover' });
  }, []);

  const verifyOtp = useCallback(
    async (code: string) => {
      if (!challenge) throw new Error('Your code expired. Start again.');
      const result = await staffApi.verifyOtp(challenge.challengeId, code);
      // Installing the session flips status to signedIn; the challenge is kept so
      // the verify screen does not unmount mid-render. It is cleared on sign-out.
      const { error } = await supabase.auth.setSession({
        access_token: result.accessToken,
        refresh_token: result.refreshToken,
      });
      if (error) throw new Error(error.message);
    },
    [challenge],
  );

  const resendOtp = useCallback(async () => {
    if (!challenge) throw new Error('Your code expired. Start again.');
    const next = await staffApi.resendOtp(challenge.challengeId);
    setChallenge({ ...next, purpose: challenge.purpose });
  }, [challenge]);

  const cancelChallenge = useCallback(() => {
    setChallenge(null);
  }, []);

  const signOut = useCallback(async () => {
    // Never leave the customer tracker running after the technician signs out.
    await stopLocationSharing().catch(() => undefined);
    await supabase.auth.signOut();
    setChallenge(null);
    loadedProfileFor.current = null;
    setProfile(null);
    setCapabilities([]);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      profile,
      role: profile?.role ?? null,
      capabilities,
      beginSignIn,
      beginSignUp,
      beginRecovery,
      verifyOtp,
      resendOtp,
      cancelChallenge,
      challenge,
      signOut,
    }),
    [
      status,
      session,
      profile,
      capabilities,
      beginSignIn,
      beginSignUp,
      beginRecovery,
      verifyOtp,
      resendOtp,
      cancelChallenge,
      challenge,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}

export function useCapabilities() {
  const { capabilities } = useAuth();
  return {
    capabilities,
    can: (capability: Capability) => capabilities.includes(capability),
  };
}
