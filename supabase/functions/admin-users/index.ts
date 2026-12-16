// Staff account administration (Super Admin / users.manage): invite, enable, disable.
import { adminClient, handler, HttpError, json, requirePermission, siteUrl } from '../_shared/util.ts';

Deno.serve(handler(async (req) => {
  const { user, userClient } = await requirePermission(req, 'users.manage');
  const body = await req.json();
  const admin = adminClient();
  switch (body.action) {
    case 'invite': {
      const email = String(body.email ?? '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Valid e-mail required');
      const inv = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: `${siteUrl()}/set-password`, data: { full_name: body.full_name, phone: body.phone } });
      if (inv.error) throw new HttpError(400, inv.error.message);
      const id = inv.data.user.id;
      await admin.from('profiles').upsert({ id, email, full_name: body.full_name ?? '', phone: body.phone ?? null, designation: body.designation ?? null, is_staff: true, is_active: true });
      // Role assignment goes through the RPC as the calling admin, so DB rules (no super_admin grant by non-super-admins) apply.
      if (body.role) { const r = await userClient.rpc('assign_role', { p_user: id, p_role_code: body.role }); if (r.error) throw new HttpError(400, r.error.message); }
      await admin.from('audit_logs').insert({ actor_id: user.id, action: 'STAFF_INVITED', entity: 'profiles', entity_id: id, new_data: { email, role: body.role } });
      return json(req, { ok: true, user_id: id });
    }
    case 'enable': case 'disable': {
      const id = String(body.user_id ?? '');
      if (!id || id === user.id) throw new HttpError(400, 'Invalid user');
      const on = body.action === 'enable';
      const r = await userClient.rpc('set_user_active', { p_user: id, p_active: on });
      if (r.error) throw new HttpError(400, r.error.message);
      const b = await admin.auth.admin.updateUserById(id, { ban_duration: on ? 'none' : '876000h' });
      if (b.error) throw new HttpError(400, b.error.message);
      return json(req, { ok: true });
    }
    default: throw new HttpError(400, 'Unknown action');
  }
}));
