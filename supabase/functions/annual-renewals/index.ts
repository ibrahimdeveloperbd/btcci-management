// Alternative to pg_cron: call on 1 January (Asia/Dhaka) from any scheduler with header x-cron-secret.
import { adminClient, handler, HttpError, isCron, json } from '../_shared/util.ts';

Deno.serve(handler(async (req) => {
  if (!isCron(req)) throw new HttpError(401, 'Scheduler secret required');
  const year = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Dhaka', year: 'numeric' }).format(new Date()));
  const { data, error } = await adminClient().rpc('generate_annual_renewal_invoices', { p_year: year });
  if (error) throw error;
  return json(req, { year, invoices_created: data });
}));
