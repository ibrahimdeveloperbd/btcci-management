import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';

export type Profile = { id: string; full_name: string; email: string; phone: string | null; is_staff: boolean; is_active: boolean };
export type MemberRow = Record<string, any> & { id: string; membership_number: string | null; status: string; full_name: string; company_name: string };

type Ctx = {
  session: Session | null; loading: boolean;
  profile: Profile | null; permissions: Set<string>; member: MemberRow | null;
  can: (p: string) => boolean; isStaff: boolean; refresh: () => void; signOut: () => Promise<void>;
};
const AuthCtx = createContext<Ctx>(null as never);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const qc = useQueryClient();
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { setSession(s); qc.invalidateQueries({ queryKey: ['me'] }); });
    return () => sub.subscription.unsubscribe();
  }, [qc]);

  const uid = session?.user.id;
  // Identity & permissions are always resolved server-side (RLS + security-definer RPC).
  const me = useQuery({
    queryKey: ['me', uid], enabled: !!uid,
    queryFn: async () => {
      const [p, perms, m] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', uid!).maybeSingle(),
        supabase.rpc('my_permissions'),
        supabase.from('members').select('*').eq('user_id', uid!).maybeSingle(),
      ]);
      return { profile: (p.data as Profile) ?? null, permissions: new Set<string>(((perms.data as string[]) ?? [])), member: (m.data as MemberRow) ?? null };
    },
  });

  const permissions = me.data?.permissions ?? new Set<string>();
  const value: Ctx = {
    session, loading: !ready || (!!uid && me.isLoading),
    profile: me.data?.profile ?? null, permissions, member: me.data?.member ?? null,
    can: (p) => permissions.has(p), isStaff: !!me.data?.profile?.is_staff && !!me.data?.profile?.is_active && permissions.size > 0,
    refresh: () => qc.invalidateQueries({ queryKey: ['me'] }),
    signOut: async () => { await supabase.auth.signOut(); qc.clear(); },
  };
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthCtx);
