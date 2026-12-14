import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, Languages, LogOut, Menu, Shield, User } from "lucide-react";
import type { MyTenant } from "@memberhub/contracts";
import { supabase } from "@/lib/supabase";
import { unwrap } from "@/lib/errors";
import { useAuth } from "@/core/auth";
import { useSession, useSwitchTenant } from "@/core/session";
import { useActionError } from "@/core/feedback";
import { currentLocale, setLocale } from "@/i18n";
import { cx } from "@/ui/primitives";

function useOutsideClose(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, close]);
  return ref;
}

export function TenantSwitcher() {
  const { t } = useTranslation();
  const { ctx } = useSession();
  const switchTenant = useSwitchTenant();
  const onError = useActionError();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const ref = useOutsideClose(open, () => setOpen(false));
  const tenants = useQuery({
    queryKey: ["my-tenants", ctx?.user_id],
    queryFn: async () => unwrap(await supabase.rpc("my_tenants")) as MyTenant[],
    enabled: open,
  });

  const choose = async (id: string) => {
    setBusy(id);
    try {
      await switchTenant(id);
      setOpen(false);
      navigate("/app");
    } catch (e) {
      onError(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open}
        className="flex max-w-[16rem] items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-100">
        <span className="truncate">{ctx?.tenant?.name ?? t("nav.switchOrg")}</span>
        <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />
      </button>
      {open && (
        <div role="listbox" aria-label={t("nav.switchOrg")}
          className="absolute left-0 z-30 mt-1 w-72 rounded-md bg-white py-1 shadow-lg ring-1 ring-slate-200">
          {tenants.isLoading && <p className="px-3 py-2 text-sm text-slate-500">{t("common.loading")}</p>}
          {tenants.error != null && <p className="px-3 py-2 text-sm text-red-600">{t("states.errorTitle")}</p>}
          {tenants.data?.map((tn) => (
            <button key={tn.tenant_id} type="button" role="option" aria-selected={tn.is_active}
              disabled={busy !== null} onClick={() => void choose(tn.tenant_id)}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-50">
              <span className="truncate">
                {tn.name}
                {tn.via_support && <span className="ml-2 text-xs text-amber-700">({t("nav.support")})</span>}
              </span>
              {tn.is_active && <Check className="h-4 w-4 text-emerald-600" aria-hidden />}
            </button>
          ))}
          {ctx?.is_platform_user && (
            <Link to="/platform" onClick={() => setOpen(false)}
              className="block border-t border-slate-100 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
              {t("nav.platformConsole")}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

export function UserMenu() {
  const { t } = useTranslation();
  const { signOut, session } = useAuth();
  const { ctx } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, () => setOpen(false));
  const navigate = useNavigate();
  const locale = currentLocale();

  const changeLanguage = async () => {
    const next = locale === "en" ? "bn" : "en";
    setLocale(next);
    // Remember the choice on the profile too (own row only, enforced by RLS).
    if (session) await supabase.from("profiles").update({ preferred_locale: next }).eq("user_id", session.user.id);
  };

  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => void changeLanguage()}
        className="flex items-center gap-1 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-100"
        aria-label={t("common.language")}>
        <Languages className="h-4 w-4" aria-hidden />
        <span>{locale === "en" ? t("common.bangla") : t("common.english")}</span>
      </button>
      <div className="relative" ref={ref}>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}
          className="flex items-center gap-2 rounded-full p-1 hover:bg-slate-100" aria-label={t("common.profile")}>
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand text-sm font-semibold text-brand-contrast">
            {(ctx?.full_name || ctx?.email || "?").slice(0, 1).toUpperCase()}
          </span>
        </button>
        {open && (
          <div role="menu" className="absolute right-0 z-30 mt-1 w-60 rounded-md bg-white py-1 shadow-lg ring-1 ring-slate-200">
            <p className="truncate border-b border-slate-100 px-3 py-2 text-xs text-slate-500">{ctx?.email}</p>
            <Link role="menuitem" to="/profile" onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50"><User className="h-4 w-4" aria-hidden />{t("common.profile")}</Link>
            <Link role="menuitem" to="/mfa" onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50"><Shield className="h-4 w-4" aria-hidden />{t("common.security")}</Link>
            <button role="menuitem" type="button"
              onClick={() => void signOut().then(() => navigate("/login"))}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50">
              <LogOut className="h-4 w-4" aria-hidden />{t("common.signOut")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function MobileMenuButton(props: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={props.onClick} aria-label={props.label}
      className={cx("rounded-md p-2 text-slate-700 hover:bg-slate-100 lg:hidden")}>
      <Menu className="h-5 w-5" aria-hidden />
    </button>
  );
}
