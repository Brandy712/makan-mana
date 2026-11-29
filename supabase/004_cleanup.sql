-- Makan Mana — update 4: delete old rooms automatically
--
-- BEFORE running this: Supabase dashboard → Integrations → Cron →
-- enable it (turns on the pg_cron extension). Then run this whole file
-- once in SQL Editor, after 002 and 003. Safe to run again.
--
-- How long a room is kept:
--   No bill yet (still voting, or never used) .... 24 hours
--   Has a bill that isn't fully paid .............. until paid, max 30 days
--   Settled (everyone paid) ....................... 7 more days, max 30 days
-- Every length is counted from when the room was CREATED, so nothing is
-- ever kept longer than 30 days.
--
-- Deleting a room also deletes its members, places, votes and bill items
-- (every table has "on delete cascade" to rooms).

-- --------------------------------------------- 1. keep rooms with a bill
-- When the first bill item is added (scanned or typed in), keep the room
-- for 30 days instead of 24 hours, so an unpaid bill isn't deleted early.
create or replace function keep_room_with_bill()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update rooms
     set expires_at = greatest(expires_at, created_at + interval '30 days')
   where code = new.room_code
     and status <> 'settled';
  return new;
end;
$$;

drop trigger if exists bill_items_keep_room on bill_items;
create trigger bill_items_keep_room
  after insert on bill_items
  for each row execute function keep_room_with_bill();

-- ----------------------------- 2. same 30-day cap when the payer uploads
create or replace function set_payer(p_code text, p_qr_url text)
returns void
language sql
security definer
set search_path = public
as $$
  update rooms
     set payer_id   = auth.uid(),
         qr_url     = p_qr_url,
         status     = 'billing',
         expires_at = greatest(expires_at, created_at + interval '30 days')
   where code = p_code
     and exists (select 1 from members m
                  where m.room_code = p_code and m.user_id = auth.uid());
$$;

-- -------------------------- 3. settled: 7 more days, never past 30 days
create or replace function close_bill(p_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update rooms
     set status = 'settled',
         settled_at = now(),
         expires_at = least(now() + interval '7 days', created_at + interval '30 days')
   where code = p_code
     and (payer_id = auth.uid() or host_id = auth.uid());

  if not found then
    raise exception 'Only the person who paid can close the bill';
  end if;
end;
$$;

-- --------------------------------- 4. fix rooms that already exist now
update rooms r
   set expires_at = greatest(r.expires_at, r.created_at + interval '30 days')
 where r.status <> 'settled'
   and exists (select 1 from bill_items b where b.room_code = r.code);

update rooms
   set expires_at = least(coalesce(settled_at, now()) + interval '7 days', created_at + interval '30 days')
 where status = 'settled';

-- ------------------------------------------------- 5. the cleanup itself
-- Returns how many rooms it deleted, which shows in the Cron job history.
create or replace function delete_expired_rooms()
returns integer
language sql
security definer
set search_path = public
as $$
  with gone as (
    delete from rooms where expires_at < now() returning 1
  )
  select count(*)::integer from gone;
$$;

-- Only the scheduled job runs this, never the app.
revoke execute on function delete_expired_rooms() from public, anon, authenticated;

-- Every day at 03:00 Malaysia time (19:00 UTC; Cron uses UTC).
-- Scheduling again with the same name replaces the old job.
create extension if not exists pg_cron;
select cron.schedule(
  'delete-expired-rooms',
  '0 19 * * *',
  'select public.delete_expired_rooms()'
);
