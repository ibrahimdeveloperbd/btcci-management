import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { MailPlus, Search, UserCog } from "lucide-react";
import type { DirectoryEntry, MembershipStatus } from "@memberhub/contracts";
import { useSession } from "@/core/session";
import { QueryState, useActionError } from "@/core/feedback";
import { currentLocale } from "@/i18n";
import { formatDate } from "@/lib/format";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, PageHeader, Select, Textarea } from "@/ui/primitives";
import { DataTable, type Column } from "@/ui/DataTable";
import { Dialog } from "@/ui/Dialog";
import { useToast } from "@/ui/Toast";
import { useAssignRoles, useDirectory, useInvitations, useInviteUser, useRevokeInvitation, useRoles,
  useSetMembershipStatus, type RoleRow } from "./api";
import { localized, statusTone } from "./shared";

function RolePicker(props: { roles: RoleRow[]; value: string[]; onChange: (v: string[]) => void; idPrefix: string }) {
  const locale = currentLocale();
  return (
    <fieldset className="grid gap-2 sm:grid-cols-2">
      {props.roles.map((r) => {
        const id = `${props.idPrefix}-${r.key}`;
        const checked = props.value.includes(r.key);
        return (
          <label key={r.key} htmlFor={id} className="flex cursor-pointer items-start gap-2 rounded-md p-2 ring-1 ring-slate-200 hover:bg-slate-50">
            <input id={id} type="checkbox" className="mt-0.5" checked={checked}
              onChange={() => props.onChange(checked ? props.value.filter((k) => k !== r.key) : [...props.value, r.key])} />
            <span>
              <span className="block text-sm font-medium text-slate-800">{localized(r.name, locale)}</span>
              {r.description && <span className="block text-xs text-slate-500">{r.description}</span>}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

const inviteSchema = z.object({ email: z.string().trim().toLowerCase().email() });

function InviteDialog(props: { open: boolean; onClose: () => void; roles: RoleRow[] }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const onError = useActionError();
  const invite = useInviteUser();
  const [roleKeys, setRoleKeys] = useState<string[]>([]);
  const [roleError, setRoleError] = useState(false);
  const form = useForm<{ email: string }>({ resolver: zodResolver(inviteSchema), defaultValues: { email: "" } });

  const close = () => { form.reset(); setRoleKeys([]); setRoleError(false); props.onClose(); };
  const submit = form.handleSubmit(async ({ email }) => {
    if (roleKeys.length === 0) { setRoleError(true); return; }
    try {
      const res = await invite.mutateAsync({ email, role_keys: roleKeys });
      if (res.delivery.email_sent) notify(t("users.inviteSent", { email }));
      else notify(t("users.inviteCreatedNoEmail", { reason: res.delivery.message ?? res.delivery.reason }), "error");
      close();
    } catch (e) { onError(e); }
  });

  return (
    <Dialog open={props.open} onClose={close} title={t("users.inviteTitle")} description={t("users.ceilingHint")}
      closeLabel={t("common.close")} wide
      footer={<>
        <Button variant="secondary" onClick={close}>{t("common.cancel")}</Button>
        <Button onClick={() => void submit()} loading={invite.isPending}>{t("users.invite")}</Button>
      </>}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="space-y-4" noValidate>
        <Field id="invite-email" label={t("common.email")} required error={form.formState.errors.email && t("common.required")}>
          <Input id="invite-email" type="email" autoComplete="off" {...form.register("email")} />
        </Field>
        <div className="space-y-2">
          <p className="text-sm font-medium text-slate-700">{t("users.roles")}</p>
          <RolePicker idPrefix="invite" roles={props.roles} value={roleKeys} onChange={(v) => { setRoleKeys(v); setRoleError(false); }} />
          {roleError && <p role="alert" className="text-xs text-red-600">{t("users.chooseRoles")}</p>}
        </div>
      </form>
    </Dialog>
  );
}

function RolesDialog(props: { member: DirectoryEntry | null; onClose: () => void; roles: RoleRow[] }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const onError = useActionError();
  const assign = useAssignRoles();
  const [value, setValue] = useState<string[] | null>(null);
  const current = value ?? props.member?.role_keys ?? [];
  const close = () => { setValue(null); props.onClose(); };
  const save = async () => {
    if (!props.member) return;
    try {
      await assign.mutateAsync({ membershipId: props.member.membership_id, roleKeys: current });
      notify(t("users.rolesUpdated"));
      close();
    } catch (e) { onError(e); }
  };
  return (
    <Dialog open={Boolean(props.member)} onClose={close} wide closeLabel={t("common.close")}
      title={`${t("users.editRoles")} — ${props.member?.full_name || props.member?.email || ""}`}
      description={t("users.ceilingHint")}
      footer={<>
        <Button variant="secondary" onClick={close}>{t("common.cancel")}</Button>
        <Button onClick={() => void save()} loading={assign.isPending}>{t("common.save")}</Button>
      </>}>
      <RolePicker idPrefix="edit" roles={props.roles} value={current} onChange={setValue} />
    </Dialog>
  );
}

function StatusDialog(props: { target: { member: DirectoryEntry; status: MembershipStatus } | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const onError = useActionError();
  const setStatus = useSetMembershipStatus();
  const [reason, setReason] = useState("");
  const close = () => { setReason(""); props.onClose(); };
  const name = props.target?.member.full_name || props.target?.member.email || "";
  const titleKey = props.target?.status === "active" ? "users.reactivateTitle"
    : props.target?.status === "left" ? "users.removeTitle" : "users.suspendTitle";
  const save = async () => {
    if (!props.target) return;
    try {
      await setStatus.mutateAsync({ membershipId: props.target.member.membership_id, status: props.target.status, reason });
      notify(t("users.statusUpdated"));
      close();
    } catch (e) { onError(e); }
  };
  return (
    <Dialog open={Boolean(props.target)} onClose={close} title={t(titleKey, { name })} closeLabel={t("common.close")}
      footer={<>
        <Button variant="secondary" onClick={close}>{t("common.cancel")}</Button>
        <Button variant={props.target?.status === "active" ? "primary" : "danger"} disabled={reason.trim().length < 3}
          onClick={() => void save()} loading={setStatus.isPending}>{t("common.confirm")}</Button>
      </>}>
      <Field id="status-reason" label={t("common.reason")} required hint={t("users.statusReasonHelp")}>
        <Textarea id="status-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Dialog>
  );
}

export function UsersPage() {
  const { t } = useTranslation();
  const locale = currentLocale();
  const { ctx, can, writable } = useSession();
  const { notify } = useToast();
  const onError = useActionError();
  const directory = useDirectory();
  const roles = useRoles();
  const invitations = useInvitations();
  const revoke = useRevokeInvitation();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editing, setEditing] = useState<DirectoryEntry | null>(null);
  const [statusTarget, setStatusTarget] = useState<{ member: DirectoryEntry; status: MembershipStatus } | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("active");

  const roleNames = useMemo(() => Object.fromEntries((roles.data ?? []).map((r) => [r.key, localized(r.name, locale)])), [roles.data, locale]);
  const rows = (directory.data ?? []).filter((d) =>
    (statusFilter === "all" || d.status === statusFilter) &&
    (!search || `${d.full_name ?? ""} ${d.email ?? ""}`.toLowerCase().includes(search.toLowerCase())));

  const canAssign = can("access.roles.assign") && writable;
  const canManage = can("access.users.manage") && writable;

  const columns: Column<DirectoryEntry>[] = [
    { key: "name", header: t("common.name"), cell: (d) => (
      <div>
        <p className="font-medium text-slate-900">{d.full_name || "—"}{d.user_id === ctx?.user_id && <span className="ml-2 text-xs text-slate-500">({t("users.you")})</span>}</p>
        <p className="text-xs text-slate-500">{d.email}</p>
      </div>
    ) },
    { key: "roles", header: t("users.roles"), cell: (d) => (
      <div className="flex flex-wrap gap-1">{d.role_keys.map((k) => <Badge key={k} tone={k === "owner" ? "brand" : "gray"}>{roleNames[k] ?? k}</Badge>)}</div>
    ) },
    { key: "status", header: t("common.status"), cell: (d) => <Badge tone={statusTone(d.status)}>{t(`users.status_${d.status}`)}</Badge> },
    { key: "joined", header: t("users.joined"), hideOnMobile: true, cell: (d) => formatDate(d.joined_at, locale, ctx?.tenant?.timezone) },
    { key: "actions", header: <span className="sr-only">{t("common.actions")}</span>, className: "text-right", cell: (d) => {
      if (d.user_id === ctx?.user_id) return null;
      return (
        <div className="flex flex-wrap justify-end gap-1">
          {canAssign && d.status === "active" && (
            <Button size="sm" variant="ghost" icon={<UserCog className="h-4 w-4" aria-hidden />} onClick={() => setEditing(d)}>{t("users.editRoles")}</Button>
          )}
          {canManage && d.status === "active" && (
            <Button size="sm" variant="ghost" onClick={() => setStatusTarget({ member: d, status: "suspended" })}>{t("users.suspend")}</Button>
          )}
          {canManage && d.status !== "active" && (
            <Button size="sm" variant="ghost" onClick={() => setStatusTarget({ member: d, status: "active" })}>{t("users.reactivate")}</Button>
          )}
          {canManage && d.status !== "left" && (
            <Button size="sm" variant="ghost" className="text-red-700" onClick={() => setStatusTarget({ member: d, status: "left" })}>{t("users.remove")}</Button>
          )}
        </div>
      );
    } },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t("users.title")} subtitle={t("users.subtitle")}
        actions={can("access.users.invite") && writable && (
          <Button icon={<MailPlus className="h-4 w-4" aria-hidden />} onClick={() => setInviteOpen(true)} disabled={!roles.data}>
            {t("users.invite")}
          </Button>
        )} />

      <Card padded={false}>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">
          <div className="relative min-w-[14rem] flex-1">
            <label htmlFor="user-search" className="sr-only">{t("common.search")}</label>
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden />
            <Input id="user-search" className="pl-9" placeholder={t("common.search")} value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div>
            <label htmlFor="user-status" className="sr-only">{t("common.status")}</label>
            <Select id="user-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">{t("common.all")}</option>
              {(["active", "suspended", "left"] as const).map((s) => <option key={s} value={s}>{t(`users.status_${s}`)}</option>)}
            </Select>
          </div>
        </div>
        <QueryState isLoading={directory.isLoading} error={directory.error} onRetry={() => void directory.refetch()}>
          <DataTable caption={t("users.title")} columns={columns} rows={rows} rowKey={(d) => d.membership_id}
            empty={<EmptyState title={t("states.emptyTitle")} />} />
        </QueryState>
      </Card>

      {can("access.users.invite") && (
        <Card title={t("users.pending")} padded={false}>
          <QueryState isLoading={invitations.isLoading} error={invitations.error} onRetry={() => void invitations.refetch()} rows={2}>
            {invitations.data?.length ? (
              <ul className="divide-y divide-slate-100">
                {invitations.data.map((inv) => (
                  <li key={inv.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                    <div>
                      <p className="font-medium text-slate-800">{inv.email}</p>
                      <p className="text-xs text-slate-500">
                        {inv.role_keys.map((k) => roleNames[k] ?? k).join(", ")} · {t("users.expires")} {formatDate(inv.expires_at, locale)}
                      </p>
                    </div>
                    {writable && (
                      <Button size="sm" variant="secondary" loading={revoke.isPending && revoke.variables === inv.id}
                        onClick={() => revoke.mutate(inv.id, { onSuccess: () => notify(t("users.revoked")), onError })}>
                        {t("users.revoke")}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : <p className="px-5 py-4 text-sm text-slate-500">{t("users.noPending")}</p>}
          </QueryState>
        </Card>
      )}

      {!writable && <Alert tone="warning">{t("states.readOnlyBanner")}</Alert>}

      {roles.data && <InviteDialog open={inviteOpen} onClose={() => setInviteOpen(false)} roles={roles.data} />}
      {roles.data && <RolesDialog member={editing} onClose={() => setEditing(null)} roles={roles.data} />}
      <StatusDialog target={statusTarget} onClose={() => setStatusTarget(null)} />
    </div>
  );
}
