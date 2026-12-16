// Sends a secure account-activation invitation to an approved member and links the auth user.
// Never e-mails a password: the member sets it via the Supabase invite / recovery link (/set-password).
import { adminClient, handler, HttpError, json, requirePermission, siteUrl } from '../_shared/util.ts';

Deno.serve(handler(async (req) => {
  const { user } = await requirePermission(req, 'members.activate');
  const { member_id } = await req.json();
  if (!member_id) throw new HttpError(400, 'member_id is required');
  const admin = adminClient();
  const { data: m, error } = await admin.from('members').select('id,email,full_name,phone,membership_number,status,user_id').eq('id', member_id).single();
  if (error || !m) throw new HttpError(404, 'Member not found');
  if (!m.membership_number || !['active', 'inactive'].includes(m.status)) throw new HttpError(400, 'Only approved, numbered members can be activated');
  if (!m.email) throw new HttpError(400, 'Member has no e-mail address');
  const redirectTo = `${siteUrl()}/set-password`;

  let userId = m.user_id as string | null;
  let message: string;
  if (!userId) {
    const inv = await admin.auth.admin.inviteUserByEmail(m.email, { redirectTo, data: { full_name: m.full_name, phone: m.phone } });
    if (inv.error) {
      // Existing auth user with this e-mail: link it and send a password-reset link instead.
      if (!/already|registered|exists/i.test(inv.error.message)) throw new HttpError(400, inv.error.message);
      const list = await admin.rpc('find_auth_user_by_email', { p_email: m.email });
      userId = list.data as string | null;
      if (!userId) throw new HttpError(400, 'An account exists for this e-mail but could not be resolved');
      await admin.auth.resetPasswordForEmail(m.email, { redirectTo });
      message = 'Existing account linked; a password set-up link has been e-mailed.';
    } else {
      userId = inv.data.user.id;
      message = `Activation invitation e-mailed to ${m.email}.`;
    }
    const link = await admin.rpc('link_member_user', { p_member: m.id, p_user: userId });
    if (link.error) throw new HttpError(400, link.error.message);
  } else {
    const r = await admin.auth.resetPasswordForEmail(m.email, { redirectTo });
    if (r.error) throw new HttpError(400, r.error.message);
    message = `Access link re-sent to ${m.email}.`;
  }
  await admin.from('audit_logs').insert({ actor_id: user.id, action: 'MEMBER_ACTIVATION_SENT', entity: 'members', entity_id: m.id, new_data: { email: m.email } });
  return json(req, { ok: true, message });
}));
