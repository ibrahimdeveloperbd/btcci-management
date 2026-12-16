#!/usr/bin/env bash
# Fires N parallel approvals against an already-tested DB and checks numbers are unique & gap-free.
set -euo pipefail
DB=${DB:-btcci_test}; N=${N:-30}
psql -qAt -d $DB -c "insert into members(category_code, full_name, company_name) select 'general','P'||g,'Parallel '||g from generate_series(1,$N) g" >/dev/null
for id in $(psql -qAt -d $DB -c "select id from members where company_name like 'Parallel %'"); do
  psql -qAt -d $DB -c "select set_config('request.jwt.claims','{\"sub\":\"00000000-0000-0000-0000-00000000000a\",\"role\":\"authenticated\"}',false); set role authenticated; select public.approve_member('$id');" >/dev/null &
done
wait
read total distinct <<<"$(psql -qAt -F' ' -d $DB -c "select count(membership_number), count(distinct membership_number) from members where company_name like 'Parallel %'")"
gaps=$(psql -qAt -d $DB -c "with n as (select substring(membership_number from 7)::int v from members where company_name like 'Parallel %') select (max(v)-min(v)+1) - count(*) from n")
echo "allocated=$total distinct=$distinct gaps=$gaps"
[ "$total" = "$N" ] && [ "$distinct" = "$N" ] && [ "$gaps" = "0" ] && echo "CONCURRENCY TEST PASSED"
