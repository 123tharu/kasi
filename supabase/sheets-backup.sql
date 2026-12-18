-- Kasi: Google Sheets backup (run once in Supabase → SQL editor)
-- A separate read-only token lets a Google Apps Script in your own sheet copy your SMS and transactions.

alter table settings add column if not exists export_token text unique default encode(extensions.gen_random_bytes(18), 'hex');
update settings set export_token = encode(extensions.gen_random_bytes(18), 'hex') where export_token is null;

create or replace function kasi_export(p_token text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid;
begin
  if p_token is null or length(p_token) < 16 then
    raise exception 'Kasi: invalid export token';
  end if;
  select user_id into uid from settings where export_token = p_token;
  if uid is null then
    raise exception 'Kasi: invalid export token';
  end if;

  return json_build_object(
    'generated_at', now(),
    'sms', coalesce((
      select json_agg(x order by x.received_at desc)
      from (
        select s.received_at, s.created_at as captured_at, s.sender, s.body, s.status, s.note,
               t.occurred_at, t.direction, t.amount, t.currency, t.orig_amount, t.orig_currency,
               t.merchant, c.name as category, a.name as account, t.pending
        from raw_sms s
        left join transactions t on t.raw_sms_id = s.id and t.user_id = uid
        left join categories c on c.id = t.category_id
        left join accounts a on a.id = t.account_id
        where s.user_id = uid
      ) x
    ), '[]'::json),
    'transactions', coalesce((
      select json_agg(y order by y.occurred_at desc)
      from (
        select t.occurred_at, t.created_at as added_at, t.direction, t.amount, t.currency, t.orig_amount, t.orig_currency, t.fx_rate,
               t.merchant, c.name as category, a.name as account, t.note, t.source, t.pending
        from transactions t
        left join categories c on c.id = t.category_id
        left join accounts a on a.id = t.account_id
        where t.user_id = uid
      ) y
    ), '[]'::json)
  );
end;
$$;

revoke all on function kasi_export(text) from public;
grant execute on function kasi_export(text) to anon, authenticated;
