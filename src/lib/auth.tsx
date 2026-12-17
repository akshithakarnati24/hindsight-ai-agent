import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { repo, DATA_MODE } from './repo';
import { getSupabase } from './supabase';
import type { Profile } from './types';

interface AuthContextValue {
  profile: Profile | null;
  loading: boolean;
  /** Why the last session/profile check failed (shown on the sign-in screen). */
  error: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    try {
      const me = await repo.auth.me();
      setProfile(me);
      setError(null);
    } catch (err) {
      setProfile(null);
      setError(err instanceof Error ? err.message : 'Your session could not be checked.');
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const me = await repo.auth.me();
        if (active) {
          setProfile(me);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setProfile(null);
          setError(err instanceof Error ? err.message : 'Your session could not be checked.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Track Supabase session events so expiry and sign-out in another tab are reflected here.
  useEffect(() => {
    if (DATA_MODE !== 'supabase') return;
    let unsubscribe: (() => void) | undefined;
    try {
      const { data } = getSupabase().auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') {
          setProfile(null);
          setError(null);
        } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
          // Defer so we never call back into Supabase while its auth lock is held.
          setTimeout(() => { void loadProfile(); }, 0);
        }
      });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch {
      // Configuration errors are surfaced by the App-level configuration screen.
    }
    return () => unsubscribe?.();
  }, [loadProfile]);

  const signIn = useCallback(async (email: string, password: string) => {
    const user = await repo.auth.signIn(email, password);
    setProfile(user);
    setError(null);
  }, []);

  const signOut = useCallback(async () => {
    await repo.auth.signOut();
    setProfile(null);
    setError(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    await loadProfile();
  }, [loadProfile]);

  const value = useMemo(
    () => ({ profile, loading, error, signIn, signOut, refreshProfile }),
    [profile, loading, error, signIn, signOut, refreshProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider.');
  return ctx;
}
