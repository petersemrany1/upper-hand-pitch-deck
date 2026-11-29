begin;

alter table public.legal_firm_application_notes
  add column if not exists author_user_id uuid,
  add column if not exists author_name text;

-- Snapshot the signed-in writer so a later rename or deactivation does not
-- change history. Existing rows have no reliable author to backfill.
create or replace function public.legal_stamp_firm_note()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.author_user_id := old.author_user_id;
    new.author_name := old.author_name;
    new.created_at := old.created_at;
    return new;
  end if;

  new.author_user_id := auth.uid();
  new.author_name := null;
  if new.author_user_id is not null then
    new.created_at := statement_timestamp();
    select coalesce(
      (select nullif(btrim(r.name), '') from public.legal_sales_reps r
        where r.user_id = new.author_user_id and nullif(btrim(r.name), '') is not null
        order by r.is_active desc, r.id limit 1),
      (select nullif(btrim(p.full_name), '') from public.legal_profiles p where p.id = new.author_user_id),
      nullif(auth.jwt()->>'email', ''),
      new.author_user_id::text
    ) into new.author_name;
  end if;
  return new;
end;
$$;
revoke all on function public.legal_stamp_firm_note() from public, anon, authenticated;
create or replace trigger legal_firm_note_attribution
  before insert or update on public.legal_firm_application_notes
  for each row execute function public.legal_stamp_firm_note();

notify pgrst, 'reload schema';
commit;
