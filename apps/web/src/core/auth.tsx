import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

interface AuthState {
  session: Session | null;
  ready: boolean;
  /** Claims from the verified access token (for cache keys and UI only — never for authorization). */
  claims: { active_tenant_id?: string | null; is_platform_user?: boolean; aal?: string; perm_version?: number };
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function decodeClaims(token: string | undefined): AuthState["claims"] {
  if (!token) return {};
  try {
    const part = token.split(".")[1] ?? "";
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
    return JSON.parse(decodeURIComponent(escape(json))) as AuthState["claims"];
  } catch {
    return {};
  }
}

export function AuthProvider(props: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    let mounted = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (event === "SIGNED_OUT") queryClient.clear();
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [queryClient]);

  const value = useMemo<AuthState>(() => ({
    session,
    ready,
    claims: decodeClaims(session?.access_token),
    signOut: async () => {
      await supabase.auth.signOut();
      queryClient.clear();
    },
  }), [session, ready, queryClient]);

  return <AuthContext.Provider value={value}>{props.children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
